from __future__ import annotations

from fastapi import Response

from app.services.auth.user_manager import AUTH_COOKIE_NAME, cookie_transport


def set_auth_cookie(response: Response, token: str, *, max_age: int | None) -> None:
    """Apply authentication cookie configuration to the response."""

    response.set_cookie(
        AUTH_COOKIE_NAME,
        token,
        max_age=max_age,
        path=cookie_transport.cookie_path,
        domain=cookie_transport.cookie_domain,
        secure=cookie_transport.cookie_secure,
        httponly=cookie_transport.cookie_httponly,
        samesite=cookie_transport.cookie_samesite,
    )
