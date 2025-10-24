from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.services.auth.throttling import (
    HARD_LOCK_AFTER,
    THROTTLE_LADDER,
    THROTTLE_STORAGE_TTL_SECONDS,
    THROTTLE_WINDOW_SECONDS,
    AuthThrottlingService,
)


class DummyRedis:
    """Minimal async Redis stub for throttling tests."""

    def __init__(self) -> None:
        self.storage: dict[str, dict[str, str]] = {}

    async def hgetall(self, key: str) -> dict[str, str]:
        return self.storage.get(key, {}).copy()

    async def hset(self, key: str, mapping: dict[str, object]) -> None:
        bucket = self.storage.setdefault(key, {})
        bucket.update({k: str(v) for k, v in mapping.items()})

    async def expire(self, key: str, ttl: int) -> None:  # pragma: no cover - noop placeholder
        bucket = self.storage.setdefault(key, {})
        bucket['_ttl'] = str(ttl)

    async def delete(self, key: str) -> None:
        self.storage.pop(key, None)


@pytest.mark.asyncio
async def test_progressive_delays_follow_ladder() -> None:
    redis = DummyRedis()
    service = AuthThrottlingService(client=redis)
    namespace = 'login'
    identifier = '1'

    delays: list[int | None] = []
    for _ in range(len(THROTTLE_LADDER)):
        state = await service.register_failure(namespace, identifier)
        delays.append(state.retry_after_seconds)

    expected = THROTTLE_LADDER
    for observed, target in zip(delays, expected, strict=True):
        assert observed is not None
        assert target - 1 <= observed <= target  # allow rounding deltas


@pytest.mark.asyncio
async def test_quiet_window_resets_ladder() -> None:
    redis = DummyRedis()
    service = AuthThrottlingService(client=redis)
    namespace = 'login'
    identifier = '2'

    await service.register_failure(namespace, identifier)

    key = f'auth:throttle:{namespace}:{identifier}'
    quiet_time = datetime.now(tz=UTC) - timedelta(seconds=THROTTLE_WINDOW_SECONDS + 5)
    bucket = redis.storage[key]
    bucket['last_failure_at'] = str(quiet_time.timestamp())

    state = await service.register_failure(namespace, identifier)
    assert state.retry_after_seconds is not None
    assert state.retry_after_seconds <= THROTTLE_LADDER[0]


@pytest.mark.asyncio
async def test_hard_lock_after_ceiling() -> None:
    redis = DummyRedis()
    service = AuthThrottlingService(client=redis)
    namespace = 'login'
    identifier = '3'

    for _ in range(HARD_LOCK_AFTER):
        state = await service.register_failure(namespace, identifier)

    assert state.locked_until is not None
    assert state.is_locked
    assert state.retry_after_seconds is not None
    assert state.retry_after_seconds >= THROTTLE_STORAGE_TTL_SECONDS - 5
