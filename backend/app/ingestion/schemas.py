from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from jsonschema import Draft202012Validator, FormatChecker

from app.core.config import settings

VALID_QUALITY_FLAGS = {"ok", "estimated", "stale", "interpolated", "billing_batch"}
VALID_REPORT_CHANNELS = {"app", "call_center", "social", "ward_booth"}
VALID_REPORT_LANGUAGES = {"bn", "en", "mixed"}
VALID_WO_STATUSES = {"open", "assigned", "in_progress", "closed", "escalated"}
VALID_FEED_STATUSES = {"live", "stale", "offline"}
DMA_ID_PATTERN = re.compile(r"^DMA-[A-Z]{3}-[0-9]{3}$")


def parse_utc_timestamp(raw: Any) -> datetime:
    if isinstance(raw, datetime):
        dt = raw
    else:
        s = str(raw or "").strip()
        if not s or s.lower() == "null":
            raise ValueError("Missing or empty timestamp")
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt


def format_utc_iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    normalized = parse_utc_timestamp(dt)
    return normalized.isoformat().replace("+00:00", "Z")


def parse_optional_utc_timestamp(raw: Any) -> Optional[datetime]:
    if raw is None:
        return None
    s = str(raw).strip()
    if not s or s.lower() == "null":
        return None
    return parse_utc_timestamp(s)


def clean_nullable_str(raw: Any) -> Optional[str]:
    if raw is None:
        return None
    s = str(raw).strip()
    if not s or s.lower() == "null" or s.lower() == "nan":
        return None
    return s


def parse_optional_float(raw: Any, field_name: str) -> Optional[float]:
    if raw is None:
        return None
    s = str(raw).strip()
    if not s or s.lower() == "null" or s.lower() == "nan":
        return None
    try:
        val = float(s)
    except ValueError as exc:
        raise ValueError(f"Field '{field_name}' must be a valid number, got '{raw}'") from exc
    return val


def parse_required_float(raw: Any, field_name: str, minimum: Optional[float] = None) -> float:
    val = parse_optional_float(raw, field_name)
    if val is None:
        raise ValueError(f"Missing required numeric field '{field_name}'")
    if minimum is not None and val < minimum:
        raise ValueError(f"Field '{field_name}' must be >= {minimum}, got {val}")
    return val


def parse_quality_flags(raw: Any) -> List[str]:
    if isinstance(raw, list):
        tokens = [str(x).strip() for x in raw if str(x).strip()]
    else:
        s = clean_nullable_str(raw)
        if not s:
            raise ValueError("Missing data_quality_flags")
        tokens = [t.strip() for t in s.split("|") if t.strip()]
    if not tokens:
        raise ValueError("Empty data_quality_flags")
    invalid = [t for t in tokens if t not in VALID_QUALITY_FLAGS]
    if invalid:
        raise ValueError(
            f"Invalid data_quality_flags {invalid}; allowed={sorted(VALID_QUALITY_FLAGS)}"
        )
    return tokens


def load_json_schema(schema_name: str) -> Optional[Dict[str, Any]]:
    schema_path = settings.data_pack_path / "schemas" / f"{schema_name}.schema.json"
    if not schema_path.exists():
        return None
    with open(schema_path, "r", encoding="utf-8") as fh:
        return json.load(fh)


def validate_against_schema(payload: Dict[str, Any], schema_name: str) -> Tuple[bool, Optional[str]]:
    schema = load_json_schema(schema_name)
    if not schema:
        return True, None
    validator = Draft202012Validator(schema, format_checker=FormatChecker())
    errors = sorted(validator.iter_errors(payload), key=lambda e: e.path)
    if errors:
        first = errors[0]
        path_str = ".".join(str(p) for p in first.path) or "<root>"
        return False, f"Schema validation failed at {path_str}: {first.message}"
    return True, None
