from __future__ import annotations

from datetime import timedelta
from pathlib import Path

import pytest
from app.core.identifiers import derive_username_from_acronym_school_id
from app.core.timezone import ensure_timezone, now
from app.models.department import Department
from app.models.major_department import MajorDepartment
from app.models.program import Program
from app.models.role import RoleName
from app.models.university_setup_import import (
    UniversitySetupImportRow,
    UniversitySetupImportRowStatus,
    UniversitySetupImportSession,
    UniversitySetupImportStatus,
    UniversitySetupImportType,
)
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.services.university_setup_imports import UniversitySetupImportSessionService
from app.services.university_setup_users import UniversitySetupUsersService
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


async def _run_users_import_analysis(
    db_session: AsyncSession,
    *,
    session_id: int,
) -> None:
    await UniversitySetupUsersService(db_session).run_users_import_analysis_session(
        session_id=session_id
    )
    db_session.expire_all()


async def _run_users_import_apply(
    db_session: AsyncSession,
    *,
    session_id: int,
) -> None:
    await UniversitySetupUsersService(db_session).run_users_import_apply_session(
        session_id=session_id
    )
    db_session.expire_all()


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
    seeded_user = await _seed_user(
        db_session,
        university_id=admin_context.university.id,
        role_id=roles[RoleName.STUDENT].id,
        department_id=department.id,
        program_id=program.id,
        school_id='2024001',
        username='evu-2024001',
    )
    db_session.add(
        UserRole(
            user_id=seeded_user.id,
            role_id=roles[RoleName.DEPARTMENT_HEAD].id,
        )
    )
    await db_session.commit()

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

    response = await api_client.get(
        '/api/v1/university-admin/university-setup/users',
        params={'q': '', 'role': 'all', 'page': 1, 'pageSize': 5},
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert [item['schoolId'] for item in body['users']] == ['2024001']
    assert body['users'][0]['role'] == 'department_head'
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

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']

    await _run_users_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/users/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'ready_for_apply'
    assert session_body['rowsDetected'] == 2
    assert session_body['validRows'] == 2
    assert session_body['warningCount'] == 1
    assert session_body['errorCount'] == 0
    assert session_body['duplicateMatches'][0]['schoolId'] == '23210792'

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/users/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    rows_body = rows_response.json()
    assert rows_body['rows'][0]['departmentName'] == 'College of Computer Science'
    assert rows_body['rows'][0]['programName'] == 'BS Information Technology'
    assert rows_body['rows'][1]['assignAsDepartmentHead'] is True


@pytest.mark.asyncio
async def test_analyze_users_import_flags_invalid_department_and_program_rules(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    university_id = admin_context.university.id
    await _seed_department_and_program(db_session, university_id=university_id)

    csv_payload = (
        'role,school_id,last_name,first_name,middle_name,department_alias,program_code,assign_as_department_head\n'
        'student,23210792,Delos Santos,Maria,Reyes,UNKNOWN,BSIT,false\n'
        'faculty,20240021,Cruz,Antonio,Perez,CCS,BSIT,false\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/analyze',
        files={'file': ('users.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']

    await _run_users_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/users/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'analysis_failed'
    assert session_body['errorCount'] == 2
    assert session_body['lastErrorCode'] == 'IMPORT_VALIDATION_FAILED'

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/users/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    rows_body = rows_response.json()
    assert 'Unknown department alias "UNKNOWN".' in rows_body['rows'][0]['messages']
    assert (
        'Program code must be blank for faculty and department heads.'
        in rows_body['rows'][1]['messages']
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
async def test_discard_users_import_session_removes_review_state(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    tmp_path,
) -> None:
    await login_admin(api_client, admin_context)
    staged_file = tmp_path / 'users-review.csv'
    staged_file.write_text('users draft', encoding='utf-8')

    import_session = UniversitySetupImportSession(
        university_id=admin_context.university.id,
        created_by_user_id=admin_context.user.id,
        import_type=UniversitySetupImportType.USERS,
        status=UniversitySetupImportStatus.READY_FOR_APPLY,
        source_filename='users.csv',
        source_content_type='text/csv',
        source_file_hash='draft-hash',
        source_file_size_bytes=12,
        source_file_path=str(staged_file),
        metadata_json={},
        duplicate_summary_json=[],
        result_summary_json=None,
        global_errors_json=[],
        rows_detected=1,
        valid_rows=1,
        warning_count=0,
        error_count=0,
        expires_at=ensure_timezone(now()) + timedelta(hours=1),
    )
    db_session.add(import_session)
    await db_session.flush()
    db_session.add(
        UniversitySetupImportRow(
            session_id=import_session.id,
            row_number=2,
            row_status=UniversitySetupImportRowStatus.VALID,
            messages_json=[],
            payload_json={'rowNumber': 2},
        )
    )
    await db_session.commit()
    session_id = import_session.id

    response = await api_client.delete(
        f'/api/v1/university-admin/university-setup/users/import/sessions/{session_id}'
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    assert response.json() == {'sessionId': session_id, 'discarded': True}
    db_session.expire_all()
    assert await db_session.get(UniversitySetupImportSession, session_id) is None
    remaining_row = await db_session.scalar(
        select(UniversitySetupImportRow.id).where(UniversitySetupImportRow.session_id == session_id)
    )
    assert remaining_row is None
    assert not Path(staged_file).exists()


@pytest.mark.asyncio
async def test_discard_users_import_session_rejects_apply_in_progress(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    import_session = UniversitySetupImportSession(
        university_id=admin_context.university.id,
        created_by_user_id=admin_context.user.id,
        import_type=UniversitySetupImportType.USERS,
        status=UniversitySetupImportStatus.APPLY_QUEUED,
        source_filename='users.csv',
        source_content_type='text/csv',
        source_file_hash='hash',
        source_file_size_bytes=10,
        source_file_path=None,
        metadata_json={},
        duplicate_summary_json=[],
        result_summary_json=None,
        global_errors_json=[],
        rows_detected=1,
        valid_rows=1,
        warning_count=0,
        error_count=0,
        expires_at=ensure_timezone(now()) + timedelta(hours=1),
    )
    db_session.add(import_session)
    await db_session.commit()

    response = await api_client.delete(
        f'/api/v1/university-admin/university-setup/users/import/sessions/{import_session.id}'
    )

    assert response.status_code == status.HTTP_409_CONFLICT, response.text
    assert response.json()['error']['code'] == 'IMPORT_SESSION_NOT_DISCARDABLE'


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

    csv_payload = (
        'role,school_id,last_name,first_name,middle_name,department_alias,program_code,assign_as_department_head\n'
        'student,23210792,Delos Santos,Maria,Reyes,CCS,BSIT,false\n'
        'department_head,2024999,Navarro,Elena,Lopez,CCS,,true\n'
    )
    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/analyze',
        files={'file': ('users.csv', csv_payload, 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_users_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/apply',
        json={
            'sessionId': session_id,
            'duplicateMode': 'replace',
            'leadingZeroConflictMode': 'replace',
        },
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    assert response.json()['status'] == 'apply_queued'

    await _run_users_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/users/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'completed'
    assert session_body['result']['usersUpdated'] == 1
    assert session_body['result']['usersCreated'] == 1
    assert session_body['result']['departmentHeadAssignmentsApplied'] == 1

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

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/analyze',
        files={
            'file': (
                'users.csv',
                'role,school_id,last_name,first_name,middle_name,department_alias,program_code,assign_as_department_head\n'
                'department_head,20240101,Navarro,Elena,Lopez,CCS,,false\n',
                'text/csv',
            )
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_users_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/apply',
        json={
            'sessionId': session_id,
            'duplicateMode': 'replace',
            'leadingZeroConflictMode': 'replace',
        },
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_users_import_apply(db_session, session_id=session_id)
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
    university_id = admin_context.university.id
    university_acronym = admin_context.university.acronym
    department, program = await _seed_department_and_program(
        db_session, university_id=university_id
    )
    existing_user = await _seed_user(
        db_session,
        university_id=university_id,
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
        'faculty,20240031,Garcia,Nina,Santos,CCS,,false\n'
    )
    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/analyze',
        files={'file': ('users.csv', csv_payload, 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_users_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/apply',
        json={
            'sessionId': session_id,
            'duplicateMode': 'skip',
            'leadingZeroConflictMode': 'replace',
        },
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_users_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/users/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['result']['usersSkipped'] == 1
    assert session_body['result']['usersCreated'] == 1

    await db_session.refresh(existing_user)
    assert existing_user.first_name == 'Judy'
    created_user = await db_session.scalar(select(User).where(User.school_id == '20240031'))
    assert created_user is not None
    assert created_user.middle_name == 'Santos'
    expected_username = derive_username_from_acronym_school_id(
        university_acronym,
        '20240031',
    )
    verified, upgraded_hash = password_helper.verify_and_update(
        expected_username,
        created_user.hashed_password,
    )
    assert verified is True
    assert upgraded_hash is not None


@pytest.mark.asyncio
async def test_analyze_users_import_warns_on_leading_zero_school_id_variant(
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
        'student,023210792,Cortes,Judy,,CCS,BSIT,false\n'
    )
    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/analyze',
        files={'file': ('users.csv', csv_payload, 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_users_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/users/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()
    assert body['warningCount'] == 1
    assert body['errorCount'] == 0
    assert body['duplicateMatches'] == []
    assert body['leadingZeroConflicts'][0]['existingSchoolId'] == '23210792'


@pytest.mark.asyncio
async def test_apply_users_import_replaces_leading_zero_school_id_variant(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    university_id = admin_context.university.id
    department, program = await _seed_department_and_program(
        db_session, university_id=university_id
    )
    existing_user = await _seed_user(
        db_session,
        university_id=university_id,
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
        'student,023210792,Cortes,Judy,,CCS,BSIT,false\n'
    )
    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/analyze',
        files={'file': ('users.csv', csv_payload, 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_users_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/apply',
        json={
            'sessionId': session_id,
            'duplicateMode': 'replace',
            'leadingZeroConflictMode': 'replace',
        },
    )
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_users_import_apply(db_session, session_id=session_id)

    await db_session.refresh(existing_user)
    assert existing_user.school_id == '023210792'
    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/users/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    assert session_response.json()['result']['leadingZeroConflictsReplaced'] == 1
    duplicate_row = await db_session.scalar(
        select(User).where(
            User.university_id == university_id,
            User.school_id == '23210792',
        )
    )
    assert duplicate_row is None


@pytest.mark.asyncio
async def test_apply_users_import_uses_existing_leading_zero_school_id_variant(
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

    csv_payload = (
        'role,school_id,last_name,first_name,middle_name,department_alias,program_code,assign_as_department_head\n'
        'student,023210792,Cortes,Judy,,CCS,BSIT,false\n'
    )
    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/analyze',
        files={'file': ('users.csv', csv_payload, 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_users_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/apply',
        json={
            'sessionId': session_id,
            'duplicateMode': 'replace',
            'leadingZeroConflictMode': 'use_existing',
        },
    )
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_users_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/users/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    assert session_response.json()['result']['leadingZeroConflictsUsedExisting'] == 1
    await db_session.refresh(existing_user)
    assert existing_user.school_id == '23210792'
    assert existing_user.first_name == 'Judy'


@pytest.mark.asyncio
async def test_apply_users_import_skips_leading_zero_school_id_variant(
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

    csv_payload = (
        'role,school_id,last_name,first_name,middle_name,department_alias,program_code,assign_as_department_head\n'
        'student,023210792,Cortes,Judy,,CCS,BSIT,false\n'
    )
    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/analyze',
        files={'file': ('users.csv', csv_payload, 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_users_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/apply',
        json={
            'sessionId': session_id,
            'duplicateMode': 'replace',
            'leadingZeroConflictMode': 'skip',
        },
    )
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_users_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/users/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    assert session_response.json()['result']['usersSkipped'] == 1
    assert session_response.json()['result']['leadingZeroConflictsSkipped'] == 1
    await db_session.refresh(existing_user)
    assert existing_user.school_id == '23210792'


@pytest.mark.asyncio
async def test_completed_users_import_stays_in_overview_history_after_ttl_cleanup(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    university_id = admin_context.university.id
    await _seed_department_and_program(db_session, university_id=university_id)

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/analyze',
        files={
            'file': (
                'users.csv',
                'role,school_id,last_name,first_name,middle_name,department_alias,program_code,assign_as_department_head\n'
                'faculty,20240031,Garcia,Nina,Santos,CCS,,false\n',
                'text/csv',
            )
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_users_import_analysis(db_session, session_id=session_id)

    apply_response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/apply',
        json={
            'sessionId': session_id,
            'duplicateMode': 'replace',
            'leadingZeroConflictMode': 'replace',
        },
    )
    assert apply_response.status_code == status.HTTP_202_ACCEPTED, apply_response.text
    await _run_users_import_apply(db_session, session_id=session_id)

    import_session = await UniversitySetupImportSessionService(db_session).get_session(
        university_id=university_id,
        import_type=UniversitySetupImportType.USERS,
        session_id=session_id,
    )
    assert import_session is not None
    import_session.expires_at = ensure_timezone(now()) - timedelta(minutes=1)
    await db_session.commit()

    await UniversitySetupImportSessionService(db_session).cleanup_expired_sessions()
    await db_session.commit()

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/users/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    assert session_response.json()['status'] == 'completed'
    assert session_response.json()['hasStagedRows'] is False

    overview_response = await api_client.get(
        '/api/v1/university-admin/university-setup/import-sessions',
    )
    assert overview_response.status_code == status.HTTP_200_OK, overview_response.text
    overview_body = overview_response.json()
    assert overview_body['summary']['completedCount'] >= 1
    assert any(item['sessionId'] == session_id for item in overview_body['items'])


@pytest.mark.asyncio
async def test_users_import_completion_creates_university_admin_notification(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    await _seed_department_and_program(db_session, university_id=admin_context.university.id)

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/analyze',
        files={
            'file': (
                'users.csv',
                'role,school_id,last_name,first_name,middle_name,department_alias,program_code,assign_as_department_head\n'
                'faculty,20240031,Garcia,Nina,Santos,CCS,,false\n',
                'text/csv',
            )
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_users_import_analysis(db_session, session_id=session_id)
    await api_client.post(
        '/api/v1/university-admin/university-setup/users/import/apply',
        json={
            'sessionId': session_id,
            'duplicateMode': 'replace',
            'leadingZeroConflictMode': 'replace',
        },
    )
    await _run_users_import_apply(db_session, session_id=session_id)

    notifications_response = await api_client.get('/api/v1/notifications')
    assert notifications_response.status_code == status.HTTP_200_OK, notifications_response.text
    notifications_body = notifications_response.json()
    assert notifications_body['unreadCount'] >= 1
    assert any(
        item['actionType'] == 'UNIVERSITY_SETUP_IMPORT_COMPLETED'
        and item['actionSearch']
        == {
            'view': 'university_setup_overview',
            'importSessionId': str(session_id),
        }
        for item in notifications_body['items']
    )
