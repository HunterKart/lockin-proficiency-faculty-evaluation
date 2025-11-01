from __future__ import annotations

import asyncio

import pytest
from app.services.auth.email_change_policy import EmailChangePolicyService
from app.services.security.models import VerificationOutcome
from tests.conftest import FakeRedis


async def _allow(token: str | None, ip: str | None) -> VerificationOutcome:  # noqa: ARG001
    return VerificationOutcome(passed=True)


@pytest.mark.asyncio
async def test_first_attempt_accepted_without_verification() -> None:
    redis = FakeRedis()
    service = EmailChangePolicyService(client=redis)
    service._daily_limit = 5
    service._cooldown_seconds = 0

    result = await service.process_request(
        'user@example.com',
        ip_address='203.0.113.1',
        idempotency_key=None,
        verification_token=None,
        verify=_allow,
    )

    assert result.dispatch is True
    assert result.response.policy.accepted is True
    assert result.response.policy.attempt_index == 1
    assert result.response.policy.cooldown.active is True


@pytest.mark.asyncio
async def test_verification_required_on_third_attempt() -> None:
    redis = FakeRedis()
    service = EmailChangePolicyService(client=redis)
    service._daily_limit = 5
    service._cooldown_seconds = 0

    for _ in range(1, 3):
        await service.process_request(
            'user@example.com',
            ip_address='198.51.100.5',
            idempotency_key=None,
            verification_token=None,
            verify=_allow,
        )

    verification_seen = asyncio.Event()

    async def _verify(token: str | None, ip: str | None) -> VerificationOutcome:  # noqa: ARG001
        verification_seen.set()
        return VerificationOutcome(passed=bool(token), error=None if token else 'missing-token')

    result = await service.process_request(
        'user@example.com',
        ip_address='198.51.100.5',
        idempotency_key=None,
        verification_token='valid-token',
        verify=_verify,
    )

    assert verification_seen.is_set()
    assert result.dispatch is True
    assert result.response.policy.accepted is True
    assert result.response.policy.verification.required is True
    assert result.response.policy.verification.passed is True


@pytest.mark.asyncio
async def test_failed_verification_sets_cooldown_without_consuming() -> None:
    redis = FakeRedis()
    service = EmailChangePolicyService(client=redis)
    service._daily_limit = 5
    service._cooldown_seconds = 0

    for _ in range(1, 3):
        await service.process_request(
            'user2@example.com',
            ip_address='192.0.2.9',
            idempotency_key=None,
            verification_token=None,
            verify=_allow,
        )

    async def _fail(token: str | None, ip: str | None) -> VerificationOutcome:  # noqa: ARG001
        return VerificationOutcome(passed=False, error='missing-token')

    result = await service.process_request(
        'user2@example.com',
        ip_address='192.0.2.9',
        idempotency_key=None,
        verification_token=None,
        verify=_fail,
    )

    assert result.dispatch is False
    assert result.response.policy.accepted is False
    assert result.response.policy.cooldown.active is True
    assert result.response.policy.daily.limit_reached is False


@pytest.mark.asyncio
async def test_daily_limit_enforced() -> None:
    redis = FakeRedis()
    service = EmailChangePolicyService(client=redis)
    service._daily_limit = 3
    service._cooldown_seconds = 0

    for index in range(1, 4):
        token = 'token' if index >= 3 else None

        await service.process_request(
            'limit@example.com',
            ip_address='203.0.113.2',
            idempotency_key=None,
            verification_token=token,
            verify=_allow,
        )

    result = await service.process_request(
        'limit@example.com',
        ip_address='203.0.113.2',
        idempotency_key=None,
        verification_token='token',
        verify=_allow,
    )

    assert result.dispatch is False
    assert result.response.policy.accepted is False
    assert result.response.policy.daily.limit_reached is True


@pytest.mark.asyncio
async def test_ip_backstop_defers_requests() -> None:
    redis = FakeRedis()
    service = EmailChangePolicyService(client=redis)
    service._ip_friction_threshold = 1
    service._ip_defer_threshold = 2
    service._ip_defer_seconds = 30
    service._cooldown_seconds = 0

    await service.process_request(
        'ip@example.com',
        ip_address='198.51.100.100',
        idempotency_key=None,
        verification_token=None,
        verify=_allow,
    )

    result = await service.process_request(
        'ip@example.com',
        ip_address='198.51.100.100',
        idempotency_key=None,
        verification_token='token',
        verify=_allow,
    )

    assert result.dispatch is False
    assert result.response.policy.ip_backstop.status == 'deferred'


@pytest.mark.asyncio
async def test_idempotent_replay_returns_cached_response() -> None:
    redis = FakeRedis()
    service = EmailChangePolicyService(client=redis)
    service._daily_limit = 5
    service._cooldown_seconds = 0

    result1 = await service.process_request(
        'replay@example.com',
        ip_address='198.51.100.1',
        idempotency_key='key-123',
        verification_token=None,
        verify=_allow,
    )
    result2 = await service.process_request(
        'replay@example.com',
        ip_address='198.51.100.1',
        idempotency_key='key-123',
        verification_token=None,
        verify=_allow,
    )

    assert result1.dispatch is True
    assert result2.dispatch is False
    assert result2.idempotent_replay is True
    assert result2.response.policy.attempt_index == result1.response.policy.attempt_index
