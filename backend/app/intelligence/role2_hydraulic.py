from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import numpy as np

from app.intelligence.contracts import RoleOutput, confidence_label_from_score


def _ensure_utc(dt: Any) -> Optional[datetime]:
    if dt is None:
        return None
    if isinstance(dt, str):
        s = dt[:-1] + "+00:00" if dt.endswith("Z") else dt
        dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def analyze_hydraulic_operational(
    dma_id: str,
    pressure_events: List[Dict[str, Any]],
    sensors: List[Dict[str, Any]],
    work_orders: List[Dict[str, Any]],
    latest_metric: Optional[Dict[str, Any]],
    reference_clock: datetime,
    global_ingest_status: str = "ok",
    role_available: bool = True,
) -> RoleOutput:
    """
    Role 2: Hydraulic & Operational Stress Intelligence.

    Analyzes:
    - Active & recent pressure drop events (severity, pressure_kpa)
    - Sensor feed_status ('live', 'stale', 'offline') & last_live_at delay in minutes
    - Metric data_quality_flags ('stale', 'estimated', 'interpolated')
    - Open/assigned work-order age (days open) & SLA urgency (sla_hours_remaining)
    """
    if not role_available:
        return RoleOutput(
            role_name="role2_hydraulic",
            available=False,
            result_classification="role_unavailable",
            risk_score=0.0,
            confidence_score=0.0,
            confidence_label="low",
            supporting_evidence=["Hydraulic & operational stress module is currently unavailable."],
            contributing_signals={},
            limitations=["Pressure sensor freshness, hydraulic drops, and work-order stress not evaluated."],
            recommended_next_action="manual_review_hydraulic_unavailable",
            human_review_required=True,
            details={},
        )

    evidence: List[str] = []
    limitations: List[str] = []

    # 1. Sensor freshness & delay assessment
    stale_sensors = [s for s in sensors if s.get("feed_status") == "stale"]
    offline_sensors = [s for s in sensors if s.get("feed_status") == "offline"]
    live_sensors = [s for s in sensors if s.get("feed_status") == "live"]

    max_delay_minutes = 0.0
    sensor_summaries: List[Dict[str, Any]] = []
    for s in sensors:
        last_live = _ensure_utc(s.get("last_live_at"))
        delay_min = 0.0
        if last_live is not None:
            delay_min = max(0.0, (reference_clock - last_live).total_seconds() / 60.0)
            if s.get("feed_status") in ("stale", "offline"):
                max_delay_minutes = max(max_delay_minutes, delay_min)
        sensor_summaries.append(
            {
                "sensor_id": s.get("sensor_id"),
                "feed_status": s.get("feed_status"),
                "last_live_at": last_live.isoformat().replace("+00:00", "Z") if last_live else None,
                "delay_minutes": round(delay_min, 1),
            }
        )

    metric_flags = list((latest_metric or {}).get("data_quality_flags") or ["ok"])
    has_stale_flag = "stale" in metric_flags or "estimated" in metric_flags
    # Per-DMA degraded status depends strictly on this DMA's sensors and metric flags
    # (or global ingest 'down' when the DMA has no live sensors).
    # When global_ingest_status == "degraded" (Scenario C), DMAs with LIVE sensors remain live!
    is_degraded = bool(
        stale_sensors
        or offline_sensors
        or has_stale_flag
        or (global_ingest_status == "down" and not live_sensors)
    )

    # 2. Pressure events assessment
    sev_weights = {"low": 0.25, "medium": 0.60, "high": 0.90}
    pressure_score = 0.0
    active_pressure_events = 0
    lowest_kpa: Optional[float] = None
    for ev in pressure_events:
        sev = str(ev.get("severity", "low")).lower()
        kpa = float(ev.get("pressure_kpa", 160.0))
        lowest_kpa = kpa if lowest_kpa is None else min(lowest_kpa, kpa)
        is_ongoing = ev.get("ts_end") is None
        if is_ongoing:
            active_pressure_events += 1
        w = sev_weights.get(sev, 0.3) * (1.15 if is_ongoing else 0.75)
        kpa_stress = max(0.0, (165.0 - kpa) / 50.0)
        pressure_score = max(pressure_score, min(1.0, 0.65 * w + 0.35 * kpa_stress))

    if pressure_events:
        evidence.append(
            f"{len(pressure_events)} pressure event(s) logged ({active_pressure_events} active); lowest recorded pressure {lowest_kpa:.0f} kPa."
        )

    # 3. Open work orders & SLA backlog
    open_wos = [w for w in work_orders if w.get("status") in ("open", "assigned", "in_progress", "escalated")]
    wo_stress = 0.0
    oldest_wo_days = 0.0
    min_sla_hours: Optional[float] = None
    for wo in open_wos:
        opened_at = _ensure_utc(wo.get("opened_at"))
        age_days = max(0.0, (reference_clock - opened_at).total_seconds() / 86400.0) if opened_at else 0.0
        oldest_wo_days = max(oldest_wo_days, age_days)
        sla = wo.get("sla_hours_remaining")
        if sla is not None:
            sla_f = float(sla)
            min_sla_hours = sla_f if min_sla_hours is None else min(min_sla_hours, sla_f)
        age_factor = min(1.0, age_days / 14.0)
        sla_factor = min(1.0, max(0.0, (96.0 - float(sla or 96.0)) / 96.0))
        wo_stress = max(wo_stress, 0.55 * age_factor + 0.45 * sla_factor)

    if open_wos:
        wo_ids = ", ".join(w["wo_id"] for w in open_wos[:3])
        evidence.append(
            f"{len(open_wos)} active work order(s) [{wo_ids}]; oldest open {oldest_wo_days:.1f} days"
            + (f", min SLA remaining {min_sla_hours:.0f}h." if min_sla_hours is not None else ".")
        )

    # 4. Compute hydraulic risk & confidence
    risk_score = float(np.clip(0.55 * pressure_score + 0.45 * wo_stress, 0.05, 0.95))

    if offline_sensors:
        conf = 0.34
        classification = "sensor_offline_degraded"
        limitations.append(
            f"Sensor(s) {[s['sensor_id'] for s in offline_sensors]} OFFLINE since {sensor_summaries[0]['last_live_at']}; real-time hydraulic state unknown."
        )
        evidence.append(
            f"Telemetry offline ({max_delay_minutes:.0f} min since last live reading); cannot claim high certainty."
        )
    elif stale_sensors or has_stale_flag:
        conf = 0.48
        classification = "hydraulic_stress_stale_feed" if risk_score >= 0.35 else "stale_pressure_feed"
        limitations.append(
            f"Pressure feed delayed {max_delay_minutes:.0f} min (flags={metric_flags}); confidence capped."
        )
        evidence.append(
            f"Pressure feed stale ({max_delay_minutes:.0f} min delay); retaining last known readings without extrapolating certainty."
        )
    elif not sensors and not pressure_events:
        conf = 0.52
        classification = "unmonitored_pressure_zone" if open_wos else "nominal_operational"
        limitations.append(f"No dedicated pressure telemetry sensors registered for {dma_id}.")
    else:
        conf = 0.85 if pressure_events or live_sensors else 0.72
        if global_ingest_status == "degraded" and live_sensors:
            limitations.append(
                f"Global pressure ingest is degraded, while local sensor(s) {[s['sensor_id'] for s in live_sensors]} remain LIVE."
            )
        if pressure_score >= 0.55:
            classification = "active_hydraulic_stress"
        elif wo_stress >= 0.45:
            classification = "aging_work_order_backlog"
        else:
            classification = "hydraulic_nominal"

    if not evidence:
        evidence.append(f"No active pressure drops or overdue work-order backlog on {dma_id}.")

    human_review = is_degraded or offline_sensors != [] or conf < 0.60
    next_action = (
        "manual_verification_stale_telemetry"
        if is_degraded
        else ("inspect_active_pressure_drop" if pressure_score >= 0.5 else "track_open_work_orders")
    )

    return RoleOutput(
        role_name="role2_hydraulic",
        available=True,
        result_classification=classification,
        risk_score=risk_score,
        confidence_score=conf,
        confidence_label=confidence_label_from_score(conf),
        supporting_evidence=evidence,
        contributing_signals={
            "pressure_stress_score": round(pressure_score, 3),
            "work_order_stress_score": round(wo_stress, 3),
            "active_pressure_events": active_pressure_events,
            "open_work_orders_count": len(open_wos),
            "oldest_open_wo_days": round(oldest_wo_days, 1),
            "max_sensor_delay_minutes": round(max_delay_minutes, 1),
            "is_degraded": is_degraded,
        },
        limitations=limitations,
        recommended_next_action=next_action,
        human_review_required=human_review,
        details={
            "sensors": sensor_summaries,
            "lowest_pressure_kpa": lowest_kpa,
            "min_sla_hours_remaining": min_sla_hours,
            "open_work_order_ids": [w["wo_id"] for w in open_wos],
            "metric_quality_flags": metric_flags,
        },
    )
