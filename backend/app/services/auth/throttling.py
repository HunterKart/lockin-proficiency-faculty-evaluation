"""Throttling service for authentication flows using Redis."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import lru_cache

from redis import asyncio as redis

from app.core.config import settings

THROTTLE_KEY_PREFIX = 'auth:throttle'
THROTTLE_WINDOW_SECONDS = 60 * 60  # 60-minute quiet period resets ladder
THROTTLE_STORAGE_TTL_SECONDS = 24 * 60 * 60  # Hard 24-hour ceiling

THROTTLE_LADDER = [15, 30, 180, 1800]  # seconds (15s, 30s, 3m, 30m)
HARD_LOCK_AFTER = len(THROTTLE_LADDER) + 1  # Lock on the 5th failure within window

RESET_EMAIL_HOURLY_LIMIT = 3
RESET_EMAIL_DAILY_LIMIT = 10
RESET_EMAIL_HOURLY_TTL_SECONDS = 60 * 60
RESET_EMAIL_DAILY_TTL_SECONDS = 24 * 60 * 60
RESET_EMAIL_NAMESPACE = 'reset-email'


@lru_cache(1)
def get_redis_client() -> redis.Redis:
    """Create a cached Redis client from configuration."""

    if settings.redis_url:
        return redis.from_url(settings.redis_url, decode_responses=True)
    return redis.Redis(
        host=settings.redis_host,
        port=settings.redis_port,
        password=settings.redis_password,
        db=settings.redis_db,
        decode_responses=True,
    )


def throttle_key(namespace: str, identifier: str) -> str:
    """Compose a namespaced throttle key for Redis."""

    return f'{THROTTLE_KEY_PREFIX}:{namespace}:{identifier}'


@dataclass
class ThrottleState:
    failure_count: int = 0
    next_allowed_at: datetime | None = None
    locked_until: datetime | None = None

    @property
    def is_locked(self) -> bool:
        if self.locked_until is None:
            return False
        return datetime.now(tz=UTC) < self.locked_until

    @property
    def retry_after_seconds(self) -> int | None:
        if self.next_allowed_at is None:
            return None
        now = datetime.now(tz=UTC)
        delta = int((self.next_allowed_at - now).total_seconds())
        return max(delta, 0)

    def is_allowed(self) -> bool:
        if self.is_locked:
            return False
        wait = self.retry_after_seconds
        return wait is None or wait <= 0


class AuthThrottlingService:
    """Encapsulates throttle checks for login and PIN verification."""

    def __init__(self, client: redis.Redis | None = None) -> None:
        self._redis = client or get_redis_client()

    async def get_state(self, namespace: str, identifier: str) -> ThrottleState:
        """Retrieve the current throttle state without mutating it."""

        key = throttle_key(namespace, identifier)
        raw = await self._redis.hgetall(key)
        if not raw:
            return ThrottleState()

        return ThrottleState(
            failure_count=int(raw.get('count', 0)),
            next_allowed_at=self._parse_ts(raw.get('next_allowed_at')),
            locked_until=self._parse_ts(raw.get('locked_until')),
        )

    async def register_failure(self, namespace: str, identifier: str) -> ThrottleState:
        """Record a failed attempt and return the updated throttling state."""

        key = throttle_key(namespace, identifier)
        now = datetime.now(tz=UTC)
        raw = await self._redis.hgetall(key)

        if raw:
            last_failure_at = self._parse_ts(raw.get('last_failure_at'))
            count = int(raw.get('count', 0))
            locked_until = self._parse_ts(raw.get('locked_until'))

            if locked_until and now < locked_until:
                # Already hard-locked; maintain existing state.
                return ThrottleState(
                    failure_count=count,
                    next_allowed_at=locked_until,
                    locked_until=locked_until,
                )

            if last_failure_at and (now - last_failure_at) > timedelta(
                seconds=THROTTLE_WINDOW_SECONDS
            ):
                count = 0
        else:
            count = 0

        count += 1

        if count >= HARD_LOCK_AFTER:
            locked_until = now + timedelta(seconds=THROTTLE_STORAGE_TTL_SECONDS)
            next_allowed_at = locked_until
        else:
            delay_seconds = THROTTLE_LADDER[min(count, len(THROTTLE_LADDER)) - 1]
            next_allowed_at = now + timedelta(seconds=delay_seconds)
            locked_until = None

        await self._redis.hset(
            key,
            mapping={
                'count': count,
                'last_failure_at': str(now.timestamp()),
                'next_allowed_at': str(next_allowed_at.timestamp()) if next_allowed_at else '',
                'locked_until': str(locked_until.timestamp()) if locked_until else '',
            },
        )
        await self._redis.expire(key, THROTTLE_STORAGE_TTL_SECONDS)

        return ThrottleState(
            failure_count=count, next_allowed_at=next_allowed_at, locked_until=locked_until
        )

    async def reset(self, namespace: str, identifier: str) -> None:
        """Clear throttle state after a successful attempt."""

        key = throttle_key(namespace, identifier)
        await self._redis.delete(key)

    @staticmethod
    def _parse_ts(value: str | None) -> datetime | None:
        if not value:
            return None
        try:
            return datetime.fromtimestamp(float(value), tz=UTC)
        except (ValueError, TypeError):  # pragma: no cover - defensive
            return None

    async def register_reset_email_request(self, user_id: int) -> bool:
        """Increment reset-email counters if limits allow the send."""

        identifier = str(user_id)
        hourly_key = throttle_key(f'{RESET_EMAIL_NAMESPACE}:1h', identifier)
        daily_key = throttle_key(f'{RESET_EMAIL_NAMESPACE}:24h', identifier)

        current_hourly, current_daily = await self._fetch_reset_email_counts(hourly_key, daily_key)
        if current_hourly >= RESET_EMAIL_HOURLY_LIMIT or current_daily >= RESET_EMAIL_DAILY_LIMIT:
            return False

        pipe = self._redis.pipeline()
        pipe.incr(hourly_key)
        pipe.expire(hourly_key, RESET_EMAIL_HOURLY_TTL_SECONDS)
        pipe.incr(daily_key)
        pipe.expire(daily_key, RESET_EMAIL_DAILY_TTL_SECONDS)
        await pipe.execute()
        return True

    async def _fetch_reset_email_counts(self, hourly_key: str, daily_key: str) -> tuple[int, int]:
        hourly_raw, daily_raw = await self._redis.mget(hourly_key, daily_key)
        hourly = int(hourly_raw or 0)
        daily = int(daily_raw or 0)
        return hourly, daily


def get_auth_throttling_service() -> AuthThrottlingService:
    """Dependency helper for constructing a throttling service."""

    return AuthThrottlingService()
