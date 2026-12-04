# Deployment Guide — Supabase PostgreSQL + Render + Vercel (`DEPLOYMENT.md`)

## Architecture Overview

- **Database**: Supabase PostgreSQL (persistent hosted Postgres with SSL; no SQLite or ephemeral disk dependency in production)
- **Backend + AI/ML**: Render Web Service (Python FastAPI + Uvicorn + Alembic)
- **Frontend UI**: Vercel (Next.js App Router)

---

## Step 1: Provision Supabase PostgreSQL

1. Create a project at [supabase.com](https://supabase.com).
2. Open **Connect → Method: Session pooler** (IPv4 compatible for local & Render Free tier) and copy the URI with `?sslmode=require`:
   ```text
   postgresql://postgres.<project-ref>:<DB_PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
   ```

---

## Step 2: Deploy FastAPI Backend to Render

`render.yaml` is included at the repository root.

1. Push to GitHub (never commit `.env` files).
2. In [Render Dashboard](https://dashboard.render.com), select **New → Blueprint** (or **Web Service**) for `Farhadmu/NeuraFlow` (keep **Root Directory** blank).
3. Build & Start Commands:
   - **Build Command**: `pip install -r backend/requirements.txt`
   - **Start Command**: `cd backend && alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - **Health Check Path**: `/health`
4. Set **Render Environment Variables**:

| Variable | Value |
|----------|-------|
| `APP_ENV` | `production` |
| `PYTHON_VERSION` | `3.12.7` |
| `DATABASE_URL` | Your Supabase Session Pooler URI (`...?sslmode=require`) |
| `ALLOW_SQLITE_FALLBACK` | `false` |
| `DATA_PACK_DIR` | `../Data_Pack/Data_Pack` |
| `OPERATIONAL_CLOCK_UTC` | `2025-12-01T18:30:00Z` |
| `ADMIN_DEMO_KEY` | Strong secret string (min 8 chars) for Admin actions |
| `OPERATOR_API_KEY` | Strong secret string for Operator actions |
| `REQUIRE_AUTH_FOR_MUTATIONS` | `true` |
| `CORS_ORIGINS` | Your Vercel frontend URL, e.g. `https://neuraflow.vercel.app` |

*(Production validation in `config.py` enforces `ALLOW_SQLITE_FALLBACK=false`, non-SQLite `DATABASE_URL`, and `ADMIN_DEMO_KEY` >= 8 characters.)*

---

## Step 3: Deploy Next.js Frontend to Vercel

1. In [Vercel Dashboard](https://vercel.com), click **Add New → Project** and select `Farhadmu/NeuraFlow`.
2. Set **Root Directory** to `frontend`.
3. Set the **Vercel Environment Variable** (public URL ONLY — **never** put `ADMIN_DEMO_KEY` or `OPERATOR_API_KEY` in `NEXT_PUBLIC_*`!):

| Variable | Value |
|----------|-------|
| `NEXT_PUBLIC_API_BASE_URL` | Your live Render backend URL (no trailing slash) |

4. Deploy, then update `CORS_ORIGINS` on Render to your exact `https://...vercel.app` domain.

---

## Step 4: Docker Compose (Local Reproducibility)

1. Copy `.env.example` to `.env` at the repo root and set strong values for `POSTGRES_PASSWORD`, `ADMIN_DEMO_KEY`, and `OPERATOR_API_KEY`.
2. Run:
   ```bash
   docker compose up --build
   ```
