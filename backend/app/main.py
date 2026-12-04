from __future__ import annotations

import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.core.config import settings
from app.core.logging_config import log_event, setup_logging
from app.core.metrics import record_http_request
from app.db.models import DMA
from app.db.session import SessionLocal, init_db
from app.ingestion.loader import load_baseline_datapack


@asynccontextmanager
async def lifespan(app: FastAPI):
    setup_logging()
    log_event("startup", "Initializing NeuraFlow backend", env=settings.APP_ENV)
    if settings.APP_ENV == "production" and not settings.ADMIN_DEMO_KEY.strip():
        log_event(
            "startup",
            "ADMIN_DEMO_KEY is not set in production; protected mutations will fail closed (503) while read-only routes stay live.",
            level="WARNING",
        )
    try:
        init_db()
        with SessionLocal() as db:
            if db.query(DMA).count() == 0:
                load_baseline_datapack(db, reset=False, extend_history=True)
    except Exception as exc:
        log_event("startup", f"Startup DB init warning: {exc}", level="ERROR")
    yield
    log_event("shutdown", "Shutting down NeuraFlow backend")


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description=(
        "NeuraHack 2026 Water Loss & Leak Prioritization Command Platform API. "
        "Fuses Temporal/NRW Anomaly, Hydraulic Stress, Multilingual Citizen NLP, "
        "and Transparent MCDA Impact/Crew Constraints with uncertainty-aware policy guardrails."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def observability_middleware(request: Request, call_next):
    start = time.perf_counter()
    try:
        response = await call_next(request)
        elapsed_ms = (time.perf_counter() - start) * 1000.0
        record_http_request(elapsed_ms, response.status_code >= 500)
        response.headers["X-Process-Time-Ms"] = f"{elapsed_ms:.2f}"
        response.headers["X-Policy-Version"] = settings.POLICY_VERSION
        return response
    except Exception:
        elapsed_ms = (time.perf_counter() - start) * 1000.0
        record_http_request(elapsed_ms, True)
        raise


app.include_router(router)
