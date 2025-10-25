from __future__ import annotations

from http.cookies import SimpleCookie

import pytest
from app.models.user import User
from fastapi import status
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_me_requires_authentication(api_client: AsyncClient) -> None:
    api_client.cookies.clear()

    response = await api_client.get('/api/v1/auth/me')

    assert response.status_code == status.HTTP_401_UNAUTHORIZED


@pytest.mark.asyncio
async def test_me_returns_profile(api_client: AsyncClient, student_user: tuple[User, str]) -> None:
    api_client.cookies.clear()
    user, password = student_user

    login_response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': password},
    )
    assert login_response.status_code == status.HTTP_200_OK

    response = await api_client.get('/api/v1/auth/me')
    assert response.status_code == status.HTTP_200_OK

    payload = response.json()
    assert payload['id'] == user.id
    assert payload['email'] == user.email
    assert payload['university_id'] == user.university_id


@pytest.mark.asyncio
async def test_me_requires_access_cookie_for_profile(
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

    remember_cookie_header = next(
        (
            value
            for value in login_response.headers.get_list('set-cookie')
            if value.startswith('proficiency-remember=')
        ),
        '',
    )
    assert remember_cookie_header
    remember_cookie = SimpleCookie()
    remember_cookie.load(remember_cookie_header)
    persistent_value = remember_cookie['proficiency-remember'].value

    api_client.cookies.pop('proficiency-auth', None)
    api_client.cookies.set('proficiency-remember', persistent_value)

    response = await api_client.get('/api/v1/auth/me')
    assert response.status_code == status.HTTP_401_UNAUTHORIZED

    session_response = await api_client.get('/api/v1/auth/session')
    assert session_response.status_code == status.HTTP_200_OK

    profile_response = await api_client.get('/api/v1/auth/me')
    assert profile_response.status_code == status.HTTP_200_OK
