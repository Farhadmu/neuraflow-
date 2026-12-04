# Responsible AI & Operational Safety Note (`RESPONSIBLE_AI.md`)

## 1. Core Operational Guardrails

NeuraFlow is strictly a **human-in-the-loop decision-support system**, never an autonomous actuator:

1. **Strict Human-Review Guardrail (No Bypass)**:
   - `auto_dispatch_allowed` is always `False`.
   - `acknowledge` transitions a case to `acknowledged` **without** setting `human_reviewed = True`.
   - Crew assignment (`assign`), `start_progress`, and `close` are **blocked with HTTP 409 Conflict** until an operator explicitly submits `verify_human_review`.
   - Every transition logs `actor`, UTC timestamp, `decision`, `notes`, `previous_status`, and `new_status` in `case_audit_logs`.
2. **Per-DMA Stale/Offline Isolation & Confidence Caps (Scenario C)**:
   - Global system ingest degradation (`global_ingest_status = "degraded"`) is tracked independently from individual DMA sensor health.
   - Only DMAs with `stale`/`offline` sensors or `stale`/`estimated` metric flags enter `degraded_mode = True` (confidence capped `<= 0.52`, never `high`), while healthy DMAs with `live` sensors (such as `DMA-DHN-003`) remain live.
3. **Real Crew Capacity & Shift Safety**:
   - Crew assignment enforces shift hours (`shift_start <= reference_clock <= shift_end`), `max_jobs_per_shift` against active assigned/in-progress cases, `crew_type` compatibility, and row-level locking on PostgreSQL to prevent double-booking or over-assignment.
4. **No Illegal-Use Verdicts or Punitive Actions**:
   - `illegal_connection_review` is strictly a review category, never a verdict. No automatic billing edits or valve shutoffs exist.
5. **PII Redaction & RBAC Separation**:
   - `redact_pii()` and `sanitize_payload()` strip phone numbers, emails, sensitive keys, and long IDs before storing `IngestLog` payloads and structured logs.
   - Public read-only dashboard views require no credentials; operational writes require `X-API-Key` (`OPERATOR_API_KEY` or `ADMIN_DEMO_KEY`), and fault-injection/resets require `ADMIN_DEMO_KEY`.
