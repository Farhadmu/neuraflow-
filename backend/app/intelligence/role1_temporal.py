from __future__ import annotations

from typing import Any, Dict, List, Optional

import numpy as np
from sklearn.ensemble import IsolationForest

from app.ingestion.schemas import format_utc_iso, parse_utc_timestamp
from app.intelligence.contracts import RoleOutput, confidence_label_from_score


# Cache IsolationForest outlier scores keyed by (dma_id, count, latest_ts, latest_night, latest_metered, latest_inflow)
_ISO_CACHE: Dict[tuple, tuple[bool, float]] = {}


def analyze_temporal_nrw(
    dma_id: str,
    metrics: List[Dict[str, Any]],
    role_available: bool = True,
) -> RoleOutput:
    """
    Role 1: Temporal & NRW Anomaly Intelligence.

    Techniques:
    - 28-day healthy baseline estimation (excluding billing_batch rows from healthy stats)
    - Night-flow uplift % and z-score
    - Apparent loss (inflow_kl - metered_consumption_kl) uplift % and negative-loss billing signature
    - One-sided tabular CUSUM for sustained night-flow & apparent-loss drift
    - Scikit-learn IsolationForest over multi-dimensional temporal deltas
    - Distinguishes: physical_leak_suspected, billing_batch_artifact, heat_demand_surge,
      combined_leak_and_demand, normal_baseline

    Note: NEVER reads ground_truth_tag.
    """
    if not role_available:
        return RoleOutput(
            role_name="role1_temporal",
            available=False,
            result_classification="role_unavailable",
            risk_score=0.0,
            confidence_score=0.0,
            confidence_label="low",
            supporting_evidence=["Temporal intelligence module is currently disabled/unavailable."],
            contributing_signals={},
            limitations=["Role 1 temporal baseline and CUSUM signals could not be evaluated."],
            recommended_next_action="manual_review_temporal_unavailable",
            human_review_required=True,
            details={},
        )

    if not metrics:
        return RoleOutput(
            role_name="role1_temporal",
            available=True,
            result_classification="insufficient_history",
            risk_score=0.1,
            confidence_score=0.2,
            confidence_label="low",
            supporting_evidence=[f"No metric observations found for {dma_id}."],
            contributing_signals={},
            limitations=["Zero metric rows ingested for this DMA."],
            recommended_next_action="verify_meter_ingest",
            human_review_required=True,
            details={},
        )

    ordered = sorted(metrics, key=lambda r: parse_utc_timestamp(r["ts"]))
    latest = ordered[-1]
    flags = list(latest.get("data_quality_flags") or ["ok"])
    is_stale_metric = "stale" in flags or "estimated" in flags

    # Build healthy baseline from earlier rows excluding billing_batch and latest point
    history = ordered[:-1] if len(ordered) > 1 else ordered
    healthy_hist = [
        r for r in history
        if "billing_batch" not in (r.get("data_quality_flags") or [])
        and r.get("inflow_kl") is not None
        and (float(r["inflow_kl"]) - float(r["metered_consumption_kl"])) >= 0.0
    ]
    if not healthy_hist:
        healthy_hist = [r for r in history if r.get("inflow_kl") is not None] or history

    # Use early baseline window (first 75% of healthy history or up to 28 days) to prevent recent leak from poisoning baseline
    baseline_slice = healthy_hist[: max(1, min(28, int(len(healthy_hist) * 0.85) or 1))]

    base_night_arr = np.array([float(r["night_flow_kl_h"]) for r in baseline_slice], dtype=float)
    base_metered_arr = np.array([float(r["metered_consumption_kl"]) for r in baseline_slice], dtype=float)
    base_inflow_arr = np.array(
        [float(r["inflow_kl"]) if r.get("inflow_kl") is not None else float(r["metered_consumption_kl"]) for r in baseline_slice],
        dtype=float,
    )
    base_loss_arr = base_inflow_arr - base_metered_arr

    base_night_mean = float(np.mean(base_night_arr))
    base_night_std = max(0.35, float(np.std(base_night_arr)))
    base_metered_mean = float(np.mean(base_metered_arr))
    base_metered_std = max(5.0, float(np.std(base_metered_arr)))
    base_inflow_mean = float(np.mean(base_inflow_arr))
    base_loss_mean = float(np.mean(base_loss_arr))
    base_loss_std = max(2.5, float(np.std(base_loss_arr)))

    curr_night = float(latest["night_flow_kl_h"])
    curr_metered = float(latest["metered_consumption_kl"])
    curr_inflow = float(latest["inflow_kl"]) if latest.get("inflow_kl") is not None else curr_metered + base_loss_mean
    curr_loss = curr_inflow - curr_metered

    night_pct = ((curr_night - base_night_mean) / max(1e-6, base_night_mean)) * 100.0
    metered_pct = ((curr_metered - base_metered_mean) / max(1e-6, base_metered_mean)) * 100.0
    inflow_pct = ((curr_inflow - base_inflow_mean) / max(1e-6, base_inflow_mean)) * 100.0
    loss_delta_kl = curr_loss - base_loss_mean
    loss_pct = (loss_delta_kl / max(1.0, abs(base_loss_mean))) * 100.0

    night_z = (curr_night - base_night_mean) / base_night_std
    loss_z = (curr_loss - base_loss_mean) / base_loss_std
    metered_z = (curr_metered - base_metered_mean) / base_metered_std

    # Tabular upper CUSUM on standardized night-flow & apparent-loss residuals (over recent 7 observations)
    recent_window = ordered[-min(len(ordered), 10):]
    cusum_night = 0.0
    cusum_loss = 0.0
    k_slack = 0.5
    for r in recent_window:
        if "billing_batch" in (r.get("data_quality_flags") or []):
            continue
        r_night_z = (float(r["night_flow_kl_h"]) - base_night_mean) / base_night_std
        r_inflow = float(r["inflow_kl"]) if r.get("inflow_kl") is not None else float(r["metered_consumption_kl"]) + base_loss_mean
        r_loss = r_inflow - float(r["metered_consumption_kl"])
        r_loss_z = (r_loss - base_loss_mean) / base_loss_std
        cusum_night = max(0.0, cusum_night + r_night_z - k_slack)
        cusum_loss = max(0.0, cusum_loss + r_loss_z - k_slack)

    # IsolationForest on baseline features vs latest observation (when >= 8 baseline rows exist)
    iso_anomaly_score = 0.0
    iso_is_outlier = False
    if len(baseline_slice) >= 8:
        cache_key = (dma_id, len(ordered), str(latest.get("ts")), round(curr_night, 3), round(curr_metered, 3), round(curr_inflow, 3))
        if cache_key in _ISO_CACHE:
            iso_is_outlier, iso_anomaly_score = _ISO_CACHE[cache_key]
        else:
            X_train = []
            for r in baseline_slice:
                r_inflow = float(r["inflow_kl"]) if r.get("inflow_kl") is not None else float(r["metered_consumption_kl"])
                r_loss = r_inflow - float(r["metered_consumption_kl"])
                X_train.append([
                    (float(r["night_flow_kl_h"]) - base_night_mean) / base_night_std,
                    (r_loss - base_loss_mean) / base_loss_std,
                    (float(r["metered_consumption_kl"]) - base_metered_mean) / base_metered_std,
                ])
            X_curr = np.array([[night_z, loss_z, metered_z]], dtype=float)
            clf = IsolationForest(contamination=0.05, random_state=42, n_estimators=20)
            clf.fit(np.array(X_train, dtype=float))
            pred = int(clf.predict(X_curr)[0])
            decision = float(clf.decision_function(X_curr)[0])
            iso_is_outlier = pred == -1
            # Map negative decision function into [0, 1]
            iso_anomaly_score = float(np.clip(0.5 - decision * 1.5, 0.0, 1.0))
            if len(_ISO_CACHE) > 256:
                _ISO_CACHE.clear()
            _ISO_CACHE[cache_key] = (iso_is_outlier, iso_anomaly_score)

    # Classification logic grounded in hydraulic & billing physics
    has_billing_flag = "billing_batch" in flags
    is_negative_loss = curr_loss < -5.0

    evidence: List[str] = []
    limitations: List[str] = []

    if len(ordered) < 7:
        limitations.append(f"Short history ({len(ordered)} observations); baseline stability is limited.")
    if is_stale_metric:
        limitations.append(
            f"Latest metric row carries quality flags {flags}; observation_ts={latest.get('observation_ts') or latest.get('ts')}."
        )

    # Pattern 1: Billing batch artifact (Scenario A / DHN-003 Nov 30)
    if has_billing_flag or (is_negative_loss and night_pct < 12.0):
        classification = "billing_batch_artifact"
        risk_score = 0.14
        conf = 0.88 if has_billing_flag else 0.76
        evidence.append(
            f"Metered consumption jumped {metered_pct:+.1f}% ({curr_metered:.1f} kL) while inflow stayed near baseline ({curr_inflow:.1f} kL, {inflow_pct:+.1f}%)."
        )
        evidence.append(
            f"Apparent loss turned negative ({curr_loss:.1f} kL) and night flow remained flat ({night_pct:+.1f}% vs {base_night_mean:.1f} kL/h baseline)."
        )
        if has_billing_flag:
            evidence.append("Data quality flag 'billing_batch' confirms batch posting artifact rather than physical leak.")
        next_action = "billing_audit_no_excavation"
        human_review = False

    # Pattern 2 & 3: Physical leak (alone or combined with heat demand surge)
    elif (night_pct >= 12.0 and loss_delta_kl >= 12.0) or (cusum_night >= 2.5 and loss_delta_kl >= 10.0):
        has_demand_surge = metered_pct >= 9.0
        classification = "combined_leak_and_demand" if has_demand_surge else "physical_leak_suspected"

        # Risk score combines night flow uplift, apparent loss volume uplift, and CUSUM persistence
        night_component = min(1.0, max(0.0, night_pct / 50.0))
        loss_component = min(1.0, max(0.0, loss_delta_kl / 100.0))
        cusum_component = min(1.0, max(0.0, (cusum_night + cusum_loss) / 14.0))
        risk_score = float(np.clip(0.38 * night_component + 0.37 * loss_component + 0.25 * cusum_component, 0.35, 0.96))

        conf = 0.84 if (len(baseline_slice) >= 14 and not is_stale_metric) else 0.68
        if is_stale_metric:
            conf = min(conf, 0.52)

        evidence.append(
            f"Night flow elevated {night_pct:+.1f}% ({curr_night:.1f} vs {base_night_mean:.1f} kL/h 28d baseline; CUSUM={cusum_night:.1f})."
        )
        evidence.append(
            f"Apparent loss widened by {loss_delta_kl:+.1f} kL/d ({curr_loss:.1f} vs {base_loss_mean:.1f} kL/d baseline)."
        )
        if has_demand_surge:
            evidence.append(
                f"Concurrent daytime demand surge detected: metered consumption {metered_pct:+.1f}% ({curr_metered:.1f} vs {base_metered_mean:.1f} kL/d) alongside elevated night flow (multi-cause stress)."
            )
        if iso_is_outlier:
            evidence.append(f"IsolationForest flagged multivariate temporal outlier (score={iso_anomaly_score:.2f}).")

        next_action = "acoustic_survey_verify_before_excavation"
        human_review = is_stale_metric or conf < 0.72

    # Pattern 4: Pure heat demand surge (both inflow & consumption up, night flow & apparent loss flat)
    elif metered_pct >= 6.5 and inflow_pct >= 6.0 and night_pct < 10.0 and abs(loss_delta_kl) < 12.0:
        classification = "heat_demand_surge"
        risk_score = 0.22
        conf = 0.78 if not is_stale_metric else 0.50
        evidence.append(
            f"Metered consumption ({metered_pct:+.1f}%) and inflow ({inflow_pct:+.1f}%) rose together while apparent loss stayed steady ({curr_loss:.1f} kL/d, {loss_delta_kl:+.1f} kL)."
        )
        evidence.append(
            f"Night flow remained stable ({curr_night:.1f} vs {base_night_mean:.1f} kL/h, {night_pct:+.1f}%), consistent with daytime heat demand rather than pipe burst."
        )
        next_action = "monitor_demand_no_leak_dispatch"
        human_review = is_stale_metric

    # Pattern 5: Mild elevation or normal baseline
    else:
        classification = "normal_baseline"
        risk_score = float(np.clip(0.08 + 0.12 * max(0.0, night_pct / 15.0) + 0.05 * iso_anomaly_score, 0.05, 0.30))
        conf = 0.82 if (len(baseline_slice) >= 14 and not is_stale_metric) else 0.62
        if is_stale_metric:
            conf = min(conf, 0.50)
        evidence.append(
            f"Night flow ({curr_night:.1f} kL/h, {night_pct:+.1f}%) and apparent loss ({curr_loss:.1f} kL/d, {loss_delta_kl:+.1f} kL) remain within normal baseline variance."
        )
        next_action = "routine_monitoring"
        human_review = is_stale_metric

    obs_ts = latest.get("observation_ts") or latest.get("ts")
    generated_count = sum(1 for r in ordered if r.get("is_generated"))
    if generated_count > 0:
        limitations.append(
            f"Baseline includes {generated_count} clearly marked synthetic historical rows alongside {len(ordered) - generated_count} observed rows."
        )

    return RoleOutput(
        role_name="role1_temporal",
        available=True,
        result_classification=classification,
        risk_score=risk_score,
        confidence_score=conf,
        confidence_label=confidence_label_from_score(conf),
        supporting_evidence=evidence,
        contributing_signals={
            "night_flow_pct_vs_baseline": round(night_pct, 2),
            "apparent_loss_kl": round(curr_loss, 2),
            "apparent_loss_delta_kl": round(loss_delta_kl, 2),
            "metered_pct_vs_baseline": round(metered_pct, 2),
            "inflow_pct_vs_baseline": round(inflow_pct, 2),
            "cusum_night": round(cusum_night, 2),
            "cusum_loss": round(cusum_loss, 2),
            "isolation_forest_score": round(iso_anomaly_score, 3),
        },
        limitations=limitations,
        recommended_next_action=next_action,
        human_review_required=human_review,
        details={
            "baseline_night_kl_h": round(base_night_mean, 2),
            "current_night_kl_h": round(curr_night, 2),
            "baseline_apparent_loss_kl": round(base_loss_mean, 2),
            "current_apparent_loss_kl": round(curr_loss, 2),
            "observation_ts": format_utc_iso(obs_ts) if obs_ts is not None else None,
            "overlay_ts": format_utc_iso(latest.get("overlay_ts")),
            "quality_flags": flags,
            "history_days_used": len(baseline_slice),
        },
    )
