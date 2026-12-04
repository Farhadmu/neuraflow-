# NeuraFlow — Water Loss & Leak Prioritization Command Platform (NeuraHack 2026)

**Build. Fuse. Prioritize. Deploy. Observe.**

NeuraFlow is an end-to-end decision-support platform for water utility operations centers (modeled for WASA-style urban DMA networks). It ingests imperfect multi-stream telemetry, extends short starter baselines transparently, fuses 4 independent AI/ML intelligence roles through an uncertainty-aware policy engine, enforces human-in-the-loop crew dispatch guardrails, and supports live replay of all five competition scenarios (A–E) plus failure resilience modes.

## Key Capabilities

- **5-Module Modular Intelligence Pipeline**:
  1. **Role 1 — Temporal & NRW Anomaly (`role1_temporal.py`)**: 28-day baseline comparison, apparent loss (`inflow_kl - metered_consumption_kl`), tabular upper CUSUM drift detection, and `scikit-learn` Isolation Forest multivariate outlier scoring. Distinguishes physical leaks, billing-batch artifacts, heat demand surges, and combined heat+leak stress.
  2. **Role 2 — Hydraulic & Operational Stress (`role2_hydraulic.py`)**: Per-DMA pressure drop severity, sensor `feed_status` (`live`/`stale`/`offline`) + staleness delay (isolated per DMA from global ingest status), and open work-order SLA/age pressure.
  3. **Role 3 — Citizen Report NLP (`role3_nlp.py`)**: Multilingual Bangla (`bn`), English (`en`), and Banglish (`mixed`) script & lexicon detection, TF-IDF character n-gram + canonical token clustering/deduplication, landmark-to-DMA gazetteer matching with ambiguity flagging, and viral burst dampening.
  4. **Role 4 — Transparent MCDA Impact & Crew-Constrained Ranker (`role4_impact.py`)**: Deterministic linear multi-criteria ranking with explicit factor contributions, real shift-window + `max_jobs_per_shift` + crew-type compatibility (`crew_scheduler.py`), evidence-coverage confidence, and simplified `fallback_rule_ranker`.
  5. **Role 5 — Evidence Fusion & Uncertainty Policy Engine (`role5_fusion.py`)**: Resolves signal conflicts (e.g., report flood vs flat metrics → verification-first), caps confidence and enters per-DMA degraded mode on stale/offline sensors, produces bilingual English + Bangla alerts bound strictly to stored metrics, and never auto-dispatches crews.
- **Bangla-first Operator Command UI (Next.js 15 + TypeScript + Tailwind v4 + shadcn/ui + Recharts + Leaflet)**:
  - Bangla is the default language, English is one click away; all copy is short and written for non-technical operators.
  - Dashboard (`/`): "Act now" hero card for the riskiest area, KPI tiles, risk bar chart, problem-type donut, and a priority list. Each row opens a detail sheet with four tabs: plain-language summary, evidence from the 4 AI roles, a factor-by-factor score breakdown, and crew eligibility. The sheet also shows the Bangla alert with copy and text-to-speech.
  - Map (`/map`): Leaflet map of DMAs colored by risk, with critical-site and citizen-report layers.
  - Areas (`/areas`): night-flow, supply-vs-billed and apparent-loss charts per DMA. Generated history is clearly shaded. A drawer lists sensors and critical sites.
  - Cases (`/cases`): workflow overview, case cards, crew capacity panel, and a case sheet with a stepper, the guided "next step", action dialogs, the audit timeline and JSON export. Guarded actions stay locked until a human verifies the case.
  - Citizen reports (`/reports`): category and language charts, search and filter, a bottom drawer to submit a report, and a dialog to resolve an ambiguous area.
  - Demo scenarios (`/scenarios`): scenarios A–E plus "B + C together", a before/after comparison chart and table, a reset confirmation, fault-injection switches and the invalid-ingest test.
  - System (`/system`): health, AI role runtime chart, offline accuracy ring, confusion matrix, per-class metrics, ingest log and a live system-log sheet.
  - How to use (`/guide`): 4-step guide, glossary and FAQ.
  - Onboarding product tour: starts automatically on the first visit and can be replayed from the `?` menu. Supports keyboard navigation (← → Esc).
  - Light/dark theme, responsive mobile layout, and an operator/admin login dialog. The API key is kept only in `sessionStorage`.

## Quick Start (Docker Compose — Single Command)

```bash
cp .env.example .env   # Set POSTGRES_PASSWORD, ADMIN_DEMO_KEY, OPERATOR_API_KEY
docker compose up --build
```
- Frontend UI: `http://localhost:3000`
- Backend API & Swagger Docs: `http://localhost:8000/docs`
- Health Check: `http://localhost:8000/health`

## Local Development (Without Docker)

### 1. Backend (FastAPI + PostgreSQL)
```bash
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# Linux/Mac: source .venv/bin/activate
pip install -r backend/requirements.txt
cp backend/.env.example backend/.env
# Configure DATABASE_URL in backend/.env (Supabase PostgreSQL or local PostgreSQL)
cd backend
alembic upgrade head
python scripts/import_datapack.py --test-invalid --validate-offline
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (Next.js)
```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

## Documentation Index

- [ARCHITECTURE.md](ARCHITECTURE.md) — System architecture (`ingest → roles → fusion → app → monitoring`), API reference, and database schema.
- [DATA_NOTE.md](DATA_NOTE.md) — Baseline extension methodology, Data_Pack quirks, assumptions, and holdout separation.
- [RESPONSIBLE_AI.md](RESPONSIBLE_AI.md) — Human-review boundaries, safe language guardrails, false-positive analysis, and failure behavior.
- [DEPLOYMENT.md](DEPLOYMENT.md) — Supabase PostgreSQL, Render backend, and Vercel frontend deployment & exact environment variables.
- [TEST_REPORT.md](TEST_REPORT.md) — Observed unit/integration, scenario, frontend build, and concurrency load-test results.
