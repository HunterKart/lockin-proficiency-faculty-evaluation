from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import uuid4

from fastapi_users.jwt import decode_jwt, generate_jwt
from jwt import PyJWTError

from app.core.config import settings
from app.core.timezone import now

ACCESS_TICKET_AUDIENCE = 'manual-signup:access'
PENDING_SIGNUP_AUDIENCE = 'manual-signup:pending'


class InvalidAccessTicket(Exception):
    """Raised when a manual signup access ticket is invalid or expired."""


class InvalidPendingSignupToken(Exception):
    """Raised when a manual signup pending token is invalid or expired."""


@dataclass(slots=True)
class AccessTicketPayload:
    registration_code_id: int
    university_id: int
    role: str
    ticket_id: str


@dataclass(slots=True)
class PendingSignupPayload:
    user_id: int
    university_id: int
    token_id: str


def create_access_ticket(
    registration_code_id: int, university_id: int, role: str
) -> tuple[str, datetime]:
    payload = {
        'sub': str(registration_code_id),
        'aud': ACCESS_TICKET_AUDIENCE,
        'uid': university_id,
        'role': role,
        'jti': str(uuid4()),
    }
    token = generate_jwt(
        payload,
        settings.secret_key,
        lifetime_seconds=settings.manual_signup_ticket_ttl_seconds,
    )
    return token, now() + timedelta(seconds=settings.manual_signup_ticket_ttl_seconds)


def decode_access_ticket(token: str) -> AccessTicketPayload:
    try:
        data = decode_jwt(token, settings.secret_key, [ACCESS_TICKET_AUDIENCE])
    except PyJWTError as exc:  # pragma: no cover - library error mapping
        raise InvalidAccessTicket from exc

    try:
        registration_code_id = int(data['sub'])
        university_id = int(data['uid'])
        role = str(data['role'])
        ticket_id = str(data['jti'])
    except (KeyError, TypeError, ValueError) as exc:
        raise InvalidAccessTicket from exc

    return AccessTicketPayload(
        registration_code_id=registration_code_id,
        university_id=university_id,
        role=role,
        ticket_id=ticket_id,
    )


def create_pending_signup_token(user_id: int, university_id: int) -> tuple[str, datetime]:
    payload = {
        'sub': str(user_id),
        'aud': PENDING_SIGNUP_AUDIENCE,
        'uid': university_id,
        'jti': str(uuid4()),
    }
    token = generate_jwt(
        payload,
        settings.secret_key,
        lifetime_seconds=settings.manual_signup_pending_cookie_ttl_seconds,
    )
    return token, now() + timedelta(seconds=settings.manual_signup_pending_cookie_ttl_seconds)


def decode_pending_signup_token(token: str) -> PendingSignupPayload:
    try:
        data = decode_jwt(token, settings.secret_key, [PENDING_SIGNUP_AUDIENCE])
    except PyJWTError as exc:  # pragma: no cover - library error mapping
        raise InvalidPendingSignupToken from exc

    try:
        user_id = int(data['sub'])
        university_id = int(data['uid'])
        token_id = str(data['jti'])
    except (KeyError, TypeError, ValueError) as exc:
        raise InvalidPendingSignupToken from exc

    return PendingSignupPayload(
        user_id=user_id,
        university_id=university_id,
        token_id=token_id,
    )


__all__ = [
    'ACCESS_TICKET_AUDIENCE',
    'AccessTicketPayload',
    'InvalidAccessTicket',
    'InvalidPendingSignupToken',
    'PENDING_SIGNUP_AUDIENCE',
    'PendingSignupPayload',
    'create_access_ticket',
    'create_pending_signup_token',
    'decode_access_ticket',
    'decode_pending_signup_token',
]
