from __future__ import annotations

from http.cookies import SimpleCookie

import pytest
from app.api.responses import NEUTRAL_AUTH_ERROR_CODE
from app.core.config import settings
from app.models.university import University
from app.models.user import User
from fastapi import status
from httpx import AsyncClient

AUTH_COOKIE_NAME = 'proficiency-auth'
REFRESH_COOKIE_NAME = 'proficiency-refresh'


def _cookie_header(headers: list[str], cookie_name: str) -> str:
    return next((header for header in headers if header.startswith(f'{cookie_name}=')), '')


def _cookie_morsel(set_cookie_header: str, cookie_name: str):
    cookie = SimpleCookie()
    cookie.load(set_cookie_header)
    return cookie.get(cookie_name)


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
    assert verify_response.json() == {
        'role': 'platform_admin',
        'tenantId': university.id,
        'redirectPath': '/dashboard/super-admin',
    }
    assert verify_response.cookies.get('proficiency-auth')
    set_cookie_headers = verify_response.headers.get_list('set-cookie')
    auth_cookie = _cookie_morsel(
        _cookie_header(set_cookie_headers, AUTH_COOKIE_NAME),
        AUTH_COOKIE_NAME,
    )
    refresh_cookie = _cookie_morsel(
        _cookie_header(set_cookie_headers, REFRESH_COOKIE_NAME),
        REFRESH_COOKIE_NAME,
    )
    assert auth_cookie is not None
    assert refresh_cookie is not None
    assert auth_cookie['max-age'] == ''
    assert refresh_cookie['max-age'] == ''
    reset_state = await throttle_service.get_pin_state(str(user.id))
    assert reset_state.retry_after_seconds in (None, 0)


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

    state = await throttle_service.get_pin_state(str(user.id))
    assert state.retry_after_seconds is not None and state.retry_after_seconds > 0


@pytest.mark.asyncio
async def test_pin_verify_success_after_prior_failures_resets_state(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
    throttle_service,
    university: University,
) -> None:
    user, password, pin = super_admin_user
    key = str(user.id)

    await throttle_service.register_pin_failure(key)
    await throttle_service.register_pin_failure(key)

    # Allow the next attempt by simulating elapsed time.
    stored_state = throttle_service._pin_states[key]  # type: ignore[attr-defined]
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
    assert success_response.json() == {
        'role': 'platform_admin',
        'tenantId': university.id,
        'redirectPath': '/dashboard/super-admin',
    }
    post_state = await throttle_service.get_pin_state(key)
    assert post_state.retry_after_seconds in (None, 0)


@pytest.mark.asyncio
async def test_pin_verify_remember_me_sets_persistent_cookies(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
) -> None:
    user, password, pin = super_admin_user

    challenge_response = await api_client.post(
        '/api/v1/auth/login',
        json={
            'identifier': user.email,
            'password': password,
            'rememberMe': True,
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
    set_cookie_headers = verify_response.headers.get_list('set-cookie')
    auth_cookie = _cookie_morsel(
        _cookie_header(set_cookie_headers, AUTH_COOKIE_NAME),
        AUTH_COOKIE_NAME,
    )
    refresh_cookie = _cookie_morsel(
        _cookie_header(set_cookie_headers, REFRESH_COOKIE_NAME),
        REFRESH_COOKIE_NAME,
    )
    assert auth_cookie is not None
    assert refresh_cookie is not None
    assert auth_cookie['max-age'] == str(settings.auth_access_session_ttl_seconds)
    assert refresh_cookie['max-age'] == str(settings.auth_persistent_session_ttl_seconds)
    assert auth_cookie['expires']
    assert refresh_cookie['expires']
