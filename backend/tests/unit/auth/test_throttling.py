from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.core.config import settings
from app.services.auth.throttling import AuthThrottlingService
from app.services.auth.throttling_legacy import (
    THROTTLE_LADDER,
)
from tests.conftest import FakeRedis


@pytest.mark.asyncio
async def test_progressive_delays_follow_ladder() -> None:
    redis = FakeRedis()
    service = AuthThrottlingService(client=redis)
    user_identifier = '1'

    delays: list[int | None] = []
    total_attempts = settings.auth_login_username_threshold + len(THROTTLE_LADDER)
    for _ in range(total_attempts):
        decision = await service.register_login_failure(
            user_identifier=user_identifier,
            ip_identifier=None,
        )
        delays.append(decision.retry_after_seconds)

    for index, over in enumerate(
        range(1, len(THROTTLE_LADDER) + 1), start=settings.auth_login_username_threshold
    ):
        observed = delays[index]
        expected_delay = min(
            settings.auth_login_delay_base_seconds * (over**2),
            settings.auth_login_delay_cap_seconds,
        )
        assert observed is not None
        assert expected_delay - 1 <= observed <= expected_delay


@pytest.mark.asyncio
async def test_quiet_window_resets_ladder() -> None:
    redis = FakeRedis()
    service = AuthThrottlingService(client=redis)
    user_identifier = '2'

    await service.register_login_failure(user_identifier=user_identifier, ip_identifier=None)

    key = f'auth:throttle:login:user:{user_identifier}'
    quiet_time = datetime.now(tz=UTC) - timedelta(
        seconds=settings.auth_login_username_window_seconds + 5
    )
    bucket = redis.hash_store[key]
    bucket['last_failure_at'] = str(quiet_time.timestamp())

    decision = await service.register_login_failure(
        user_identifier=user_identifier, ip_identifier=None
    )
    assert decision.retry_after_seconds is None


@pytest.mark.asyncio
async def test_hard_lock_after_ceiling() -> None:
    redis = FakeRedis()
    service = AuthThrottlingService(client=redis)
    user_identifier = '3'

    for _ in range(settings.auth_login_lock_threshold):
        decision = await service.register_login_failure(
            user_identifier=user_identifier,
            ip_identifier=None,
        )

    assert decision.lock_until is not None
    assert not decision.allowed
    assert decision.retry_after_seconds is not None
    assert decision.retry_after_seconds >= settings.auth_login_lock_duration_seconds - 5
