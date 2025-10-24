from __future__ import annotations

from http.cookies import SimpleCookie

import pytest
from app.api.responses import NEUTRAL_AUTH_ERROR_CODE
from app.api.v1.endpoints.auth.login import LOGIN_INPUT_ERROR_CODE, PERSISTENT_SESSION_TTL_SECONDS
from app.models.university import University
from app.models.user import User
from fastapi import status
from httpx import AsyncClient


def _extract_max_age(set_cookie_header: str) -> int | None:
    cookie = SimpleCookie()
    cookie.load(set_cookie_header)
    morsel = cookie.get('proficiency-auth')
    if morsel is None:
        return None
    max_age = morsel['max-age']
    return int(max_age) if max_age else None


def _parse_auth_cookie(set_cookie_header: str):
    cookie = SimpleCookie()
    cookie.load(set_cookie_header)
    return cookie.get('proficiency-auth')


@pytest.mark.asyncio
async def test_login_invalid_credentials_returns_neutral_error(
    api_client: AsyncClient,
    student_user: tuple[User, str],
) -> None:
    response = await api_client.post(
        '/api/v1/auth/login',
        json={
            'identifier': student_user[0].email,
            'password': 'incorrect',
        },
    )
    assert response.status_code == status.HTTP_401_UNAUTHORIZED
    payload = response.json()
    assert payload['error']['code'] == NEUTRAL_AUTH_ERROR_CODE
    assert payload['error']['message']
    assert payload['requestId']
    assert response.cookies.get('proficiency-auth') is None


@pytest.mark.asyncio
async def test_login_success_returns_role_and_cookie(
    api_client: AsyncClient,
    student_user: tuple[User, str],
    university: University,
) -> None:
    user, password = student_user

    response = await api_client.post(
        '/api/v1/auth/login',
        json={
            'identifier': user.email,
            'password': password,
        },
    )

    assert response.status_code == status.HTTP_200_OK
    assert response.json() == {'role': 'student', 'tenantId': university.id}
    set_cookie_headers = response.headers.get_list('set-cookie')
    target_header = next(
        (value for value in set_cookie_headers if value.startswith('proficiency-auth=')), ''
    )
    assert target_header
    assert _extract_max_age(target_header) is None
    morsel = _parse_auth_cookie(target_header)
    assert morsel is not None
    assert morsel['samesite'].lower() == 'lax'
    assert 'secure' in morsel.keys()
    assert 'httponly' in morsel.keys()


@pytest.mark.asyncio
async def test_login_remember_me_sets_persistent_cookie(
    api_client: AsyncClient,
    student_user: tuple[User, str],
) -> None:
    user, password = student_user

    response = await api_client.post(
        '/api/v1/auth/login',
        json={
            'identifier': user.username,
            'password': password,
            'rememberMe': True,
        },
    )

    assert response.status_code == status.HTTP_200_OK
    set_cookie_headers = response.headers.get_list('set-cookie')
    target_header = next(
        (value for value in set_cookie_headers if value.startswith('proficiency-auth=')), ''
    )
    assert target_header
    assert _extract_max_age(target_header) == PERSISTENT_SESSION_TTL_SECONDS
    morsel = _parse_auth_cookie(target_header)
    assert morsel is not None
    assert morsel['samesite'].lower() == 'lax'
    assert 'secure' in morsel.keys()
    assert 'httponly' in morsel.keys()


@pytest.mark.asyncio
async def test_login_missing_identifier_and_password_returns_validation_error(
    api_client: AsyncClient,
) -> None:
    response = await api_client.post(
        '/api/v1/auth/login',
        json={},
    )
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert payload['error']['code'] == LOGIN_INPUT_ERROR_CODE
    assert payload['error']['message'] == 'Enter your email or username and password.'
    assert payload['requestId']


@pytest.mark.asyncio
async def test_login_missing_identifier_returns_validation_error(
    api_client: AsyncClient,
) -> None:
    response = await api_client.post(
        '/api/v1/auth/login',
        json={'password': 'some-password'},
    )
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert payload['error']['code'] == LOGIN_INPUT_ERROR_CODE
    assert payload['error']['message'] == 'Enter your email or username.'
    assert payload['requestId']


@pytest.mark.asyncio
async def test_login_missing_password_returns_validation_error(
    api_client: AsyncClient,
) -> None:
    response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': 'test@example.com'},
    )
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert payload['error']['code'] == LOGIN_INPUT_ERROR_CODE
    assert payload['error']['message'] == 'Enter your password.'
    assert payload['requestId']


@pytest.mark.asyncio
async def test_login_elevated_role_requires_pin(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
) -> None:
    user, password, _pin = super_admin_user

    response = await api_client.post(
        '/api/v1/auth/login',
        json={
            'identifier': user.email,
            'password': password,
        },
    )

    assert response.status_code == status.HTTP_202_ACCEPTED
    payload = response.json()
    assert payload['pin_required'] is True
    assert payload['pin_challenge_id']
    assert response.cookies.get('proficiency-auth') is None
