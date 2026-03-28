from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from enum import Enum
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_log import AuditLog


class AuthAuditAction(str, Enum):
    LOGIN_SUCCESS = 'AUTH_LOGIN_SUCCESS'
    LOGIN_FAILURE = 'AUTH_LOGIN_FAILURE'
    ACCOUNT_LOCKED = 'AUTH_LOCKED'
    ACCOUNT_UNLOCKED = 'AUTH_UNLOCKED'
    PIN_SUCCESS = 'PIN_SUCCESS'
    PIN_FAILURE = 'PIN_FAILURE'
    PIN_CHANGE_SUCCESS = 'PIN_CHANGE_SUCCESS'
    PIN_CHANGE_FAILURE = 'PIN_CHANGE_FAILURE'
    FORGOT_PASSWORD_SENT = 'FORGOT_PASSWORD_SENT'
    RESET_SUCCESS = 'RESET_SUCCESS'
    RESET_TOKEN_USED = 'RESET_TOKEN_USED'
    RESET_TOKEN_EXPIRED = 'RESET_TOKEN_EXPIRED'


@dataclass(slots=True)
class AuditEvent:
    action: AuthAuditAction
    ip_address: str
    university_id: int | None = None
    actor_user_id: int | None = None
    target_entity: str | None = None
    target_id: int | None = None
    details: Mapping[str, Any] | None = field(default=None)


class AuthAuditLogger:
    """Helper class to append auth audit events using the ORM session."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def log(self, event: AuditEvent) -> None:
        record = AuditLog(
            action=event.action.value,
            ip_address=event.ip_address,
            university_id=event.university_id,
            actor_user_id=event.actor_user_id,
            target_entity=event.target_entity,
            target_id=event.target_id,
            details=dict(event.details) if event.details is not None else None,
        )
        self._session.add(record)
        await self._session.flush()


async def log_auth_event(session: AsyncSession, event: AuditEvent) -> None:
    """Convenience wrapper for logging a single authentication event."""

    logger = AuthAuditLogger(session)
    await logger.log(event)
