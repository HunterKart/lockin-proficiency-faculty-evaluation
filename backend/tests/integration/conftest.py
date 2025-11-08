from __future__ import annotations

import pytest
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from fastapi_users.password import PasswordHelper
from sqlalchemy.ext.asyncio import AsyncSession

password_helper = PasswordHelper()


@pytest.fixture
async def university(db_session: AsyncSession) -> University:
    record = University(
        name='Test University',
        acronym='TU',
        street='123 Campus Road',
        city='Test City',
        province='Test Province',
        country='Philippines',
        postal_code='9000',
        official_website='https://tu.example.edu',
    )
    db_session.add(record)
    await db_session.commit()
    await db_session.refresh(record)
    return record


@pytest.fixture
async def roles(db_session: AsyncSession) -> dict[RoleName, Role]:
    role_map: dict[RoleName, Role] = {}
    for role_name in RoleName:
        role = Role(name=role_name.value)
        db_session.add(role)
        await db_session.flush()
        role_map[role_name] = role
    await db_session.commit()
    return role_map


async def _create_user(
    db_session: AsyncSession,
    *,
    university: University,
    role: Role,
    username: str,
    email: str | None,
    password: str,
    pin: str | None = None,
    status: UserStatus = UserStatus.ACTIVE,
    is_verified: bool = True,
) -> User:
    user = User(
        university_id=university.id,
        school_id=f'SCH-{username}',
        first_name='Test',
        last_name='User',
        username=username,
        email=email,
        hashed_password=password_helper.hash(password),
        status=status,
        is_active=True,
        is_verified=is_verified,
        token_version=1,
        pin_hash=password_helper.hash(pin) if pin else None,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(UserRole(user_id=user.id, role_id=role.id))
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.fixture
async def student_user(
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> tuple[User, str]:
    password = 'ValidPass!1'
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        username='student.one',
        email='student.one@example.edu',
        password=password,
    )
    return user, password


@pytest.fixture
async def faculty_user(
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> tuple[User, str]:
    password = 'FacultyPass!1'
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.FACULTY],
        username='faculty.one',
        email='faculty.one@example.edu',
        password=password,
    )
    return user, password


@pytest.fixture
async def super_admin_user(
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> tuple[User, str, str]:
    password = 'StrongPass!2'
    pin = '123456'
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.SUPER_ADMIN],
        username='super.admin',
        email='super.admin@example.edu',
        password=password,
        pin=pin,
    )
    return user, password, pin
