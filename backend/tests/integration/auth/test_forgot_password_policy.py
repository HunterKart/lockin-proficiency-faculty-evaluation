from __future__ import annotations

import asyncio

import pytest
from app.core.rate_limiter import limiter
from app.main import app
from app.services.auth.forgot_policy import (
    ForgotPasswordPolicyService,
    get_forgot_password_policy_service,
)
from tests.conftest import FakeRedis


@pytest.mark.asyncio
async def test_forgot_password_envelope(api_client) -> None:
    response = await api_client.post(
        '/api/v1/auth/forgot-password', json={'email': 'demo@example.com'}
    )

    assert response.status_code == 202
    payload = response.json()
    assert payload['message']
    assert payload['policy']['accepted'] is True
    assert payload['policy']['cooldown']['active'] is True
    assert payload['policy']['verification']['required'] is False


@pytest.mark.asyncio
async def test_verification_and_daily_limit_flow(api_client) -> None:
    service = ForgotPasswordPolicyService(client=FakeRedis())
    assert hasattr(service._redis, 'hget')  # ensure test double supports idempotency
    service._cooldown_seconds = 0
    app.dependency_overrides[get_forgot_password_policy_service] = lambda: service
    limiter.reset()
    service._verification_start = 3
    service._verification_end = 10
    service._ip_friction_threshold = float('inf')
    service._ip_defer_threshold = float('inf')
    service._ip_allowlist = ()

    try:
        base_headers = {'X-Forwarded-For': '198.51.100.200'}

        for _ in range(1, 3):
            response = await api_client.post(
                '/api/v1/auth/forgot-password',
                json={'email': 'flow@example.com'},
                headers=base_headers,
            )
            assert response.status_code == 202
            body = response.json()
            assert body['policy']['accepted'] is True
            await asyncio.sleep(1.2)

        # Third attempt should trigger human verification.
        response = await api_client.post(
            '/api/v1/auth/forgot-password',
            json={
                'email': 'flow@example.com',
                'verificationToken': 'test-token',
            },
            headers=base_headers,
        )
        assert response.status_code == 202
        policy = response.json()['policy']
        assert policy['verification']['required'] is True
        assert policy['verification']['passed'] is True

        await asyncio.sleep(1.2)
        limiter.reset()

        # Exhaust remaining attempts to reach daily limit.
        for attempt in range(4, 7):
            payload = {
                'email': 'flow@example.com',
                'verificationToken': 'test-token',
            }
            headers = base_headers.copy()
            if attempt == 6:
                headers['X-Forwarded-For'] = '198.51.100.201'
            response = await api_client.post(
                '/api/v1/auth/forgot-password', json=payload, headers=headers
            )
            assert response.status_code == 202
            policy = response.json()['policy']
            if attempt < 6:
                assert policy['accepted'] is True
            else:
                assert policy['accepted'] is False
                assert policy['daily']['limitReached'] is True
            await asyncio.sleep(1.2)
    finally:
        app.dependency_overrides.pop(get_forgot_password_policy_service, None)
