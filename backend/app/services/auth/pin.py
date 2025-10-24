from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from uuid import uuid4

from fastapi_users.jwt import decode_jwt, generate_jwt
from jwt import PyJWTError

from app.core.config import settings

PIN_CHALLENGE_AUDIENCE = 'auth:pin'
PIN_CHALLENGE_TTL_SECONDS = 5 * 60  # five minutes


class InvalidPinChallenge(Exception):
    """Raised when a PIN challenge token is invalid or expired."""


@dataclass(slots=True)
class PinChallengePayload:
    user_id: int
    challenge_id: str
    token_version: int


def create_pin_challenge(user_id: int, token_version: int) -> str:
    """Generate a signed challenge token for elevated-role PIN verification."""

    payload = {
        'sub': str(user_id),
        'aud': PIN_CHALLENGE_AUDIENCE,
        'cid': str(uuid4()),
        'tv': token_version,
    }
    return generate_jwt(payload, settings.secret_key, lifetime_seconds=PIN_CHALLENGE_TTL_SECONDS)


def decode_pin_challenge(token: str) -> PinChallengePayload:
    """Decode and validate the provided PIN challenge token."""

    try:
        data = decode_jwt(token, settings.secret_key, [PIN_CHALLENGE_AUDIENCE])
    except PyJWTError as exc:  # pragma: no cover - library error mapping
        raise InvalidPinChallenge from exc

    try:
        user_id = int(data['sub'])
        challenge_id = str(data['cid'])
        token_version = int(data['tv'])
    except (KeyError, TypeError, ValueError) as exc:
        raise InvalidPinChallenge from exc

    return PinChallengePayload(
        user_id=user_id,
        challenge_id=challenge_id,
        token_version=token_version,
    )
