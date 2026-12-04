from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.intelligence.role1_temporal import analyze_temporal_nrw
from app.intelligence.role2_hydraulic import analyze_hydraulic_operational
from app.intelligence.role3_nlp import analyze_citizen_reports, enrich_and_cluster_reports
from app.intelligence.role4_impact import analyze_impact_and_priority
from app.intelligence.role5_fusion import fuse_dma_intelligence


def _synthetic_history(days: int = 20, night: float = 15.0, metered: float = 500.0, inflow: float = 515.0):
    base_ts = datetime(2025, 11, 1, 0, 0, tzinfo=timezone.utc)
    return [
        {
            "ts": base_ts + timedelta(days=i),
            "metered_consumption_kl": metered + (i % 3),
            "night_flow_kl_h": night + (0.1 if i % 2 == 0 else -0.1),
            "inflow_kl": inflow + (i % 3),
            "data_quality_flags": ["ok"],
            "is_generated": True,
        }
        for i in range(days)
    ]


def test_role1_distinguishes_billing_vs_leak_vs_heat():
    hist = _synthetic_history()
    # Billing spike: metered jumps +35%, inflow flat, negative apparent loss
    billing = hist + [{
        "ts": datetime(2025, 11, 25, 0, 0, tzinfo=timezone.utc),
        "metered_consumption_kl": 680.0,
        "night_flow_kl_h": 15.1,
        "inflow_kl": 516.0,
        "data_quality_flags": ["billing_batch"],
        "is_generated": False,
    }]
    r_bill = analyze_temporal_nrw("DMA-TEST-001", billing)
    assert r_bill.result_classification == "billing_batch_artifact"
    assert r_bill.risk_score < 0.25

    # Heat demand surge: metered & inflow rise together, night flow flat
    heat = hist + [{
        "ts": datetime(2025, 11, 25, 0, 0, tzinfo=timezone.utc),
        "metered_consumption_kl": 560.0,
        "night_flow_kl_h": 15.2,
        "inflow_kl": 576.0,
        "data_quality_flags": ["ok"],
        "is_generated": False,
    }]
    r_heat = analyze_temporal_nrw("DMA-TEST-001", heat)
    assert r_heat.result_classification == "heat_demand_surge"

    # Physical leak: night flow +40% and apparent loss widens
    leak = hist + [{
        "ts": datetime(2025, 11, 25, 0, 0, tzinfo=timezone.utc),
        "metered_consumption_kl": 505.0,
        "night_flow_kl_h": 21.5,
        "inflow_kl": 610.0,
        "data_quality_flags": ["ok"],
        "is_generated": False,
    }]
    r_leak = analyze_temporal_nrw("DMA-TEST-001", leak)
    assert r_leak.result_classification == "physical_leak_suspected"
    assert r_leak.risk_score >= 0.55


def test_role2_lowers_confidence_on_stale_and_offline_sensors():
    clock = datetime(2025, 12, 1, 18, 30, tzinfo=timezone.utc)
    r_offline = analyze_hydraulic_operational(
        "DMA-MDP-007",
        pressure_events=[{"event_id": "PE-1", "severity": "high", "pressure_kpa": 125, "ts_end": None}],
        sensors=[{"sensor_id": "SNS-1", "feed_status": "offline", "last_live_at": "2025-12-01T10:05:00Z"}],
        work_orders=[],
        latest_metric={"data_quality_flags": ["stale"]},
        reference_clock=clock,
        global_ingest_status="degraded",
    )
    assert r_offline.confidence_label == "low"
    assert r_offline.human_review_required is True
    assert r_offline.contributing_signals["is_degraded"] is True


def test_role3_banglish_clustering_and_dampening():
    gaz = [{"dma_id": "DMA-DHN-003", "landmark": "Dhanmondi 27", "aliases": ["Dhanmondi 27", "ধানমন্ডি ২৭"]}]
    reports = [
        {"report_id": "R1", "ts": "2025-12-01T17:00:00Z", "channel": "social", "text": "ধানমন্ডি ২৭-এ পানি নেই", "raw_language": "bn", "landmark": "Dhanmondi 27"},
        {"report_id": "R2", "ts": "2025-12-01T17:02:00Z", "channel": "social", "text": "ধানমন্ডি ২৭-এ পানি নেই", "raw_language": "bn", "landmark": "Dhanmondi 27", "duplicate_of": "R1"},
        {"report_id": "R3", "ts": "2025-12-01T17:05:00Z", "channel": "app", "text": "Dhanmondi 27 e pani nei", "raw_language": "en", "landmark": "Dhanmondi 27"},
        {"report_id": "R4", "ts": "2025-12-01T17:07:00Z", "channel": "social", "text": "Dhanmondi 27 no water", "raw_language": "en", "landmark": "Dhanmondi 27"},
    ]
    enriched = enrich_and_cluster_reports(reports, gaz)
    assert enriched[2]["detected_language"] == "mixed"
    assert all(e["resolved_dma_id"] == "DMA-DHN-003" for e in enriched)
    r3 = analyze_citizen_reports("DMA-DHN-003", enriched)
    assert r3.contributing_signals["unique_clusters"] < len(reports)
    assert r3.risk_score <= 0.78


def test_role5_fusion_handles_conflict_and_missing_role():
    clock = datetime(2025, 12, 1, 18, 30, tzinfo=timezone.utc)
    dma = {"dma_id": "DMA-DHN-003", "name": "Dhanmondi Rd 27 West", "zone_code": "DHN", "population_est": 31000, "pipe_km_est": 12.4}
    r1 = analyze_temporal_nrw("DMA-DHN-003", _synthetic_history(), role_available=True)
    r2 = analyze_hydraulic_operational("DMA-DHN-003", [], [], [], None, clock, role_available=False)
    r3 = analyze_citizen_reports("DMA-DHN-003", [
        {"report_id": "R1", "cluster_id": "CLU-1", "detected_language": "bn", "report_category": "no_water", "text": "পানি নেই"},
        {"report_id": "R2", "cluster_id": "CLU-1", "duplicate_of": "R1", "detected_language": "bn", "report_category": "no_water", "text": "পানি নেই"},
        {"report_id": "R3", "cluster_id": "CLU-2", "detected_language": "en", "report_category": "low_pressure", "text": "low pressure"},
        {"report_id": "R4", "cluster_id": "CLU-2", "inferred_duplicate_of": "R3", "detected_language": "en", "report_category": "low_pressure", "text": "low pressure"},
        {"report_id": "R5", "cluster_id": "CLU-2", "inferred_duplicate_of": "R3", "detected_language": "en", "report_category": "low_pressure", "text": "low pressure"},
    ], role_available=True)
    r4 = analyze_impact_and_priority(dma, [], [], [], [], r1, r2, r3, clock, model_service_available=True)
    fused = fuse_dma_intelligence(dma, r1, r2, r3, r4)
    assert fused["pattern_type"] == "report_driven_suspicion"
    assert "role2_hydraulic" in fused["missing_roles"]
    assert fused["review_required"] is True
    assert fused["auto_dispatch_allowed"] is False
