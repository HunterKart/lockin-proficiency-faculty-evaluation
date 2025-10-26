from __future__ import annotations

from http.cookies import SimpleCookie

import pytest
from app.api.responses import NEUTRAL_AUTH_ERROR_CODE
from app.api.v1.endpoints.auth.login import LOGIN_INPUT_ERROR_CODE
from app.core.config import settings
from app.models.university import University
from app.models.user import User
from fastapi import status
from httpx import AsyncClient

REFRESH_COOKIE_NAME = 'proficiency-refresh'


def _extract_max_age(set_cookie_header: str, name: str = 'proficiency-auth') -> int | None:
    cookie = SimpleCookie()
    cookie.load(set_cookie_header)
    morsel = cookie.get(name)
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
async def test_login_succeeds_immediately_after_single_failure(
    api_client: AsyncClient,
    student_user: tuple[User, str],
) -> None:
    user, password = student_user

    failure_response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': 'wrong-pass'},
    )
    assert failure_response.status_code == status.HTTP_401_UNAUTHORIZED
    assert 'Retry-After' not in failure_response.headers

    success_response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': password},
    )
    assert success_response.status_code == status.HTTP_200_OK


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
    assert response.json() == {
        'role': 'student',
        'tenantId': university.id,
        'redirectPath': '/dashboard/student',
    }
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
    # Persistent cookie should be expired for non-remember sessions
    refresh_header = next(
        (value for value in set_cookie_headers if value.startswith(f'{REFRESH_COOKIE_NAME}=')),
        '',
    )
    assert refresh_header
    refresh_cookie = SimpleCookie()
    refresh_cookie.load(refresh_header)
    refresh_morsel = refresh_cookie.get(REFRESH_COOKIE_NAME)
    assert refresh_morsel is not None
    assert refresh_morsel['max-age'] == ''
    assert refresh_morsel['expires'] == ''
    assert response.headers['Cache-Control'] == 'no-store'
    assert response.headers['Pragma'] == 'no-cache'
    assert 'Cookie' in response.headers['Vary']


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
    payload = response.json()
    assert payload['redirectPath'] == '/dashboard/student'
    set_cookie_headers = response.headers.get_list('set-cookie')
    target_header = next(
        (value for value in set_cookie_headers if value.startswith('proficiency-auth=')), ''
    )
    assert target_header
    assert _extract_max_age(target_header) == settings.auth_access_session_ttl_seconds
    morsel = _parse_auth_cookie(target_header)
    assert morsel is not None
    assert morsel['samesite'].lower() == 'lax'
    assert 'secure' in morsel.keys()
    assert 'httponly' in morsel.keys()
    refresh_header = next(
        (value for value in set_cookie_headers if value.startswith(f'{REFRESH_COOKIE_NAME}=')),
        '',
    )
    assert refresh_header
    refresh_cookie = SimpleCookie()
    refresh_cookie.load(refresh_header)
    remember_morsel = refresh_cookie.get(REFRESH_COOKIE_NAME)
    assert remember_morsel is not None
    assert int(remember_morsel['max-age']) == settings.auth_persistent_session_ttl_seconds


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


@pytest.mark.asyncio
async def test_login_switching_accounts_updates_session_context(
    api_client: AsyncClient,
    student_user: tuple[User, str],
    faculty_user: tuple[User, str],
) -> None:
    student, student_password = student_user
    faculty, faculty_password = faculty_user

    first_login = await api_client.post(
        '/api/v1/auth/login',
        json={
            'identifier': student.email,
            'password': student_password,
        },
    )
    assert first_login.status_code == status.HTTP_200_OK

    student_session = await api_client.get('/api/v1/auth/session')
    assert student_session.status_code == status.HTTP_200_OK
    assert student_session.json()['role'] == 'student'

    second_login = await api_client.post(
        '/api/v1/auth/login',
        json={
            'identifier': faculty.email,
            'password': faculty_password,
        },
    )
    assert second_login.status_code == status.HTTP_200_OK

    faculty_session = await api_client.get('/api/v1/auth/session')
    assert faculty_session.status_code == status.HTTP_200_OK
    assert faculty_session.json()['role'] == 'faculty'
