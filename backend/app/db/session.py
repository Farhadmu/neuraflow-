from __future__ import annotations

import logging
import time
from contextlib import contextmanager
from typing import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.db.models import Base

logger = logging.getLogger(__name__)


def _build_engine(database_url: str) -> Engine:
    is_sqlite = database_url.startswith("sqlite")
    kwargs = {"pool_pre_ping": True}
    if is_sqlite:
        kwargs["connect_args"] = {"check_same_thread": False}
    else:
        kwargs["pool_size"] = 5
        kwargs["max_overflow"] = 10
        kwargs["pool_recycle"] = 300
    return create_engine(database_url, **kwargs)


def create_configured_engine() -> Engine:
    url = settings.DATABASE_URL
    if settings.APP_ENV == "production" and url.startswith("sqlite"):
        raise RuntimeError(
            "SQLite is forbidden in production. Configure DATABASE_URL to point to Supabase PostgreSQL."
        )
    engine = _build_engine(url)
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return engine
    except Exception as exc:
        if settings.ALLOW_SQLITE_FALLBACK and settings.APP_ENV != "production":
            logger.warning(
                "PostgreSQL unavailable (%s); using local fallback because ALLOW_SQLITE_FALLBACK=true",
                exc,
            )
            fallback_url = f"sqlite:///{(settings.data_pack_path.parent / 'local_dev.db').as_posix()}"
            return _build_engine(fallback_url)
        logger.warning("Database connection check failed on startup: %s", exc)
        return engine


engine: Engine = create_configured_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def init_db() -> None:
    Base.metadata.create_all(bind=engine)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def check_db_health(retries: int = 2, delay_sec: float = 0.25) -> tuple[bool, str | None]:
    last_err: str | None = None
    for attempt in range(retries + 1):
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            return True, None
        except Exception as exc:
            last_err = str(exc)
            if attempt < retries:
                time.sleep(delay_sec)
    return False, last_err


@contextmanager
def session_scope() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
