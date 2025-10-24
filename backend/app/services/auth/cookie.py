from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi import Response

from app.services.auth.user_manager import AUTH_COOKIE_NAME, cookie_transport


def set_auth_cookie(response: Response, token: str, *, max_age: int | None) -> None:
    """Apply authentication cookie configuration to the response."""

    expires_at = None
    if max_age is not None:
        expires_at = datetime.now(tz=UTC) + timedelta(seconds=max_age)

    response.set_cookie(
        AUTH_COOKIE_NAME,
        token,
        max_age=max_age,
        expires=expires_at,
        path=cookie_transport.cookie_path,
        domain=cookie_transport.cookie_domain,
        secure=cookie_transport.cookie_secure,
        httponly=cookie_transport.cookie_httponly,
        samesite=cookie_transport.cookie_samesite,
    )
