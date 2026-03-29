from __future__ import annotations

import pytest
from app.models.user import User
from app.services.auth.pin_change_policy import PinChangePolicyService
from fastapi import status
from httpx import AsyncClient


async def _login_and_verify_pin(
    api_client: AsyncClient, user: User, password: str, pin: str
) -> None:
    challenge = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': password},
    )
    assert challenge.status_code == status.HTTP_202_ACCEPTED
    token = challenge.json()['pin_challenge_id']
    verify = await api_client.post(
        '/api/v1/auth/pin/verify', json={'pin_challenge_id': token, 'pin': pin}
    )
    assert verify.status_code == status.HTTP_200_OK


@pytest.mark.asyncio
async def test_pin_change_success(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
) -> None:
    user, password, pin = super_admin_user
    await _login_and_verify_pin(api_client, user, password, pin)

    # Invalid current pin => neutral 400
    bad_current = await api_client.post(
        '/api/v1/auth/pin/change',
        json={'current_pin': '000000', 'new_pin': '654321'},
    )
    if bad_current.status_code != status.HTTP_400_BAD_REQUEST:
        print('DEBUG bad_current:', bad_current.status_code, bad_current.json())
    assert bad_current.status_code == status.HTTP_400_BAD_REQUEST
    assert bad_current.json()['error']['code']

    # Success path
    ok = await api_client.post(
        '/api/v1/auth/pin/change',
        json={'current_pin': pin, 'new_pin': '654321'},
    )
    if ok.status_code != status.HTTP_200_OK:
        print('DEBUG success:', ok.status_code, ok.json())
    assert ok.status_code == status.HTTP_200_OK
    payload = ok.json()
    assert payload['changed'] is True
    assert payload['policy']['accepted'] is True


@pytest.mark.asyncio
async def test_pin_change_requires_elevated_role(
    api_client: AsyncClient,
    student_user: tuple[User, str],
) -> None:
    user, password = student_user
    login = await api_client.post(
        '/api/v1/auth/login', json={'identifier': user.email, 'password': password}
    )
    assert login.status_code == status.HTTP_200_OK

    resp = await api_client.post(
        '/api/v1/auth/pin/change', json={'current_pin': '123456', 'new_pin': '654321'}
    )
    if resp.status_code != status.HTTP_403_FORBIDDEN:
        print('DEBUG forbidden:', resp.status_code, resp.json())
    assert resp.status_code == status.HTTP_403_FORBIDDEN
    data = resp.json()
    assert data['error']['code'] == 'FORBIDDEN'


@pytest.mark.asyncio
async def test_pin_change_policy_gating_requires_verification(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
    pin_change_policy_service: PinChangePolicyService,
) -> None:
    # Force verification on first attempt
    pin_change_policy_service._verification_start = 1  # type: ignore[attr-defined]
    pin_change_policy_service._verification_end = 1  # type: ignore[attr-defined]

    user, password, pin = super_admin_user
    await _login_and_verify_pin(api_client, user, password, pin)

    resp = await api_client.post(
        '/api/v1/auth/pin/change', json={'current_pin': pin, 'new_pin': '222222'}
    )
    if resp.status_code != status.HTTP_202_ACCEPTED:
        print('DEBUG gated:', resp.status_code, resp.json())
    assert resp.status_code == status.HTTP_202_ACCEPTED
    payload = resp.json()
    assert payload['changed'] is False
    assert payload['policy']['verification']['required'] is True


@pytest.mark.asyncio
async def test_pin_change_same_as_current_rejected(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
) -> None:
    user, password, pin = super_admin_user
    await _login_and_verify_pin(api_client, user, password, pin)

    resp = await api_client.post(
        '/api/v1/auth/pin/change', json={'current_pin': pin, 'new_pin': pin}
    )
    if resp.status_code != status.HTTP_400_BAD_REQUEST:
        print('DEBUG same_as:', resp.status_code, resp.json())
    assert resp.status_code == status.HTTP_400_BAD_REQUEST
    assert resp.json()['error']['code']
