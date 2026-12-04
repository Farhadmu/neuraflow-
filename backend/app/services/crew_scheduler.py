from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional


def _ensure_utc(dt: Any) -> Optional[datetime]:
    if dt is None:
        return None
    if isinstance(dt, str):
        s = dt[:-1] + "+00:00" if dt.endswith("Z") else dt
        dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def compatible_crew_types_for_pattern(pattern_or_action: str) -> List[str]:
    low = (pattern_or_action or "").lower()
    if any(k in low for k in ("billing", "meter_audit")):
        return ["meter_audit"]
    if "pressure_survey" in low:
        return ["pressure_survey", "acoustic_survey"]
    if "excavation_repair" in low or "repair_crew" in low:
        return ["excavation_repair"]
    if any(k in low for k in ("leak", "night_flow", "acoustic", "report_driven", "verification_first")):
        return ["acoustic_survey", "pressure_survey"]
    return ["acoustic_survey", "pressure_survey", "meter_audit"]


def evaluate_crews(
    crews: List[Dict[str, Any]],
    active_cases: List[Dict[str, Any]],
    reference_clock: datetime,
    zone_code: Optional[str],
    required_types: List[str],
) -> Dict[str, Any]:
    """
    Evaluate real crew eligibility using:
    1. Shift window (shift_start <= reference_clock <= shift_end)
    2. Crew status ('available' vs 'busy' vs 'off_shift')
    3. Active workload from assigned/in_progress cases vs max_jobs_per_shift
    4. Crew type compatibility with field action
    5. Zone matching with fallback to cross-zone eligible crews
    """
    ref_utc = _ensure_utc(reference_clock) or datetime.now(timezone.utc)
    workload_by_crew: Dict[str, int] = {}
    for c in active_cases:
        if c.get("status") in ("assigned", "in_progress") and c.get("assigned_crew_id"):
            cid = str(c["assigned_crew_id"])
            workload_by_crew[cid] = workload_by_crew.get(cid, 0) + 1

    evaluated: List[Dict[str, Any]] = []
    eligible: List[Dict[str, Any]] = []
    total_compatible_capacity = 0

    for cr in crews:
        cid = cr["crew_id"]
        shift_start = _ensure_utc(cr.get("shift_start"))
        shift_end = _ensure_utc(cr.get("shift_end"))
        in_shift = True
        if shift_start is not None and shift_end is not None:
            in_shift = shift_start <= ref_utc <= shift_end
        if cr.get("status") == "off_shift":
            in_shift = False

        max_jobs = max(1, int(cr.get("max_jobs_per_shift") or 1))
        active_jobs = workload_by_crew.get(cid, 0)
        remaining = max(0, max_jobs - active_jobs)
        type_ok = cr.get("crew_type") in required_types
        status_ok = cr.get("status") == "available"

        reasons_blocked: List[str] = []
        if not in_shift:
            reasons_blocked.append("off_shift")
        if not status_ok:
            reasons_blocked.append(f"status={cr.get('status')}")
        if remaining <= 0:
            reasons_blocked.append(f"at_capacity ({active_jobs}/{max_jobs})")
        if not type_ok:
            reasons_blocked.append(f"incompatible_type ({cr.get('crew_type')} not in {required_types})")

        is_eligible = len(reasons_blocked) == 0
        if in_shift and status_ok and type_ok:
            total_compatible_capacity += remaining

        entry = {
            **cr,
            "active_jobs": active_jobs,
            "remaining_capacity": remaining,
            "in_shift": in_shift,
            "type_compatible": type_ok,
            "eligible": is_eligible,
            "blocked_reasons": reasons_blocked,
            "zone_match": bool(zone_code and cr.get("base_zone_code") == zone_code),
        }
        evaluated.append(entry)
        if is_eligible:
            eligible.append(entry)

    # Sort eligible crews: same zone first, primary compatible type first, higher remaining capacity first
    primary_type = required_types[0] if required_types else ""
    eligible.sort(
        key=lambda e: (
            0 if e["zone_match"] else 1,
            0 if e.get("crew_type") == primary_type else 1,
            -int(e["remaining_capacity"]),
            e["crew_id"],
        )
    )
    recommended = eligible[0] if eligible else None

    competing_cases = sum(
        1 for c in active_cases if c.get("status") in ("open", "acknowledged", "escalated")
    )
    if total_compatible_capacity <= 0:
        scarcity_index = 1.0
    else:
        scarcity_index = min(1.0, competing_cases / max(1.0, float(total_compatible_capacity) * 2.0))

    return {
        "evaluated_crews": evaluated,
        "eligible_crews": eligible,
        "recommended_crew": recommended,
        "total_compatible_remaining_capacity": total_compatible_capacity,
        "competing_open_cases": competing_cases,
        "crew_scarcity_index": round(scarcity_index, 3),
    }
