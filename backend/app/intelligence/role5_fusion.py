from __future__ import annotations

from typing import Any, Dict, List

import numpy as np

from app.intelligence.contracts import RoleOutput, confidence_label_from_score


def fuse_dma_intelligence(
    dma: Dict[str, Any],
    role1: RoleOutput,
    role2: RoleOutput,
    role3: RoleOutput,
    role4: RoleOutput,
    global_ingest_status: str = "ok",
    work_orders: List[Dict[str, Any]] | None = None,
) -> Dict[str, Any]:
    """
    Role 5: Evidence Fusion & Uncertainty Policy Engine.

    Dedicated policy layer that combines Roles 1-4:
    - Detects agreement vs signal conflict (e.g., citizen reports spike while DMA metrics stay flat)
    - Enforces Scenario A (billing_batch_artifact -> no excavation, lower leak priority)
    - Enforces Scenario B (report flood + flat metrics -> verification-first, lower hydraulic confidence)
    - Enforces Scenario C (stale/offline sensors -> degraded mode, capped confidence, preserve timestamps)
    - Enforces Scenario D (combined heat demand + real leak -> multi-cause narrative)
    - Enforces Resilience (model service unavailable / one role down -> fuse remaining roles, flag review)
    - Generates bilingual English + Bangla operational summary strictly bound to stored metrics
    """
    work_orders = work_orders or []
    dma_id = dma["dma_id"]
    dma_name = dma["name"]

    missing_roles: List[str] = []
    for r in (role1, role2, role3, role4):
        if not r.available:
            missing_roles.append(r.role_name)

    r1_cls = role1.result_classification
    r2_cls = role2.result_classification
    r3_cls = role3.result_classification

    is_stale_or_offline = (
        bool(role2.contributing_signals.get("is_degraded"))
        or "stale" in (role1.details.get("quality_flags") or [])
        or "estimated" in (role1.details.get("quality_flags") or [])
    )

    signal_disagreements: List[str] = []
    alternatives_considered: List[str] = []
    limitations: List[str] = []
    for r in (role1, role2, role3, role4):
        limitations.extend(r.limitations)

    base_score = float(role4.details.get("priority_score_0_100", 25.0))

    # --- Policy Rule 1: Billing-Batch Artifact (Scenario A) ---
    if role1.available and r1_cls == "billing_batch_artifact":
        pattern = "billing_batch_artifact"
        fused_score = min(base_score, 19.0)
        conf_score = min(0.86, role1.confidence_score)
        recommended_action = "billing_audit_verify_meter_batch"
        next_step_label = "Billing audit review (do NOT dispatch excavation crew)"
        review_required = False
        human_decision = "Confirm batch billing posting window with CIS/billing desk; exclude from physical leak dispatch."
        alternatives_considered = [
            "Physical main leak (rejected: inflow_kl stayed flat while metered_consumption_kl jumped, driving apparent loss negative).",
            "Meter calibration drift (possible secondary check during scheduled meter_audit).",
        ]

    # --- Policy Rule 2: Citizen Report Flood vs Flat DMA Metrics (Scenario B Conflict) ---
    elif (
        role3.available
        and r3_cls in ("duplicate_report_burst", "multi_report_cluster")
        and (not role1.available or r1_cls == "normal_baseline")
    ):
        pattern = "report_driven_suspicion"
        signal_disagreements.append(
            f"Citizen report surge ({role3.contributing_signals.get('total_reports', 0)} reports, {role3.contributing_signals.get('unique_clusters', 0)} unique clusters) conflicts with flat DMA night flow ({role1.contributing_signals.get('night_flow_pct_vs_baseline', 0):+.1f}%) and normal apparent loss."
        )
        # Verification-first priority sits below confirmed multi-signal leaks
        fused_score = float(np.clip(38.0 + 6.0 * role3.contributing_signals.get("unique_clusters", 1), 35.0, 58.0))
        # Explicitly lower hydraulic & overall confidence per problem statement
        conf_score = min(0.46, role3.confidence_score, 0.50 if not role2.available else max(0.38, role2.confidence_score * 0.58))
        recommended_action = "verification_first_field_check"
        next_step_label = "Verification-first valve/boundary & pressure check (no excavation dispatch)"
        review_required = True
        human_decision = "Operator must verify whether localized valve closure, airlock, or social-media rumor burst explains complaints before committing scarce night crew."
        alternatives_considered = [
            "Active trunk leak (unlikely: night flow and inflow remained flat at baseline).",
            "Localized distribution valve issue or social-media echo burst (primary working hypotheses; needs field verification).",
        ]

    # --- Policy Rule 3: Combined Heat Demand + Real Physical Leak (Scenario D) ---
    elif role1.available and r1_cls == "combined_leak_and_demand":
        pattern = "combined_leak_and_demand"
        fused_score = float(np.clip(base_score + 6.0, 55.0, 96.0))
        conf_score = min(role1.confidence_score, role2.confidence_score if role2.available else 0.60)
        recommended_action = "acoustic_survey_verify_before_excavation"
        next_step_label = "Acoustic survey to isolate physical leak from daytime heat demand surge"
        review_required = is_stale_or_offline or bool(missing_roles) or conf_score < 0.72
        human_decision = "Confirm acoustic crew priority vs daytime pressure-management adjustments."
        alternatives_considered = [
            "Pure seasonal heat demand surge (rejected: night flow and apparent loss jumped sharply alongside daytime consumption).",
            "Single physical leak without demand component (incomplete: daytime metered consumption also surged >9%).",
        ]

    # --- Policy Rule 4: Physical Leak Suspected (DMA-GUL-014 / DMA-MDP-007) ---
    elif role1.available and r1_cls == "physical_leak_suspected":
        pattern = "night_flow_uplift_and_apparent_loss"
        if role3.available and role3.contributing_signals.get("total_reports", 0) > 0:
            pattern = "night_flow_uplift_plus_report_cluster"
        # Boost slightly when multiple roles agree
        agreement_boost = 5.0 if (role2.available and role2.risk_score >= 0.45 and role3.available and role3.contributing_signals.get("total_reports", 0) > 0) else 0.0
        fused_score = float(np.clip(base_score + agreement_boost, 50.0, 95.0))
        available_confs = [r.confidence_score for r in (role1, role2, role3) if r.available]
        conf_score = float(np.mean(available_confs)) if available_confs else 0.40
        recommended_action = "acoustic_survey_verify_before_excavation"
        next_step_label = "Acoustic crew — verify before excavation"
        review_required = is_stale_or_offline or bool(missing_roles) or conf_score < 0.72
        human_decision = (
            "Stale/offline telemetry requires operator verification before crew dispatch."
            if is_stale_or_offline
            else "Approve acoustic crew dispatch and confirm critical-site impact priority."
        )
        alternatives_considered = [
            "Billing artifact (rejected: apparent loss is positive and rising with night flow).",
            "Heat demand surge (rejected: night flow is climbing substantially above baseline).",
        ]

    # --- Policy Rule 5: Pure Heat Demand Surge ---
    elif role1.available and r1_cls == "heat_demand_surge":
        pattern = "heat_demand_surge"
        fused_score = min(base_score, 32.0)
        conf_score = min(0.80, role1.confidence_score)
        recommended_action = "monitor_demand_no_leak_dispatch"
        next_step_label = "Monitor peak demand; no leak excavation required"
        review_required = is_stale_or_offline
        human_decision = "Monitor zone storage/pressure during peak daytime hours."
        alternatives_considered = [
            "Physical main leak (unlikely: apparent loss and night flow remained flat)."
        ]

    # --- Policy Rule 6: Fallback / Degraded / Nominal ---
    else:
        if missing_roles:
            pattern = "degraded_partial_intelligence"
            fused_score = float(np.clip(base_score, 20.0, 75.0))
            conf_score = 0.38
            recommended_action = "manual_review_degraded_pipeline"
            next_step_label = "Manual operator review (partial intelligence roles available)"
            review_required = True
            human_decision = f"Missing role(s) {missing_roles}: manually inspect raw DMA trends and open work orders."
        else:
            pattern = "nominal_or_low_suspicion"
            fused_score = min(base_score, 35.0)
            conf_score = min(0.82, role1.confidence_score if role1.available else 0.55)
            recommended_action = "routine_monitoring"
            next_step_label = "Routine monitoring"
            review_required = is_stale_or_offline
            human_decision = "No immediate crew dispatch needed unless new field reports arrive."
        alternatives_considered = ["No competing leak anomaly signatures detected."]

    # --- Mandatory Policy Guardrails for Stale / Offline / Missing Roles (Scenario C & Resilience) ---
    caveats: List[str] = []
    degraded_mode = False
    if is_stale_or_offline:
        degraded_mode = True
        # NEVER show high confidence on stale or missing data!
        conf_score = min(conf_score, 0.52)
        review_required = True
        sensors = role2.details.get("sensors") or []
        for s in sensors:
            if s.get("feed_status") in ("stale", "offline"):
                caveats.append(
                    f"Sensor {s['sensor_id']} is {s['feed_status'].upper()} (last_live_at={s['last_live_at']}, delay={s['delay_minutes']}m)"
                )
        if not caveats:
            caveats.append(
                f"Metric quality flags {role1.details.get('quality_flags')} — degraded certainty"
            )
        if role1.details.get("overlay_ts"):
            caveats.append(
                f"Retained last known metrics from observation_ts={role1.details.get('observation_ts')} (overlay applied {role1.details.get('overlay_ts')})"
            )

    if missing_roles:
        degraded_mode = True
        conf_score = min(conf_score, 0.45)
        review_required = True
        caveats.append(f"Unavailable intelligence role(s): {', '.join(missing_roles)} — fused remaining signals")

    # Apply conservative score dampening when degraded/low confidence unless confirmed urgent backlog
    if not role4.available:
        caveats.append("Fallback rule-based ranker active (ML model service unavailable)")

    conf_score = round(float(np.clip(conf_score, 0.15, 0.95)), 3)
    conf_label = confidence_label_from_score(conf_score)

    # Guardrail: Never allow high label when degraded_mode is True
    if degraded_mode and conf_label == "high":
        conf_score = 0.52
        conf_label = "medium"

    # Auto-dispatch guardrail: NEVER auto-dispatch on uncertain output
    auto_dispatch_allowed = False  # Always human-in-the-loop per Problem Statement & Section 15

    # Bound Bangla Alert strictly to stored observed metrics
    night_pct = role1.contributing_signals.get("night_flow_pct_vs_baseline", 0.0) if role1.available else 0.0
    rep_count = role3.contributing_signals.get("total_reports", 0) if role3.available else 0
    unique_rep = role3.contributing_signals.get("unique_clusters", 0) if role3.available else 0
    delay_min = role2.contributing_signals.get("max_sensor_delay_minutes", 0.0) if role2.available else 0.0

    bangla_parts = [
        f"{dma_name} ({dma_id}) এলাকায়",
    ]
    if rep_count > 0:
        bangla_parts.append(f"গত কয়েক ঘণ্টায় পানির চাপ কম/না থাকার {rep_count}টি অভিযোগ ({unique_rep}টি স্বতন্ত্র ক্লাস্টার) পাওয়া গেছে।")
    if role1.available:
        bangla_parts.append(f"রাতে পানির প্রবাহ বেসলাইনের তুলনায় {night_pct:+.1f}% এবং আপাত ক্ষতি {role1.details.get('current_apparent_loss_kl', 0):.1f} kL/দিন।")
    if is_stale_or_offline:
        bangla_parts.append(f"সতর্কতা: পানির চাপ মাপার সেন্সর তথ্য বিলম্বিত/অফলাইন ({delay_min:.0f} মিনিট)। তাই এই মূল্যায়নের ওপর আস্থা {'মাঝারি' if conf_label == 'medium' else 'কম'}।")
    if pattern == "report_driven_suspicion":
        bangla_parts.append("মিডিয়ার/অভিযোগের আধিক্য থাকলেও মিটার প্রবাহ স্থির; খননের আগে মাঠে যাচাই করা নিরাপদ পদক্ষেপ।")
    elif pattern == "billing_batch_artifact":
        bangla_parts.append("বিলিং ব্যাচ ডেটার কারণে ভোগের হিসাব বেড়েছে; এটি পাইপ লিক নয়, বিলিং অডিট প্রয়োজন।")
    else:
        bangla_parts.append(f"পরবর্তী নিরাপদ পদক্ষেপ: {next_step_label}।")
    bangla_alert = " ".join(bangla_parts)

    open_wos = [w["wo_id"] for w in work_orders if w.get("status") != "closed"]

    return {
        "dma_id": dma_id,
        "dma_name": dma_name,
        "zone_code": dma.get("zone_code"),
        "priority_score": round(fused_score, 2),
        "pattern_type": pattern,
        "confidence_score": conf_score,
        "confidence_label": conf_label,
        "review_required": review_required,
        "auto_dispatch_allowed": auto_dispatch_allowed,
        "degraded_mode": degraded_mode,
        "missing_roles": missing_roles,
        "recommended_next_action": recommended_action,
        "next_step_label": next_step_label,
        "human_decision_needed": human_decision,
        "caveats": caveats,
        "signal_disagreements": signal_disagreements,
        "alternatives_considered": alternatives_considered,
        "limitations": list(dict.fromkeys(limitations)),
        "open_work_orders": open_wos,
        "bangla_alert": bangla_alert,
        "roles": {
            "role1_temporal": role1.to_dict(),
            "role2_hydraulic": role2.to_dict(),
            "role3_nlp": role3.to_dict(),
            "role4_impact": role4.to_dict(),
        },
    }
