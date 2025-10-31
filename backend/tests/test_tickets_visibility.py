from __future__ import annotations

import pytest
from app.models.contact_inquiry import ContactInquiry
from app.models.user import User
from fastapi import status
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

# Load integration fixtures (student_user, super_admin_user, etc.)
pytest_plugins = ['tests.integration.conftest']


async def _login_standard(api_client: AsyncClient, username_or_email: str, password: str) -> None:
    resp = await api_client.post(
        '/api/v1/auth/login', json={'identifier': username_or_email, 'password': password}
    )
    assert resp.status_code == status.HTTP_200_OK


async def _login_elevated_with_pin(
    api_client: AsyncClient, username_or_email: str, password: str, pin: str
) -> None:
    resp = await api_client.post(
        '/api/v1/auth/login', json={'identifier': username_or_email, 'password': password}
    )
    assert resp.status_code == status.HTTP_202_ACCEPTED
    challenge_id = resp.json()['pin_challenge_id']
    verify = await api_client.post(
        '/api/v1/auth/pin/verify', json={'pin_challenge_id': challenge_id, 'pin': pin}
    )
    assert verify.status_code == status.HTTP_200_OK


@pytest.mark.asyncio
async def test_super_admin_can_view_contact_inquiries(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
) -> None:
    # seed one inquiry
    db_session.add(ContactInquiry(name='Jordan Adams', email='jadams@example.edu', message='Hello'))
    await db_session.commit()

    user, password, pin = super_admin_user
    await _login_elevated_with_pin(api_client, user.email, password, pin)

    response = await api_client.get('/api/v1/tickets/contact-inquiries')
    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert isinstance(body.get('items'), list)
    assert len(body['items']) >= 1
    assert 'createdAt' in body['items'][0]


@pytest.mark.asyncio
async def test_non_super_admin_forbidden_from_viewing_tickets(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
) -> None:
    # seed one inquiry
    db_session.add(ContactInquiry(name='Student Foo', email='stu@example.edu', message='Q'))
    await db_session.commit()

    user, password = student_user
    await _login_standard(api_client, user.email, password)

    response = await api_client.get('/api/v1/tickets/contact-inquiries')
    assert response.status_code == status.HTTP_403_FORBIDDEN
    body = response.json()
    assert body['error']['code'] == 'FORBIDDEN'
    assert 'requestId' in body
