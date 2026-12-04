# Test & Load-Test Report (`TEST_REPORT.md`)

All tests and benchmarks below were executed directly against the updated codebase after implementing Priorities 1–8.

## 1. Automated Backend Regression Suite (`pytest backend/tests -v`)

- **Command**: `.venv\Scripts\python.exe -m pytest backend\tests -v`
- **Result**: **21 passed, 0 failed** in `11.71s`

### Regression & Unit Coverage
1. **Audit Regression Suite (`backend/tests/test_audit_regressions.py`)**:
   - `test_rbac_auth_unauthorized_forbidden_and_public_readonly`: Confirms public read-only `GET` access works without credentials, unauthenticated `POST` mutations return `401 Unauthorized`, invalid keys return `403 Forbidden`, Operator keys are permitted on operator endpoints but receive `403 Forbidden` on Admin-only `reset` and `resilience/toggle`, and Admin keys succeed.
   - `test_acknowledge_does_not_bypass_human_review_and_workflow_order`: Proves `acknowledge` transitions `open → acknowledged` while keeping `human_reviewed=False`, `assign` remains blocked (`409 Conflict`) until explicit `verify_human_review`, `start_progress` and `close` cannot bypass workflow checks, and `CaseAuditLog` captures `actor`, `ts`, `decision`, `notes`, `previous_status`, and `new_status`.
   - `test_crew_constraints_all_seven_cases`: Covers (1) available crew assignment (`CREW-N1`), (2) busy crew rejection (`CREW-N2`), (3) off-shift crew rejection (`CREW-D1`), (4) capacity enforcement (`max_jobs_per_shift = 2` fills to `busy` and blocks 3rd job), (5) incompatible crew type rejection (`meter_audit` on leak survey), (6) competing DMA cases & double-booking prevention, and (7) workload update + capacity release on case closure.
   - `test_pii_redaction_and_ingest_privacy`: Verifies phone numbers, emails, and long IDs are redacted before storing `IngestLog.raw_payload`, and `GET /api/v1/ingest/logs` omits `raw_payload` by default.
2. **Intelligence Role Unit Tests (`backend/tests/test_intelligence_roles.py`)**:
   - Role 1 billing vs heat surge vs physical leak separation; Role 2 confidence reduction on stale/offline sensors; Role 3 Banglish detection, clustering & burst dampening; Role 5 conflict handling & missing-role degradation.
3. **Platform & Scenario Integration Tests (`backend/tests/test_platform.py`)**:
   - Scenario A (`DMA-JTR-002` `billing_batch_artifact`), Scenario B (`DMA-DHN-003` `report_driven_suspicion`, `confidence <= 0.50`, verification-first), **Scenario C per-DMA check** (`DMA-GUL-014` stale `degraded_mode=True`, `DMA-MDP-007` offline `degraded_mode=True`, `DMA-DHN-003` `degraded_mode=False` while `global_ingest_status="degraded"`), **Scenarios B + C replayed together** (`test_scenarios_b_and_c_together_on_baseline`), Scenario D (`DMA-MDP-007` `combined_leak_and_demand` Rank #1), Scenario E (`WO-8831` closed preserving `crew_lead_night`, `DMA-GUL-014` normalized), `test_production_config_boot_resilience`, and all resilience fallbacks.

## 2. Offline Validation Evidence (`ground_truth_tag` & `holdout_injection.csv`)

- **Total Evaluated Samples (`n=7`)**: 5 labeled rows in `samples/dma_metrics.csv` + 2 synthetic rows in `samples/holdout_injection.csv`.
- **Class Distribution**: `physical_leak`: 4, `billing_batch_artifact`: 1, `heat_demand_surge`: 1, `normal_baseline`: 1.
- **Per-Class Precision / Recall / F1** (synthetic evaluation only):
  - `physical_leak` (support=4): Precision `1.0`, Recall `1.0`, F1 `1.0`
  - `billing_batch_artifact` (support=1): Precision `1.0`, Recall `1.0`, F1 `1.0`
  - `heat_demand_surge` (support=1): Precision `1.0`, Recall `1.0`, F1 `1.0`
  - `normal_baseline` (support=1): Precision `1.0`, Recall `1.0`, F1 `1.0`
- **Confusion Matrix** (`[billing_batch_artifact, heat_demand_surge, normal_baseline, physical_leak]`):
  - `[[1,0,0,0], [0,1,0,0], [0,0,1,0], [0,0,0,4]]`
- **Disclosure & Limitations**: `ground_truth_tag` is strictly excluded from production ranking. Because `n=7` with single-sample minority classes and proportionally derived holdout consumption/inflow values, these scores verify rule/heuristic alignment on the synthetic Data_Pack and **do not** represent real-world utility predictive accuracy.

## 3. Frontend TypeScript & Production Build (`frontend/`)

- `npx tsc --noEmit` → **0 errors**
- `npm run build` (`Next.js 15.5.29`) → **Compiled and built cleanly** for all 7 routes (`/`, `/cases`, `/dmas`, `/map`, `/reports`, `/scenarios`, `/system`).

## 4. Live E2E Replay & Concurrency Load Test

- **Script**: `.venv\Scripts\python.exe backend\scripts\e2e_and_load_verify.py` (against live Uvicorn FastAPI server)
- **Live E2E Checks**: `health_status="ok"`, `dmas_count=8`, `rbac_unauth_status=401`, `rbac_operator_admin_endpoint_status=403`, `invalid_ingest=(0 accepted, 6 rejected)`, all 5 Scenarios A–E verified cleanly.

| Endpoint | Total Req | Concurrency | Success | Errors | RPS | Mean (ms) | p50 (ms) | p95 (ms) | p99 (ms) |
|----------|-----------|-------------|---------|--------|-----|-----------|----------|----------|----------|
| `GET /api/v1/prioritization/queue` | 120 | 12 | 120 | 0 (0.0%) | 94.47 | 118.93 | 116.12 | 177.81 | 193.64 |
| `GET /health` | 120 | 12 | 120 | 0 (0.0%) | 76.19 | 128.07 | 122.01 | 247.05 | 260.74 |

## 5. Known Limitations & Environment Notes

- **Docker Compose**: `docker-compose.yml` is configured with environment-driven Postgres credentials (`${POSTGRES_PASSWORD:?...}`) and updated `.env.example`, though `docker` CLI is not installed on this local Windows host so container boot was not executed locally.
- **Caching & Latency**: Queue responses use a 30s thread-safe cache (`invalidate_queue_cache()` clears immediately on any write/replay); cold-cache inference latency across 8 DMAs is ~170–250 ms locally, and production latency depends on Render-to-Supabase network RTT.
