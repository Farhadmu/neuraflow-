from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List

import numpy as np

from app.intelligence.contracts import RoleOutput, confidence_label_from_score
from app.services.crew_scheduler import compatible_crew_types_for_pattern, evaluate_crews


def analyze_impact_and_priority(
    dma: Dict[str, Any],
    critical_sites: List[Dict[str, Any]],
    crews: List[Dict[str, Any]],
    active_cases: List[Dict[str, Any]],
    work_orders: List[Dict[str, Any]],
    role1: RoleOutput,
    role2: RoleOutput,
    role3: RoleOutput,
    reference_clock: datetime,
    model_service_available: bool = True,
) -> RoleOutput:
    """
    Role 4: Transparent Multi-Criteria Impact & Crew-Constrained Priority Ranker.

    Uses an explicit, deterministic Multi-Criteria Decision Analysis (MCDA) model
    with full per-factor weight attribution (no opaque or fabricated ML training).
    Includes real shift-window, workload capacity, crew-type compatibility, and
    zone matching constraints, plus a simplified fallback rule ranker when the
    primary ranking service is toggled unavailable.

    Never uses ground_truth_tag.
    """
    pop = int(dma.get("population_est") or 0)
    loss_delta_kl = max(0.0, float(role1.contributing_signals.get("apparent_loss_delta_kl", 0.0)))
    curr_loss_kl = max(0.0, float(role1.details.get("current_apparent_loss_kl", 0.0)))
    nrw_band_low = round(max(0.0, loss_delta_kl * 0.85 if loss_delta_kl > 5 else curr_loss_kl * 0.7), 1)
    nrw_band_high = round(max(nrw_band_low + 4.0, loss_delta_kl * 1.15 if loss_delta_kl > 5 else curr_loss_kl * 1.1), 1)

    # Critical sites impact weight (hospital > clinic > school)
    site_weights = {"hospital": 1.0, "clinic": 0.75, "school": 0.55, "other": 0.35}
    crit_score = 0.0
    crit_names: List[str] = []
    for s in critical_sites:
        crit_score += site_weights.get(str(s.get("site_type", "other")).lower(), 0.35)
        crit_names.append(f"{s['name']} ({s['site_type']})")

    open_wos = [w for w in work_orders if w.get("status") in ("open", "assigned", "in_progress", "escalated")]
    min_sla = min(
        [float(w["sla_hours_remaining"]) for w in open_wos if w.get("sla_hours_remaining") is not None],
        default=120.0,
    )
    sla_urgency = float(np.clip((96.0 - min_sla) / 96.0, 0.0, 1.0)) if open_wos else 0.08

    # Real shift, workload capacity, compatibility & zone-matching evaluation
    required_types = compatible_crew_types_for_pattern(role1.result_classification)
    crew_eval = evaluate_crews(
        crews=crews,
        active_cases=active_cases,
        reference_clock=reference_clock,
        zone_code=dma.get("zone_code"),
        required_types=required_types,
    )
    eligible_crews = crew_eval["eligible_crews"]
    best_crew = crew_eval["recommended_crew"]
    remaining_cap = crew_eval["total_compatible_remaining_capacity"]
    scarcity_index = crew_eval["crew_scarcity_index"]

    # Normalized criteria in [0, 1]
    nrw_norm = float(np.clip(loss_delta_kl / 140.0, 0.0, 1.0))
    pop_norm = float(np.clip(pop / 65000.0, 0.0, 1.0))
    crit_norm = float(np.clip(crit_score / 1.8, 0.0, 1.0))

    r1_risk = role1.risk_score if role1.available else 0.30
    r2_risk = role2.risk_score if role2.available else 0.30
    r3_risk = role3.risk_score if role3.available else 0.20

    # Crew factor: actionable zones with scarce compatible capacity get slight triage urgency boost
    crew_actionability = 1.0 if best_crew and best_crew.get("zone_match") else (0.65 if best_crew else 0.25)
    crew_priority_factor = float(np.clip(0.55 * crew_actionability + 0.45 * scarcity_index, 0.0, 1.0))

    if model_service_available:
        weights = {
            "nrw_uplift": 26.0,
            "temporal_anomaly_role1": 22.0,
            "hydraulic_stress_role2": 16.0,
            "critical_sites": 14.0,
            "citizen_reports_role3": 10.0,
            "sla_and_population": 7.0,
            "crew_capacity_scarcity": 5.0,
        }
        contributions = {
            "nrw_uplift": round(weights["nrw_uplift"] * nrw_norm, 2),
            "temporal_anomaly_role1": round(weights["temporal_anomaly_role1"] * r1_risk, 2),
            "hydraulic_stress_role2": round(weights["hydraulic_stress_role2"] * r2_risk, 2),
            "critical_sites": round(weights["critical_sites"] * crit_norm, 2),
            "citizen_reports_role3": round(weights["citizen_reports_role3"] * r3_risk, 2),
            "sla_and_population": round(weights["sla_and_population"] * (0.6 * sla_urgency + 0.4 * pop_norm), 2),
            "crew_capacity_scarcity": round(weights["crew_capacity_scarcity"] * crew_priority_factor, 2),
        }
        raw_score = sum(contributions.values())
        ranker_mode = "mcda_impact_ranker"
    else:
        # Simplified deterministic fallback ranker (resilience mode)
        contributions = {
            "nrw_uplift_fallback": round(35.0 * nrw_norm, 2),
            "critical_sites_fallback": round(25.0 * crit_norm, 2),
            "sla_urgency_fallback": round(20.0 * sla_urgency, 2),
            "population_fallback": round(20.0 * pop_norm, 2),
        }
        raw_score = sum(contributions.values())
        ranker_mode = "fallback_rule_ranker"

    priority_score = float(np.clip(raw_score, 5.0, 99.0))
    risk_score = float(np.clip(priority_score / 100.0, 0.05, 0.99))

    # Evidence-coverage & uncertainty-based confidence (replaces any hardcoded constant)
    upstream_roles = [role1, role2, role3]
    available_roles = [r for r in upstream_roles if r.available]
    coverage_ratio = len(available_roles) / 3.0
    mean_upstream_conf = float(np.mean([r.confidence_score for r in available_roles])) if available_roles else 0.25

    history_days = int(role1.details.get("history_days_used") or 0) if role1.available else 0
    history_factor = min(1.0, history_days / 14.0) if history_days > 0 else 0.4
    crew_data_factor = 1.0 if crews else 0.6

    conf = 0.45 * mean_upstream_conf + 0.30 * coverage_ratio + 0.15 * history_factor + 0.10 * crew_data_factor
    if role2.contributing_signals.get("is_degraded"):
        conf = min(conf, 0.50)
    if not model_service_available:
        conf = min(conf * 0.65, 0.44)
    conf = round(float(np.clip(conf, 0.20, 0.92)), 3)

    evidence = [
        f"Estimated NRW uplift band: {nrw_band_low:.0f}–{nrw_band_high:.0f} kL/day across {pop:,} residents ({dma.get('pipe_km_est', 0)} km pipe)."
    ]
    if crit_names:
        evidence.append(f"Critical sites in DMA: {', '.join(crit_names)}.")

    if eligible_crews:
        eligible_desc = ", ".join(
            f"{c['crew_id']} ({c['remaining_capacity']}/{c['max_jobs_per_shift']} cap)"
            for c in eligible_crews
        )
        evidence.append(
            f"Shift-eligible compatible crews ({required_types}): {eligible_desc}; total remaining capacity={remaining_cap}."
        )
        if best_crew and not best_crew.get("zone_match"):
            evidence.append(
                f"No compatible crew based in zone {dma.get('zone_code')}; fallback cross-zone recommendation {best_crew['crew_id']}."
            )
    else:
        evidence.append(
            f"No shift-eligible compatible crew ({required_types}) with remaining capacity; defer dispatch / human triage."
        )

    limitations: List[str] = [
        "MCDA impact score uses transparent linear domain weights rather than historical field-outcome supervised training."
    ]
    if not model_service_available:
        limitations.append("Primary impact ranker unavailable; running simplified fallback rule ranker with mandatory human review.")
    if not eligible_crews:
        limitations.append("Zero compatible crew capacity currently available on shift.")

    if not model_service_available:
        next_action = "human_triage_queue"
    elif best_crew:
        next_action = f"assign_{best_crew['crew_id']}"
    else:
        next_action = "defer_no_compatible_crew_available"

    return RoleOutput(
        role_name="role4_impact",
        available=model_service_available,
        result_classification=ranker_mode,
        risk_score=risk_score,
        confidence_score=conf,
        confidence_label=confidence_label_from_score(conf),
        supporting_evidence=evidence,
        contributing_signals={
            "nrw_band_kl_day": f"{nrw_band_low:.0f}-{nrw_band_high:.0f}",
            "population_est": pop,
            "critical_sites_count": len(critical_sites),
            "critical_site_score": round(crit_score, 2),
            "sla_urgency_score": round(sla_urgency, 3),
            "eligible_crews_count": len(eligible_crews),
            "compatible_remaining_capacity": remaining_cap,
            "crew_scarcity_index": scarcity_index,
            "ranker_mode": ranker_mode,
            "factor_contributions": contributions,
            "confidence_coverage": round(coverage_ratio, 2),
        },
        limitations=limitations,
        recommended_next_action=next_action,
        human_review_required=(not model_service_available) or (conf < 0.60),
        details={
            "priority_score_0_100": round(priority_score, 2),
            "nrw_band_low_kl_day": nrw_band_low,
            "nrw_band_high_kl_day": nrw_band_high,
            "critical_sites": crit_names,
            "required_crew_types": required_types,
            "recommended_crew": best_crew,
            "eligible_crews": [c["crew_id"] for c in eligible_crews],
            "crew_evaluation": [
                {
                    "crew_id": c["crew_id"],
                    "eligible": c["eligible"],
                    "active_jobs": c["active_jobs"],
                    "remaining_capacity": c["remaining_capacity"],
                    "blocked_reasons": c["blocked_reasons"],
                }
                for c in crew_eval["evaluated_crews"]
            ],
            "factor_contributions": contributions,
        },
    )
