from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass

import pytest
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

password_helper = PasswordHelper()
ADMIN_PIN = '123456'


@dataclass(slots=True)
class AdminContext:
    user: User
    university: University
    password: str


@pytest.fixture
async def roles(db_session: AsyncSession) -> dict[RoleName, Role]:
    mapping: dict[RoleName, Role] = {}
    for role_name in RoleName:
        record = Role(name=role_name.value)
        db_session.add(record)
        await db_session.flush()
        mapping[role_name] = record
    await db_session.commit()
    return mapping


@pytest.fixture
async def admin_context(
    db_session: AsyncSession,
    university_factory,
    roles: dict[RoleName, Role],
) -> AsyncIterator[AdminContext]:
    university = await university_factory(name='Evaluation University')
    password = 'SecurePass!2'
    user = User(
        university_id=university.id,
        school_id='S-1100',
        first_name='Ava',
        last_name='Admin',
        username='ava.admin',
        email='ava.admin@example.edu',
        hashed_password=password_helper.hash(password),
        pin_hash=password_helper.hash(ADMIN_PIN),
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(UserRole(user_id=user.id, role_id=roles[RoleName.UNIVERSITY_ADMIN].id))
    await db_session.commit()
    await db_session.refresh(user)
    yield AdminContext(user=user, university=university, password=password)


async def login_admin(api_client: AsyncClient, ctx: AdminContext) -> None:
    response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': ctx.user.email, 'password': ctx.password},
    )
    if response.status_code == status.HTTP_202_ACCEPTED:
        challenge = response.json().get('pin_challenge_id')
        verify = await api_client.post(
            '/api/v1/auth/pin/verify',
            json={'pin_challenge_id': challenge, 'pin': ADMIN_PIN},
        )
        assert verify.status_code == status.HTTP_200_OK
        return

    assert response.status_code == status.HTTP_200_OK
