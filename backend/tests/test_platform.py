from __future__ import annotations

from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from fastapi.testclient import TestClient

from app.db.session import SessionLocal, init_db
from app.ingestion.loader import load_baseline_datapack
from app.intelligence.role3_nlp import detect_language, resolve_report_dma
from app.main import app

ADMIN_HEADERS = {"X-API-Key": "test-admin-secret-key"}
OP_HEADERS = {"X-API-Key": "test-operator-secret-key"}


@pytest.fixture(scope="module")
def client():
    init_db()
    with SessionLocal() as db:
        load_baseline_datapack(db, reset=True, extend_history=True)
    with TestClient(app) as c:
        yield c
    db_file = Path(__file__).resolve().parent / "test_neurahack.db"
    if db_file.exists():
        try:
            db_file.unlink()
        except OSError:
            pass


def test_health_and_metrics(client: TestClient):
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["database"]["connected"] is True
    assert body["auth_required"] is True

    m = client.get("/metrics")
    assert m.status_code == 200
    mj = m.json()
    assert mj["entities"]["dmas"] == 8
    assert mj["entities"]["metrics_rows"] > 17
    assert "ingestion" in mj
    assert "intelligence_roles" in mj
    assert "prioritization_queue" in mj
    assert "case_workflow" in mj


def test_extended_history_marked_generated(client: TestClient):
    r = client.get("/api/v1/dmas/DMA-GUL-014/metrics")
    assert r.status_code == 200
    data = r.json()
    assert data["generated_points"] == 28
    assert data["observed_points"] == 4
    assert all(p["is_generated"] is True for p in data["series"][:28])
    assert all(p["is_generated"] is False for p in data["series"][28:])


def test_invalid_ingest_rejection_and_logging(client: TestClient):
    r = client.post("/api/v1/ingest/invalid-test", headers=ADMIN_HEADERS)
    assert r.status_code == 200
    res = r.json()
    assert res["accepted"] == 0
    assert res["rejected"] == 6
    reasons = " | ".join(x["reason"] for x in res["rejected_rows"])
    assert "DMA-XXX-999" in reasons
    assert "unknown_flag" in reasons

    logs = client.get("/api/v1/ingest/logs?status=rejected")
    assert logs.status_code == 200
    assert logs.json()["total"] >= 6
    # Raw payload omitted by default for privacy
    assert all(item["raw_payload"] is None for item in logs.json()["logs"])


def test_multilingual_nlp_and_ambiguous_landmark():
    assert detect_language("মোহাম্মদপুর বেড়িবাধে পানির চাপ খুব কম", "bn") == "bn"
    assert detect_language("Mirpur 10 e shower e pani kom", "en") == "mixed"
    assert detect_language("Low pressure near Beribadh WASA line", "en") == "en"

    gazetteer = [
        {"dma_id": "DMA-MDP-007", "landmark": "Mirpur-10", "aliases": ["Mirpur-10", "Mirpur 10"]},
        {"dma_id": "DMA-MDP-019", "landmark": "Mirpur-12", "aliases": ["Mirpur-12", "Mirpur 12"]},
    ]
    dma_id, status, _ = resolve_report_dma({"text": "Mirpur e pani kom", "landmark": "Mirpur"}, gazetteer)
    assert dma_id is None
    assert status == "ambiguous_review_required"


def test_baseline_queue_and_offline_validation(client: TestClient):
    q = client.get("/api/v1/prioritization/queue").json()
    assert len(q["queue"]) == 8
    top_dmas = [x["dma_id"] for x in q["queue"][:2]]
    assert "DMA-MDP-007" in top_dmas
    assert "DMA-GUL-014" in top_dmas

    top = q["queue"][0]
    assert set(top["roles"].keys()) == {"role1_temporal", "role2_hydraulic", "role3_nlp", "role4_impact"}
    assert "factor_contributions" in top["roles"]["role4_impact"]["contributing_signals"]
    assert "এলাকায়" in top["bangla_alert"]

    val = client.get("/api/v1/validation/offline").json()
    assert val["overall_accuracy"] >= 0.85
    assert val["sample_counts"]["total_evaluated"] == 7
    assert "per_class_metrics" in val
    assert "confusion_matrix" in val
    assert "synthetic_holdout_disclosure" in val


def test_scenario_a_billing_spike(client: TestClient):
    client.post("/api/v1/scenarios/reset", headers=ADMIN_HEADERS)
    r = client.post("/api/v1/scenarios/A/replay", headers=OP_HEADERS)
    assert r.status_code == 200
    q = r.json()["after_queue"]["queue"]
    jtr = next(x for x in q if x["dma_id"] == "DMA-JTR-002")
    assert jtr["pattern_type"] == "billing_batch_artifact"
    assert jtr["priority_score"] <= 20.0
    assert jtr["recommended_next_action"] == "billing_audit_verify_meter_batch"


def test_scenario_b_report_flood_verification_first(client: TestClient):
    client.post("/api/v1/scenarios/reset", headers=ADMIN_HEADERS)
    r = client.post("/api/v1/scenarios/B/replay", headers=OP_HEADERS)
    assert r.status_code == 200
    q = r.json()["after_queue"]["queue"]
    dhn = next(x for x in q if x["dma_id"] == "DMA-DHN-003")
    assert dhn["pattern_type"] == "report_driven_suspicion"
    assert dhn["recommended_next_action"] == "verification_first_field_check"
    assert dhn["review_required"] is True
    assert dhn["confidence_score"] <= 0.50
    assert len(dhn["signal_disagreements"]) >= 1
    assert dhn["roles"]["role3_nlp"]["contributing_signals"]["total_reports"] == 11
    assert dhn["roles"]["role3_nlp"]["contributing_signals"]["duplicate_reports"] >= 5


def test_scenario_c_per_dma_degraded_vs_live(client: TestClient):
    client.post("/api/v1/scenarios/reset", headers=ADMIN_HEADERS)
    r = client.post("/api/v1/scenarios/C/replay", headers=OP_HEADERS)
    assert r.status_code == 200
    after = r.json()["after_queue"]
    assert after["global_ingest_status"] == "degraded"

    gul = next(x for x in after["queue"] if x["dma_id"] == "DMA-GUL-014")
    mdp = next(x for x in after["queue"] if x["dma_id"] == "DMA-MDP-007")
    dhn = next(x for x in after["queue"] if x["dma_id"] == "DMA-DHN-003")

    # Affected DMAs: stale & offline -> degraded_mode=True, capped confidence, review_required
    assert gul["degraded_mode"] is True
    assert mdp["degraded_mode"] is True
    assert gul["confidence_label"] != "high"
    assert mdp["confidence_label"] != "high"
    assert gul["review_required"] is True
    assert mdp["review_required"] is True
    assert gul["roles"]["role1_temporal"]["details"]["observation_ts"] == "2025-12-01T00:00:00Z"
    assert gul["roles"]["role1_temporal"]["details"]["overlay_ts"] == "2025-12-01T18:00:00Z"

    # Healthy DMA with LIVE sensor (SNS-DHN-03) MUST remain live (not degraded)!
    assert dhn["degraded_mode"] is False
    assert dhn["roles"]["role2_hydraulic"]["contributing_signals"]["is_degraded"] is False


def test_scenarios_b_and_c_together_on_baseline(client: TestClient):
    """Tie-breaker check (Section 9): Replay B and C together on the same baseline."""
    client.post("/api/v1/scenarios/reset", headers=ADMIN_HEADERS)
    assert client.post("/api/v1/scenarios/B/replay", headers=OP_HEADERS).status_code == 200
    c_res = client.post("/api/v1/scenarios/C/replay", headers=OP_HEADERS)
    assert c_res.status_code == 200
    after = c_res.json()["after_queue"]
    assert set(["B", "C"]).issubset(set(after["active_scenarios"]))
    assert after["global_ingest_status"] == "degraded"

    gul = next(x for x in after["queue"] if x["dma_id"] == "DMA-GUL-014")
    mdp = next(x for x in after["queue"] if x["dma_id"] == "DMA-MDP-007")
    dhn = next(x for x in after["queue"] if x["dma_id"] == "DMA-DHN-003")

    assert gul["degraded_mode"] is True
    assert mdp["degraded_mode"] is True
    assert dhn["degraded_mode"] is False
    assert dhn["pattern_type"] == "report_driven_suspicion"
    assert dhn["recommended_next_action"] == "verification_first_field_check"


def test_scenario_d_combined_heat_and_leak(client: TestClient):
    client.post("/api/v1/scenarios/reset", headers=ADMIN_HEADERS)
    r = client.post("/api/v1/scenarios/D/replay", headers=OP_HEADERS)
    assert r.status_code == 200
    mdp = next(x for x in r.json()["after_queue"]["queue"] if x["dma_id"] == "DMA-MDP-007")
    assert mdp["pattern_type"] == "combined_leak_and_demand"
    assert mdp["rank"] == 1


def test_scenario_e_case_closure_and_rank_refresh(client: TestClient):
    client.post("/api/v1/scenarios/reset", headers=ADMIN_HEADERS)
    r = client.post("/api/v1/scenarios/E/replay", headers=OP_HEADERS)
    assert r.status_code == 200
    gul = next(x for x in r.json()["after_queue"]["queue"] if x["dma_id"] == "DMA-GUL-014")
    assert gul["case_summary"]["status"] == "closed"
    assert gul["case_summary"]["assignee_role"] == "crew_lead_night"
    assert gul["case_summary"]["resolution_code"] == "leak_repaired"
    assert gul["priority_score"] <= 20.0


def test_resilience_fallbacks(client: TestClient):
    client.post("/api/v1/scenarios/reset", headers=ADMIN_HEADERS)
    client.post("/api/v1/resilience/toggle", json={"model_service_unavailable": True}, headers=ADMIN_HEADERS)
    q1 = client.get("/api/v1/prioritization/queue").json()
    assert q1["queue"][0]["roles"]["role4_impact"]["result_classification"] == "fallback_rule_ranker"
    assert q1["queue"][0]["review_required"] is True

    client.post(
        "/api/v1/resilience/toggle",
        json={"model_service_unavailable": False, "disabled_roles": ["role2_hydraulic"]},
        headers=ADMIN_HEADERS,
    )
    q2 = client.get("/api/v1/prioritization/queue").json()
    assert "role2_hydraulic" in q2["queue"][0]["missing_roles"]
    assert q2["queue"][0]["degraded_mode"] is True

    client.post(
        "/api/v1/resilience/toggle",
        json={"disabled_roles": [], "simulate_db_degraded": True},
        headers=ADMIN_HEADERS,
    )
    q3 = client.get("/api/v1/prioritization/queue").json()
    assert q3["degraded_db_snapshot"] is True

    client.post(
        "/api/v1/resilience/toggle",
        json={"model_service_unavailable": False, "disabled_roles": [], "simulate_db_degraded": False},
        headers=ADMIN_HEADERS,
    )
