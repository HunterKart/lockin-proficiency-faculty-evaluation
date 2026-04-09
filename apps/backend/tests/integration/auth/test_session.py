from __future__ import annotations

from datetime import UTC, datetime
from http.cookies import SimpleCookie

import pytest
from app.models.user import User
from fastapi import status
from httpx import AsyncClient
from tests.integration.auth.test_login import _parse_auth_cookie

REFRESH_COOKIE_NAME = 'proficiency-refresh'


@pytest.mark.asyncio
async def test_session_requires_authentication(api_client: AsyncClient) -> None:
    api_client.cookies.clear()
    response = await api_client.get('/api/v1/auth/session')
    assert response.status_code == status.HTTP_401_UNAUTHORIZED
    assert response.headers.get_list('set-cookie') == []


@pytest.mark.asyncio
async def test_session_returns_user_context(
    api_client: AsyncClient,
    student_user: tuple[User, str],
    session_store_instance,
) -> None:
    api_client.cookies.clear()
    user, password = student_user

    login_response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': password},
    )
    assert login_response.status_code == status.HTTP_200_OK

    cookie_header = next(
        (
            value
            for value in login_response.headers.get_list('set-cookie')
            if value.startswith('proficiency-auth=')
        ),
        '',
    )
    morsel = _parse_auth_cookie(cookie_header)
    assert morsel is not None

    # Debug: ensure session stored
    stored = await session_store_instance.fetch_session(morsel.value)
    assert stored is not None
    assert stored.access_expires_at > datetime.now(tz=UTC)
    assert stored.token_version == student_user[0].token_version
    assert api_client.cookies.get('proficiency-auth') == morsel.value
    response = await api_client.get(
        '/api/v1/auth/session',
        headers={'Cookie': f'proficiency-auth={morsel.value}'},
    )
    assert response.status_code == status.HTTP_200_OK, response.json()

    payload = response.json()
    assert payload == {
        'userId': user.id,
        'role': 'student',
        'tenantId': user.university_id,
        'redirectPath': '/dashboard/student',
    }
    assert response.headers['Cache-Control'] == 'no-store'
    assert response.headers['Pragma'] == 'no-cache'
    assert 'Cookie' in response.headers['Vary']
    api_client.cookies.clear()


@pytest.mark.asyncio
async def test_logout_clears_session_cookie(
    api_client: AsyncClient,
    student_user: tuple[User, str],
) -> None:
    api_client.cookies.clear()
    user, password = student_user

    login_response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': password},
    )
    assert login_response.status_code == status.HTTP_200_OK
    assert any(
        header.startswith('proficiency-auth=')
        for header in login_response.headers.get_list('set-cookie')
    )

    cookie_header = next(
        (
            value
            for value in login_response.headers.get_list('set-cookie')
            if value.startswith('proficiency-auth=')
        ),
        '',
    )
    morsel = _parse_auth_cookie(cookie_header)
    assert morsel is not None
    assert api_client.cookies.get('proficiency-auth') == morsel.value

    logout_response = await api_client.post('/api/v1/auth/logout')
    assert logout_response.status_code == status.HTTP_204_NO_CONTENT
    logout_cookies = logout_response.headers.get_list('set-cookie')
    assert any(
        header.startswith('proficiency-auth=') and 'Max-Age=0' in header
        for header in logout_cookies
    ), 'Expected logout to expire the auth cookie.'
    assert any(
        header.startswith(f'{REFRESH_COOKIE_NAME}=') and 'Max-Age=0' in header
        for header in logout_cookies
    ), 'Expected logout to expire the refresh cookie.'
    remaining_cookie = api_client.cookies.get('proficiency-auth')
    assert remaining_cookie in (None, ''), 'Cookie jar should be cleared after logout.'

    session_response = await api_client.get('/api/v1/auth/session')
    assert session_response.status_code == status.HTTP_401_UNAUTHORIZED
    api_client.cookies.clear()


@pytest.mark.asyncio
async def test_session_refreshes_access_cookie_from_refresh_token(
    api_client: AsyncClient,
    student_user: tuple[User, str],
) -> None:
    api_client.cookies.clear()
    user, password = student_user

    login_response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': password, 'rememberMe': True},
    )
    assert login_response.status_code == status.HTTP_200_OK
    auth_cookie_header = next(
        (
            value
            for value in login_response.headers.get_list('set-cookie')
            if value.startswith('proficiency-auth=')
        ),
        '',
    )
    refresh_cookie_header = next(
        (
            value
            for value in login_response.headers.get_list('set-cookie')
            if value.startswith(f'{REFRESH_COOKIE_NAME}=')
        ),
        '',
    )
    assert auth_cookie_header and refresh_cookie_header
    auth_cookie = _parse_auth_cookie(auth_cookie_header)
    assert auth_cookie is not None
    original_auth_value = auth_cookie.value

    remember_cookie = SimpleCookie()
    remember_cookie.load(refresh_cookie_header)
    refresh_value = remember_cookie[REFRESH_COOKIE_NAME].value

    # Simulate expired access cookie
    api_client.cookies.set(REFRESH_COOKIE_NAME, refresh_value)
    api_client.cookies.pop('proficiency-auth', None)

    response = await api_client.get('/api/v1/auth/session')
    assert response.status_code == status.HTTP_200_OK
    assert response.json()['redirectPath'] == '/dashboard/student'
    refresh_auth_header = next(
        (
            value
            for value in response.headers.get_list('set-cookie')
            if value.startswith('proficiency-auth=')
        ),
        '',
    )
    assert refresh_auth_header
    refreshed_cookie = _parse_auth_cookie(refresh_auth_header)
    assert refreshed_cookie is not None
    assert refreshed_cookie.value != original_auth_value

    refreshed_refresh_header = next(
        (
            value
            for value in response.headers.get_list('set-cookie')
            if value.startswith(f'{REFRESH_COOKIE_NAME}=')
        ),
        '',
    )
    assert refreshed_refresh_header
    assert 'Max-Age' in refreshed_refresh_header
    assert response.headers['Cache-Control'] == 'no-store'
    assert 'Cookie' in response.headers['Vary']


@pytest.mark.asyncio
async def test_session_refreshes_from_session_scoped_refresh_cookie(
    api_client: AsyncClient,
    student_user: tuple[User, str],
    session_store_instance,
) -> None:
    api_client.cookies.clear()
    user, password = student_user

    login_response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': password},
    )
    assert login_response.status_code == status.HTTP_200_OK

    auth_cookie_header = next(
        (
            value
            for value in login_response.headers.get_list('set-cookie')
            if value.startswith('proficiency-auth=')
        ),
        '',
    )
    refresh_cookie_header = next(
        (
            value
            for value in login_response.headers.get_list('set-cookie')
            if value.startswith(f'{REFRESH_COOKIE_NAME}=')
        ),
        '',
    )
    assert auth_cookie_header and refresh_cookie_header
    auth_cookie = _parse_auth_cookie(auth_cookie_header)
    assert auth_cookie is not None
    original_session_token = auth_cookie.value

    refresh_cookie = SimpleCookie()
    refresh_cookie.load(refresh_cookie_header)
    refresh_value = refresh_cookie[REFRESH_COOKIE_NAME].value

    await session_store_instance.destroy_session(original_session_token, revoke_refresh=False)
    api_client.cookies.pop('proficiency-auth', None)
    api_client.cookies.set(REFRESH_COOKIE_NAME, refresh_value)

    response = await api_client.get('/api/v1/auth/session')
    assert response.status_code == status.HTTP_200_OK
    payload = response.json()
    assert payload['userId'] == user.id
    refreshed_auth_header = next(
        (
            value
            for value in response.headers.get_list('set-cookie')
            if value.startswith('proficiency-auth=')
        ),
        '',
    )
    assert refreshed_auth_header
    refreshed_cookie = _parse_auth_cookie(refreshed_auth_header)
    assert refreshed_cookie is not None
    assert refreshed_cookie.value != original_session_token


@pytest.mark.asyncio
async def test_session_rejects_revoked_refresh_token(
    api_client: AsyncClient,
    student_user: tuple[User, str],
    session_store_instance,
) -> None:
    api_client.cookies.clear()
    user, password = student_user

    login_response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': password, 'rememberMe': True},
    )
    assert login_response.status_code == status.HTTP_200_OK

    remember_header = next(
        (
            value
            for value in login_response.headers.get_list('set-cookie')
            if value.startswith(f'{REFRESH_COOKIE_NAME}=')
        ),
        '',
    )
    assert remember_header
    remember_cookie = SimpleCookie()
    remember_cookie.load(remember_header)
    refresh_value = remember_cookie[REFRESH_COOKIE_NAME].value

    await session_store_instance.revoke_refresh_token(refresh_value)
    api_client.cookies.set(REFRESH_COOKIE_NAME, refresh_value)
    api_client.cookies.pop('proficiency-auth', None)

    response = await api_client.get('/api/v1/auth/session')
    assert response.status_code == status.HTTP_401_UNAUTHORIZED
    set_cookie_headers = response.headers.get_list('set-cookie')
    assert any(
        header.startswith('proficiency-auth=') and 'Max-Age=0' in header
        for header in set_cookie_headers
    )
    assert any(
        header.startswith(f'{REFRESH_COOKIE_NAME}=') and 'Max-Age=0' in header
        for header in set_cookie_headers
    )


@pytest.mark.asyncio
async def test_logout_succeeds_when_session_missing(
    api_client: AsyncClient,
    student_user: tuple[User, str],
    session_store_instance,
) -> None:
    api_client.cookies.clear()
    user, password = student_user

    login_response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': password},
    )
    assert login_response.status_code == status.HTTP_200_OK

    auth_cookie_header = next(
        (
            value
            for value in login_response.headers.get_list('set-cookie')
            if value.startswith('proficiency-auth=')
        ),
        '',
    )
    auth_cookie = _parse_auth_cookie(auth_cookie_header)
    assert auth_cookie is not None

    await session_store_instance.destroy_session(auth_cookie.value)

    response = await api_client.post('/api/v1/auth/logout')
    assert response.status_code == status.HTTP_204_NO_CONTENT
    logout_cookies = response.headers.get_list('set-cookie')
    assert any('proficiency-auth=' in header and 'Max-Age=0' in header for header in logout_cookies)
    assert any(
        header.startswith(f'{REFRESH_COOKIE_NAME}=') and 'Max-Age=0' in header
        for header in logout_cookies
    )
