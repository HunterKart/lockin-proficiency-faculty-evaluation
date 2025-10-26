from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.core.config import settings
from app.services.auth.throttling import AuthThrottlingService
from tests.conftest import FakeRedis

THRESHOLD = settings.auth_login_username_threshold
LOCKOUT_SCHEDULE = settings.auth_login_lockout_schedule_seconds


@pytest.mark.asyncio
async def test_first_lockout_triggers_after_five_failures() -> None:
    redis = FakeRedis()
    service = AuthThrottlingService(client=redis)
    user_identifier = 'user-first'

    for _ in range(THRESHOLD):
        decision = await service.register_login_failure(
            user_identifier=user_identifier,
            ip_identifier=None,
        )

    assert decision.retry_after_seconds == LOCKOUT_SCHEDULE[0]
    assert decision.failed_attempts == THRESHOLD
    assert decision.lockout_stage == 1
    assert not decision.account_locked


@pytest.mark.asyncio
async def test_second_lockout_increases_wait_duration() -> None:
    redis = FakeRedis()
    service = AuthThrottlingService(client=redis)
    user_identifier = 'user-second'

    for _ in range(THRESHOLD):
        await service.register_login_failure(user_identifier=user_identifier, ip_identifier=None)

    key = f'auth:throttle:login:user:{user_identifier}'
    redis.hash_store[key]['next_allowed_at'] = str(
        (datetime.now(tz=UTC) - timedelta(seconds=1)).timestamp()
    )

    for _ in range(THRESHOLD):
        decision = await service.register_login_failure(
            user_identifier=user_identifier,
            ip_identifier=None,
        )

    assert decision.retry_after_seconds == LOCKOUT_SCHEDULE[1]
    assert decision.lockout_stage == 2
    assert not decision.account_locked


@pytest.mark.asyncio
async def test_account_lock_after_third_lockout() -> None:
    redis = FakeRedis()
    service = AuthThrottlingService(client=redis)
    user_identifier = 'user-third'

    for cycle in range(3):
        for _ in range(THRESHOLD):
            decision = await service.register_login_failure(
                user_identifier=user_identifier,
                ip_identifier=None,
            )
        if cycle < 2:
            key = f'auth:throttle:login:user:{user_identifier}'
            redis.hash_store[key]['next_allowed_at'] = str(
                (datetime.now(tz=UTC) - timedelta(seconds=1)).timestamp()
            )

    assert decision.lock_until is not None
    assert decision.account_locked
    assert decision.lockout_stage == len(LOCKOUT_SCHEDULE)
    assert decision.retry_after_seconds is not None
    assert decision.retry_after_seconds >= LOCKOUT_SCHEDULE[-1] - 5


@pytest.mark.asyncio
async def test_quiet_window_resets_failure_streak() -> None:
    redis = FakeRedis()
    service = AuthThrottlingService(client=redis)
    user_identifier = 'user-reset'

    await service.register_login_failure(user_identifier=user_identifier, ip_identifier=None)

    key = f'auth:throttle:login:user:{user_identifier}'
    quiet_time = datetime.now(tz=UTC) - timedelta(
        seconds=settings.auth_login_username_window_seconds + 5
    )
    bucket = redis.hash_store[key]
    bucket['last_failure_at'] = str(quiet_time.timestamp())
    bucket['next_allowed_at'] = ''

    decision = await service.register_login_failure(
        user_identifier=user_identifier,
        ip_identifier=None,
    )

    assert decision.retry_after_seconds is None
    assert decision.failed_attempts == 1
    assert decision.lockout_stage is None
