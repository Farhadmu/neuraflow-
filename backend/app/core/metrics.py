from __future__ import annotations

import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict

_METRICS_LOCK = threading.Lock()
APP_START_TIME = time.monotonic()

OPERATIONAL_METRICS: Dict[str, Any] = {
    "http": {
        "total_requests": 0,
        "error_count": 0,
        "latency_ms_sum": 0.0,
    },
    "ingestion": {
        "batches_total": 0,
        "accepted_total": 0,
        "rejected_total": 0,
        "last_ingest_ts": None,
    },
    "roles": {
        "role1_temporal": {"runs": 0, "unavailable": 0, "duration_ms_sum": 0.0, "last_status": "unknown"},
        "role2_hydraulic": {"runs": 0, "unavailable": 0, "duration_ms_sum": 0.0, "last_status": "unknown"},
        "role3_nlp": {"runs": 0, "unavailable": 0, "duration_ms_sum": 0.0, "last_status": "unknown"},
        "role4_impact": {"runs": 0, "unavailable": 0, "duration_ms_sum": 0.0, "last_status": "unknown"},
        "role5_fusion": {"runs": 0, "unavailable": 0, "duration_ms_sum": 0.0, "last_status": "unknown"},
    },
    "queue": {
        "total_requests": 0,
        "cache_hits": 0,
        "cache_misses": 0,
        "duration_ms_sum": 0.0,
        "db_degraded_fallbacks": 0,
    },
    "cases": {
        "transitions_total": 0,
        "blocked_guardrails": 0,
        "by_action": {},
    },
}


def record_http_request(elapsed_ms: float, is_error: bool) -> None:
    with _METRICS_LOCK:
        OPERATIONAL_METRICS["http"]["total_requests"] += 1
        OPERATIONAL_METRICS["http"]["latency_ms_sum"] += elapsed_ms
        if is_error:
            OPERATIONAL_METRICS["http"]["error_count"] += 1


def record_ingest(accepted: int, rejected: int) -> None:
    with _METRICS_LOCK:
        OPERATIONAL_METRICS["ingestion"]["batches_total"] += 1
        OPERATIONAL_METRICS["ingestion"]["accepted_total"] += accepted
        OPERATIONAL_METRICS["ingestion"]["rejected_total"] += rejected
        OPERATIONAL_METRICS["ingestion"]["last_ingest_ts"] = (
            datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        )


def record_role_run(role_name: str, available: bool, duration_ms: float, status: str) -> None:
    with _METRICS_LOCK:
        slot = OPERATIONAL_METRICS["roles"].get(role_name)
        if slot is not None:
            slot["runs"] += 1
            if not available:
                slot["unavailable"] += 1
            slot["duration_ms_sum"] += duration_ms
            slot["last_status"] = status


def record_queue_run(cache_hit: bool, duration_ms: float, db_degraded: bool = False) -> None:
    with _METRICS_LOCK:
        q = OPERATIONAL_METRICS["queue"]
        q["total_requests"] += 1
        if cache_hit:
            q["cache_hits"] += 1
        else:
            q["cache_misses"] += 1
        q["duration_ms_sum"] += duration_ms
        if db_degraded:
            q["db_degraded_fallbacks"] += 1


def record_case_transition(action: str, blocked: bool = False) -> None:
    with _METRICS_LOCK:
        c = OPERATIONAL_METRICS["cases"]
        if blocked:
            c["blocked_guardrails"] += 1
        else:
            c["transitions_total"] += 1
            c["by_action"][action] = c["by_action"].get(action, 0) + 1


def snapshot_metrics() -> Dict[str, Any]:
    with _METRICS_LOCK:
        http = dict(OPERATIONAL_METRICS["http"])
        total = max(1, http["total_requests"])
        roles_out = {}
        for rname, rdata in OPERATIONAL_METRICS["roles"].items():
            runs = max(1, rdata["runs"])
            roles_out[rname] = {
                "runs": rdata["runs"],
                "unavailable": rdata["unavailable"],
                "avg_duration_ms": round(rdata["duration_ms_sum"] / runs, 3),
                "last_status": rdata["last_status"],
            }
        q = OPERATIONAL_METRICS["queue"]
        q_runs = max(1, q["total_requests"])
        return {
            "uptime_seconds": round(time.monotonic() - APP_START_TIME, 1),
            "http_requests_total": http["total_requests"],
            "http_errors_total": http["error_count"],
            "http_avg_latency_ms": round(http["latency_ms_sum"] / total, 2),
            "ingestion": dict(OPERATIONAL_METRICS["ingestion"]),
            "intelligence_roles": roles_out,
            "prioritization_queue": {
                "total_requests": q["total_requests"],
                "cache_hits": q["cache_hits"],
                "cache_misses": q["cache_misses"],
                "avg_duration_ms": round(q["duration_ms_sum"] / q_runs, 2),
                "db_degraded_fallbacks": q["db_degraded_fallbacks"],
            },
            "case_workflow": {
                "transitions_total": OPERATIONAL_METRICS["cases"]["transitions_total"],
                "blocked_guardrails": OPERATIONAL_METRICS["cases"]["blocked_guardrails"],
                "by_action": dict(OPERATIONAL_METRICS["cases"]["by_action"]),
            },
        }
