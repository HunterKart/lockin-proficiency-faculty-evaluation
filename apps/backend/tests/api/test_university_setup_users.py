from __future__ import annotations

import pytest
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.identifiers import derive_username_from_acronym_school_id
from app.models.department import Department
from app.models.program import Program
from app.models.role import RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole

from .conftest import AdminContext, login_admin

password_helper = PasswordHelper()


async def _seed_department_and_program(
    db_session: AsyncSession,
    *,
    university_id: int,
    department_name: str = 'College of Computer Science',
    department_code: str = 'CCS',
    program_name: str = 'BS Information Technology',
    program_code: str = 'BSIT',
) -> tuple[Department, Program]:
    major = Department(university_id=university_id, name='College', short_name='COL')
    db_session.add(major)
    await db_session.flush()
    department = Department(
        university_id=university_id,
        name=department_name,
        short_name=department_code,
        parent_department_id=major.id,
    )
    db_session.add(department)
    await db_session.flush()
    program = Program(
        university_id=university_id,
        department_id=department.id,
        name=program_name,
        program_code=program_code,
    )
    db_session.add(program)
    await db_session.commit()
    return department, program


async def _seed_user(
    db_session: AsyncSession,
    *,
    university_id: int,
    role_id: int,
    department_id: int,
    program_id: int | None,
    school_id: str,
    username: str,
    first_name: str = 'Nora',
    last_name: str = 'Ng',
) -> User:
    user = User(
        university_id=university_id,
        department_id=department_id,
        program_id=program_id,
        school_id=school_id,
        first_name=first_name,
        last_name=last_name,
        username=username,
        email=None,
        hashed_password=password_helper.hash('TempPass!2'),
        is_active=True,
        is_verified=True,
        status=UserStatus.ACTIVE,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(UserRole(user_id=user.id, role_id=role_id))
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.mark.asyncio
async def test_list_users_returns_only_current_university_users(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
    university_factory,
) -> None:
    await login_admin(api_client, admin_context)
    department, program = await _seed_department_and_program(
        db_session, university_id=admin_context.university.id
    )
    await _seed_user(
        db_session,
        university_id=admin_context.university.id,
        role_id=roles[RoleName.STUDENT].id,
        department_id=department.id,
        program_id=program.id,
        school_id='2024001',
        username='evu-2024001',
    )

    other_university = await university_factory(name='Another University')
    other_department, other_program = await _seed_department_and_program(
        db_session, university_id=other_university.id
    )
    await _seed_user(
        db_session,
        university_id=other_university.id,
        role_id=roles[RoleName.STUDENT].id,
        department_id=other_department.id,
        program_id=other_program.id,
        school_id='999',
        username='another-999',
    )

    response = await api_client.get('/api/v1/university-admin/university-setup/users')

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert [item['schoolId'] for item in body['users']] == ['2024001']
    assert {role['name'] for role in body['meta']['roles']} == {
        'student',
        'faculty',
        'department_head',
    }


@pytest.mark.asyncio
async def test_create_user_derives_username_sets_initial_password_and_persists_role(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    department, program = await _seed_department_and_program(
        db_session, university_id=admin_context.university.id
    )

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users',
        json={
            'schoolId': '20241234',
            'role': 'student',
            'departmentId': department.id,
            'programId': program.id,
            'firstName': 'Janelle',
            'lastName': 'Torres',
        },
    )

    assert response.status_code == status.HTTP_201_CREATED, response.text
    body = response.json()
    expected_username = derive_username_from_acronym_school_id(
        admin_context.university.acronym,
        '20241234',
    )
    assert body['username'] == expected_username
    assert body['role'] == 'student'

    created_user = await db_session.scalar(select(User).where(User.id == body['id']))
    assert created_user is not None
    assert password_helper.verify_and_update(expected_username, created_user.hashed_password)[0] is True
    created_role_ids = await db_session.scalars(
        select(UserRole.role_id).where(UserRole.user_id == body['id'])
    )
    assert set(created_role_ids.all()) == {roles[RoleName.STUDENT].id}


@pytest.mark.asyncio
async def test_update_user_switches_role_and_clears_program_for_faculty(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    department, program = await _seed_department_and_program(
        db_session, university_id=admin_context.university.id
    )
    user = await _seed_user(
        db_session,
        university_id=admin_context.university.id,
        role_id=roles[RoleName.STUDENT].id,
        department_id=department.id,
        program_id=program.id,
        school_id='2024999',
        username='evu-2024999',
    )

    response = await api_client.patch(
        f'/api/v1/university-admin/university-setup/users/{user.id}',
        json={
            'schoolId': '2024999',
            'role': 'faculty',
            'departmentId': department.id,
            'programId': None,
            'firstName': 'Nora',
            'lastName': 'Faculty',
        },
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    updated_user = await db_session.scalar(select(User).where(User.id == user.id))
    assert updated_user is not None
    assert updated_user.program_id is None
    role_ids = await db_session.scalars(select(UserRole.role_id).where(UserRole.user_id == user.id))
    assert set(role_ids.all()) == {roles[RoleName.FACULTY].id}


@pytest.mark.asyncio
async def test_user_crud_rejects_invalid_program_rules_and_cross_tenant_assignments(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
    university_factory,
) -> None:
    await login_admin(api_client, admin_context)
    department, _ = await _seed_department_and_program(
        db_session, university_id=admin_context.university.id
    )
    other_university = await university_factory(name='Cross Tenant University')
    other_department, other_program = await _seed_department_and_program(
        db_session, university_id=other_university.id
    )

    missing_program = await api_client.post(
        '/api/v1/university-admin/university-setup/users',
        json={
            'schoolId': '2024555',
            'role': 'student',
            'departmentId': department.id,
            'programId': None,
            'firstName': 'Ivy',
            'lastName': 'Student',
        },
    )
    assert missing_program.status_code == status.HTTP_400_BAD_REQUEST, missing_program.text
    assert missing_program.json()['error']['code'] == 'PROGRAM_REQUIRED'

    cross_tenant = await api_client.post(
        '/api/v1/university-admin/university-setup/users',
        json={
            'schoolId': '2024556',
            'role': 'student',
            'departmentId': other_department.id,
            'programId': other_program.id,
            'firstName': 'Ivy',
            'lastName': 'Cross',
        },
    )
    assert cross_tenant.status_code == status.HTTP_400_BAD_REQUEST, cross_tenant.text
    assert cross_tenant.json()['error']['code'] == 'DEPARTMENT_INVALID'
    assert cross_tenant.json()['requestId']


@pytest.mark.asyncio
async def test_soft_delete_sets_status_inactive_and_excludes_user_from_default_list(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    department, program = await _seed_department_and_program(
        db_session, university_id=admin_context.university.id
    )
    user = await _seed_user(
        db_session,
        university_id=admin_context.university.id,
        role_id=roles[RoleName.STUDENT].id,
        department_id=department.id,
        program_id=program.id,
        school_id='2024888',
        username='evu-2024888',
    )

    response = await api_client.delete(f'/api/v1/university-admin/university-setup/users/{user.id}')

    assert response.status_code == status.HTTP_204_NO_CONTENT, response.text
    deleted_user = await db_session.scalar(select(User).where(User.id == user.id))
    assert deleted_user is not None
    assert deleted_user.status == UserStatus.INACTIVE

    list_response = await api_client.get('/api/v1/university-admin/university-setup/users')
    assert list_response.status_code == status.HTTP_200_OK, list_response.text
    assert [item['id'] for item in list_response.json()['users']] == []


@pytest.mark.asyncio
async def test_duplicate_school_id_conflict_is_user_safe(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    department, program = await _seed_department_and_program(
        db_session, university_id=admin_context.university.id
    )
    await _seed_user(
        db_session,
        university_id=admin_context.university.id,
        role_id=roles[RoleName.STUDENT].id,
        department_id=department.id,
        program_id=program.id,
        school_id='2024777',
        username=derive_username_from_acronym_school_id(admin_context.university.acronym, '2024777'),
    )

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users',
        json={
            'schoolId': '2024777',
            'role': 'student',
            'departmentId': department.id,
            'programId': program.id,
            'firstName': 'Nina',
            'lastName': 'Dup',
        },
    )

    assert response.status_code == status.HTTP_409_CONFLICT, response.text
    assert response.json()['error']['code'] == 'USER_CONFLICT'
    assert response.json()['requestId']
