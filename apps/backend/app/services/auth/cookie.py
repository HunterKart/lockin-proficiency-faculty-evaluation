from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi import Response

from app.core.config import settings
from app.core.timezone import ensure_timezone, now
from app.services.auth.user_manager import (
    AUTH_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    cookie_transport,
)

NO_STORE_HEADER_VALUE = 'no-store'
PRAGMA_HEADER_VALUE = 'no-cache'
MANUAL_SIGNUP_COOKIE_NAME = 'manual_signup_token'
MANUAL_SIGNUP_COOKIE_PATH = '/api/v1/public/manual-signup'


def set_auth_cookie(
    response: Response,
    token: str,
    *,
    max_age: int | None,
    expires_at: datetime | None = None,
) -> None:
    """Apply authentication cookie configuration to the response."""

    expires_value = expires_at
    if expires_value is None and max_age is not None:
        expires_value = now() + timedelta(seconds=max_age)
    if expires_value is not None:
        expires_value = ensure_timezone(expires_value, UTC)

    response.set_cookie(
        AUTH_COOKIE_NAME,
        token,
        max_age=max_age,
        expires=expires_value,
        path=cookie_transport.cookie_path,
        domain=cookie_transport.cookie_domain,
        secure=cookie_transport.cookie_secure,
        httponly=cookie_transport.cookie_httponly,
        samesite=cookie_transport.cookie_samesite,
    )


def expire_auth_cookie(response: Response) -> None:
    """Expire the auth cookie using the configured transport attributes."""

    response.set_cookie(
        AUTH_COOKIE_NAME,
        '',
        max_age=0,
        path=cookie_transport.cookie_path,
        domain=cookie_transport.cookie_domain,
        secure=cookie_transport.cookie_secure,
        httponly=cookie_transport.cookie_httponly,
        samesite=cookie_transport.cookie_samesite,
    )


def set_refresh_cookie(
    response: Response,
    token: str,
    *,
    expires_at: datetime | None,
    max_age: int | None = None,
) -> None:
    """Set the refresh cookie that backs silent auth renewals."""

    resolved_expires = ensure_timezone(expires_at, UTC) if expires_at is not None else None
    resolved_max_age = max_age
    if expires_at is not None and max_age is None:
        resolved_max_age = int((resolved_expires - now()).total_seconds())

    response.set_cookie(
        REFRESH_COOKIE_NAME,
        token,
        max_age=resolved_max_age,
        expires=resolved_expires,
        path=cookie_transport.cookie_path,
        domain=cookie_transport.cookie_domain,
        secure=cookie_transport.cookie_secure,
        httponly=cookie_transport.cookie_httponly,
        samesite=cookie_transport.cookie_samesite,
    )


def expire_refresh_cookie(response: Response) -> None:
    """Explicitly expire the refresh cookie."""

    response.set_cookie(
        REFRESH_COOKIE_NAME,
        '',
        max_age=0,
        path=cookie_transport.cookie_path,
        domain=cookie_transport.cookie_domain,
        secure=cookie_transport.cookie_secure,
        httponly=cookie_transport.cookie_httponly,
        samesite=cookie_transport.cookie_samesite,
    )


def set_manual_signup_cookie(
    response: Response,
    token: str,
    *,
    max_age: int | None,
    expires_at: datetime | None = None,
) -> None:
    """Set the pending manual-signup cookie."""

    expires_value = expires_at
    if expires_value is None and max_age is not None:
        expires_value = now() + timedelta(seconds=max_age)
    if expires_value is not None:
        expires_value = ensure_timezone(expires_value, UTC)

    response.set_cookie(
        MANUAL_SIGNUP_COOKIE_NAME,
        token,
        max_age=max_age,
        expires=expires_value,
        path=MANUAL_SIGNUP_COOKIE_PATH,
        domain=settings.auth_cookie_domain,
        secure=settings.auth_cookie_secure,
        httponly=True,
        samesite='lax',
    )


def expire_manual_signup_cookie(response: Response) -> None:
    """Expire the pending manual-signup cookie."""

    response.set_cookie(
        MANUAL_SIGNUP_COOKIE_NAME,
        '',
        max_age=0,
        path=MANUAL_SIGNUP_COOKIE_PATH,
        domain=settings.auth_cookie_domain,
        secure=settings.auth_cookie_secure,
        httponly=True,
        samesite='lax',
    )


def apply_no_store_headers(response: Response) -> None:
    """Ensure authenticated responses are not cached."""

    response.headers['Cache-Control'] = NO_STORE_HEADER_VALUE
    response.headers['Pragma'] = PRAGMA_HEADER_VALUE
    vary = response.headers.get('Vary')
    if vary:
        if 'Cookie' not in vary:
            response.headers['Vary'] = f'{vary}, Cookie'
    else:
        response.headers['Vary'] = 'Cookie'
