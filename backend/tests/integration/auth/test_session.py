from __future__ import annotations

import pytest
from app.models.user import User
from fastapi import status
from httpx import AsyncClient
from tests.integration.auth.test_login import _parse_auth_cookie


@pytest.mark.asyncio
async def test_session_requires_authentication(api_client: AsyncClient) -> None:
    api_client.cookies.clear()
    response = await api_client.get('/api/v1/auth/session')
    assert response.status_code == status.HTTP_401_UNAUTHORIZED


@pytest.mark.asyncio
async def test_session_returns_user_context(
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

    api_client.cookies.set('proficiency-auth', morsel.value)
    response = await api_client.get('/api/v1/auth/session')
    assert response.status_code == status.HTTP_200_OK

    payload = response.json()
    assert payload == {
        'userId': user.id,
        'role': 'student',
        'tenantId': user.university_id,
    }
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
    remaining_cookie = api_client.cookies.get('proficiency-auth')
    assert remaining_cookie in (None, ''), 'Cookie jar should be cleared after logout.'

    session_response = await api_client.get('/api/v1/auth/session')
    assert session_response.status_code == status.HTTP_401_UNAUTHORIZED
    api_client.cookies.clear()
