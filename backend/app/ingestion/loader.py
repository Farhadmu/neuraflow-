from __future__ import annotations

import csv
import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.logging_config import log_event, sanitize_payload
from app.core.metrics import record_ingest
from app.db.models import (
    CaseAuditLog,
    CitizenReport,
    Crew,
    CriticalSite,
    DMA,
    DMAMetric,
    IngestLog,
    LandmarkGazetteer,
    OperationalCase,
    PressureEvent,
    SensorStatus,
    SystemState,
    WorkOrder,
)
from app.ingestion.baseline_extender import (
    generate_extended_baseline_metrics,
    synthesize_dma_polygon,
)
from app.ingestion.schemas import (
    DMA_ID_PATTERN,
    VALID_FEED_STATUSES,
    VALID_REPORT_CHANNELS,
    VALID_REPORT_LANGUAGES,
    VALID_WO_STATUSES,
    clean_nullable_str,
    parse_optional_float,
    parse_optional_utc_timestamp,
    parse_quality_flags,
    parse_required_float,
    parse_utc_timestamp,
    validate_against_schema,
)
from app.intelligence.role3_nlp import enrich_and_cluster_reports


def _read_csv(path: Path) -> List[Dict[str, str]]:
    with open(path, "r", encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


def _set_system_state(db: Session, key: str, value: Dict[str, Any]) -> None:
    now = datetime.now(timezone.utc)
    existing = db.get(SystemState, key)
    if existing:
        existing.value = value
        existing.updated_at = now
    else:
        db.add(SystemState(key=key, value=value, updated_at=now))


def get_system_state(db: Session, key: str, default: Dict[str, Any]) -> Dict[str, Any]:
    row = db.get(SystemState, key)
    return dict(row.value) if row and isinstance(row.value, dict) else dict(default)


def _refresh_report_enrichment(db: Session) -> None:
    gazetteer = [
        {
            "landmark_id": g.landmark_id,
            "landmark": g.landmark,
            "aliases": g.aliases,
            "dma_id": g.dma_id,
            "lat": g.lat,
            "lon": g.lon,
        }
        for g in db.query(LandmarkGazetteer).all()
    ]
    all_reports = db.query(CitizenReport).all()
    payload = [
        {
            "report_id": r.report_id,
            "ts": r.ts,
            "channel": r.channel,
            "text": r.text,
            "raw_language": r.raw_language,
            "landmark": r.landmark,
            "dma_id_hint": r.dma_id_hint,
            "lat": r.lat,
            "lon": r.lon,
            "duplicate_of": r.duplicate_of,
        }
        for r in all_reports
    ]
    enriched = enrich_and_cluster_reports(payload, gazetteer)
    by_id = {e["report_id"]: e for e in enriched}
    for r in all_reports:
        e = by_id.get(r.report_id)
        if e:
            r.detected_language = e["detected_language"]
            r.resolved_dma_id = e["resolved_dma_id"]
            r.dma_resolution_status = e["dma_resolution_status"]
            r.inferred_duplicate_of = e["inferred_duplicate_of"]
            r.cluster_id = e["cluster_id"]
            r.report_category = e["report_category"]


def load_baseline_datapack(
    db: Session,
    reset: bool = True,
    extend_history: bool = True,
) -> Dict[str, Any]:
    """
    Load all Data_Pack/samples/ baseline entities into PostgreSQL idempotently.
    If reset=True, clears dynamic tables first so Scenarios can be replayed cleanly from baseline.
    """
    samples_dir = settings.data_pack_path / "samples"
    batch_id = f"baseline-{uuid.uuid4().hex[:8]}"
    now = datetime.now(timezone.utc)

    if reset:
        for model in (
            CaseAuditLog,
            OperationalCase,
            IngestLog,
            DMAMetric,
            CitizenReport,
            WorkOrder,
            PressureEvent,
            SensorStatus,
            CriticalSite,
            Crew,
            LandmarkGazetteer,
            DMA,
            SystemState,
        ):
            db.execute(delete(model))
        db.flush()

    # 1. Load DMA boundaries GeoJSON
    geojson_map: Dict[str, Dict[str, Any]] = {}
    geo_path = samples_dir / "dma_boundaries.geojson"
    if geo_path.exists():
        with open(geo_path, "r", encoding="utf-8") as fh:
            gj = json.load(fh)
        for feat in gj.get("features", []):
            did = (feat.get("properties") or {}).get("dma_id")
            if did and feat.get("geometry"):
                geojson_map[did] = feat["geometry"]

    # 2. Load dma_master.csv
    dma_rows = _read_csv(samples_dir / "dma_master.csv")
    for row in dma_rows:
        did = row["dma_id"].strip()
        clat = float(row["centroid_lat"])
        clon = float(row["centroid_lon"])
        pipe_km = float(row.get("pipe_km_est") or 0.0)
        geom = geojson_map.get(did)
        is_gen_geom = False
        if geom is None:
            geom = synthesize_dma_polygon(clat, clon, pipe_km)
            is_gen_geom = True
        db.merge(
            DMA(
                dma_id=did,
                name=row["name"].strip(),
                zone_code=row["zone_code"].strip(),
                centroid_lat=clat,
                centroid_lon=clon,
                population_est=int(row.get("population_est") or 0),
                pipe_km_est=pipe_km,
                parent_dma_id=clean_nullable_str(row.get("parent_dma_id")),
                boundary_geojson=geom,
                boundary_is_generated=is_gen_geom,
            )
        )
    db.flush()

    # 3. Load critical_sites.csv
    for row in _read_csv(samples_dir / "critical_sites.csv"):
        db.merge(
            CriticalSite(
                site_id=row["site_id"].strip(),
                name=row["name"].strip(),
                site_type=row["site_type"].strip(),
                dma_id=row["dma_id"].strip(),
                lat=float(row["lat"]),
                lon=float(row["lon"]),
            )
        )

    # 4. Load crews.csv
    for row in _read_csv(samples_dir / "crews.csv"):
        db.merge(
            Crew(
                crew_id=row["crew_id"].strip(),
                crew_name=row["crew_name"].strip(),
                crew_type=row["crew_type"].strip(),
                assignee_role=clean_nullable_str(row.get("assignee_role")),
                shift=row["shift"].strip(),
                shift_start=parse_utc_timestamp(row["shift_start"]),
                shift_end=parse_utc_timestamp(row["shift_end"]),
                status=row["status"].strip(),
                base_zone_code=clean_nullable_str(row.get("base_zone_code")),
                max_jobs_per_shift=int(row.get("max_jobs_per_shift") or 2),
            )
        )

    # 5. Load landmark_gazetteer.csv
    for row in _read_csv(samples_dir / "landmark_gazetteer.csv"):
        aliases = [a.strip() for a in (row.get("aliases") or "").split("|") if a.strip()]
        db.merge(
            LandmarkGazetteer(
                landmark_id=row["landmark_id"].strip(),
                landmark=row["landmark"].strip(),
                aliases=aliases,
                dma_id=row["dma_id"].strip(),
                lat=float(row["lat"]),
                lon=float(row["lon"]),
            )
        )

    # 6. Load dma_metrics.csv + optionally extend 28-day history
    raw_metrics = _read_csv(samples_dir / "dma_metrics.csv")
    metric_result = ingest_metrics_csv_rows(
        db,
        raw_metrics,
        source_file="samples/dma_metrics.csv",
        source_tag="datapack_baseline",
        batch_id=batch_id,
    )
    baseline_dicts = []
    for m in db.query(DMAMetric).filter(DMAMetric.source == "datapack_baseline").all():
        baseline_dicts.append(
            {
                "dma_id": m.dma_id,
                "ts": m.ts,
                "metered_consumption_kl": m.metered_consumption_kl,
                "night_flow_kl_h": m.night_flow_kl_h,
                "inflow_kl": m.inflow_kl,
                "data_quality_flags": m.data_quality_flags,
                "ground_truth_tag": m.ground_truth_tag,
            }
        )

    extended_count = 0
    if extend_history and baseline_dicts:
        gen_rows = generate_extended_baseline_metrics(baseline_dicts, history_days=28, seed=2026)
        for g in gen_rows:
            db.add(DMAMetric(**g))
        extended_count = len(gen_rows)

    # 7. Load citizen_reports.csv
    raw_reports = _read_csv(samples_dir / "citizen_reports.csv")
    report_result = ingest_reports_csv_rows(
        db,
        raw_reports,
        source_file="samples/citizen_reports.csv",
        source_tag="datapack_baseline",
        batch_id=batch_id,
    )

    # 8. Load work_orders.csv
    wo_rows = _read_csv(samples_dir / "work_orders.csv")
    for row in wo_rows:
        db.merge(
            WorkOrder(
                wo_id=row["wo_id"].strip(),
                dma_id=row["dma_id"].strip(),
                opened_at=parse_utc_timestamp(row["opened_at"]),
                type=row["type"].strip(),
                status=row["status"].strip(),
                priority_hint=clean_nullable_str(row.get("priority_hint")),
                sla_hours_remaining=parse_optional_float(row.get("sla_hours_remaining"), "sla_hours_remaining"),
                assignee_role=clean_nullable_str(row.get("assignee_role")),
                closed_at=parse_optional_utc_timestamp(row.get("closed_at")),
                resolution_code=clean_nullable_str(row.get("resolution_code")),
                notes=clean_nullable_str(row.get("notes")),
                source="datapack_baseline",
            )
        )

    # 9. Load pressure_events.csv & seed sensor_statuses
    pe_rows = _read_csv(samples_dir / "pressure_events.csv")
    for row in pe_rows:
        ts_start = parse_utc_timestamp(row["ts_start"])
        ts_end = parse_optional_utc_timestamp(row.get("ts_end"))
        sensor_id = clean_nullable_str(row.get("sensor_id"))
        feed_status = clean_nullable_str(row.get("feed_status")) or "live"
        last_live = ts_end or ts_start
        db.merge(
            PressureEvent(
                event_id=row["event_id"].strip(),
                dma_id=row["dma_id"].strip(),
                ts_start=ts_start,
                ts_end=ts_end,
                severity=row["severity"].strip(),
                pressure_kpa=float(row["pressure_kpa"]),
                sensor_id=sensor_id,
                feed_status=feed_status,
                last_live_at=last_live,
                source="datapack_baseline",
            )
        )
        if sensor_id:
            db.merge(
                SensorStatus(
                    sensor_id=sensor_id,
                    dma_id=row["dma_id"].strip(),
                    feed_status=feed_status,
                    last_live_at=last_live,
                    updated_at=now,
                )
            )

    # 10. Seed initial operator cases from active high-priority work orders (showing explicit ownership!)
    db.flush()
    _seed_initial_cases(db)

    # 11. Initialize system state
    _set_system_state(db, "ingest_status", {"global_ingest_status": "ok", "active_scenarios": []})
    _set_system_state(
        db,
        "resilience_flags",
        {
            "model_service_unavailable": False,
            "disabled_roles": [],
            "simulate_db_degraded": False,
        },
    )
    db.add(
        IngestLog(
            batch_id=batch_id,
            source_file="samples/* (full baseline)",
            entity_type="baseline_bundle",
            status="accepted",
            reason=(
                f"Loaded {len(dma_rows)} DMAs, {metric_result['accepted']} baseline metrics + "
                f"{extended_count} synthetic 28d history rows, {report_result['accepted']} reports, "
                f"{len(wo_rows)} work orders, {len(pe_rows)} pressure events."
            ),
            ts=now,
        )
    )
    db.commit()
    log_event(
        "ingestion",
        "Baseline Data_Pack loaded",
        batch_id=batch_id,
        dmas=len(dma_rows),
        metrics_observed=metric_result["accepted"],
        metrics_generated=extended_count,
    )
    return {
        "batch_id": batch_id,
        "dmas_loaded": len(dma_rows),
        "metrics_observed": metric_result["accepted"],
        "metrics_generated": extended_count,
        "reports_loaded": report_result["accepted"],
        "work_orders_loaded": len(wo_rows),
        "pressure_events_loaded": len(pe_rows),
    }


def _seed_initial_cases(db: Session) -> None:
    """Create initial operational cases matching active baseline work orders so ownership is visible."""
    now = datetime.now(timezone.utc)
    wo_8831 = db.get(WorkOrder, "WO-8831")
    if wo_8831:
        case = OperationalCase(
            case_id="CASE-GUL-014",
            dma_id="DMA-GUL-014",
            linked_wo_id="WO-8831",
            title="DMA-GUL-014 Suspected Physical Loss & Beribadh Low Pressure",
            status="assigned",
            owner="Night Control Coordinator (Shift A)",
            assigned_crew_id="CREW-N1",
            assignee_role=wo_8831.assignee_role,
            pattern_type="night_flow_uplift_plus_report_cluster",
            priority_rank=2,
            priority_score=78.5,
            confidence_score=0.81,
            confidence_label="high",
            review_required=False,
            human_reviewed=True,
            recommended_next_action="acoustic_survey_verify_before_excavation",
            notes="Linked to WO-8831 (open 13d). Acoustic crew CREW-N1 assigned for non-invasive verification near Mohammadpur Community Clinic.",
            opened_at=wo_8831.opened_at,
            updated_at=now,
        )
        db.merge(case)
        db.add(
            CaseAuditLog(
                case_id="CASE-GUL-014",
                wo_id="WO-8831",
                dma_id="DMA-GUL-014",
                actor="Night Control Coordinator (Shift A)",
                action="assigned",
                previous_status="open",
                new_status="assigned",
                details={
                    "assigned_crew_id": "CREW-N1",
                    "assignee_role": wo_8831.assignee_role,
                    "next_step": "Acoustic survey verify before excavation",
                },
                ts=now,
            )
        )

    wo_9012 = db.get(WorkOrder, "WO-9012")
    if wo_9012:
        db.merge(
            OperationalCase(
                case_id="CASE-MDP-007",
                dma_id="DMA-MDP-007",
                linked_wo_id="WO-9012",
                title="DMA-MDP-007 Night-Flow Surge & Pressure Drop Investigation",
                status="open",
                owner="Unassigned (Pending Shift Lead)",
                assigned_crew_id=None,
                assignee_role=wo_9012.assignee_role,
                pattern_type="night_flow_uplift_plus_report_cluster",
                priority_rank=1,
                priority_score=87.4,
                confidence_score=0.83,
                confidence_label="high",
                review_required=True,
                human_reviewed=False,
                recommended_next_action="acoustic_survey_verify_before_excavation",
                notes="High apparent loss uplift observed since 2025-11-30; linked to WO-9012.",
                opened_at=wo_9012.opened_at,
                updated_at=now,
            )
        )
        db.add(
            CaseAuditLog(
                case_id="CASE-MDP-007",
                wo_id="WO-9012",
                dma_id="DMA-MDP-007",
                actor="system_ingest",
                action="created",
                previous_status=None,
                new_status="open",
                details={"linked_wo_id": "WO-9012"},
                ts=now,
            )
        )


def ingest_metrics_csv_rows(
    db: Session,
    rows: List[Dict[str, Any]],
    source_file: str,
    source_tag: str,
    batch_id: Optional[str] = None,
) -> Dict[str, Any]:
    batch_id = batch_id or f"metrics-{uuid.uuid4().hex[:8]}"
    now = datetime.now(timezone.utc)
    known_dmas = {d.dma_id for d in db.query(DMA.dma_id).all()}

    accepted = 0
    rejected = 0
    rejected_details: List[Dict[str, Any]] = []

    for idx, row in enumerate(rows, start=1):
        raw_dma = clean_nullable_str(row.get("dma_id"))
        try:
            if not raw_dma:
                raise ValueError("Missing dma_id")
            if not DMA_ID_PATTERN.match(raw_dma):
                raise ValueError(f"dma_id '{raw_dma}' does not match required pattern DMA-XXX-000")
            if known_dmas and raw_dma not in known_dmas:
                raise ValueError(f"Foreign key violation: dma_id '{raw_dma}' absent from dma_master")

            ts = parse_utc_timestamp(row.get("ts"))
            metered = parse_required_float(row.get("metered_consumption_kl"), "metered_consumption_kl", minimum=0.0)
            night_flow = parse_required_float(row.get("night_flow_kl_h"), "night_flow_kl_h", minimum=0.0)
            inflow = parse_optional_float(row.get("inflow_kl"), "inflow_kl")
            if inflow is not None and inflow < 0.0:
                raise ValueError(f"Field 'inflow_kl' must be >= 0, got {inflow}")
            flags = parse_quality_flags(row.get("data_quality_flags"))
            gt_tag = clean_nullable_str(row.get("ground_truth_tag"))

            schema_payload = {
                "dma_id": raw_dma,
                "ts": ts.isoformat().replace("+00:00", "Z"),
                "metered_consumption_kl": metered,
                "night_flow_kl_h": night_flow,
                "data_quality_flags": flags,
                "ground_truth_tag": gt_tag,
            }
            if inflow is not None:
                schema_payload["inflow_kl"] = inflow
            ok, err = validate_against_schema(schema_payload, "dma_metrics")
            if not ok:
                raise ValueError(err or "Schema validation failed")

            existing = (
                db.query(DMAMetric)
                .filter(DMAMetric.dma_id == raw_dma, DMAMetric.ts == ts, DMAMetric.source == source_tag)
                .first()
            )
            if existing:
                existing.metered_consumption_kl = metered
                existing.night_flow_kl_h = night_flow
                existing.inflow_kl = inflow
                existing.data_quality_flags = flags
                existing.ground_truth_tag = gt_tag
                existing.observation_ts = ts
            else:
                db.add(
                    DMAMetric(
                        dma_id=raw_dma,
                        ts=ts,
                        metered_consumption_kl=metered,
                        night_flow_kl_h=night_flow,
                        inflow_kl=inflow,
                        data_quality_flags=flags,
                        ground_truth_tag=gt_tag,
                        is_generated=False,
                        source=source_tag,
                        observation_ts=ts,
                        overlay_ts=None,
                    )
                )
            accepted += 1
        except Exception as exc:
            rejected += 1
            reason = str(exc)
            safe_row = sanitize_payload(dict(row))
            rejected_details.append(
                {"row_number": idx, "dma_id": raw_dma, "reason": reason, "raw": safe_row}
            )
            db.add(
                IngestLog(
                    batch_id=batch_id,
                    source_file=source_file,
                    entity_type="dma_metrics",
                    row_number=idx,
                    record_id=raw_dma,
                    status="rejected",
                    reason=reason,
                    raw_payload=safe_row,
                    ts=now,
                )
            )
            log_event("ingestion", "Rejected invalid dma_metrics row", level="WARNING", row_number=idx, reason=reason)

    db.add(
        IngestLog(
            batch_id=batch_id,
            source_file=source_file,
            entity_type="dma_metrics",
            status="accepted" if rejected == 0 else "partial",
            reason=f"Accepted={accepted}, Rejected={rejected}",
            ts=now,
        )
    )
    record_ingest(accepted, rejected)
    db.flush()
    return {
        "batch_id": batch_id,
        "source_file": source_file,
        "accepted": accepted,
        "rejected": rejected,
        "rejected_rows": rejected_details,
    }


def ingest_reports_csv_rows(
    db: Session,
    rows: List[Dict[str, Any]],
    source_file: str,
    source_tag: str,
    batch_id: Optional[str] = None,
) -> Dict[str, Any]:
    batch_id = batch_id or f"reports-{uuid.uuid4().hex[:8]}"
    now = datetime.now(timezone.utc)
    accepted = 0
    rejected = 0
    rejected_details: List[Dict[str, Any]] = []

    for idx, row in enumerate(rows, start=1):
        rid = clean_nullable_str(row.get("report_id"))
        try:
            if not rid:
                raise ValueError("Missing report_id")
            ts = parse_utc_timestamp(row.get("ts"))
            channel = (row.get("channel") or "").strip()
            if channel not in VALID_REPORT_CHANNELS:
                raise ValueError(f"Invalid channel '{channel}'")
            text = (row.get("text") or "").strip()
            if not text:
                raise ValueError("Empty report text")
            lang = (row.get("language") or "").strip()
            if lang not in VALID_REPORT_LANGUAGES:
                raise ValueError(f"Invalid language '{lang}'")

            lat = parse_optional_float(row.get("lat"), "lat")
            lon = parse_optional_float(row.get("lon"), "lon")
            landmark = clean_nullable_str(row.get("landmark"))
            dma_hint = clean_nullable_str(row.get("dma_id_hint"))
            dup_of = clean_nullable_str(row.get("duplicate_of"))

            db.merge(
                CitizenReport(
                    report_id=rid,
                    ts=ts,
                    channel=channel,
                    text=text,
                    raw_language=lang,
                    landmark=landmark,
                    dma_id_hint=dma_hint,
                    lat=lat,
                    lon=lon,
                    duplicate_of=dup_of,
                    source=source_tag,
                )
            )
            accepted += 1
        except Exception as exc:
            rejected += 1
            reason = str(exc)
            rejected_details.append({"row_number": idx, "report_id": rid, "reason": reason})
            safe_row = sanitize_payload(dict(row))
            db.add(
                IngestLog(
                    batch_id=batch_id,
                    source_file=source_file,
                    entity_type="citizen_reports",
                    row_number=idx,
                    record_id=rid,
                    status="rejected",
                    reason=reason,
                    raw_payload=safe_row,
                    ts=now,
                )
            )

    db.flush()
    _refresh_report_enrichment(db)
    db.add(
        IngestLog(
            batch_id=batch_id,
            source_file=source_file,
            entity_type="citizen_reports",
            status="accepted" if rejected == 0 else "partial",
            reason=f"Accepted={accepted}, Rejected={rejected}",
            ts=now,
        )
    )
    record_ingest(accepted, rejected)
    db.flush()
    return {
        "batch_id": batch_id,
        "source_file": source_file,
        "accepted": accepted,
        "rejected": rejected,
        "rejected_rows": rejected_details,
    }


def process_invalid_ingest_file(db: Session) -> Dict[str, Any]:
    path = settings.data_pack_path / "samples" / "invalid_ingest.csv"
    rows = _read_csv(path)
    result = ingest_metrics_csv_rows(
        db,
        rows,
        source_file="samples/invalid_ingest.csv",
        source_tag="invalid_ingest_test",
    )
    db.commit()
    return result


def apply_scenario_replay(db: Session, scenario_id: str) -> Dict[str, Any]:
    """
    Replay competition Scenarios A, B, C, D, or E from Data_Pack/scenarios/.
    """
    sid = scenario_id.strip().upper()
    scenarios_dir = settings.data_pack_path / "scenarios"
    now = datetime.now(timezone.utc)
    ingest_state = get_system_state(db, "ingest_status", {"global_ingest_status": "ok", "active_scenarios": []})
    active: List[str] = list(ingest_state.get("active_scenarios") or [])

    summary: Dict[str, Any] = {"scenario": sid, "actions": []}

    if sid == "A":
        rows = _read_csv(scenarios_dir / "scenario_a_billing_spike" / "dma_metrics_overlay.csv")
        res = ingest_metrics_csv_rows(db, rows, "scenarios/scenario_a_billing_spike/dma_metrics_overlay.csv", "scenario_a")
        summary["actions"].append({"type": "metrics_overlay", "result": res})

    elif sid == "B":
        rep_rows = _read_csv(scenarios_dir / "scenario_b_report_flood" / "citizen_reports_burst.csv")
        rep_res = ingest_reports_csv_rows(db, rep_rows, "scenarios/scenario_b_report_flood/citizen_reports_burst.csv", "scenario_b")
        met_rows = _read_csv(scenarios_dir / "scenario_b_report_flood" / "dma_metrics_overlay.csv")
        met_res = ingest_metrics_csv_rows(db, met_rows, "scenarios/scenario_b_report_flood/dma_metrics_overlay.csv", "scenario_b")
        summary["actions"].append({"type": "citizen_reports_burst", "result": rep_res})
        summary["actions"].append({"type": "dma_metrics_overlay", "result": met_res})

    elif sid == "C":
        p_path = scenarios_dir / "scenario_c_stale_pressure" / "pressure_feed_status.json"
        with open(p_path, "r", encoding="utf-8") as fh:
            payload = json.load(fh)
        ok, err = validate_against_schema(payload, "pressure_feed_status")
        if not ok:
            raise ValueError(f"Scenario C schema error: {err}")

        ingest_state["global_ingest_status"] = payload["global_ingest_status"]
        # Update each sensor status and last_live_at
        for s in payload["sensors"]:
            last_live = parse_utc_timestamp(s["last_live_at"])
            db.merge(
                SensorStatus(
                    sensor_id=s["sensor_id"],
                    dma_id=s["dma_id"],
                    feed_status=s["feed_status"],
                    last_live_at=last_live,
                    updated_at=now,
                )
            )
            # Also update matching pressure_events feed_status for visibility
            for pe in db.query(PressureEvent).filter(PressureEvent.sensor_id == s["sensor_id"]).all():
                pe.feed_status = s["feed_status"]
                pe.last_live_at = last_live

        # Apply dma_metric_overlay flags while retaining last known metric values & observation_ts!
        applied_overlays = []
        for ov in payload["dma_metric_overlay"]:
            did = ov["dma_id"]
            ov_ts = parse_utc_timestamp(ov["ts"])
            new_flags = list(ov["data_quality_flags"])
            latest_metric = (
                db.query(DMAMetric)
                .filter(DMAMetric.dma_id == did)
                .order_by(DMAMetric.ts.desc())
                .first()
            )
            if latest_metric:
                merged_flags = list(dict.fromkeys([f for f in latest_metric.data_quality_flags if f != "ok"] + new_flags))
                orig_obs_ts = latest_metric.observation_ts or latest_metric.ts
                existing_ov = (
                    db.query(DMAMetric)
                    .filter(DMAMetric.dma_id == did, DMAMetric.ts == ov_ts, DMAMetric.source == "scenario_c_overlay")
                    .first()
                )
                if existing_ov:
                    existing_ov.data_quality_flags = merged_flags
                    existing_ov.observation_ts = orig_obs_ts
                    existing_ov.overlay_ts = ov_ts
                else:
                    db.add(
                        DMAMetric(
                            dma_id=did,
                            ts=ov_ts,
                            metered_consumption_kl=latest_metric.metered_consumption_kl,
                            night_flow_kl_h=latest_metric.night_flow_kl_h,
                            inflow_kl=latest_metric.inflow_kl,
                            data_quality_flags=merged_flags,
                            ground_truth_tag=None,
                            is_generated=False,
                            source="scenario_c_overlay",
                            observation_ts=orig_obs_ts,
                            overlay_ts=ov_ts,
                        )
                    )
                applied_overlays.append(
                    {
                        "dma_id": did,
                        "flags": merged_flags,
                        "retained_observation_ts": orig_obs_ts.isoformat().replace("+00:00", "Z"),
                        "overlay_ts": ov_ts.isoformat().replace("+00:00", "Z"),
                    }
                )
        db.add(
            IngestLog(
                batch_id=f"scenario-c-{uuid.uuid4().hex[:6]}",
                source_file="scenarios/scenario_c_stale_pressure/pressure_feed_status.json",
                entity_type="pressure_feed_status",
                status="accepted",
                reason=f"global_ingest_status={payload['global_ingest_status']}; updated {len(payload['sensors'])} sensors & {len(applied_overlays)} flag overlays",
                ts=now,
            )
        )
        summary["actions"].append({"type": "pressure_feed_status", "overlays": applied_overlays, "sensors": payload["sensors"]})

    elif sid == "D":
        rows = _read_csv(scenarios_dir / "scenario_d_combined_stress" / "dma_metrics_overlay.csv")
        res = ingest_metrics_csv_rows(db, rows, "scenarios/scenario_d_combined_stress/dma_metrics_overlay.csv", "scenario_d")
        summary["actions"].append({"type": "combined_stress_metrics", "result": res})

    elif sid == "E":
        wo_path = scenarios_dir / "scenario_e_case_closure" / "work_order_update.json"
        with open(wo_path, "r", encoding="utf-8") as fh:
            wo_upd = json.load(fh)
        ok, err = validate_against_schema(wo_upd, "work_order_update")
        if not ok:
            raise ValueError(f"Scenario E schema error: {err}")

        wo = db.get(WorkOrder, wo_upd["wo_id"])
        if not wo:
            raise ValueError(f"Work order {wo_upd['wo_id']} not found")

        prev_wo_status = wo.status
        wo.status = wo_upd["status"]
        wo.closed_at = parse_optional_utc_timestamp(wo_upd.get("closed_at"))
        wo.resolution_code = clean_nullable_str(wo_upd.get("resolution_code"))
        wo.notes = clean_nullable_str(wo_upd.get("notes"))
        # Explicitly preserve wo.assignee_role!

        # Update linked OperationalCase in audit
        linked_cases = db.query(OperationalCase).filter(OperationalCase.linked_wo_id == wo.wo_id).all()
        for c in linked_cases:
            prev_c_status = c.status
            c.status = "closed"
            c.closed_at = wo.closed_at or now
            c.resolution_code = wo.resolution_code
            c.notes = wo.notes
            c.updated_at = now
            db.add(
                CaseAuditLog(
                    case_id=c.case_id,
                    wo_id=wo.wo_id,
                    dma_id=wo.dma_id,
                    actor=c.owner or "Night Control Coordinator (Shift A)",
                    action="work_order_merged_closed",
                    previous_status=prev_c_status,
                    new_status="closed",
                    details={
                        "preserved_assignee_role": wo.assignee_role,
                        "resolution_code": wo.resolution_code,
                        "closed_at": wo.closed_at.isoformat().replace("+00:00", "Z") if wo.closed_at else None,
                        "notes": wo.notes,
                    },
                    ts=now,
                )
            )
        if not linked_cases:
            db.add(
                CaseAuditLog(
                    case_id=f"WO-{wo.wo_id}",
                    wo_id=wo.wo_id,
                    dma_id=wo.dma_id,
                    actor="scenario_e_replay",
                    action="work_order_merged_closed",
                    previous_status=prev_wo_status,
                    new_status=wo.status,
                    details={"preserved_assignee_role": wo.assignee_role, "resolution_code": wo.resolution_code},
                    ts=now,
                )
            )

        norm_rows = _read_csv(scenarios_dir / "scenario_e_case_closure" / "dma_metrics_normalize.csv")
        norm_res = ingest_metrics_csv_rows(
            db, norm_rows, "scenarios/scenario_e_case_closure/dma_metrics_normalize.csv", "scenario_e"
        )
        summary["actions"].append(
            {
                "type": "work_order_update",
                "wo_id": wo.wo_id,
                "preserved_assignee_role": wo.assignee_role,
                "resolution_code": wo.resolution_code,
            }
        )
        summary["actions"].append({"type": "dma_metrics_normalize", "result": norm_res})
    else:
        raise ValueError(f"Unknown scenario_id '{scenario_id}'. Expected A, B, C, D, or E.")

    if sid not in active:
        active.append(sid)
    ingest_state["active_scenarios"] = active
    _set_system_state(db, "ingest_status", ingest_state)
    db.commit()
    log_event("scenarios", f"Replayed Scenario {sid}", scenario=sid)
    return summary
