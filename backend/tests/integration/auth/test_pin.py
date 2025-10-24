from __future__ import annotations

import pytest
from fastapi import status
from httpx import AsyncClient

from app.api.responses import NEUTRAL_AUTH_ERROR_CODE
from app.models.university import University
from app.models.user import User


@pytest.mark.asyncio
async def test_pin_verify_success_issues_session_cookie(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
    university: University,
    throttle_service,
) -> None:
    user, password, pin = super_admin_user

    challenge_response = await api_client.post(
        '/api/v1/auth/login',
        json={
            'identifier': user.email,
            'password': password,
        },
    )
    assert challenge_response.status_code == status.HTTP_202_ACCEPTED
    challenge_token = challenge_response.json()['pin_challenge_id']

    verify_response = await api_client.post(
        '/api/v1/auth/pin/verify',
        json={
            'pin_challenge_id': challenge_token,
            'pin': pin,
        },
    )

    assert verify_response.status_code == status.HTTP_200_OK
    assert verify_response.json() == {'role': 'super_admin', 'tenantId': university.id}
    assert verify_response.cookies.get('proficiency-auth')
    reset_state = await throttle_service.get_state('pin', str(user.id))
    assert reset_state.failure_count == 0


@pytest.mark.asyncio
async def test_pin_verify_incorrect_pin_increments_throttle(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
    throttle_service,
) -> None:
    user, password, pin = super_admin_user

    challenge_response = await api_client.post(
        '/api/v1/auth/login',
        json={
            'identifier': user.email,
            'password': password,
        },
    )
    assert challenge_response.status_code == status.HTTP_202_ACCEPTED
    challenge_token = challenge_response.json()['pin_challenge_id']

    failure_response = await api_client.post(
        '/api/v1/auth/pin/verify',
        json={
            'pin_challenge_id': challenge_token,
            'pin': '000000',
        },
    )

    assert failure_response.status_code == status.HTTP_401_UNAUTHORIZED
    payload = failure_response.json()
    assert payload['error']['code'] == NEUTRAL_AUTH_ERROR_CODE

    state = await throttle_service.get_state('pin', str(user.id))
    assert state.failure_count == 1
    assert state.retry_after_seconds is not None and state.retry_after_seconds > 0


@pytest.mark.asyncio
async def test_pin_verify_success_after_prior_failures_resets_state(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
    throttle_service,
    university: University,
) -> None:
    user, password, pin = super_admin_user
    key = ('pin', str(user.id))

    await throttle_service.register_failure(*key)
    await throttle_service.register_failure(*key)

    # Allow the next attempt by simulating elapsed time.
    stored_state = throttle_service._states[key]  # type: ignore[attr-defined]
    stored_state.next_allowed_at = None
    stored_state.locked_until = None

    challenge_response = await api_client.post(
        '/api/v1/auth/login',
        json={
            'identifier': user.email,
            'password': password,
        },
    )
    challenge_token = challenge_response.json()['pin_challenge_id']

    success_response = await api_client.post(
        '/api/v1/auth/pin/verify',
        json={
            'pin_challenge_id': challenge_token,
            'pin': pin,
        },
    )

    assert success_response.status_code == status.HTTP_200_OK
    assert success_response.json() == {'role': 'super_admin', 'tenantId': university.id}
    post_state = await throttle_service.get_state(*key)
    assert post_state.failure_count == 0
