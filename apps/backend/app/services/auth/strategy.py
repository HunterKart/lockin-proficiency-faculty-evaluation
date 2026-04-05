"""Authentication strategy backed by the session store."""

from __future__ import annotations

import logging
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal

import jwt
from fastapi_users import exceptions as user_exceptions
from fastapi_users.authentication.strategy import Strategy
from fastapi_users.jwt import decode_jwt

from app.core.config import settings
from app.core.timezone import now
from app.services.auth import session_store as session_store_module
from app.services.auth.session_store import AuthSessionStore, SessionRecord

logger = logging.getLogger(__name__)


@dataclass(slots=True)
class SessionContext:
    token_type: Literal['session', 'legacy', 'none']
    token: str | None
    record: SessionRecord | None


def _default_context() -> SessionContext:
    return SessionContext(token_type='none', token=None, record=None)


_session_context: ContextVar[SessionContext | None] = ContextVar(
    'auth_session_context',
    default=None,
)


def set_session_context(context: SessionContext) -> None:
    _session_context.set(context)


def get_session_context() -> SessionContext:
    context = _session_context.get()
    if context is None:
        context = _default_context()
        _session_context.set(context)
    return context


def reset_session_context() -> None:
    _session_context.set(_default_context())


def _now() -> datetime:
    return now()


class AuthSessionStrategy(Strategy):
    """FastAPI Users strategy that validates tokens via the session store."""

    def __init__(
        self,
        *,
        session_store: AuthSessionStore | None = None,
        legacy_strategy: Strategy | None = None,
        legacy_grace_seconds: int = 0,
        refresh_threshold_seconds: int | None = None,
    ) -> None:
        self._session_store = session_store or session_store_module.get_session_store()
        self._legacy_strategy = legacy_strategy
        self._legacy_grace = max(legacy_grace_seconds, 0)
        default_threshold = max(settings.auth_access_session_ttl_seconds // 3, 60)
        self._refresh_threshold = refresh_threshold_seconds or default_threshold

    async def read_token(self, token, user_manager):  # type: ignore[override]
        reset_session_context()
        if token is None:
            return None

        record = await self._session_store.fetch_session(token)
        if record is not None:
            user, rejection = await self._user_from_record(record, token, user_manager)
            if user is None:
                if rejection is not None:
                    self._log_rejection(rejection, record)
                return None

            await self._maybe_refresh_session(record)
            set_session_context(SessionContext(token_type='session', token=token, record=record))
            return user

        user = await self._read_legacy_token(token, user_manager)
        if user is not None:
            set_session_context(SessionContext(token_type='legacy', token=token, record=None))
        return user

    async def write_token(self, user):  # type: ignore[override]
        raise NotImplementedError('Session tokens are issued via dedicated login flows.')

    async def destroy_token(self, token, user):  # type: ignore[override]
        record = await self._session_store.fetch_session(token)
        if record is not None:
            await self._session_store.destroy_session(token)

    async def _user_from_record(self, record: SessionRecord, token: str, user_manager):
        now = _now()
        if record.access_expires_at <= now:
            await self._session_store.destroy_session(token, revoke_refresh=False)
            return None, 'access_expired'

        if record.refresh_expires_at and record.refresh_expires_at <= now:
            await self._session_store.destroy_session(token)
            return None, 'refresh_expired'

        try:
            user = await user_manager.get(record.user_id)
        except user_exceptions.UserNotExists:
            await self._session_store.destroy_session(token)
            return None, 'user_missing'

        if getattr(user, 'token_version', record.token_version) != record.token_version:
            await self._session_store.destroy_session(token)
            return None, 'token_version_mismatch'

        if not await user_manager.is_auth_permitted(user):
            await self._session_store.destroy_session(token)
            return None, 'user_inactive'

        return user, None

    async def _maybe_refresh_session(self, record: SessionRecord) -> None:
        remaining = (record.access_expires_at - _now()).total_seconds()
        if remaining <= self._refresh_threshold:
            await self._session_store.touch_session(record)
            logger.debug(
                'auth_session.touch',
                extra={
                    'user_id': record.user_id,
                    'tenant_id': record.tenant_id,
                    'remember_me': record.remember_me,
                    'access_expires_at': record.access_expires_at.isoformat(),
                    'threshold_seconds': self._refresh_threshold,
                },
            )

    async def _read_legacy_token(self, token: str, user_manager):
        if self._legacy_strategy is None:
            return None

        try:
            user = await self._legacy_strategy.read_token(token, user_manager)  # type: ignore[attr-defined]
        except Exception:  # pragma: no cover - defensive
            return None

        if user is None:
            return None

        if self._legacy_grace <= 0:
            return None

        try:
            payload = decode_jwt(
                token,
                self._legacy_strategy.decode_key,  # type: ignore[attr-defined]
                self._legacy_strategy.token_audience,  # type: ignore[attr-defined]
                algorithms=[self._legacy_strategy.algorithm],  # type: ignore[attr-defined]
            )
        except jwt.PyJWTError:
            return None

        issued_at = payload.get('iat')
        if issued_at is None:
            return None

        issued = datetime.fromtimestamp(issued_at, tz=UTC)
        if _now() - issued > timedelta(seconds=self._legacy_grace):
            return None

        return user

    def _log_rejection(self, reason: str, record: SessionRecord | None) -> None:
        extra = {'reason': reason}
        if record is not None:
            extra.update(
                {
                    'user_id': record.user_id,
                    'tenant_id': record.tenant_id,
                    'remember_me': record.remember_me,
                    'token_version': record.token_version,
                    'access_expires_at': record.access_expires_at.isoformat(),
                    'refresh_expires_at': record.refresh_expires_at.isoformat()
                    if record.refresh_expires_at
                    else None,
                }
            )
        logger.info('auth_session.rejected', extra=extra)


def require_session_context() -> SessionContext:
    return get_session_context()
