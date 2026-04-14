from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass

import pytest
from app.models.academic import SchoolTerm, SchoolYear, TermSemester
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

password_helper = PasswordHelper()
ADMIN_PIN = '123456'
SUPER_ADMIN_PIN = '654321'


@dataclass(slots=True)
class AdminContext:
    user: User
    university: University
    password: str
    pin: str | None = None


@pytest.fixture(autouse=True)
def _use_temp_university_setup_import_staging_dir(
    monkeypatch: pytest.MonkeyPatch, tmp_path
) -> None:
    staging_dir = tmp_path / 'university_setup_imports'
    monkeypatch.setattr(
        'app.services.university_setup_imports.import_staging_dir',
        lambda: staging_dir,
    )


async def _seed_tenant_school_years(
    db_session: AsyncSession,
    *,
    university_id: int,
) -> None:
    existing = await db_session.scalar(
        select(SchoolYear.id).where(SchoolYear.university_id == university_id).limit(1)
    )
    if existing is not None:
        return

    seed_years = ((2024, 2025), (2025, 2026))
    for year_start, year_end in seed_years:
        school_year = SchoolYear(
            university_id=university_id,
            year_start=year_start,
            year_end=year_end,
            is_active=True,
            version=1,
        )
        db_session.add(school_year)
        await db_session.flush()
        db_session.add_all(
            [
                SchoolTerm(
                    school_year_id=school_year.id,
                    university_id=university_id,
                    semester=semester,
                )
                for semester in TermSemester
            ]
        )
    await db_session.flush()


async def _create_context_user(
    db_session: AsyncSession,
    *,
    university: University,
    role: Role,
    password: str,
    pin: str | None,
    username: str,
    email: str,
    first_name: str,
    last_name: str,
) -> AdminContext:
    await _seed_tenant_school_years(db_session, university_id=university.id)
    user = User(
        university_id=university.id,
        school_id=f'S-{username}',
        first_name=first_name,
        last_name=last_name,
        username=username,
        email=email,
        hashed_password=password_helper.hash(password),
        pin_hash=password_helper.hash(pin) if pin else None,
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(UserRole(user_id=user.id, role_id=role.id))
    await db_session.commit()
    await db_session.refresh(user)
    return AdminContext(user=user, university=university, password=password, pin=pin)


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
    context = await _create_context_user(
        db_session,
        university=university,
        role=roles[RoleName.UNIVERSITY_ADMIN],
        password='SecurePass!2',
        pin=ADMIN_PIN,
        username='ava.admin',
        email='ava.admin@example.edu',
        first_name='Ava',
        last_name='Admin',
    )
    yield context


@pytest.fixture
async def faculty_context(
    db_session: AsyncSession,
    university_factory,
    roles: dict[RoleName, Role],
) -> AsyncIterator[AdminContext]:
    university = await university_factory(name='Faculty Evaluation University')
    context = await _create_context_user(
        db_session,
        university=university,
        role=roles[RoleName.FACULTY],
        password='FacultyPass!2',
        pin=None,
        username='faye.faculty',
        email='faye.faculty@example.edu',
        first_name='Faye',
        last_name='Faculty',
    )
    yield context


@pytest.fixture
async def super_admin_context(
    db_session: AsyncSession,
    university_factory,
    roles: dict[RoleName, Role],
) -> AsyncIterator[AdminContext]:
    university = await university_factory(name='Super Admin Evaluation University')
    context = await _create_context_user(
        db_session,
        university=university,
        role=roles[RoleName.PLATFORM_ADMIN],
        password='SuperPass!2',
        pin=SUPER_ADMIN_PIN,
        username='sara.superadmin',
        email='sara.superadmin@example.edu',
        first_name='Sara',
        last_name='SuperAdmin',
    )
    yield context


async def login_context(api_client: AsyncClient, ctx: AdminContext) -> None:
    response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': ctx.user.email, 'password': ctx.password},
    )
    if response.status_code == status.HTTP_202_ACCEPTED:
        challenge = response.json().get('pin_challenge_id')
        verify = await api_client.post(
            '/api/v1/auth/pin/verify',
            json={'pin_challenge_id': challenge, 'pin': ctx.pin},
        )
        assert verify.status_code == status.HTTP_200_OK
        return

    assert response.status_code == status.HTTP_200_OK


async def login_admin(api_client: AsyncClient, ctx: AdminContext) -> None:
    await login_context(api_client, ctx)
