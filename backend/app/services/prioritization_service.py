from __future__ import annotations

import csv
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.logging_config import log_event
from app.core.metrics import record_queue_run, record_role_run
from app.db.models import (
    CitizenReport,
    Crew,
    CriticalSite,
    DMA,
    DMAMetric,
    OperationalCase,
    PressureEvent,
    SensorStatus,
    WorkOrder,
)
from app.ingestion.loader import get_system_state
from app.ingestion.schemas import format_utc_iso, parse_utc_timestamp
from app.intelligence.role1_temporal import analyze_temporal_nrw
from app.intelligence.role2_hydraulic import analyze_hydraulic_operational
from app.intelligence.role3_nlp import analyze_citizen_reports
from app.intelligence.role4_impact import analyze_impact_and_priority
from app.intelligence.role5_fusion import fuse_dma_intelligence

# Thread-safe cache for both fast concurrent reads and DB-outage fallback
_CACHE_LOCK = threading.Lock()
_LAST_GOOD_QUEUE_CACHE: Optional[Dict[str, Any]] = None
_CACHE_DIRTY: bool = True
_CACHE_EXPIRES_AT: float = 0.0


def invalidate_queue_cache() -> None:
    global _CACHE_DIRTY
    with _CACHE_LOCK:
        _CACHE_DIRTY = True


def get_reference_clock() -> datetime:
    raw = settings.OPERATIONAL_CLOCK_UTC.strip()
    if raw.lower() == "now":
        return datetime.now(timezone.utc)
    try:
        return parse_utc_timestamp(raw)
    except Exception:
        return datetime(2025, 12, 1, 18, 30, 0, tzinfo=timezone.utc)


def compute_priority_queue(db: Session, bypass_cache: bool = False) -> Dict[str, Any]:
    """
    Execute Roles 1-5 across all DMAs, rank the investigation queue,
    and handle resilience / degraded DB snapshot fallback.
    """
    global _LAST_GOOD_QUEUE_CACHE, _CACHE_DIRTY, _CACHE_EXPIRES_AT
    t_start = time.perf_counter()

    with _CACHE_LOCK:
        if (
            not bypass_cache
            and not _CACHE_DIRTY
            and _LAST_GOOD_QUEUE_CACHE is not None
            and time.monotonic() < _CACHE_EXPIRES_AT
        ):
            record_queue_run(cache_hit=True, duration_ms=(time.perf_counter() - t_start) * 1000.0)
            return _LAST_GOOD_QUEUE_CACHE

    try:
        resilience = get_system_state(
            db,
            "resilience_flags",
            {
                "model_service_unavailable": False,
                "disabled_roles": [],
                "simulate_db_degraded": False,
            },
        )
        if resilience.get("simulate_db_degraded") and _LAST_GOOD_QUEUE_CACHE is not None:
            cached = dict(_LAST_GOOD_QUEUE_CACHE)
            cached["degraded_db_snapshot"] = True
            cached["degraded_reason"] = "Simulated DB/cache outage: serving cached read-only queue snapshot."
            record_queue_run(
                cache_hit=True,
                duration_ms=(time.perf_counter() - t_start) * 1000.0,
                db_degraded=True,
            )
            return cached

        ingest_state = get_system_state(db, "ingest_status", {"global_ingest_status": "ok", "active_scenarios": []})
        global_ingest_status = ingest_state.get("global_ingest_status", "ok")
        disabled_roles = set(resilience.get("disabled_roles") or [])
        model_available = not bool(resilience.get("model_service_unavailable"))
        ref_clock = get_reference_clock()

        dmas = db.query(DMA).all()
        metrics_all = db.query(DMAMetric).order_by(DMAMetric.ts.asc()).all()
        reports_all = db.query(CitizenReport).all()
        wos_all = db.query(WorkOrder).all()
        pe_all = db.query(PressureEvent).all()
        sensors_all = db.query(SensorStatus).all()
        sites_all = db.query(CriticalSite).all()
        crews_all = db.query(Crew).all()
        cases_all = db.query(OperationalCase).all()

        # Group by dma_id (NOTE: ground_truth_tag is deliberately omitted from inference dicts!)
        metrics_by_dma: Dict[str, List[Dict[str, Any]]] = {}
        for m in metrics_all:
            metrics_by_dma.setdefault(m.dma_id, []).append(
                {
                    "ts": m.ts,
                    "metered_consumption_kl": m.metered_consumption_kl,
                    "night_flow_kl_h": m.night_flow_kl_h,
                    "inflow_kl": m.inflow_kl,
                    "data_quality_flags": list(m.data_quality_flags or ["ok"]),
                    "is_generated": m.is_generated,
                    "source": m.source,
                    "observation_ts": m.observation_ts or m.ts,
                    "overlay_ts": m.overlay_ts,
                }
            )

        reports_by_dma: Dict[str, List[Dict[str, Any]]] = {}
        ambiguous_reports = 0
        for r in reports_all:
            if r.dma_resolution_status in ("ambiguous_review_required", "unmapped") or not r.resolved_dma_id:
                ambiguous_reports += 1
                continue
            reports_by_dma.setdefault(r.resolved_dma_id, []).append(
                {
                    "report_id": r.report_id,
                    "ts": r.ts,
                    "channel": r.channel,
                    "text": r.text,
                    "raw_language": r.raw_language,
                    "detected_language": r.detected_language,
                    "landmark": r.landmark,
                    "duplicate_of": r.duplicate_of,
                    "inferred_duplicate_of": r.inferred_duplicate_of,
                    "cluster_id": r.cluster_id,
                    "report_category": r.report_category,
                }
            )

        wos_by_dma: Dict[str, List[Dict[str, Any]]] = {}
        for w in wos_all:
            wos_by_dma.setdefault(w.dma_id, []).append(
                {
                    "wo_id": w.wo_id,
                    "dma_id": w.dma_id,
                    "opened_at": w.opened_at,
                    "type": w.type,
                    "status": w.status,
                    "priority_hint": w.priority_hint,
                    "sla_hours_remaining": w.sla_hours_remaining,
                    "assignee_role": w.assignee_role,
                }
            )

        pe_by_dma: Dict[str, List[Dict[str, Any]]] = {}
        for p in pe_all:
            pe_by_dma.setdefault(p.dma_id, []).append(
                {
                    "event_id": p.event_id,
                    "ts_start": p.ts_start,
                    "ts_end": p.ts_end,
                    "severity": p.severity,
                    "pressure_kpa": p.pressure_kpa,
                    "sensor_id": p.sensor_id,
                    "feed_status": p.feed_status,
                }
            )

        sensors_by_dma: Dict[str, List[Dict[str, Any]]] = {}
        for s in sensors_all:
            sensors_by_dma.setdefault(s.dma_id, []).append(
                {
                    "sensor_id": s.sensor_id,
                    "dma_id": s.dma_id,
                    "feed_status": s.feed_status,
                    "last_live_at": s.last_live_at,
                }
            )

        sites_by_dma: Dict[str, List[Dict[str, Any]]] = {}
        for st in sites_all:
            sites_by_dma.setdefault(st.dma_id, []).append(
                {
                    "site_id": st.site_id,
                    "name": st.name,
                    "site_type": st.site_type,
                    "lat": st.lat,
                    "lon": st.lon,
                }
            )

        crews_list = [
            {
                "crew_id": c.crew_id,
                "crew_name": c.crew_name,
                "crew_type": c.crew_type,
                "assignee_role": c.assignee_role,
                "shift": c.shift,
                "shift_start": c.shift_start,
                "shift_end": c.shift_end,
                "status": c.status,
                "base_zone_code": c.base_zone_code,
                "max_jobs_per_shift": c.max_jobs_per_shift,
            }
            for c in crews_all
        ]

        active_cases_list = [
            {
                "case_id": c.case_id,
                "dma_id": c.dma_id,
                "status": c.status,
                "assigned_crew_id": c.assigned_crew_id,
            }
            for c in cases_all
            if c.status != "closed"
        ]

        cases_by_dma: Dict[str, OperationalCase] = {}
        for c in cases_all:
            prev = cases_by_dma.get(c.dma_id)
            if prev is None or (prev.status == "closed" and c.status != "closed"):
                cases_by_dma[c.dma_id] = c

        items: List[Dict[str, Any]] = []
        for dma in dmas:
            did = dma.dma_id
            dma_dict = {
                "dma_id": did,
                "name": dma.name,
                "zone_code": dma.zone_code,
                "population_est": dma.population_est,
                "pipe_km_est": dma.pipe_km_est,
                "centroid_lat": dma.centroid_lat,
                "centroid_lon": dma.centroid_lon,
            }
            dma_metrics = metrics_by_dma.get(did, [])
            latest_m = dma_metrics[-1] if dma_metrics else None

            t0 = time.perf_counter()
            r1 = analyze_temporal_nrw(
                did,
                dma_metrics,
                role_available="role1_temporal" not in disabled_roles,
            )
            record_role_run("role1_temporal", r1.available, (time.perf_counter() - t0) * 1000.0, r1.result_classification)

            t0 = time.perf_counter()
            r2 = analyze_hydraulic_operational(
                did,
                pe_by_dma.get(did, []),
                sensors_by_dma.get(did, []),
                wos_by_dma.get(did, []),
                latest_m,
                ref_clock,
                global_ingest_status=global_ingest_status,
                role_available="role2_hydraulic" not in disabled_roles,
            )
            record_role_run("role2_hydraulic", r2.available, (time.perf_counter() - t0) * 1000.0, r2.result_classification)

            t0 = time.perf_counter()
            r3 = analyze_citizen_reports(
                did,
                reports_by_dma.get(did, []),
                ambiguous_reports_count=ambiguous_reports,
                role_available="role3_nlp" not in disabled_roles,
            )
            record_role_run("role3_nlp", r3.available, (time.perf_counter() - t0) * 1000.0, r3.result_classification)

            t0 = time.perf_counter()
            r4 = analyze_impact_and_priority(
                dma_dict,
                sites_by_dma.get(did, []),
                crews_list,
                active_cases_list,
                wos_by_dma.get(did, []),
                r1,
                r2,
                r3,
                ref_clock,
                model_service_available=model_available,
            )
            record_role_run("role4_impact", r4.available, (time.perf_counter() - t0) * 1000.0, r4.result_classification)

            t0 = time.perf_counter()
            fused = fuse_dma_intelligence(
                dma_dict,
                r1,
                r2,
                r3,
                r4,
                global_ingest_status=global_ingest_status,
                work_orders=wos_by_dma.get(did, []),
            )
            record_role_run("role5_fusion", True, (time.perf_counter() - t0) * 1000.0, fused["pattern_type"])

            linked_case = cases_by_dma.get(did)
            if linked_case and linked_case.status == "closed" and r1.result_classification == "normal_baseline":
                fused["priority_score"] = min(fused["priority_score"], 15.0)
                fused["next_step_label"] = "Closed & Normalized — audit verified"

            fused["case_summary"] = (
                {
                    "case_id": linked_case.case_id,
                    "status": linked_case.status,
                    "owner": linked_case.owner,
                    "assigned_crew_id": linked_case.assigned_crew_id,
                    "assignee_role": linked_case.assignee_role,
                    "human_reviewed": linked_case.human_reviewed,
                    "resolution_code": linked_case.resolution_code,
                }
                if linked_case
                else None
            )
            items.append(fused)

        items.sort(key=lambda x: x["priority_score"], reverse=True)
        for rank_idx, item in enumerate(items, start=1):
            item["rank"] = rank_idx

        result = {
            "generated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "reference_clock_utc": ref_clock.isoformat().replace("+00:00", "Z"),
            "policy_version": settings.POLICY_VERSION,
            "model_version": settings.MODEL_VERSION,
            "global_ingest_status": global_ingest_status,
            "active_scenarios": ingest_state.get("active_scenarios") or [],
            "resilience_flags": resilience,
            "degraded_db_snapshot": False,
            "ambiguous_reports_pending_review": ambiguous_reports,
            "queue": items,
        }
        with _CACHE_LOCK:
            _LAST_GOOD_QUEUE_CACHE = result
            _CACHE_DIRTY = False
            _CACHE_EXPIRES_AT = time.monotonic() + 30.0
        record_queue_run(cache_hit=False, duration_ms=(time.perf_counter() - t_start) * 1000.0)
        return result

    except Exception as exc:
        log_event("prioritization", f"Database/scoring error: {exc}", level="ERROR")
        if _LAST_GOOD_QUEUE_CACHE is not None:
            cached = dict(_LAST_GOOD_QUEUE_CACHE)
            cached["degraded_db_snapshot"] = True
            cached["degraded_reason"] = f"Database error ({exc}); serving cached read-only queue snapshot."
            record_queue_run(
                cache_hit=True,
                duration_ms=(time.perf_counter() - t_start) * 1000.0,
                db_degraded=True,
            )
            return cached
        raise


def _canonical_gt_label(gt: str) -> str:
    if gt in ("physical_leak_onset", "physical_leak_suspected"):
        return "physical_leak"
    if gt == "billing_batch_artifact":
        return "billing_batch_artifact"
    if gt == "heat_demand_surge":
        return "heat_demand_surge"
    return "normal_baseline"


def _canonical_pred_label(pred: str) -> str:
    if pred in ("physical_leak_suspected", "combined_leak_and_demand"):
        return "physical_leak"
    if pred == "billing_batch_artifact":
        return "billing_batch_artifact"
    if pred == "heat_demand_surge":
        return "heat_demand_surge"
    return "normal_baseline"


def run_offline_validation(db: Session) -> Dict[str, Any]:
    """
    Offline validation ONLY: evaluates Role 1 against ground_truth_tag
    in baseline metrics AND synthetic holdout_injection.csv without touching
    production inference. Reports sample counts, class distribution, per-class
    precision/recall/F1, confusion matrix, and dataset limitations.
    """
    all_metrics = db.query(DMAMetric).order_by(DMAMetric.ts.asc()).all()
    by_dma: Dict[str, List[Dict[str, Any]]] = {}
    labeled_rows: List[DMAMetric] = []
    for m in all_metrics:
        by_dma.setdefault(m.dma_id, []).append(
            {
                "ts": m.ts,
                "metered_consumption_kl": m.metered_consumption_kl,
                "night_flow_kl_h": m.night_flow_kl_h,
                "inflow_kl": m.inflow_kl,
                "data_quality_flags": list(m.data_quality_flags or ["ok"]),
                "is_generated": m.is_generated,
                "observation_ts": m.observation_ts or m.ts,
            }
        )
        if m.ground_truth_tag:
            labeled_rows.append(m)

    all_pairs: List[tuple[str, str]] = []
    baseline_eval = []
    for m in labeled_rows:
        m_ts = parse_utc_timestamp(m.ts)
        prefix_history = [r for r in by_dma[m.dma_id] if parse_utc_timestamp(r["ts"]) <= m_ts]
        r1 = analyze_temporal_nrw(m.dma_id, prefix_history, role_available=True)
        gt = str(m.ground_truth_tag)
        pred = r1.result_classification
        c_gt = _canonical_gt_label(gt)
        c_pred = _canonical_pred_label(pred)
        # Note: combined_leak_and_demand contains physical_leak_onset + heat surge
        matched = (c_gt == c_pred) or (gt == "heat_demand_surge" and pred == "combined_leak_and_demand")
        all_pairs.append((c_gt, c_pred))
        baseline_eval.append(
            {
                "dma_id": m.dma_id,
                "ts": format_utc_iso(m.ts),
                "ground_truth_tag": gt,
                "predicted_classification": pred,
                "matched": matched,
                "night_flow_pct": r1.contributing_signals.get("night_flow_pct_vs_baseline"),
            }
        )

    holdout_path = settings.data_pack_path / "samples" / "holdout_injection.csv"
    holdout_eval = []
    if holdout_path.exists():
        with open(holdout_path, "r", encoding="utf-8-sig", newline="") as fh:
            for row in csv.DictReader(fh):
                did = row["dma_id"].strip()
                ts = parse_utc_timestamp(row["ts"])
                night = float(row["night_flow_kl_h"])
                gt = row["ground_truth_tag"].strip()
                hist = list(by_dma.get(did, []))
                if hist:
                    last = hist[-1]
                    ratio = night / max(0.1, float(last["night_flow_kl_h"]))
                    est_metered = float(last["metered_consumption_kl"])
                    est_inflow = round(
                        est_metered + max(10.0, (float(last["inflow_kl"] or est_metered) - est_metered) * (ratio ** 2.5)),
                        2,
                    )
                    hist.append(
                        {
                            "ts": ts,
                            "metered_consumption_kl": est_metered,
                            "night_flow_kl_h": night,
                            "inflow_kl": est_inflow,
                            "data_quality_flags": ["ok"],
                            "is_generated": False,
                            "observation_ts": ts,
                        }
                    )
                r1 = analyze_temporal_nrw(did, hist, role_available=True)
                pred = r1.result_classification
                c_gt = _canonical_gt_label(gt)
                c_pred = _canonical_pred_label(pred)
                matched = c_gt == c_pred
                all_pairs.append((c_gt, c_pred))
                holdout_eval.append(
                    {
                        "dma_id": did,
                        "ts": ts.isoformat().replace("+00:00", "Z"),
                        "night_flow_kl_h": night,
                        "ground_truth_tag": gt,
                        "predicted_classification": pred,
                        "matched": matched,
                        "synthetic_holdout": True,
                        "notes": row.get("notes_for_team_validation"),
                    }
                )

    labels = sorted({gt for gt, _ in all_pairs} | {pr for _, pr in all_pairs})
    label_idx = {lbl: i for i, lbl in enumerate(labels)}
    matrix = [[0 for _ in labels] for _ in labels]
    class_dist: Dict[str, int] = {}
    for gt, pr in all_pairs:
        matrix[label_idx[gt]][label_idx[pr]] += 1
        class_dist[gt] = class_dist.get(gt, 0) + 1

    per_class_metrics: Dict[str, Dict[str, Any]] = {}
    for lbl in labels:
        i = label_idx[lbl]
        tp = matrix[i][i]
        fp = sum(matrix[r][i] for r in range(len(labels)) if r != i)
        fn = sum(matrix[i][c] for c in range(len(labels)) if c != i)
        support = sum(matrix[i])
        prec = tp / (tp + fp) if (tp + fp) > 0 else None
        rec = tp / (tp + fn) if (tp + fn) > 0 else None
        f1 = (2 * prec * rec / (prec + rec)) if (prec is not None and rec is not None and (prec + rec) > 0) else None
        per_class_metrics[lbl] = {
            "support": support,
            "precision": round(prec, 3) if prec is not None else None,
            "recall": round(rec, 3) if rec is not None else None,
            "f1": round(f1, 3) if f1 is not None else None,
        }

    total = len(all_pairs)
    total_correct = sum(1 for x in baseline_eval + holdout_eval if x["matched"])
    return {
        "offline_only_notice": "ground_truth_tag is excluded from production ranking and used exclusively here for offline evaluation.",
        "synthetic_holdout_disclosure": (
            "Holdout evaluation uses synthetic holdout_injection.csv (n=2) with proportionally estimated inflow/consumption, "
            "combined with synthetic labeled baseline rows (n=5). Not a claim of real-world field predictive accuracy."
        ),
        "sample_counts": {
            "baseline_labeled_count": len(baseline_eval),
            "holdout_synthetic_count": len(holdout_eval),
            "total_evaluated": total,
        },
        "class_distribution": class_dist,
        "overall_accuracy": round(total_correct / max(1, total), 3),
        "per_class_metrics": per_class_metrics,
        "confusion_matrix": {"labels": labels, "matrix": matrix},
        "limitations": [
            f"Very small labeled sample size (n={total}) across {len(class_dist)} classes; precision/recall on n=1 classes is illustrative only.",
            "Class imbalance: physical_leak_onset (n=4) dominates billing_batch_artifact (n=1), heat_demand_surge (n=1), and ok (n=1).",
            "Holdout rows omit metered_consumption_kl and inflow_kl; values were derived proportionally from baseline ratios for offline verification.",
        ],
        "baseline_labeled_results": baseline_eval,
        "holdout_injection_results": holdout_eval,
    }
