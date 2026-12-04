"""Start local FastAPI server, run live E2E verification across Scenarios A-E + RBAC + concurrency load test."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.load_test import run_load_test


def main() -> None:
    root = Path(__file__).resolve().parents[2]
    db_file = root / "backend" / "e2e_verify.db"
    if db_file.exists():
        db_file.unlink()

    env = os.environ.copy()
    env["APP_ENV"] = "development"
    env["DATABASE_URL"] = f"sqlite:///{db_file.as_posix()}"
    env["ALLOW_SQLITE_FALLBACK"] = "true"
    env["ADMIN_DEMO_KEY"] = "e2e-admin-secret"
    env["OPERATOR_API_KEY"] = "e2e-operator-secret"
    env["REQUIRE_AUTH_FOR_MUTATIONS"] = "true"
    env["PYTHONPATH"] = str(root / "backend")

    admin_hdrs = {"X-API-Key": "e2e-admin-secret"}
    op_hdrs = {"X-API-Key": "e2e-operator-secret"}

    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8011"],
        cwd=str(root / "backend"),
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    base = "http://127.0.0.1:8011"
    try:
        for _ in range(30):
            try:
                if httpx.get(f"{base}/health", timeout=2.0).status_code == 200:
                    break
            except Exception:
                pass
            time.sleep(0.5)

        health = httpx.get(f"{base}/health", timeout=5.0).json()
        queue_res = httpx.get(f"{base}/api/v1/prioritization/queue", timeout=10.0).json()
        offline_val = httpx.get(f"{base}/api/v1/validation/offline", timeout=10.0).json()

        # Verify RBAC protection on live server
        unauth_status = httpx.post(f"{base}/api/v1/scenarios/reset", timeout=5.0).status_code
        forbid_status = httpx.post(f"{base}/api/v1/scenarios/reset", headers=op_hdrs, timeout=5.0).status_code

        invalid_res = httpx.post(f"{base}/api/v1/ingest/invalid-test", headers=admin_hdrs, timeout=10.0).json()

        # Replay each scenario A-E from clean baseline
        scenario_summary = {}
        for sid in ("A", "B", "C", "D", "E"):
            httpx.post(f"{base}/api/v1/scenarios/reset", headers=admin_hdrs, timeout=15.0).raise_for_status()
            s_res = httpx.post(f"{base}/api/v1/scenarios/{sid}/replay", headers=op_hdrs, timeout=15.0).json()
            q = s_res["after_queue"]["queue"]
            if sid == "A":
                jtr = next(x for x in q if x["dma_id"] == "DMA-JTR-002")
                scenario_summary["A"] = {"dma": "DMA-JTR-002", "pattern": jtr["pattern_type"], "score": jtr["priority_score"]}
            elif sid == "B":
                dhn = next(x for x in q if x["dma_id"] == "DMA-DHN-003")
                scenario_summary["B"] = {"dma": "DMA-DHN-003", "pattern": dhn["pattern_type"], "conf": dhn["confidence_score"]}
            elif sid == "C":
                gul = next(x for x in q if x["dma_id"] == "DMA-GUL-014")
                mdp = next(x for x in q if x["dma_id"] == "DMA-MDP-007")
                dhn = next(x for x in q if x["dma_id"] == "DMA-DHN-003")
                scenario_summary["C"] = {
                    "global_status": s_res["after_queue"]["global_ingest_status"],
                    "gul_degraded": gul["degraded_mode"],
                    "mdp_degraded": mdp["degraded_mode"],
                    "dhn_degraded": dhn["degraded_mode"],
                }
            elif sid == "D":
                mdp = next(x for x in q if x["dma_id"] == "DMA-MDP-007")
                scenario_summary["D"] = {"dma": "DMA-MDP-007", "pattern": mdp["pattern_type"], "rank": mdp["rank"]}
            elif sid == "E":
                gul = next(x for x in q if x["dma_id"] == "DMA-GUL-014")
                scenario_summary["E"] = {"dma": "DMA-GUL-014", "case_status": gul["case_summary"]["status"], "score": gul["priority_score"]}

        # Reset back to clean baseline before load test
        httpx.post(f"{base}/api/v1/scenarios/reset", headers=admin_hdrs, timeout=15.0).raise_for_status()

        load_queue = run_load_test(base, "/api/v1/prioritization/queue", total_requests=120, concurrency=12)
        load_health = run_load_test(base, "/health", total_requests=120, concurrency=12)
        metrics_snap = httpx.get(f"{base}/metrics", timeout=5.0).json()

        report = {
            "health_status": health["status"],
            "dmas_count": len(queue_res["queue"]),
            "rbac_unauth_status": unauth_status,
            "rbac_operator_admin_endpoint_status": forbid_status,
            "offline_validation_sample_counts": offline_val["sample_counts"],
            "offline_validation_accuracy": offline_val["overall_accuracy"],
            "invalid_ingest": {"accepted": invalid_res["accepted"], "rejected": invalid_res["rejected"]},
            "scenarios": scenario_summary,
            "load_test_queue": load_queue,
            "load_test_health": load_health,
            "observability_snapshot": {
                "roles_keys": list(metrics_snap.get("intelligence_roles", {}).keys()),
                "queue_metrics": metrics_snap.get("prioritization_queue"),
                "ingestion_metrics": metrics_snap.get("ingestion"),
            },
        }
        print(json.dumps(report, indent=2))
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        if db_file.exists():
            try:
                db_file.unlink()
            except OSError:
                pass


if __name__ == "__main__":
    main()
