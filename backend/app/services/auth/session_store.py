"""Server-side session management helpers backed by Redis."""

from __future__ import annotations

import json
import secrets
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from redis import asyncio as redis

from app.core.config import settings
from app.models.role import RoleName
from app.services.auth.throttling import get_redis_client

SESSION_KEY_PREFIX = 'auth:session'
REFRESH_KEY_PREFIX = 'auth:refresh'
USER_SESSION_SET_PREFIX = 'auth:user_sessions'
USER_REFRESH_SET_PREFIX = 'auth:user_refresh'


def _session_key(token: str) -> str:
    return f'{SESSION_KEY_PREFIX}:{token}'


def _refresh_key(token: str) -> str:
    return f'{REFRESH_KEY_PREFIX}:{token}'


def _user_sessions_key(user_id: int) -> str:
    return f'{USER_SESSION_SET_PREFIX}:{user_id}'


def _user_refresh_key(user_id: int) -> str:
    return f'{USER_REFRESH_SET_PREFIX}:{user_id}'


def _encode_roles(role_names: Iterable[RoleName]) -> list[str]:
    return [role.value if isinstance(role, RoleName) else str(role) for role in role_names]


def _now() -> datetime:
    return datetime.now(tz=UTC)


def _to_ts(value: datetime | None) -> str:
    if value is None:
        return ''
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.isoformat()


def _from_ts(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        try:
            return datetime.fromtimestamp(float(value), tz=UTC)
        except (TypeError, ValueError):  # pragma: no cover - defensive
            return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return parsed


@dataclass(slots=True)
class SessionIssueResult:
    session_token: str
    refresh_token: str | None
    remember_me: bool
    access_expires_at: datetime
    refresh_expires_at: datetime | None


@dataclass(slots=True)
class SessionRecord:
    session_token: str
    user_id: int
    tenant_id: int
    primary_role: RoleName
    role_names: list[RoleName]
    remember_me: bool
    refresh_token: str | None
    access_expires_at: datetime
    refresh_expires_at: datetime | None
    issued_at: datetime
    last_seen_at: datetime
    token_version: int


class AuthSessionStore:
    """Simple Redis-backed store for issued access and refresh session tokens."""

    def __init__(self, client: redis.Redis | None = None) -> None:
        self._redis = client or get_redis_client()
        self._access_ttl = max(settings.auth_access_session_ttl_seconds, 60)
        self._refresh_ttl_session = max(settings.auth_session_refresh_ttl_seconds, self._access_ttl)
        self._refresh_ttl_persistent = max(
            settings.auth_persistent_session_ttl_seconds,
            self._refresh_ttl_session,
        )

    async def issue_session(
        self,
        *,
        user_id: int,
        tenant_id: int,
        primary_role: RoleName,
        role_names: Iterable[RoleName],
        remember_me: bool,
        token_version: int,
    ) -> SessionIssueResult:
        now = _now()
        session_token = secrets.token_urlsafe(48)
        refresh_token = secrets.token_urlsafe(64)
        refresh_ttl_seconds = (
            self._refresh_ttl_persistent if remember_me else self._refresh_ttl_session
        )
        access_expires_at = now + timedelta(seconds=self._access_ttl)
        refresh_expires_at = now + timedelta(seconds=refresh_ttl_seconds)

        record = {
            'user_id': user_id,
            'tenant_id': tenant_id,
            'primary_role': primary_role.value,
            'role_names': _encode_roles(role_names),
            'remember_me': remember_me,
            'refresh_token': refresh_token,
            'access_expires_at': _to_ts(access_expires_at),
            'refresh_expires_at': _to_ts(refresh_expires_at),
            'issued_at': _to_ts(now),
            'last_seen_at': _to_ts(now),
            'token_version': token_version,
        }

        await self._redis.set(
            _session_key(session_token),
            json.dumps(record),
            ex=self._session_ttl(remember_me),
        )

        refresh_record = {
            'user_id': user_id,
            'tenant_id': tenant_id,
            'token_version': token_version,
            'session_token': session_token,
            'primary_role': primary_role.value,
            'remember_me': remember_me,
        }
        await self._redis.set(
            _refresh_key(refresh_token),
            json.dumps(refresh_record),
            ex=refresh_ttl_seconds,
        )
        await self._redis.sadd(_user_refresh_key(user_id), refresh_token)
        await self._redis.expire(
            _user_refresh_key(user_id),
            self._refresh_ttl_persistent,
        )

        await self._redis.sadd(_user_sessions_key(user_id), session_token)
        await self._redis.expire(
            _user_sessions_key(user_id),
            self._refresh_ttl_persistent,
        )

        return SessionIssueResult(
            session_token=session_token,
            refresh_token=refresh_token,
            remember_me=remember_me,
            access_expires_at=access_expires_at,
            refresh_expires_at=refresh_expires_at,
        )

    async def fetch_session(self, session_token: str) -> SessionRecord | None:
        raw = await self._redis.get(_session_key(session_token))
        if raw is None:
            return None
        try:
            payload: dict[str, Any] = json.loads(raw)
        except json.JSONDecodeError:  # pragma: no cover - defensive
            await self._redis.delete(_session_key(session_token))
            return None

        role_names = [RoleName(role) for role in payload.get('role_names', [])]
        remember_me = bool(payload.get('remember_me', False))
        refresh_token = payload.get('refresh_token') or None

        return SessionRecord(
            session_token=session_token,
            user_id=int(payload['user_id']),
            tenant_id=int(payload['tenant_id']),
            primary_role=RoleName(payload['primary_role']),
            role_names=role_names,
            remember_me=remember_me,
            refresh_token=refresh_token,
            access_expires_at=_from_ts(payload.get('access_expires_at')) or _now(),
            refresh_expires_at=_from_ts(payload.get('refresh_expires_at')),
            issued_at=_from_ts(payload.get('issued_at')) or _now(),
            last_seen_at=_from_ts(payload.get('last_seen_at')) or _now(),
            token_version=int(payload.get('token_version', 1)),
        )

    async def touch_session(self, record: SessionRecord) -> SessionRecord:
        now = _now()
        record.last_seen_at = now
        record.access_expires_at = now + timedelta(seconds=self._access_ttl)
        await self._redis.set(
            _session_key(record.session_token),
            json.dumps(
                {
                    'user_id': record.user_id,
                    'tenant_id': record.tenant_id,
                    'primary_role': record.primary_role.value,
                    'role_names': _encode_roles(record.role_names),
                    'remember_me': record.remember_me,
                    'refresh_token': record.refresh_token or '',
                    'access_expires_at': _to_ts(record.access_expires_at),
                    'refresh_expires_at': _to_ts(record.refresh_expires_at),
                    'issued_at': _to_ts(record.issued_at),
                    'last_seen_at': _to_ts(record.last_seen_at),
                    'token_version': record.token_version,
                }
            ),
            ex=self._session_ttl(record.remember_me),
        )
        return record

    async def rotate_session_roles(
        self,
        record: SessionRecord,
        *,
        primary_role: RoleName,
        role_names: Iterable[RoleName],
    ) -> SessionRecord:
        record.primary_role = primary_role
        record.role_names = [
            role if isinstance(role, RoleName) else RoleName(role) for role in role_names
        ]
        await self.touch_session(record)
        return record

    async def destroy_session(self, session_token: str, *, revoke_refresh: bool = True) -> None:
        record = await self.fetch_session(session_token)
        await self._redis.delete(_session_key(session_token))
        if record is not None:
            await self._redis.srem(_user_sessions_key(record.user_id), session_token)
            if revoke_refresh and record.refresh_token:
                await self._redis.delete(_refresh_key(record.refresh_token))
                await self._redis.srem(
                    _user_refresh_key(record.user_id),
                    record.refresh_token,
                )

    async def clear_user_sessions(self, user_id: int) -> None:
        key = _user_sessions_key(user_id)
        session_tokens = await self._redis.smembers(key)
        for token in session_tokens:
            await self.destroy_session(token)
        await self._redis.delete(key)

        refresh_key = _user_refresh_key(user_id)
        refresh_tokens = await self._redis.smembers(refresh_key)
        if refresh_tokens:
            pipe = self._redis.pipeline()
            for token in refresh_tokens:
                pipe.delete(_refresh_key(token))
            await pipe.execute()
        await self._redis.delete(refresh_key)

    async def consume_refresh_token(
        self,
        refresh_token: str,
    ) -> dict[str, Any] | None:
        raw = await self._redis.get(_refresh_key(refresh_token))
        if raw is None:
            return None
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError:  # pragma: no cover - defensive
            await self._redis.delete(_refresh_key(refresh_token))
            return None

        await self._redis.delete(_refresh_key(refresh_token))
        user_id = int(payload.get('user_id', 0) or 0)
        if user_id > 0:
            await self._redis.srem(_user_refresh_key(user_id), refresh_token)
        previous_session = payload.get('session_token')
        if previous_session:
            await self._redis.delete(_session_key(previous_session))
            if user_id > 0:
                await self._redis.srem(_user_sessions_key(user_id), previous_session)

        return payload

    async def revoke_refresh_token(self, refresh_token: str) -> None:
        raw = await self._redis.get(_refresh_key(refresh_token))
        if raw:
            try:
                payload = json.loads(raw)
            except json.JSONDecodeError:  # pragma: no cover - defensive
                payload = None
        else:
            payload = None

        await self._redis.delete(_refresh_key(refresh_token))
        if payload and 'user_id' in payload:
            await self._redis.srem(
                _user_refresh_key(int(payload['user_id'])),
                refresh_token,
            )

    def _session_ttl(self, remember_me: bool) -> int:  # noqa: ARG002 - parity with legacy signature
        # Give a small grace window to allow refresh traffic to succeed while rotating tokens.
        return self._access_ttl + 120


def get_session_store() -> AuthSessionStore:
    return AuthSessionStore()
