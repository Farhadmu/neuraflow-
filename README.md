<div align="center">

# NeuraFlow — Water Loss & Leak Prioritization Command Platform

**Build. Fuse. Prioritize. Deploy. Observe.**

*An uncertainty-aware, Bangla-first, human-in-the-loop decision-support command platform for urban water utility operations centers (built for NSUCEC NeuraHack 2026).*

[![FastAPI](https://img.shields.io/badge/Backend-FastAPI%20%2B%20SQLAlchemy-009688?style=flat-square)](backend/app/main.py)
[![Next.js](https://img.shields.io/badge/Frontend-Next.js%2015%20%2B%20TypeScript-000000?style=flat-square)](frontend/package.json)
[![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL%20%28Supabase%29-336791?style=flat-square)](backend/app/db/models.py)
[![ML](https://img.shields.io/badge/AI%2FML-CUSUM%20%E2%80%A2%20IsolationForest%20%E2%80%A2%20TF--IDF%20%E2%80%A2%20MCDA-2563eb?style=flat-square)](backend/app/intelligence)
[![Tests](https://img.shields.io/badge/Tests-21%2F21%20Passing-16a34a?style=flat-square)](TEST_REPORT.md)

</div>

---

## Table of Contents

- [Overview](#overview)
- [Screenshots](#screenshots)
- [System Architecture](#system-architecture)
- [5-Module Intelligence & Fusion Pipeline](#5-module-intelligence--fusion-pipeline)
- [Database Design (PostgreSQL)](#database-design-postgresql)
- [API Reference Summary](#api-reference-summary)
- [Operational & Responsible AI Guardrails](#operational--responsible-ai-guardrails)
- [Quick Start](#quick-start)
- [Verification & Load Test Evidence](#verification--load-test-evidence)
- [Documentation Index](#documentation-index)

---

## Overview

City water utilities lose significant volumes of treated water before billing (**Non-Revenue Water / NRW**) due to physical pipe leaks, failed joints, pressure transients, metering errors, and billing-batch anomalies. Meanwhile, control rooms operate with **limited field crews** and **imperfect, conflicting signals**—late or offline SCADA pressure sensors, aging work orders, and noisy multilingual citizen complaints (Bangla, English, and Banglish).

**NeuraFlow** ingests multi-stream utility telemetry, transparently extends short starter baselines without altering original observations, fuses **4 independent AI/ML/NLP intelligence roles** through an **uncertainty-aware policy engine (Role 5)**, enforces strict **human-in-the-loop crew dispatch guardrails**, and provides live replay for all five competition scenarios (**A–E** and tie-breaker **B + C**).

---

## Screenshots

### Command Dashboard (Bangla-First & English)

| Bangla Command Center (Default) | English Command Center |
|---|---|
| ![NeuraFlow Dashboard Bangla](docs/screenshots/dashboard-bn.png) | ![NeuraFlow Dashboard English](docs/screenshots/dashboard-en.png) |

### Explainability Drawer & Mobile Responsive View

| 4-Tab Evidence, Factor Breakdown & Bangla Alert | Mobile Command View (`390px`) |
|---|---|
| ![DMA Detail Sheet](docs/screenshots/detail-sheet.png) | ![Mobile Dashboard](docs/screenshots/mobile-dashboard.png) |

### Geospatial Map, Time-Series Areas, Case Workflow & Citizen NLP

| Interactive DMA Risk Map (`/map`) | 28-Day Extended Baseline & Areas (`/areas`) |
|---|---|
| ![Area Map](docs/screenshots/map.png) | ![Area Analysis](docs/screenshots/areas.png) |

| Human-Gated Case Workflow (`/cases`) | Multilingual Citizen Report NLP (`/reports`) |
|---|---|
| ![Case Management](docs/screenshots/cases.png) | ![Citizen Reports](docs/screenshots/reports.png) |

### Live Scenario Replay & System Observability

| Scenario Replay A–E & Fault Injection (`/scenarios`) | Health, Role Latency & Offline Validation (`/system`) |
|---|---|
| ![Demo Scenarios](docs/screenshots/scenarios.png) | ![System Status](docs/screenshots/system.png) |

---

## System Architecture

```mermaid
flowchart TB
  subgraph Ingest ["1. Data Ingestion & Validation (backend/app/ingestion)"]
    DP["Data_Pack CSV / GeoJSON / JSON<br/>(samples/* & scenarios/*)"] --> VAL["JSON Schema (Draft 2020-12)<br/>& Domain Validator"]
    VAL -->|Valid| EXT["28-Day Baseline Extender<br/>(is_generated=true, seed=2026)"]
    VAL -->|Invalid Row| PII["PII Redactor<br/>(redact_pii / sanitize_payload)"] --> REJ[("ingest_logs<br/>status=rejected")]
    EXT --> PG[("PostgreSQL (Supabase)<br/>13 Tables + Alembic")]
  end

  subgraph Roles ["2. Independent Intelligence Roles (backend/app/intelligence)"]
    PG --> R1["Role 1: Temporal & NRW<br/>28d Baseline • Z-Score • CUSUM • IsolationForest"]
    PG --> R2["Role 2: Hydraulic & Ops<br/>Pressure kPa • Per-DMA Sensor Freshness • WO SLA"]
    PG --> R3["Role 3: Citizen NLP (BN/EN/Mixed)<br/>TF-IDF Char N-Gram • Gazetteer • Burst Dampening"]
    PG --> CS["Crew Scheduler (crew_scheduler.py)<br/>Shift Window • Capacity • Crew Type • Zone"]
    R1 & R2 & R3 & CS --> R4["Role 4: Transparent MCDA Impact Ranker<br/>7-Factor Attribution & Fallback Rule Ranker"]
  end

  subgraph Fusion ["3. Policy & Evidence Fusion"]
    R1 & R2 & R3 & R4 --> R5["Role 5: Evidence Fusion & Policy Engine<br/>Conflict Resolution • Per-DMA Degraded Mode<br/>Evidence Confidence Caps • Metric-Bound Bangla Alert"]
    R5 -->|DB Outage Fallback| CACHE["Thread-Safe Read-Only<br/>Queue Snapshot Cache"]
  end

  subgraph App ["4. Operator Application & RBAC"]
    R5 --> API["FastAPI REST API (/api/v1/*)<br/>X-Process-Time-Ms • X-Policy-Version"]
    AUTH["API Key RBAC<br/>Public GET • Operator • Admin"] --> API
    API --> UI["Next.js 15 Command Center<br/>Bangla/English • Recharts • Leaflet • 8 Routes"]
    UI -->|verify_human_review required| GUARD["HTTP 409 Guardrail &<br/>Row-Locked Crew Assignment"]
    GUARD --> AUDIT[("case_audit_logs")]
  end

  subgraph Monitor ["5. Observability, Replay & Validation"]
    API --> OBS["/health • /metrics • /api/v1/system/logs<br/>/api/v1/ingest/logs"]
    API --> SCEN["Scenario Replay (A–E, B+C)<br/>& Fault Injection"]
    PG -->|ground_truth_tag isolated| VALOFF["Offline Validation<br/>Precision / Recall / F1 • Confusion Matrix"]
  end
```

---

## 5-Module Intelligence & Fusion Pipeline

Every analytics module outputs a typed `RoleOutput` contract ([contracts.py](backend/app/intelligence/contracts.py)) and actively drives downstream ranking and policy decisions:

1. **Role 1 — Temporal & NRW Anomaly ([role1_temporal.py](backend/app/intelligence/role1_temporal.py))**:
   - Excludes `billing_batch` rows from the healthy baseline, compares `night_flow_kl_h` and apparent loss (`inflow_kl - metered_consumption_kl`) against the 28-day baseline, runs one-sided tabular upper **CUSUM** drift detection, and fits a `scikit-learn` `IsolationForest` over standardized `(night_flow, apparent_loss, metered_consumption)` vectors.
   - Separates `physical_leak_suspected`, `billing_batch_artifact` (negative apparent loss signature), `heat_demand_surge`, `combined_leak_and_demand`, and `normal_baseline`.
2. **Role 2 — Hydraulic & Operational Stress ([role2_hydraulic.py](backend/app/intelligence/role2_hydraulic.py))**:
   - Scores active/recent pressure drop severity (`pressure_kpa`), tracks per-DMA sensor `feed_status` (`live`, `stale`, `offline`) and staleness delay in minutes, and scores open work-order backlog age & SLA urgency.
   - Isolates per-DMA sensor degradation independently from `global_ingest_status`.
3. **Role 3 — Multilingual Citizen Report NLP ([role3_nlp.py](backend/app/intelligence/role3_nlp.py))**:
   - Detects Bangla (`bn`), English (`en`), and Banglish (`mixed`) via Unicode range + Banglish lexicon (correcting mislabeled `raw_language` entries without overwriting raw values).
   - Clusters duplicates across languages within a 6-hour window using `TfidfVectorizer` character n-gram cosine similarity + canonical Bangla/Banglish/English token overlap, maps landmarks via `landmark_gazetteer` (flagging generic matches such as `"Mirpur"` alone as `ambiguous_review_required`), and applies logarithmic viral burst dampening.
4. **Role 4 — Transparent MCDA Impact & Crew-Constrained Ranker ([role4_impact.py](backend/app/intelligence/role4_impact.py), [crew_scheduler.py](backend/app/services/crew_scheduler.py))**:
   - Computes an explicit, inspectable `0–100` Multi-Criteria Decision Analysis score whose per-factor contributions sum directly to the rank score:
     - **NRW uplift volume**: `26%`
     - **Role 1 temporal anomaly risk**: `22%`
     - **Role 2 hydraulic & SLA stress**: `16%`
     - **Critical-site exposure** (hospitals, clinics, schools): `14%`
     - **Role 3 citizen report signal**: `10%`
     - **SLA urgency & population**: `7%`
     - **Crew availability & scarcity modifier**: `5%` (shift window, `active_jobs < max_jobs_per_shift`, `crew_type`, `base_zone_code`)
   - Automatically switches to a deterministic `fallback_rule_ranker` (`confidence <= 0.44`, `review_required=True`) when the primary model service is toggled unavailable.
5. **Role 5 — Evidence Fusion & Uncertainty Policy Engine ([role5_fusion.py](backend/app/intelligence/role5_fusion.py))**:
   - Resolves cross-role conflicts (e.g., Scenario B citizen complaint burst vs. flat SCADA/meter baseline → `report_driven_suspicion`, `verification_first_field_check`, `confidence <= 0.46`).
   - Enforces per-DMA degraded mode on stale/offline sensors (`confidence <= 0.52`, preserving `observation_ts` alongside `overlay_ts`), handles missing roles, emits `signal_disagreements`, `alternatives_considered`, `human_decision_needed`, and generates a metric-bound Bangla alert.

---

## Database Design (PostgreSQL)

The relational schema is defined in [models.py](backend/app/db/models.py) and managed with Alembic migrations ([0001_initial_schema.py](backend/alembic/versions/0001_initial_schema.py)).

### Entity-Relationship Diagram

```mermaid
erDiagram
  DMAS ||--o{ DMA_METRICS : "has time-series"
  DMAS ||--o{ WORK_ORDERS : "tracks"
  DMAS ||--o{ PRESSURE_EVENTS : "records"
  DMAS ||--o{ SENSOR_STATUSES : "monitored by"
  DMAS ||--o{ CRITICAL_SITES : "protects"
  DMAS ||--o{ LANDMARK_GAZETTEER : "aliases"
  DMAS ||--o{ CASES : "escalated to"
  DMAS ||--o{ CITIZEN_REPORTS : "resolved_dma_id"
  WORK_ORDERS ||--o{ CASES : "linked_wo_id"
  CREWS ||--o{ CASES : "assigned_crew_id"
  CASES ||--o{ CASE_AUDIT_LOGS : "audits"

  DMAS {
    string dma_id PK
    string name
    string zone_code
    float centroid_lat
    float centroid_lon
    int population_est
    float pipe_km_est
    string parent_dma_id
    json boundary_geojson
    bool boundary_is_generated
  }

  DMA_METRICS {
    int id PK
    string dma_id FK
    timestamptz ts
    float metered_consumption_kl
    float night_flow_kl_h
    float inflow_kl
    json data_quality_flags
    string ground_truth_tag
    bool is_generated
    string source
    timestamptz observation_ts
    timestamptz overlay_ts
  }

  CITIZEN_REPORTS {
    string report_id PK
    timestamptz ts
    string channel
    text text
    string raw_language
    string detected_language
    string landmark
    string dma_id_hint
    string resolved_dma_id
    string dma_resolution_status
    string duplicate_of
    string inferred_duplicate_of
    string cluster_id
    string report_category
  }

  WORK_ORDERS {
    string wo_id PK
    string dma_id FK
    timestamptz opened_at
    string type
    string status
    string priority_hint
    float sla_hours_remaining
    string assignee_role
    timestamptz closed_at
    string resolution_code
  }

  PRESSURE_EVENTS {
    string event_id PK
    string dma_id FK
    timestamptz ts_start
    timestamptz ts_end
    string severity
    float pressure_kpa
    string sensor_id
    string feed_status
    timestamptz last_live_at
  }

  SENSOR_STATUSES {
    string sensor_id PK
    string dma_id FK
    string feed_status
    timestamptz last_live_at
    timestamptz updated_at
  }

  CRITICAL_SITES {
    string site_id PK
    string name
    string site_type
    string dma_id FK
    float lat
    float lon
  }

  CREWS {
    string crew_id PK
    string crew_name
    string crew_type
    string assignee_role
    string shift
    timestamptz shift_start
    timestamptz shift_end
    string status
    string base_zone_code
    int max_jobs_per_shift
  }

  LANDMARK_GAZETTEER {
    string landmark_id PK
    string landmark
    json aliases
    string dma_id FK
    float lat
    float lon
  }

  CASES {
    string case_id PK
    string dma_id FK
    string linked_wo_id
    string title
    string status
    string owner
    string assigned_crew_id
    string assignee_role
    string pattern_type
    int priority_rank
    float priority_score
    float confidence_score
    bool review_required
    bool human_reviewed
    string recommended_next_action
    string resolution_code
    json evidence_snapshot
    timestamptz opened_at
    timestamptz closed_at
  }

  CASE_AUDIT_LOGS {
    int id PK
    string case_id
    string wo_id
    string dma_id
    string actor
    string action
    string previous_status
    string new_status
    json details
    timestamptz ts
  }

  INGEST_LOGS {
    int id PK
    string batch_id
    string source_file
    string entity_type
    int row_number
    string record_id
    string status
    text reason
    json raw_payload
    timestamptz ts
  }

  SYSTEM_STATE {
    string key PK
    json value
    timestamptz updated_at
  }
```

### Table Inventory & Integrity Rules

| Table | Role | Key Constraints & Indexes |
|---|---|---|
| `dmas` | Master DMA catalog & geometry (`boundary_is_generated` flag) | `PK(dma_id)`, `CHECK(population_est >= 0)`, `CHECK(pipe_km_est >= 0)`, `IX(zone_code)` |
| `dma_metrics` | Observed + 28d synthetic baseline + scenario overlays (`observation_ts` vs `overlay_ts`) | `FK(dma_id)`, `UQ(dma_id, ts, source)`, `IX(dma_id, ts)`, non-negative consumption/flow/inflow checks |
| `citizen_reports` | Raw + NLP-enriched complaints (`detected_language`, `cluster_id`, `inferred_duplicate_of`) | `PK(report_id)`, `IX(ts)`, `IX(resolved_dma_id)`, `IX(cluster_id)` |
| `work_orders` | Utility work orders & SLA tracking (`"null"` normalized to SQL `NULL`) | `PK(wo_id)`, `FK(dma_id)`, `IX(status)` |
| `pressure_events` | Hydraulic pressure drop events & sensor references | `PK(event_id)`, `FK(dma_id)` |
| `sensor_statuses` | Live per-DMA sensor freshness (`live`, `stale`, `offline`) | `PK(sensor_id)`, `FK(dma_id)` |
| `critical_sites` | Hospitals, clinics, and schools inside DMAs | `PK(site_id)`, `FK(dma_id)` |
| `crews` | Shift-bound crews (`shift_start`, `shift_end`, `crew_type`, `max_jobs_per_shift`) | `PK(crew_id)` |
| `landmark_gazetteer` | Multilingual landmark aliases → `dma_id` | `PK(landmark_id)`, `FK(dma_id)` |
| `cases` | Human-owned operational cases with review & assignment state | `PK(case_id)`, `FK(dma_id)`, `IX(status)` |
| `case_audit_logs` | Immutable timeline of every case & Scenario E work-order transition | `PK(id)`, `IX(case_id)`, `IX(dma_id)` |
| `ingest_logs` | Accepted/partial/rejected batch & row-level logs (PII redacted before write) | `PK(id)`, `IX(batch_id)`, `IX(status)` |
| `system_state` | Runtime `ingest_status`, `active_scenarios`, and `resilience_flags` | `PK(key)` |

---

## API Reference Summary

All routes are defined in [routes.py](backend/app/api/routes.py) and documented interactively at `/docs`.

| Access Tier | Endpoints |
|---|---|
| **Public Read-Only (`GET`)** | `/health`, `/api/v1/health`, `/metrics`, `/api/v1/metrics`, `/api/v1/auth/status`, `/api/v1/prioritization/queue`, `/api/v1/dmas`, `/api/v1/dmas/{dma_id}/metrics`, `/api/v1/cases`, `/api/v1/cases/{case_id}/audit-export`, `/api/v1/reports`, `/api/v1/work-orders`, `/api/v1/crews`, `/api/v1/ingest/logs`, `/api/v1/validation/offline`, `/api/v1/resilience/state`, `/api/v1/system/logs` |
| **Operator (`X-API-Key` = `OPERATOR_API_KEY` or `ADMIN_DEMO_KEY`)** | `POST /api/v1/auth/verify`, `POST /api/v1/cases`, `POST /api/v1/cases/{case_id}/transition`, `POST /api/v1/reports/{report_id}/resolve-dma`, `POST /api/v1/ingest/metrics`, `POST /api/v1/ingest/reports`, `POST /api/v1/scenarios/{scenario_id}/replay` |
| **Admin (`X-API-Key` = `ADMIN_DEMO_KEY`)** | `POST /api/v1/ingest/baseline`, `POST /api/v1/ingest/invalid-test`, `POST /api/v1/scenarios/reset`, `POST /api/v1/resilience/toggle` |

---

## Operational & Responsible AI Guardrails

- **No Auto-Dispatch**: `auto_dispatch_allowed` is permanently `False`. `acknowledge` does **not** bypass review; `assign`, `start_progress`, and `close` return **HTTP 409 Conflict** until an operator explicitly submits `verify_human_review`.
- **Per-DMA Stale/Offline Isolation**: In Scenario C, `DMA-GUL-014` (`stale`) and `DMA-MDP-007` (`offline`) enter `degraded_mode=True` with confidence capped `<= 0.52`, while `DMA-DHN-003` (`live` sensor) remains live even though `global_ingest_status="degraded"`.
- **No Punitive Claims or Actuation**: Never claims illegal-use verdicts, never alters customer billing, and never actuates physical valves.
- **PII Redaction & Auth**: `redact_pii()` and `sanitize_payload()` mask emails, phone numbers, and numeric IDs before writing logs or `ingest_logs`. API keys in the UI live strictly in browser `sessionStorage`.

---

## Quick Start

### Option A — Docker Compose (Single Command)

```bash
cp .env.example .env   # Set POSTGRES_PASSWORD, ADMIN_DEMO_KEY, OPERATOR_API_KEY
docker compose up --build
```

- **Frontend UI:** `http://localhost:3000`
- **Backend API & Swagger Docs:** `http://localhost:8000/docs`
- **Health Check:** `http://localhost:8000/health`

### Option B — Local Development (Without Docker)

#### 1. Backend (FastAPI + PostgreSQL)

```bash
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# Linux/Mac:          source .venv/bin/activate
pip install -r backend/requirements.txt

# Configure DATABASE_URL (Supabase or local PostgreSQL), ADMIN_DEMO_KEY, OPERATOR_API_KEY in backend/.env
cd backend
alembic upgrade head
python scripts/import_datapack.py --test-invalid --validate-offline
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

#### 2. Frontend (Next.js)

```bash
cd frontend
# Ensure frontend/.env has NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000
npm install
npm run dev
```

---

## Verification & Load Test Evidence

- **Backend Regression Suite (`pytest backend/tests -v`)**: **21/21 passed** covering RBAC, human-review workflow guardrails, all 7 crew constraint cases, PII redaction, intelligence roles, invalid ingest, Scenarios A–E, and tie-breaker **B + C together**.
- **Frontend Static Check (`npx tsc --noEmit`)**: **0 TypeScript errors**; all 8 Next.js routes verified `200 OK` across desktop (`1440px`) and mobile (`390px`) with zero horizontal overflow.
- **Concurrency Load Test (`backend/scripts/load_test.py` & `e2e_and_load_verify.py`, 120 requests @ 12 concurrency)**:
  - Isolated local server (`/api/v1/prioritization/queue`): **0.0% errors**, `83.26 RPS`, `p50: 119.32 ms`, `p95: 257.29 ms`
  - Isolated local server (`/health`): **0.0% errors**, `84.29 RPS`, `p50: 119.24 ms`, `p95: 239.28 ms`
  - Live Supabase-backed server (`/api/v1/prioritization/queue`): **0.0% errors**, `34.48 RPS`, `p50: 50.94 ms`

---

## Documentation Index

- [ARCHITECTURE.md](ARCHITECTURE.md) — End-to-end pipeline, MCDA weights, and security architecture
- [DATA_NOTE.md](DATA_NOTE.md) — 28-day baseline extension methodology, `Data_Pack` quirks, holdout separation, and limitations
- [RESPONSIBLE_AI.md](RESPONSIBLE_AI.md) — Human-review boundaries, safe language rules, and failure behavior
- [DEPLOYMENT.md](DEPLOYMENT.md) — Step-by-step Supabase PostgreSQL + Render + Vercel deployment guide
- [TEST_REPORT.md](TEST_REPORT.md) — Automated tests, offline confusion matrix, and benchmark details
