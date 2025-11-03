"""Legacy throttling helpers retained for PIN verification flows."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from redis import asyncio as redis

from app.core.config import settings
from app.core.timezone import ensure_timezone
from app.core.timezone import now as tz_now
from app.services.auth.throttling import throttle_key

THROTTLE_WINDOW_SECONDS = settings.auth_pin_verify_window_seconds
THROTTLE_STORAGE_TTL_SECONDS = settings.auth_pin_verify_storage_ttl_seconds

# Ladder of delays per consecutive failure. Defaults align to previous behavior.
THROTTLE_LADDER = settings.auth_pin_verify_ladder_seconds or [15, 30, 180, 1800]
HARD_LOCK_AFTER = len(THROTTLE_LADDER) + 1


@dataclass
class LegacyThrottleState:
    failure_count: int = 0
    next_allowed_at: datetime | None = None
    locked_until: datetime | None = None

    def is_allowed(self) -> bool:
        current_time = tz_now()
        if self.locked_until and current_time < self.locked_until:
            return False
        if self.next_allowed_at and current_time < self.next_allowed_at:
            return False
        return True

    @property
    def retry_after_seconds(self) -> int | None:
        if not self.next_allowed_at:
            return None
        delta = int((self.next_allowed_at - tz_now()).total_seconds())
        return max(delta, 0)


async def legacy_get_state(
    client: redis.Redis,
    namespace: str,
    identifier: str,
) -> LegacyThrottleState:
    key = throttle_key(namespace, identifier)
    raw = await client.hgetall(key)
    if not raw:
        return LegacyThrottleState()

    return LegacyThrottleState(
        failure_count=int(raw.get('count', 0)),
        next_allowed_at=_parse_ts(raw.get('next_allowed_at')),
        locked_until=_parse_ts(raw.get('locked_until')),
    )


async def legacy_register_failure(
    client: redis.Redis,
    namespace: str,
    identifier: str,
) -> LegacyThrottleState:
    key = throttle_key(namespace, identifier)
    current_time = tz_now()
    raw = await client.hgetall(key)

    if raw:
        last_failure_at = _parse_ts(raw.get('last_failure_at'))
        count = int(raw.get('count', 0))
        locked_until = _parse_ts(raw.get('locked_until'))

        if locked_until and current_time < locked_until:
            return LegacyThrottleState(
                failure_count=count,
                next_allowed_at=locked_until,
                locked_until=locked_until,
            )

        if last_failure_at and (current_time - last_failure_at) > timedelta(
            seconds=THROTTLE_WINDOW_SECONDS
        ):
            count = 0
    else:
        count = 0

    count += 1

    if count >= HARD_LOCK_AFTER:
        locked_until = current_time + timedelta(seconds=THROTTLE_STORAGE_TTL_SECONDS)
        next_allowed_at = locked_until
    else:
        delay_seconds = THROTTLE_LADDER[min(count, len(THROTTLE_LADDER)) - 1]
        next_allowed_at = current_time + timedelta(seconds=delay_seconds)
        locked_until = None

    await client.hset(
        key,
        mapping={
            'count': count,
            'last_failure_at': str(current_time.timestamp()),
            'next_allowed_at': str(next_allowed_at.timestamp()) if next_allowed_at else '',
            'locked_until': str(locked_until.timestamp()) if locked_until else '',
        },
    )
    await client.expire(key, THROTTLE_STORAGE_TTL_SECONDS)

    return LegacyThrottleState(
        failure_count=count,
        next_allowed_at=next_allowed_at,
        locked_until=locked_until,
    )


async def legacy_reset(client: redis.Redis, namespace: str, identifier: str) -> None:
    key = throttle_key(namespace, identifier)
    await client.delete(key)


def _parse_ts(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromtimestamp(float(value), tz=UTC)
    except (ValueError, TypeError):  # pragma: no cover - defensive
        return None
    return ensure_timezone(parsed)
