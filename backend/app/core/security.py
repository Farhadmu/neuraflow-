from __future__ import annotations

import hmac
from typing import Optional

from fastapi import Header, HTTPException

from app.core.config import settings


def _extract_token(x_api_key: Optional[str], authorization: Optional[str]) -> Optional[str]:
    if x_api_key and x_api_key.strip():
        return x_api_key.strip()
    if authorization and authorization.strip():
        parts = authorization.strip().split(" ", 1)
        if len(parts) == 2 and parts[0].lower() == "bearer":
            return parts[1].strip()
    return None


def resolve_caller_role(
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> str:
    """
    Resolve caller RBAC role from X-API-Key or Authorization: Bearer <token>.
    Roles: 'admin', 'operator', 'anonymous'.
    """
    admin_key = settings.ADMIN_DEMO_KEY.strip()
    operator_key = settings.OPERATOR_API_KEY.strip()
    token = _extract_token(x_api_key, authorization)

    # If auth is disabled in local non-prod dev and no keys are configured
    if not settings.REQUIRE_AUTH_FOR_MUTATIONS and not admin_key and not operator_key and settings.APP_ENV != "production":
        return "admin_dev_open"

    # In production, if ADMIN_DEMO_KEY is not configured yet, fail closed on mutations
    # without crashing read-only health/dashboard startup.
    if settings.APP_ENV == "production" and not admin_key and not operator_key:
        raise HTTPException(
            status_code=503,
            detail="Server misconfigured: set ADMIN_DEMO_KEY (and optional OPERATOR_API_KEY) in Render Environment to unlock mutations.",
        )

    if not token:
        raise HTTPException(
            status_code=401,
            detail="Authentication required: supply X-API-Key or Authorization Bearer token.",
        )

    if admin_key and hmac.compare_digest(token, admin_key):
        return "admin"
    if operator_key and hmac.compare_digest(token, operator_key):
        return "operator"

    raise HTTPException(
        status_code=403,
        detail="Forbidden: invalid operator or admin credentials.",
    )


def require_operator_or_admin(
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> str:
    return resolve_caller_role(x_api_key=x_api_key, authorization=authorization)


def require_admin(
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> str:
    role = resolve_caller_role(x_api_key=x_api_key, authorization=authorization)
    if role not in ("admin", "admin_dev_open"):
        raise HTTPException(
            status_code=403,
            detail="Forbidden: admin role required for fault-injection or baseline reset.",
        )
    return role


def is_auth_configured() -> bool:
    return bool(settings.REQUIRE_AUTH_FOR_MUTATIONS or settings.ADMIN_DEMO_KEY.strip() or settings.OPERATOR_API_KEY.strip())
