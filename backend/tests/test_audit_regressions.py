from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from fastapi.testclient import TestClient

from app.core.logging_config import redact_pii, sanitize_payload
from app.db.session import SessionLocal, init_db
from app.ingestion.loader import load_baseline_datapack
from app.main import app
from app.services.crew_scheduler import evaluate_crews

ADMIN_HEADERS = {"X-API-Key": "test-admin-secret-key"}
OP_HEADERS = {"X-API-Key": "test-operator-secret-key"}


@pytest.fixture(scope="module")
def client():
    init_db()
    with SessionLocal() as db:
        load_baseline_datapack(db, reset=True, extend_history=True)
    with TestClient(app) as c:
        yield c


def test_rbac_auth_unauthorized_forbidden_and_public_readonly(client: TestClient):
    # Public read-only endpoints remain accessible without API key
    assert client.get("/health").status_code == 200
    assert client.get("/api/v1/prioritization/queue").status_code == 200
    assert client.get("/api/v1/cases").status_code == 200
    assert client.get("/api/v1/crews").status_code == 200

    # Protected mutation endpoints reject missing key (401)
    assert client.post("/api/v1/scenarios/reset").status_code == 401
    assert client.post("/api/v1/resilience/toggle", json={"model_service_unavailable": True}).status_code == 401
    assert client.post("/api/v1/cases", json={"dma_id": "DMA-DHN-003", "owner": "Test"}).status_code == 401

    # Wrong key -> 403 Forbidden
    assert client.post("/api/v1/cases", json={"dma_id": "DMA-DHN-003", "owner": "Test"}, headers={"X-API-Key": "wrong"}).status_code == 403

    # Operator key allowed on operator mutations, forbidden (403) on admin-only reset/fault-injection
    assert client.post("/api/v1/resilience/toggle", json={"model_service_unavailable": True}, headers=OP_HEADERS).status_code == 403
    assert client.post("/api/v1/scenarios/reset", headers=OP_HEADERS).status_code == 403

    # Admin key succeeds
    assert client.post("/api/v1/scenarios/reset", headers=ADMIN_HEADERS).status_code == 200


def test_acknowledge_does_not_bypass_human_review_and_workflow_order(client: TestClient):
    client.post("/api/v1/scenarios/reset", headers=ADMIN_HEADERS)

    # CASE-MDP-007 starts open with review_required=True, human_reviewed=False
    # 1. Acknowledge MUST NOT set human_reviewed=True
    ack = client.post(
        "/api/v1/cases/CASE-MDP-007/transition",
        json={"action": "acknowledge", "actor": "Operator A", "notes": "Seen on console"},
        headers=OP_HEADERS,
    )
    assert ack.status_code == 200
    assert ack.json()["status"] == "acknowledged"
    assert ack.json()["human_reviewed"] is False

    # 2. Assign MUST STILL BE BLOCKED after acknowledge!
    assign_blocked = client.post(
        "/api/v1/cases/CASE-MDP-007/transition",
        json={"action": "assign", "actor": "Operator A", "assigned_crew_id": "CREW-N1"},
        headers=OP_HEADERS,
    )
    assert assign_blocked.status_code == 409

    # 3. start_progress & close MUST NOT bypass workflow checks!
    assert client.post(
        "/api/v1/cases/CASE-MDP-007/transition",
        json={"action": "start_progress", "actor": "Operator A"},
        headers=OP_HEADERS,
    ).status_code == 409
    assert client.post(
        "/api/v1/cases/CASE-MDP-007/transition",
        json={"action": "close", "actor": "Operator A"},
        headers=OP_HEADERS,
    ).status_code == 409

    # 4. Explicit verify_human_review unlocks assignment
    ver = client.post(
        "/api/v1/cases/CASE-MDP-007/transition",
        json={"action": "verify_human_review", "actor": "Supervisor B", "notes": "Verified CUSUM & pressure drop"},
        headers=OP_HEADERS,
    )
    assert ver.status_code == 200
    assert ver.json()["human_reviewed"] is True
    assert ver.json()["review_required"] is False

    # 5. Audit log contains full fields
    audit = client.get("/api/v1/cases/CASE-MDP-007/audit-export").json()
    latest_entry = audit["audit_history"][-1]
    assert latest_entry["actor"] == "Supervisor B"
    assert latest_entry["action"] == "verify_human_review"
    assert latest_entry["details"]["notes"] == "Verified CUSUM & pressure drop"


def test_crew_constraints_all_seven_cases(client: TestClient):
    client.post("/api/v1/scenarios/reset", headers=ADMIN_HEADERS)

    # Verify CREW-N1 starts at 1/2 capacity (assigned to CASE-GUL-014)
    crews_before = {c["crew_id"]: c for c in client.get("/api/v1/crews").json()["crews"]}
    assert crews_before["CREW-N1"]["active_jobs"] == 1
    assert crews_before["CREW-N1"]["remaining_capacity"] == 1
    assert crews_before["CREW-N1"]["in_shift"] is True
    assert crews_before["CREW-D1"]["in_shift"] is False

    # Verify CASE-MDP-007 first
    client.post(
        "/api/v1/cases/CASE-MDP-007/transition",
        json={"action": "verify_human_review", "actor": "Lead"},
        headers=OP_HEADERS,
    )

    # Case 2: Busy crew (CREW-N2) -> rejected
    assert client.post(
        "/api/v1/cases/CASE-MDP-007/transition",
        json={"action": "assign", "actor": "Lead", "assigned_crew_id": "CREW-N2"},
        headers=OP_HEADERS,
    ).status_code == 409

    # Case 3: Off-shift crew (CREW-D1) -> rejected
    assert client.post(
        "/api/v1/cases/CASE-MDP-007/transition",
        json={"action": "assign", "actor": "Lead", "assigned_crew_id": "CREW-D1"},
        headers=OP_HEADERS,
    ).status_code == 409

    # Case 5: Wrong crew type (CREW-D3 meter_audit on acoustic leak case, even with synthetic unit check)
    # Unit test for wrong crew type directly via crew_scheduler + API when on-shift
    eval_wrong = evaluate_crews(
        crews=[{
            "crew_id": "CREW-AUDIT",
            "crew_name": "Meter Audit",
            "crew_type": "meter_audit",
            "status": "available",
            "shift_start": "2025-12-01T16:00:00Z",
            "shift_end": "2025-12-02T02:00:00Z",
            "base_zone_code": "MDP",
            "max_jobs_per_shift": 3,
        }],
        active_cases=[],
        reference_clock=datetime(2025, 12, 1, 18, 30, tzinfo=timezone.utc),
        zone_code="MDP",
        required_types=["acoustic_survey", "pressure_survey"],
    )
    assert eval_wrong["recommended_crew"] is None
    assert "incompatible_type" in eval_wrong["evaluated_crews"][0]["blocked_reasons"][0]

    # Case 1 & 7: Available crew (CREW-N1) assigned -> succeeds and fills capacity (2/2 -> busy!)
    ok_assign = client.post(
        "/api/v1/cases/CASE-MDP-007/transition",
        json={"action": "assign", "actor": "Lead", "owner": "Shift Lead", "assigned_crew_id": "CREW-N1"},
        headers=OP_HEADERS,
    )
    assert ok_assign.status_code == 200

    # Double-booking same case rejected
    assert client.post(
        "/api/v1/cases/CASE-MDP-007/transition",
        json={"action": "assign", "actor": "Lead", "assigned_crew_id": "CREW-N1"},
        headers=OP_HEADERS,
    ).status_code == 409

    crews_after = {c["crew_id"]: c for c in client.get("/api/v1/crews").json()["crews"]}
    assert crews_after["CREW-N1"]["active_jobs"] == 2
    assert crews_after["CREW-N1"]["remaining_capacity"] == 0
    assert crews_after["CREW-N1"]["status"] == "busy"

    # Case 4 & 6: Multiple DMA cases competing for CREW-N1 -> third case blocked at capacity!
    c3 = client.post(
        "/api/v1/cases",
        json={"dma_id": "DMA-JTR-002", "owner": "Lead"},
        headers=OP_HEADERS,
    ).json()["case_id"]
    client.post(
        f"/api/v1/cases/{c3}/transition",
        json={"action": "verify_human_review", "actor": "Lead"},
        headers=OP_HEADERS,
    )
    cap_err = client.post(
        f"/api/v1/cases/{c3}/transition",
        json={"action": "assign", "actor": "Lead", "assigned_crew_id": "CREW-N1"},
        headers=OP_HEADERS,
    )
    assert cap_err.status_code == 409

    # Closing CASE-MDP-007 releases CREW-N1 back to available (1/2)!
    assert client.post(
        "/api/v1/cases/CASE-MDP-007/transition",
        json={"action": "close", "actor": "Lead", "resolution_code": "leak_repaired"},
        headers=OP_HEADERS,
    ).status_code == 200
    crews_released = {c["crew_id"]: c for c in client.get("/api/v1/crews").json()["crews"]}
    assert crews_released["CREW-N1"]["active_jobs"] == 1
    assert crews_released["CREW-N1"]["status"] == "available"


def test_pii_redaction_and_ingest_privacy(client: TestClient):
    sample = "Call 01712345678 or +8801812345678 email test@example.com nid 1234567890123"
    redacted = redact_pii(sample)
    assert "01712345678" not in redacted
    assert "test@example.com" not in redacted
    assert "1234567890123" not in redacted

    sanitized = sanitize_payload({"phone": "01711111111", "note": "contact a@b.com"})
    assert sanitized["phone"] == "[REDACTED]"
    assert "[REDACTED_EMAIL]" in sanitized["note"]

    # Ingest report with PII in invalid/rejected row and verify ingest logs hide/redact it
    client.post(
        "/api/v1/ingest/reports",
        json={
            "source_file": "pii_test",
            "rows": [{"report_id": "BAD-PII", "ts": "bad-ts", "channel": "app", "text": "call 01712345678", "language": "en"}],
        },
        headers=OP_HEADERS,
    )
    logs_anon = client.get("/api/v1/ingest/logs?status=rejected").json()["logs"]
    assert all(l["raw_payload"] is None for l in logs_anon)

    logs_auth = client.get("/api/v1/ingest/logs?status=rejected&include_raw=true", headers=OP_HEADERS).json()["logs"]
    pii_row = next((l for l in logs_auth if l["record_id"] == "BAD-PII"), None)
    assert pii_row is not None
    assert "01712345678" not in str(pii_row["raw_payload"])


def test_production_config_boot_resilience():
    from app.core.config import Settings

    # Production with empty ADMIN_DEMO_KEY must NOT crash startup/alembic
    prod_ok = Settings(
        APP_ENV="production",
        DATABASE_URL="postgresql://user:pass@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require",
        ALLOW_SQLITE_FALLBACK=False,
        ADMIN_DEMO_KEY="",
    )
    assert prod_ok.APP_ENV == "production"

    # Production with SQLite must still be rejected
    with pytest.raises(ValueError):
        Settings(APP_ENV="production", DATABASE_URL="sqlite:///bad.db", ALLOW_SQLITE_FALLBACK=False)
