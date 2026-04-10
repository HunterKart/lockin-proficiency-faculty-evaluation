from __future__ import annotations

import pytest
from app.core.identifiers import derive_username_from_acronym_school_id
from app.models.department import Department
from app.models.major_department import MajorDepartment
from app.models.program import Program
from app.models.role import RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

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
    major = MajorDepartment(university_id=university_id, name='College', code='COL')
    db_session.add(major)
    await db_session.flush()
    department = Department(
        university_id=university_id,
        name=department_name,
        short_name=department_code,
        major_department_id=major.id,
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
    middle_name: str | None = None,
) -> User:
    user = User(
        university_id=university_id,
        department_id=department_id,
        program_id=program_id,
        school_id=school_id,
        first_name=first_name,
        last_name=last_name,
        middle_name=middle_name,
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
    assert (
        password_helper.verify_and_update(expected_username, created_user.hashed_password)[0]
        is True
    )
    created_role_ids = await db_session.scalars(
        select(UserRole.role_id).where(UserRole.user_id == body['id'])
    )
    assert set(created_role_ids.all()) == {roles[RoleName.STUDENT].id}


@pytest.mark.asyncio
async def test_create_user_accepts_school_id_with_underscore_and_hyphen(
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
            'schoolId': '2024_AB-12',
            'role': 'student',
            'departmentId': department.id,
            'programId': program.id,
            'firstName': 'Mika',
            'lastName': 'Lopez',
        },
    )

    assert response.status_code == status.HTTP_201_CREATED, response.text
    assert response.json()['schoolId'] == '2024_AB-12'


@pytest.mark.asyncio
async def test_create_department_head_replaces_existing_department_head_assignment(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    department, _ = await _seed_department_and_program(
        db_session, university_id=admin_context.university.id
    )
    previous_head = await _seed_user(
        db_session,
        university_id=admin_context.university.id,
        role_id=roles[RoleName.DEPARTMENT_HEAD].id,
        department_id=department.id,
        program_id=None,
        school_id='20240010',
        username='evu-20240010',
    )
    department.head_user_id = previous_head.id
    await db_session.commit()
    department_id = department.id
    previous_head_id = previous_head.id

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users',
        json={
            'schoolId': '20240011',
            'role': 'department_head',
            'departmentId': department.id,
            'programId': None,
            'firstName': 'Elena',
            'lastName': 'Navarro',
        },
    )

    assert response.status_code == status.HTTP_201_CREATED, response.text
    db_session.expire_all()
    created_head = await db_session.scalar(select(User).where(User.id == response.json()['id']))
    refreshed_previous_head = await db_session.scalar(
        select(User).where(User.id == previous_head_id)
    )
    refreshed_department = await db_session.scalar(
        select(Department).where(Department.id == department_id)
    )
    assert created_head is not None
    assert refreshed_previous_head is not None
    assert refreshed_department is not None
    assert refreshed_department.head_user_id == created_head.id
    assert created_head.department_id == department.id
    assert created_head.program_id is None
    assert refreshed_previous_head.department_id is None
    assert refreshed_previous_head.program_id is None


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
    faculty_role_id = roles[RoleName.FACULTY].id
    user_id = user.id

    response = await api_client.patch(
        f'/api/v1/university-admin/university-setup/users/{user_id}',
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
    db_session.expire_all()
    updated_user = await db_session.scalar(select(User).where(User.id == user_id))
    assert updated_user is not None
    assert updated_user.program_id is None
    role_ids = await db_session.scalars(select(UserRole.role_id).where(UserRole.user_id == user_id))
    assert set(role_ids.all()) == {faculty_role_id}


@pytest.mark.asyncio
async def test_update_user_to_department_head_replaces_existing_department_head_assignment(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    department, program = await _seed_department_and_program(
        db_session, university_id=admin_context.university.id
    )
    previous_head = await _seed_user(
        db_session,
        university_id=admin_context.university.id,
        role_id=roles[RoleName.DEPARTMENT_HEAD].id,
        department_id=department.id,
        program_id=None,
        school_id='20240020',
        username='evu-20240020',
    )
    department.head_user_id = previous_head.id
    await db_session.commit()
    department_id = department.id
    previous_head_id = previous_head.id
    user = await _seed_user(
        db_session,
        university_id=admin_context.university.id,
        role_id=roles[RoleName.FACULTY].id,
        department_id=department.id,
        program_id=None,
        school_id='20240021',
        username='evu-20240021',
    )
    department_head_role_id = roles[RoleName.DEPARTMENT_HEAD].id
    user_id = user.id

    response = await api_client.patch(
        f'/api/v1/university-admin/university-setup/users/{user_id}',
        json={
            'schoolId': '20240021',
            'role': 'department_head',
            'departmentId': department.id,
            'programId': None,
            'firstName': 'Nora',
            'lastName': 'Head',
        },
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    db_session.expire_all()
    updated_user = await db_session.scalar(select(User).where(User.id == user_id))
    refreshed_previous_head = await db_session.scalar(
        select(User).where(User.id == previous_head_id)
    )
    refreshed_department = await db_session.scalar(
        select(Department).where(Department.id == department_id)
    )
    assert updated_user is not None
    assert refreshed_previous_head is not None
    assert refreshed_department is not None
    assert refreshed_department.head_user_id == updated_user.id
    assert updated_user.department_id == department.id
    assert updated_user.program_id is None
    assert refreshed_previous_head.department_id is None
    assert refreshed_previous_head.program_id is None
    role_ids = await db_session.scalars(select(UserRole.role_id).where(UserRole.user_id == user_id))
    assert set(role_ids.all()) == {department_head_role_id}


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
    user_id = user.id

    response = await api_client.delete(f'/api/v1/university-admin/university-setup/users/{user_id}')

    assert response.status_code == status.HTTP_204_NO_CONTENT, response.text
    db_session.expire_all()
    deleted_user = await db_session.scalar(select(User).where(User.id == user_id))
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
        username=derive_username_from_acronym_school_id(
            admin_context.university.acronym, '2024777'
        ),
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


@pytest.mark.asyncio
async def test_analyze_users_import_returns_preview_and_duplicates(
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
        school_id='23210792',
        username=derive_username_from_acronym_school_id(
            admin_context.university.acronym, '23210792'
        ),
        first_name='Judy',
        last_name='Cortes',
    )

    csv_payload = (
        'role,school_id,last_name,first_name,middle_name,department_alias,program_code,assign_as_department_head\n'
        'student,23210792,Delos Santos,Maria,Reyes,CCS,BSIT,false\n'
        'department_head,2024999,Navarro,Elena,Lopez,CCS,,true\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/analyze',
        files={'file': ('users.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['rowsDetected'] == 2
    assert body['validRows'] == 2
    assert body['warningCount'] == 1
    assert body['errorCount'] == 0
    assert body['rows'][0]['departmentName'] == 'College of Computer Science'
    assert body['rows'][0]['programName'] == 'BS Information Technology'
    assert body['rows'][1]['assignAsDepartmentHead'] is True
    assert body['duplicateMatches'][0]['schoolId'] == '23210792'


@pytest.mark.asyncio
async def test_analyze_users_import_flags_invalid_department_and_program_rules(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    await _seed_department_and_program(db_session, university_id=admin_context.university.id)

    csv_payload = (
        'role,school_id,last_name,first_name,middle_name,department_alias,program_code,assign_as_department_head\n'
        'student,23210792,Delos Santos,Maria,Reyes,UNKNOWN,BSIT,false\n'
        'faculty,20240021,Cruz,Antonio,Perez,CCS,BSIT,false\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/analyze',
        files={'file': ('users.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['errorCount'] == 2
    assert 'Unknown department alias "UNKNOWN".' in body['rows'][0]['messages']
    assert (
        'Program code must be blank for faculty and department heads.'
        in body['rows'][1]['messages']
    )


@pytest.mark.asyncio
async def test_analyze_users_import_rejects_files_above_25_mb(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/analyze',
        files={
            'file': (
                'users.csv',
                b'a' * (25 * 1024 * 1024 + 1),
                'text/csv',
            )
        },
    )

    assert response.status_code == status.HTTP_413_CONTENT_TOO_LARGE, response.text
    body = response.json()
    assert body['error']['code'] == 'IMPORT_FILE_TOO_LARGE'
    assert body['error']['message'] == 'Users import files must be 25 MB or smaller.'


@pytest.mark.asyncio
async def test_apply_users_import_replaces_duplicates_and_assigns_department_head(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    department, program = await _seed_department_and_program(
        db_session, university_id=admin_context.university.id
    )
    previous_head = await _seed_user(
        db_session,
        university_id=admin_context.university.id,
        role_id=roles[RoleName.DEPARTMENT_HEAD].id,
        department_id=department.id,
        program_id=None,
        school_id='20240001',
        username=derive_username_from_acronym_school_id(
            admin_context.university.acronym, '20240001'
        ),
        first_name='Old',
        last_name='Head',
    )
    department.head_user_id = previous_head.id
    await db_session.commit()

    existing_user = await _seed_user(
        db_session,
        university_id=admin_context.university.id,
        role_id=roles[RoleName.STUDENT].id,
        department_id=department.id,
        program_id=program.id,
        school_id='23210792',
        username=derive_username_from_acronym_school_id(
            admin_context.university.acronym, '23210792'
        ),
        first_name='Judy',
        last_name='Cortes',
    )

    payload = {
        'duplicateMode': 'replace',
        'rows': [
            {
                'rowNumber': 2,
                'role': 'student',
                'schoolId': '23210792',
                'lastName': 'Delos Santos',
                'firstName': 'Maria',
                'middleName': 'Reyes',
                'departmentAlias': 'CCS',
                'programCode': 'BSIT',
                'assignAsDepartmentHead': False,
            },
            {
                'rowNumber': 3,
                'role': 'department_head',
                'schoolId': '2024999',
                'lastName': 'Navarro',
                'firstName': 'Elena',
                'middleName': 'Lopez',
                'departmentAlias': 'CCS',
                'programCode': None,
                'assignAsDepartmentHead': True,
            },
        ],
    }
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/apply',
        json=payload,
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['usersUpdated'] == 1
    assert body['usersCreated'] == 1
    assert body['departmentHeadAssignmentsApplied'] == 1

    await db_session.refresh(existing_user)
    assert existing_user.first_name == 'Maria'
    assert existing_user.middle_name == 'Reyes'

    created_head = await db_session.scalar(select(User).where(User.school_id == '2024999'))
    assert created_head is not None
    await db_session.refresh(department)
    assert department.head_user_id == created_head.id
    await db_session.refresh(previous_head)
    assert previous_head.department_id is None
    assert previous_head.program_id is None


@pytest.mark.asyncio
async def test_apply_users_import_assigns_department_head_even_without_explicit_flag(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    department, _ = await _seed_department_and_program(
        db_session, university_id=admin_context.university.id
    )
    previous_head = await _seed_user(
        db_session,
        university_id=admin_context.university.id,
        role_id=roles[RoleName.DEPARTMENT_HEAD].id,
        department_id=department.id,
        program_id=None,
        school_id='20240100',
        username=derive_username_from_acronym_school_id(
            admin_context.university.acronym, '20240100'
        ),
        first_name='Old',
        last_name='Head',
    )
    department.head_user_id = previous_head.id
    await db_session.commit()
    department_id = department.id
    previous_head_id = previous_head.id

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/apply',
        json={
            'duplicateMode': 'replace',
            'rows': [
                {
                    'rowNumber': 2,
                    'role': 'department_head',
                    'schoolId': '20240101',
                    'lastName': 'Navarro',
                    'firstName': 'Elena',
                    'middleName': 'Lopez',
                    'departmentAlias': 'CCS',
                    'programCode': None,
                    'assignAsDepartmentHead': False,
                }
            ],
        },
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    db_session.expire_all()
    created_head = await db_session.scalar(select(User).where(User.school_id == '20240101'))
    refreshed_previous_head = await db_session.scalar(
        select(User).where(User.id == previous_head_id)
    )
    refreshed_department = await db_session.scalar(
        select(Department).where(Department.id == department_id)
    )
    assert created_head is not None
    assert refreshed_previous_head is not None
    assert refreshed_department is not None
    assert refreshed_department.head_user_id == created_head.id
    assert created_head.department_id == department.id
    assert created_head.program_id is None
    assert refreshed_previous_head.department_id is None
    assert refreshed_previous_head.program_id is None


@pytest.mark.asyncio
async def test_apply_users_import_skips_duplicates_and_imports_new_rows(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    department, program = await _seed_department_and_program(
        db_session, university_id=admin_context.university.id
    )
    existing_user = await _seed_user(
        db_session,
        university_id=admin_context.university.id,
        role_id=roles[RoleName.STUDENT].id,
        department_id=department.id,
        program_id=program.id,
        school_id='23210792',
        username=derive_username_from_acronym_school_id(
            admin_context.university.acronym, '23210792'
        ),
        first_name='Judy',
        last_name='Cortes',
    )

    payload = {
        'duplicateMode': 'skip',
        'rows': [
            {
                'rowNumber': 2,
                'role': 'student',
                'schoolId': '23210792',
                'lastName': 'Delos Santos',
                'firstName': 'Maria',
                'middleName': 'Reyes',
                'departmentAlias': 'CCS',
                'programCode': 'BSIT',
                'assignAsDepartmentHead': False,
            },
            {
                'rowNumber': 3,
                'role': 'faculty',
                'schoolId': '20240031',
                'lastName': 'Garcia',
                'firstName': 'Nina',
                'middleName': 'Santos',
                'departmentAlias': 'CCS',
                'programCode': None,
                'assignAsDepartmentHead': False,
            },
        ],
    }
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/apply',
        json=payload,
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['usersSkipped'] == 1
    assert body['usersCreated'] == 1

    await db_session.refresh(existing_user)
    assert existing_user.first_name == 'Judy'
    created_user = await db_session.scalar(select(User).where(User.school_id == '20240031'))
    assert created_user is not None
    assert created_user.middle_name == 'Santos'
