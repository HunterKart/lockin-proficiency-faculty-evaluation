from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime

from app.core.config import settings
from app.core.timezone import ensure_timezone, now

OTP_CODE_LENGTH = 6


def generate_otp_code() -> str:
    """Return a zero-padded 6-digit OTP code."""

    return f'{secrets.randbelow(10**OTP_CODE_LENGTH):0{OTP_CODE_LENGTH}d}'


def hash_otp_code(code: str) -> str:
    """Hash an OTP code using a keyed digest."""

    normalized = code.strip()
    return hmac.new(
        settings.secret_key.encode('utf-8'),
        normalized.encode('utf-8'),
        hashlib.sha256,
    ).hexdigest()


def verify_otp_code(code: str, expected_hash: str) -> bool:
    """Constant-time OTP verification against the stored hash."""

    if not expected_hash:
        return False
    candidate = hash_otp_code(code)
    return hmac.compare_digest(candidate, expected_hash)


def is_expired(expires_at: datetime | None) -> bool:
    """Return True when the expiry timestamp has passed."""

    if expires_at is None:
        return True
    current = now()
    if expires_at.tzinfo is None:
        return current.replace(tzinfo=None) >= expires_at
    return current >= ensure_timezone(expires_at)


def is_locked(locked_until: datetime | None) -> bool:
    """Return True when a lockout window is still active."""

    if locked_until is None:
        return False
    current = now()
    if locked_until.tzinfo is None:
        return current.replace(tzinfo=None) < locked_until
    return current < ensure_timezone(locked_until)


__all__ = [
    'OTP_CODE_LENGTH',
    'generate_otp_code',
    'hash_otp_code',
    'is_expired',
    'is_locked',
    'verify_otp_code',
]
