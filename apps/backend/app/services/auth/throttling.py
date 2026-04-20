"""Throttling service for authentication flows using Redis."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import Any

from redis import asyncio as redis

from app.core.config import settings
from app.core.timezone import ensure_timezone
from app.core.timezone import now as tz_now

THROTTLE_KEY_PREFIX = 'auth:throttle'
RESET_EMAIL_HOURLY_LIMIT = 3
RESET_EMAIL_DAILY_LIMIT = 10
RESET_EMAIL_HOURLY_TTL_SECONDS = 60 * 60
RESET_EMAIL_DAILY_TTL_SECONDS = 24 * 60 * 60
RESET_EMAIL_NAMESPACE = 'reset-email'

LOGIN_NAMESPACE = 'login'
PIN_NAMESPACE = 'pin'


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


@dataclass(slots=True)
class ThrottleDecision:
    """Decision returned when evaluating throttling constraints."""

    allowed: bool
    retry_after_seconds: int | None = None
    lock_until: datetime | None = None
    sources: dict[str, Any] | None = None
    failed_attempts: int | None = None
    lockout_stage: int | None = None
    lockout_stage_limit: int | None = None
    lockout_duration_seconds: int | None = None
    account_locked: bool = False


class AuthThrottlingService:
    """Encapsulates throttle checks for login and PIN verification."""

    def __init__(self, client: redis.Redis | None = None) -> None:
        self._redis = client or get_redis_client()
        self._username_window = settings.auth_login_username_window_seconds
        self._username_threshold = settings.auth_login_username_threshold
        self._ip_window = settings.auth_login_ip_window_seconds
        self._ip_threshold = settings.auth_login_ip_threshold
        self._delay_base = settings.auth_login_delay_base_seconds
        self._delay_cap = settings.auth_login_delay_cap_seconds
        self._lock_duration = settings.auth_login_lock_duration_seconds
        schedule = settings.auth_login_lockout_schedule_seconds or [self._lock_duration]
        self._lockout_schedule = schedule
        self._max_lockouts = max(len(schedule), 1)

    async def evaluate_login(
        self,
        *,
        user_identifier: str | None,
        ip_identifier: str | None,
    ) -> ThrottleDecision:
        """Return the throttling state without mutating counters."""

        current_time = tz_now()
        lock_until = None
        retry_after_seconds = 0
        sources: dict[str, Any] = {}
        failed_attempts: int | None = None
        lockout_stage: int | None = None
        lockout_stage_limit: int | None = self._max_lockouts
        lockout_duration_seconds: int | None = None
        account_locked = False

        if user_identifier:
            entry: dict[str, Any] = {}
            lock_until = await self._read_lock(user_identifier, current_time)
            if lock_until:
                wait_seconds = max(int((lock_until - current_time).total_seconds()), 0)
                retry_after_seconds = max(retry_after_seconds, wait_seconds)
                entry['retry_after'] = wait_seconds
                entry['lock_until'] = lock_until.isoformat()
                account_locked = True
            user_state = await self._read_window_state(f'{LOGIN_NAMESPACE}:user', user_identifier)
            if user_state:
                count = int(user_state.get('count', 0) or 0)
                if count:
                    entry['count'] = count
                    failed_attempts = count
                next_allowed_at = None
                if user_state.get('next_allowed_at'):
                    next_allowed_at = self._parse_ts(user_state['next_allowed_at'])
                if next_allowed_at and next_allowed_at > current_time:
                    delta = int((next_allowed_at - current_time).total_seconds())
                    retry_after_seconds = max(retry_after_seconds, delta)
                    entry['retry_after'] = max(int(entry.get('retry_after', 0) or 0), delta)
                parsed_stage = int(user_state.get('lockout_stage', 0) or 0)
                if parsed_stage:
                    entry['lockout_stage'] = parsed_stage
                    lockout_stage = parsed_stage
                parsed_stage_limit = int(
                    user_state.get('lockout_stage_limit', self._max_lockouts) or self._max_lockouts
                )
                if parsed_stage_limit:
                    entry['lockout_stage_limit'] = parsed_stage_limit
                    lockout_stage_limit = parsed_stage_limit
                parsed_duration = int(user_state.get('lockout_duration_seconds', 0) or 0)
                if parsed_duration:
                    entry['lockout_duration_seconds'] = parsed_duration
                    lockout_duration_seconds = parsed_duration
                account_locked_flag = str(user_state.get('account_locked', '')).lower() in {
                    '1',
                    'true',
                }
                if account_locked_flag:
                    entry['account_locked'] = True
                    account_locked = True
            if entry:
                sources['username'] = entry

        if ip_identifier:
            ip_state = await self._read_window_state('login:ip', ip_identifier)
            if ip_state and ip_state['next_allowed_at']:
                next_allowed_at = self._parse_ts(ip_state['next_allowed_at'])
                if next_allowed_at and next_allowed_at > current_time:
                    delta = int((next_allowed_at - current_time).total_seconds())
                    retry_after_seconds = max(retry_after_seconds, delta)
                    sources['ip'] = {
                        'retry_after': delta,
                        'count': int(ip_state.get('count', 0) or 0),
                    }

        return ThrottleDecision(
            allowed=(lock_until is None and retry_after_seconds <= 0),
            retry_after_seconds=retry_after_seconds or None,
            lock_until=lock_until,
            sources=sources or None,
            failed_attempts=failed_attempts,
            lockout_stage=lockout_stage,
            lockout_stage_limit=lockout_stage_limit,
            lockout_duration_seconds=lockout_duration_seconds,
            account_locked=account_locked,
        )

    async def register_login_failure(
        self,
        *,
        user_identifier: str | None,
        ip_identifier: str | None,
    ) -> ThrottleDecision:
        """Register a failed login attempt and return the new throttling state."""

        current_time = tz_now()
        retry_after_seconds = 0
        lock_until = None
        sources: dict[str, Any] = {}
        failed_attempts: int | None = None
        lockout_stage: int | None = None
        lockout_stage_limit: int | None = self._max_lockouts
        lockout_duration_seconds: int | None = None
        account_locked = False

        if user_identifier:
            (
                retry_after_seconds,
                lock_until,
                user_state,
            ) = await self._update_username_window(
                user_identifier,
                current_time,
                retry_after_seconds,
            )
            if user_state:
                entry = sources.setdefault('username', {})
                entry.update(user_state)
                failed_attempts = user_state.get('count') or failed_attempts
                lockout_stage = user_state.get('lockout_stage') or lockout_stage
                lockout_stage_limit = user_state.get('lockout_stage_limit') or lockout_stage_limit
                lockout_duration_seconds = (
                    user_state.get('lockout_duration_seconds') or lockout_duration_seconds
                )
                account_locked = bool(user_state.get('account_locked'))

        if ip_identifier:
            retry_after_seconds, ip_state = await self._update_ip_window(
                ip_identifier,
                current_time,
                retry_after_seconds,
            )
            if ip_state:
                sources['ip'] = ip_state

        if lock_until:
            wait_seconds = max(int((lock_until - current_time).total_seconds()), 0)
            retry_after_seconds = max(retry_after_seconds, wait_seconds)
            entry = sources.setdefault('username', {})
            entry['lock_until'] = lock_until.isoformat()
            entry['retry_after'] = max(int(entry.get('retry_after', 0) or 0), wait_seconds)
            account_locked = True

        return ThrottleDecision(
            allowed=lock_until is None and retry_after_seconds <= 0,
            retry_after_seconds=retry_after_seconds or None,
            lock_until=lock_until,
            sources=sources or None,
            failed_attempts=failed_attempts,
            lockout_stage=lockout_stage,
            lockout_stage_limit=lockout_stage_limit,
            lockout_duration_seconds=lockout_duration_seconds,
            account_locked=account_locked,
        )

    async def reset_login(self, user_identifier: str, ip_identifier: str | None = None) -> None:
        """Clear per-user (and optional IP) login throttling counters."""

        await self._redis.delete(throttle_key(f'{LOGIN_NAMESPACE}:user', user_identifier))
        await self._redis.delete(throttle_key(f'{LOGIN_NAMESPACE}:lock', user_identifier))
        if ip_identifier:
            await self._redis.delete(throttle_key(f'{LOGIN_NAMESPACE}:ip', ip_identifier))

    async def register_pin_failure(self, identifier: str) -> ThrottleDecision:
        state = await self._legacy_register_failure(PIN_NAMESPACE, identifier)
        return ThrottleDecision(
            allowed=state.is_allowed(),
            retry_after_seconds=state.retry_after_seconds,
            lock_until=state.locked_until,
        )

    async def get_pin_state(self, identifier: str) -> ThrottleDecision:
        state = await self._legacy_get_state(PIN_NAMESPACE, identifier)
        return ThrottleDecision(
            allowed=state.is_allowed(),
            retry_after_seconds=state.retry_after_seconds,
            lock_until=state.locked_until,
        )

    async def reset_pin(self, identifier: str) -> None:
        await self._legacy_reset(PIN_NAMESPACE, identifier)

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

    # -- Internal helpers -------------------------------------------------

    async def _update_username_window(
        self,
        identifier: str,
        now: datetime,
        retry_after_seconds: int,
    ) -> tuple[int, datetime | None, dict[str, Any] | None]:
        key = throttle_key(f'{LOGIN_NAMESPACE}:user', identifier)
        raw = await self._redis.hgetall(key)
        count = int(raw.get('count', 0) or 0)
        last_failure_at = self._parse_ts(raw.get('last_failure_at'))

        if last_failure_at and (now - last_failure_at) > timedelta(seconds=self._username_window):
            count = 0

        count += 1
        threshold = self._username_threshold
        lockout_stage_limit = self._max_lockouts
        lockout_triggered = count % threshold == 0
        lockout_stage = (count // threshold) if lockout_triggered else 0
        lockout_duration_seconds = 0
        next_allowed_at: datetime | None = None
        lock_until: datetime | None = None
        account_locked = False

        if lockout_triggered:
            stage_index = min(lockout_stage, lockout_stage_limit)
            schedule_index = max(stage_index - 1, 0)
            lockout_duration_seconds = self._lockout_schedule[
                min(
                    schedule_index,
                    len(self._lockout_schedule) - 1,
                )
            ]
            if stage_index >= lockout_stage_limit:
                lock_until = await self._activate_account_lock(
                    identifier, now, lockout_duration_seconds
                )
                account_locked = True
                wait_seconds = max(int((lock_until - now).total_seconds()), 0)
                retry_after_seconds = max(retry_after_seconds, wait_seconds)
            else:
                next_allowed_at = now + timedelta(seconds=lockout_duration_seconds)
                retry_after_seconds = max(retry_after_seconds, lockout_duration_seconds)

        mapping = {
            'count': count,
            'last_failure_at': str(now.timestamp()),
            'next_allowed_at': str(next_allowed_at.timestamp()) if next_allowed_at else '',
            'lockout_stage': str(lockout_stage),
            'lockout_stage_limit': str(lockout_stage_limit),
            'lockout_duration_seconds': str(lockout_duration_seconds),
            'account_locked': '1' if account_locked else '0',
        }
        await self._redis.hset(key, mapping=mapping)
        ttl_seconds = max(self._username_window + self._delay_cap, self._lock_duration)
        await self._redis.expire(key, ttl_seconds)

        details: dict[str, Any] = {
            'count': count,
            'delay': lockout_duration_seconds if next_allowed_at else 0,
            'threshold': threshold,
        }
        if lockout_stage:
            details['lockout_stage'] = lockout_stage
            details['lockout_stage_limit'] = lockout_stage_limit
            details['lockout_duration_seconds'] = lockout_duration_seconds
            details['account_locked'] = account_locked

        return retry_after_seconds, lock_until, details

    async def _update_ip_window(
        self,
        identifier: str,
        now: datetime,
        retry_after_seconds: int,
    ) -> tuple[int, dict[str, Any] | None]:
        key = throttle_key(f'{LOGIN_NAMESPACE}:ip', identifier)
        raw = await self._redis.hgetall(key)
        count = int(raw.get('count', 0) or 0)
        last_failure_at = self._parse_ts(raw.get('last_failure_at'))

        if last_failure_at and (now - last_failure_at) > timedelta(seconds=self._ip_window):
            count = 0

        count += 1

        over_threshold = max(count - self._ip_threshold, 0)
        delay_seconds = 0
        next_allowed_at: datetime | None = None
        if over_threshold > 0:
            delay_seconds = min(self._delay_base * (over_threshold**2), self._delay_cap)
            next_allowed_at = now + timedelta(seconds=delay_seconds)
            retry_after_seconds = max(retry_after_seconds, delay_seconds)

        mapping = {
            'count': count,
            'last_failure_at': str(now.timestamp()),
            'next_allowed_at': str(next_allowed_at.timestamp()) if next_allowed_at else '',
        }
        await self._redis.hset(key, mapping=mapping)
        ttl_seconds = self._ip_window + self._delay_cap
        await self._redis.expire(key, ttl_seconds)

        details = {
            'count': count,
            'delay': delay_seconds,
            'threshold': self._ip_threshold,
        }

        return retry_after_seconds, details

    async def _read_lock(self, identifier: str, now: datetime) -> datetime | None:
        lock_key = throttle_key(f'{LOGIN_NAMESPACE}:lock', identifier)
        raw = await self._redis.get(lock_key)
        if not raw:
            return None

        locked_until = self._parse_ts(raw)
        if locked_until and locked_until > now:
            return locked_until
        await self._redis.delete(lock_key)
        return None

    async def _activate_account_lock(
        self,
        identifier: str,
        now: datetime,
        duration_seconds: int,
    ) -> datetime:
        existing_lock = await self._read_lock(identifier, now)
        if existing_lock:
            return existing_lock

        lock_key = throttle_key(f'{LOGIN_NAMESPACE}:lock', identifier)
        duration = max(duration_seconds, 1)
        lock_until = now + timedelta(seconds=duration)
        await self._redis.setex(lock_key, duration, str(lock_until.timestamp()))
        return lock_until

    async def _read_window_state(self, namespace: str, identifier: str) -> dict[str, Any]:
        return await self._redis.hgetall(throttle_key(namespace, identifier))

    def _progressive_delay(self, over_threshold: int) -> int:
        # Quadratic backoff yields 15, 60, 135, 240, ... seconds (with base 15)
        return self._delay_base * (over_threshold**2)

    async def _legacy_get_state(self, namespace: str, identifier: str):
        # Placeholder for PIN throttling compatibility; import lazily to avoid cycle.
        from .throttling_legacy import legacy_get_state  # type: ignore

        return await legacy_get_state(self._redis, namespace, identifier)

    async def _legacy_register_failure(self, namespace: str, identifier: str):
        from .throttling_legacy import legacy_register_failure  # type: ignore

        return await legacy_register_failure(self._redis, namespace, identifier)

    async def _legacy_reset(self, namespace: str, identifier: str) -> None:
        from .throttling_legacy import legacy_reset  # type: ignore

        await legacy_reset(self._redis, namespace, identifier)

    async def _fetch_reset_email_counts(self, hourly_key: str, daily_key: str) -> tuple[int, int]:
        hourly_raw, daily_raw = await self._redis.mget(hourly_key, daily_key)
        hourly = int(hourly_raw or 0)
        daily = int(daily_raw or 0)
        return hourly, daily

    @staticmethod
    def _parse_ts(value: str | None) -> datetime | None:
        if not value:
            return None
        try:
            parsed = datetime.fromtimestamp(float(value), tz=UTC)
        except (ValueError, TypeError):  # pragma: no cover - defensive
            return None
        return ensure_timezone(parsed)


def get_auth_throttling_service() -> AuthThrottlingService:
    """Dependency helper for constructing a throttling service."""

    return AuthThrottlingService()
