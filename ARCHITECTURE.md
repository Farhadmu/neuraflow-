# Architecture — NeuraFlow Water Loss & Leak Prioritization Command Platform

## End-to-End Pipeline

```mermaid
flowchart LR
  subgraph Ingest ["1. Data Ingestion & Validation"]
    DP["Data_Pack CSV / GeoJSON / JSON"] --> VAL["JSON Schema & Domain Validator"]
    VAL -->|Valid| EXT["28d Baseline Extender (is_generated=true)"]
    VAL -->|Invalid| PII["PII Sanitizer"] --> REJ["ingest_logs (status=rejected)"]
    EXT --> PG[("Supabase PostgreSQL")]
  end

  subgraph Roles ["2. Independent Intelligence Roles"]
    PG --> R1["Role 1: Temporal & NRW<br/>(Baseline, CUSUM, IsolationForest)"]
    PG --> R2["Role 2: Hydraulic & Ops<br/>(Per-DMA Stale/Offline Sensors, WO SLA)"]
    PG --> R3["Role 3: Citizen NLP (BN/EN/Mixed)<br/>(TF-IDF Clustering, Gazetteer, Dampening)"]
    PG --> CS["Crew Scheduler<br/>(Shift Window, Capacity, Type, Zone)"]
    R1 & R2 & R3 & CS --> R4["Role 4: Transparent MCDA Impact Ranker<br/>(Factor Contributions & Fallback Ranker)"]
  end

  subgraph Fusion ["3. Policy & Evidence Fusion"]
    R1 & R2 & R3 & R4 --> R5["Role 5: Fusion Policy Engine<br/>(Conflict Resolution, Per-DMA Degraded,<br/>Evidence-Based Confidence, Bangla Summary)"]
    R5 -->|DB Outage Fallback| CACHE["Read-Only Cached Snapshot"]
  end

  subgraph App ["4. Operator Application & Security"]
    R5 --> API["FastAPI REST API (/api/v1/*)"]
    AUTH["API Key RBAC (Admin / Operator / Read-Only)"] --> API
    API --> UI["Responsive Next.js Command Center<br/>(Queue, Recharts, Leaflet Map, Cases)"]
    UI -->|verify_human_review -> assign| GUARD["Workflow & Capacity Guardrails"]
    GUARD --> AUDIT[("case_audit_logs")]
  end

  subgraph Monitor ["5. Observability & Replay"]
    API --> OBS["/health, /metrics (Roles, Queue, Ingest, Cases), Redacted Logs"]
    API --> SCEN["Scenario Replay A–E & Fault Injection"]
    PG -->|Offline Only| VALOFF["Offline Validation (Precision/Recall/F1 + Confusion Matrix)"]
  end
```

## Transparent Multi-Criteria Ranking (Role 4)

Rather than training a supervised model on insufficient synthetic anchors, Role 4 (`role4_impact.py`) uses an explicit, inspectable **Multi-Criteria Decision Analysis (MCDA)** linear scoring model (`mcda_impact_ranker`) whose per-factor contributions sum directly to the `0–100` score:
- **NRW uplift volume** (`26%`)
- **Role 1 temporal anomaly risk** (`22%`)
- **Role 2 hydraulic & SLA stress** (`16%`)
- **Critical-site exposure** (`14%` — hospitals, clinics, schools)
- **Role 3 citizen report signal** (`10%`)
- **SLA urgency & population** (`7%`)
- **Crew availability & scarcity modifier** (`5%` — computed via `crew_scheduler.py` using `shift_start`/`shift_end`, `active_jobs < max_jobs_per_shift`, `crew_type` compatibility, and `base_zone_code`)

Confidence is computed dynamically from upstream role coverage, upstream confidence scores, baseline history depth, and telemetry freshness (capped `<= 0.50` when degraded and `<= 0.44` when running the `fallback_rule_ranker`).

## Security & Access Control

- **Public Read-Only (`GET`)**: All dashboard/monitoring endpoints (`/health`, `/metrics`, `/api/v1/prioritization/queue`, `/api/v1/dmas`, `/api/v1/cases`, `/api/v1/reports`, `/api/v1/crews`, `/api/v1/validation/offline`) are accessible without secrets so judges and read-only viewers can inspect the live queue.
- **Operator Role (`X-API-Key` = `OPERATOR_API_KEY` or `ADMIN_DEMO_KEY`)**: Required for case creation/transitions, report DMA mapping, metric/report ingestion, and scenario replay (`401` if missing, `403` if invalid).
- **Admin Role (`X-API-Key` = `ADMIN_DEMO_KEY`)**: Required for `POST /api/v1/resilience/toggle`, `POST /api/v1/scenarios/reset`, and `POST /api/v1/ingest/baseline`.
