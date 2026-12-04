from __future__ import annotations

from pathlib import Path
from typing import List

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_ROOT = Path(__file__).resolve().parents[2]
WORKSPACE_ROOT = BACKEND_ROOT.parent


def _default_data_pack_dir() -> str:
    candidates = [
        WORKSPACE_ROOT / "Data_Pack" / "Data_Pack",
        BACKEND_ROOT / "Data_Pack" / "Data_Pack",
        BACKEND_ROOT / "Data_Pack",
        Path("/app/Data_Pack/Data_Pack"),
        Path("/app/Data_Pack"),
    ]
    for c in candidates:
        if c.exists() and (c / "samples").exists():
            return str(c)
    return str(WORKSPACE_ROOT / "Data_Pack" / "Data_Pack")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_ENV: str = "development"
    APP_NAME: str = "NeuraFlow Water Loss & Leak Prioritization API"
    APP_VERSION: str = "1.1.0"
    POLICY_VERSION: str = "fusion-policy-v1.3"
    MODEL_VERSION: str = "mcda-hydraulic-v1.2"

    DATABASE_URL: str = "postgresql://postgres:postgres@localhost:5432/neurahack"
    ALLOW_SQLITE_FALLBACK: bool = False

    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"
    DATA_PACK_DIR: str = Field(default_factory=_default_data_pack_dir)
    OPERATIONAL_CLOCK_UTC: str = "2025-12-01T18:30:00Z"

    # Security / RBAC keys (never expose via NEXT_PUBLIC_*)
    ADMIN_DEMO_KEY: str = ""
    OPERATOR_API_KEY: str = ""
    REQUIRE_AUTH_FOR_MUTATIONS: bool = True

    @property
    def cors_origins_list(self) -> List[str]:
        raw = self.CORS_ORIGINS.strip()
        if not raw:
            return ["*"]
        if raw.startswith("["):
            import json
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    return [str(x).strip().rstrip("/") for x in parsed if str(x).strip()]
            except Exception:
                pass
        return [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]

    @property
    def data_pack_path(self) -> Path:
        p = Path(self.DATA_PACK_DIR)
        if not p.is_absolute():
            p = (BACKEND_ROOT / p).resolve()
        return p

    @field_validator("DATABASE_URL")
    @classmethod
    def normalize_postgres_url(cls, v: str) -> str:
        if v.startswith("postgres://"):
            return "postgresql+psycopg2://" + v[len("postgres://"):]
        if v.startswith("postgresql://"):
            return "postgresql+psycopg2://" + v[len("postgresql://"):]
        return v

    @model_validator(mode="after")
    def validate_production_constraints(self) -> "Settings":
        if self.APP_ENV == "production":
            if self.ALLOW_SQLITE_FALLBACK:
                raise ValueError("ALLOW_SQLITE_FALLBACK must be false in production.")
            if self.DATABASE_URL.startswith("sqlite"):
                raise ValueError("SQLite DATABASE_URL is forbidden in production.")
        return self


settings = Settings()
