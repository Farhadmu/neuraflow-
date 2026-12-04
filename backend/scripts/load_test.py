"""Modest-concurrency API load test for NeuraFlow backend."""
from __future__ import annotations

import argparse
import statistics
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Dict, List

import httpx


def _hit(url: str) -> Dict[str, object]:
    t0 = time.perf_counter()
    try:
        with httpx.Client(timeout=15.0) as client:
            r = client.get(url)
        ms = (time.perf_counter() - t0) * 1000.0
        return {"ok": r.status_code == 200, "status": r.status_code, "ms": ms}
    except Exception as exc:
        ms = (time.perf_counter() - t0) * 1000.0
        return {"ok": False, "status": 0, "ms": ms, "error": str(exc)}


def run_load_test(base_url: str, path: str, total_requests: int, concurrency: int) -> Dict[str, object]:
    url = base_url.rstrip("/") + path
    results: List[Dict[str, object]] = []
    t_start = time.perf_counter()
    with ThreadPoolExecutor(max_workers=concurrency) as pool:
        futs = [pool.submit(_hit, url) for _ in range(total_requests)]
        for f in as_completed(futs):
            results.append(f.result())
    wall_s = time.perf_counter() - t_start

    latencies = sorted(float(r["ms"]) for r in results)
    ok_count = sum(1 for r in results if r["ok"])
    err_count = len(results) - ok_count
    p95_idx = min(len(latencies) - 1, int(0.95 * len(latencies)))
    p99_idx = min(len(latencies) - 1, int(0.99 * len(latencies)))

    summary = {
        "target_url": url,
        "total_requests": total_requests,
        "concurrency": concurrency,
        "wall_seconds": round(wall_s, 3),
        "rps": round(total_requests / max(0.001, wall_s), 2),
        "success_count": ok_count,
        "error_count": err_count,
        "error_rate_pct": round((err_count / max(1, total_requests)) * 100.0, 2),
        "latency_min_ms": round(latencies[0], 2) if latencies else 0.0,
        "latency_mean_ms": round(statistics.mean(latencies), 2) if latencies else 0.0,
        "latency_p50_ms": round(statistics.median(latencies), 2) if latencies else 0.0,
        "latency_p95_ms": round(latencies[p95_idx], 2) if latencies else 0.0,
        "latency_p99_ms": round(latencies[p99_idx], 2) if latencies else 0.0,
        "latency_max_ms": round(latencies[-1], 2) if latencies else 0.0,
    }
    return summary


if __name__ == "__main__":
    import json
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--path", default="/api/v1/prioritization/queue")
    parser.add_argument("--requests", type=int, default=120)
    parser.add_argument("--concurrency", type=int, default=12)
    args = parser.parse_args()
    print(json.dumps(run_load_test(args.base_url, args.path, args.requests, args.concurrency), indent=2))
