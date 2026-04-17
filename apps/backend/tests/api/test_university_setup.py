from __future__ import annotations

from datetime import timedelta
from io import BytesIO

import pytest
from app.core.timezone import ensure_timezone, now
from app.models.department import Department
from app.models.major_department import MajorDepartment, MajorDepartmentEducationLevel
from app.models.program import Program
from app.models.role import RoleName
from app.models.university import University
from app.models.university_setup_import import (
    UniversitySetupImportRow,
    UniversitySetupImportRowStatus,
    UniversitySetupImportSession,
    UniversitySetupImportStatus,
    UniversitySetupImportType,
)
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.services.university_setup import UniversitySetupService
from app.services.university_setup_imports import (
    HISTORY_RETAINED_IMPORT_STATUSES,
    UniversitySetupImportSessionService,
    stage_import_upload,
)
from fastapi import UploadFile, status
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .conftest import AdminContext, login_admin, login_context


@pytest.fixture(autouse=True)
def _use_temp_university_setup_import_staging_dir(
    monkeypatch: pytest.MonkeyPatch, tmp_path
) -> None:
    staging_dir = tmp_path / 'university_setup_imports'
    monkeypatch.setattr(
        'app.services.university_setup_imports.import_staging_dir',
        lambda: staging_dir,
    )


async def _run_departments_programs_import_analysis(
    db_session: AsyncSession,
    *,
    session_id: int,
) -> None:
    await UniversitySetupService(db_session).run_departments_programs_import_analysis_session(
        session_id=session_id
    )
    db_session.expire_all()


async def _run_departments_programs_import_apply(
    db_session: AsyncSession,
    *,
    session_id: int,
) -> None:
    await UniversitySetupService(db_session).run_departments_programs_import_apply_session(
        session_id=session_id
    )
    db_session.expire_all()


async def _seed_department_head(
    db_session: AsyncSession,
    *,
    university: University,
    roles,
    email: str = 'head@example.edu',
) -> User:
    user = User(
        university_id=university.id,
        school_id=f'H-{email}',
        first_name='Dahlia',
        last_name='Head',
        username=email.split('@', 1)[0],
        email=email,
        hashed_password='hashed',
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add_all(
        [
            UserRole(user_id=user.id, role_id=roles[RoleName.FACULTY].id),
            UserRole(user_id=user.id, role_id=roles[RoleName.DEPARTMENT_HEAD].id),
        ]
    )
    await db_session.commit()
    await db_session.refresh(user)
    return user


async def _seed_major_department(
    db_session: AsyncSession,
    *,
    university: University,
    name: str,
    code: str,
    education_level: MajorDepartmentEducationLevel | None = None,
) -> MajorDepartment:
    if education_level is None:
        normalized_name = name.strip().lower()
        normalized_code = code.strip().upper()
        if normalized_name in {'basic education', 'junior high school'} or normalized_code in {
            'BED',
            'BE',
            'JH',
            'JHS',
            'BAS',
        }:
            education_level = MajorDepartmentEducationLevel.BASIC_ED
        elif normalized_name == 'senior high school' or normalized_code in {'SH', 'SHS'}:
            education_level = MajorDepartmentEducationLevel.SENIOR_HIGH
        else:
            education_level = MajorDepartmentEducationLevel.COLLEGE
    major_department = MajorDepartment(
        university_id=university.id,
        name=name,
        code=code,
        education_level=education_level,
    )
    db_session.add(major_department)
    await db_session.flush()
    return major_department


@pytest.mark.asyncio
async def test_list_departments_programs_returns_child_departments_with_parent_labels(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    head_user = await _seed_department_head(
        db_session,
        university=admin_context.university,
        roles=roles,
    )
    major = await _seed_major_department(
        db_session,
        university=admin_context.university,
        name='College',
        code='COL',
    )
    await _seed_major_department(
        db_session,
        university=admin_context.university,
        name='Basic Education',
        code='BED',
    )
    department = Department(
        university_id=admin_context.university.id,
        major_department_id=major.id,
        name='College of Computer Science',
        short_name='CCS',
        head_user_id=head_user.id,
    )
    db_session.add(department)
    await db_session.flush()
    db_session.add_all(
        [
            Program(
                university_id=admin_context.university.id,
                department_id=department.id,
                name='BS Information Technology',
                program_code='BSIT',
            ),
            Program(
                university_id=admin_context.university.id,
                department_id=department.id,
                name='BS Computer Science',
                program_code='BSCS',
            ),
        ]
    )
    await db_session.commit()

    response = await api_client.get(
        '/api/v1/university-admin/university-setup/departments-programs',
        params={'q': '', 'page': 1, 'pageSize': 5},
    )

    assert response.status_code == status.HTTP_200_OK, response.text


@pytest.mark.asyncio
async def test_cleanup_expired_sessions_keeps_retained_statuses_and_clears_terminal_artifacts(
    db_session: AsyncSession,
    admin_context: AdminContext,
) -> None:
    session_service = UniversitySetupImportSessionService(db_session)

    for index, import_status in enumerate(
        sorted(HISTORY_RETAINED_IMPORT_STATUSES, key=lambda item: item.value), start=1
    ):
        upload = UploadFile(
            file=BytesIO(f'retained-{import_status.value}'.encode()),
            filename=f'retained-{index}.csv',
        )
        staged_upload = await stage_import_upload(file=upload, import_kind='historical-evaluations')
        import_session = await session_service.create_session(
            university_id=admin_context.university.id,
            created_by_user_id=admin_context.user.id,
            import_type=UniversitySetupImportType.HISTORICAL_EVALUATIONS,
            staged_upload=staged_upload,
            metadata={
                'source_label': 'Retained.csv',
                'academic_year_label': '2024-2025',
                'semester_label': '1st Semester',
                'import_mode': 'students_only',
                'evaluator_source': 'student',
                'template_id': 1,
                'template_version_number': 1,
            },
        )
        import_session.status = import_status
        import_session.expires_at = ensure_timezone(now()) - timedelta(minutes=1)
        db_session.add(
            UniversitySetupImportRow(
                session_id=import_session.id,
                row_number=2,
                row_status=UniversitySetupImportRowStatus.VALID,
                messages_json=[],
                payload_json={'row': index},
            )
        )
    await db_session.commit()

    await session_service.cleanup_expired_sessions()
    await db_session.commit()

    retained_sessions = (
        (
            await db_session.execute(
                select(UniversitySetupImportSession).where(
                    UniversitySetupImportSession.university_id == admin_context.university.id,
                    UniversitySetupImportSession.import_type
                    == UniversitySetupImportType.HISTORICAL_EVALUATIONS,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(retained_sessions) == len(HISTORY_RETAINED_IMPORT_STATUSES)
    assert {session.status for session in retained_sessions} == HISTORY_RETAINED_IMPORT_STATUSES
    assert all(session.source_file_path is None for session in retained_sessions)
    assert all(session.staged_row_count == 0 for session in retained_sessions)
    remaining_rows = (
        (
            await db_session.execute(
                select(UniversitySetupImportRow).where(
                    UniversitySetupImportRow.session_id.in_(
                        [session.id for session in retained_sessions]
                    )
                )
            )
        )
        .scalars()
        .all()
    )
    assert remaining_rows == []


@pytest.mark.asyncio
async def test_create_update_and_delete_department_and_program(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    head_user = await _seed_department_head(
        db_session,
        university=admin_context.university,
        roles=roles,
        email='assigned-head@example.edu',
    )
    major = await _seed_major_department(
        db_session,
        university=admin_context.university,
        name='College',
        code='COL',
    )
    await db_session.commit()

    create_department = await api_client.post(
        '/api/v1/university-admin/university-setup/departments',
        json={
            'name': 'College of Engineering',
            'shortName': 'COE',
            'majorDepartmentId': major.id,
            'headUserId': head_user.id,
        },
    )
    assert create_department.status_code == status.HTTP_201_CREATED, create_department.text
    created_department = create_department.json()
    assert created_department['majorDepartmentName'] == 'College'
    await db_session.refresh(head_user)
    assert head_user.department_id == created_department['id']
    assert head_user.program_id is None

    create_program = await api_client.post(
        f'/api/v1/university-admin/university-setup/departments/{created_department["id"]}/programs',
        json={'name': 'BS Civil Engineering', 'programCode': 'BSCE'},
    )
    assert create_program.status_code == status.HTTP_201_CREATED, create_program.text
    created_program = create_program.json()

    update_department = await api_client.patch(
        f'/api/v1/university-admin/university-setup/departments/{created_department["id"]}',
        json={
            'name': 'College of Engineering and Architecture',
            'shortName': 'CEA',
            'majorDepartmentId': major.id,
            'headUserId': head_user.id,
        },
    )
    assert update_department.status_code == status.HTTP_200_OK, update_department.text
    assert update_department.json()['name'] == 'College of Engineering and Architecture'
    await db_session.refresh(head_user)
    assert head_user.department_id == created_department['id']
    assert head_user.program_id is None

    update_program = await api_client.patch(
        f'/api/v1/university-admin/university-setup/programs/{created_program["id"]}',
        json={'name': 'BS Civil Engineering Honors', 'programCode': 'BSCEH'},
    )
    assert update_program.status_code == status.HTTP_200_OK, update_program.text
    assert update_program.json()['programCode'] == 'BSCEH'

    delete_program = await api_client.delete(
        f'/api/v1/university-admin/university-setup/programs/{created_program["id"]}'
    )
    assert delete_program.status_code == status.HTTP_204_NO_CONTENT, delete_program.text

    delete_department = await api_client.delete(
        f'/api/v1/university-admin/university-setup/departments/{created_department["id"]}'
    )
    assert delete_department.status_code == status.HTTP_204_NO_CONTENT, delete_department.text

    remaining_department = await db_session.scalar(
        select(Department).where(Department.id == created_department['id'])
    )
    remaining_program = await db_session.scalar(
        select(Program).where(Program.id == created_program['id'])
    )
    assert remaining_department is not None
    assert remaining_department.archived_at is not None
    assert remaining_program is not None
    assert remaining_program.archived_at is not None


@pytest.mark.asyncio
async def test_university_setup_readiness_includes_users_step(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)

    response = await api_client.get('/api/v1/university-admin/university-setup/readiness')

    assert response.status_code == status.HTTP_200_OK, response.text
    items = response.json()['items']
    assert [item['title'] for item in items] == [
        'Departments & Programs',
        'Subjects',
        'Users',
        'Subject Offerings',
        'Enrollments',
        'Historical Evaluations',
    ]
    users_item = next(item for item in items if item['view'] == 'university_setup_users')
    assert users_item['status'] == 'recommended'
    assert users_item['actionView'] == 'university_setup_users'
    assert users_item['count'] == 0


@pytest.mark.asyncio
async def test_analyze_departments_programs_import_returns_preview_and_duplicates(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    major = await _seed_major_department(
        db_session,
        university=admin_context.university,
        name='College',
        code='COL',
    )
    existing_department = Department(
        university_id=admin_context.university.id,
        major_department_id=major.id,
        name='College of Engineering',
        short_name='COE',
        head_user_id=None,
    )
    db_session.add(existing_department)
    await db_session.flush()
    db_session.add(
        Program(
            university_id=admin_context.university.id,
            department_id=existing_department.id,
            name='BS Chemical Engineering',
            program_code='BSCHE',
        )
    )
    await db_session.commit()

    csv_payload = (
        'row_type,entity_code,entity_name,education_level,major_department_alias,department_alias,head_school_id,head_first_name,head_last_name\n'
        'department,COE,College of Engineering,,COL,,,,\n'
        'program,BSCHE,BS Chemical Engineering,,,COE,,,\n'
        'department,CHTM,College of Hospitality and Tourism Management,,COL,,,,\n'
        'program,BSHRM,BS Hospitality Management,,,CHTM,,,\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/analyze',
        files={'file': ('departments_programs.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_departments_programs_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/departments-programs/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()
    assert body['rowsDetected'] == 4
    assert body['validRows'] == 4
    assert body['warningCount'] == 2
    assert body['errorCount'] == 0
    assert len(body['duplicateMatches']) == 2
    assert {match['entityCode'] for match in body['duplicateMatches']} == {'COE', 'BSCHE'}


@pytest.mark.asyncio
async def test_analyze_departments_programs_import_flags_unknown_major_department(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)

    csv_payload = (
        'row_type,entity_code,entity_name,education_level,major_department_alias,department_alias,head_school_id,head_first_name,head_last_name\n'
        'department,COE,College of Engineering,,UNKNOWN,,,,\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/analyze',
        files={'file': ('departments_programs.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_departments_programs_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/departments-programs/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()
    assert body['errorCount'] == 1
    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/departments-programs/import/sessions/{session_id}/rows'
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    rows = rows_response.json()['rows']
    assert rows[0]['status'] == 'error'
    assert 'Unknown major department alias "UNKNOWN".' in rows[0]['messages']


@pytest.mark.asyncio
async def test_analyze_departments_programs_import_requires_major_row_tier(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)

    csv_payload = (
        'row_type,entity_code,entity_name,education_level,major_department_alias,department_alias,head_school_id,head_first_name,head_last_name\n'
        'major_department,GS,Graduate School,,,,,\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/analyze',
        files={'file': ('departments_programs.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_departments_programs_import_analysis(db_session, session_id=session_id)

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/departments-programs/import/sessions/{session_id}/rows'
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    rows = rows_response.json()['rows']
    assert rows[0]['status'] == 'error'
    assert 'Major department rows require an education_level.' in rows[0]['messages']


@pytest.mark.asyncio
async def test_analyze_departments_programs_import_allows_missing_optional_head_columns(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    await _seed_major_department(
        db_session,
        university=admin_context.university,
        name='College',
        code='COL',
    )

    csv_payload = (
        'row_type,entity_code,entity_name,education_level,major_department_alias,department_alias\n'
        'department,COE,College of Engineering,,COL,\n'
        'program,BSCE,BS Civil Engineering,,,COE\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/analyze',
        files={'file': ('departments_programs.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_departments_programs_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/departments-programs/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()
    assert body['rowsDetected'] == 2
    assert body['validRows'] == 2
    assert body['warningCount'] == 1
    assert body['errorCount'] == 0

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/departments-programs/import/sessions/{session_id}/rows'
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    rows = rows_response.json()['rows']
    assert rows[0]['status'] == 'warning'
    assert (
        'Department head columns are optional. They were omitted from this file, '
        'so head assignment will be skipped for this row.'
    ) in rows[0]['messages']
    assert rows[1]['status'] == 'valid'


@pytest.mark.asyncio
async def test_discard_departments_programs_import_session_removes_review_state(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    tmp_path,
) -> None:
    await login_admin(api_client, admin_context)
    staged_file = tmp_path / 'departments-review.csv'
    staged_file.write_text('departments draft', encoding='utf-8')
    import_session = UniversitySetupImportSession(
        university_id=admin_context.university.id,
        created_by_user_id=admin_context.user.id,
        import_type=UniversitySetupImportType.DEPARTMENTS_PROGRAMS,
        status=UniversitySetupImportStatus.READY_FOR_APPLY,
        source_filename='departments_programs.csv',
        source_content_type='text/csv',
        source_file_hash='draft-hash',
        source_file_size_bytes=20,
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
    await db_session.commit()
    session_id = import_session.id

    response = await api_client.delete(
        f'/api/v1/university-admin/university-setup/departments-programs/import/sessions/{session_id}'
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    assert response.json() == {'sessionId': session_id, 'discarded': True}
    db_session.expire_all()
    assert await db_session.get(UniversitySetupImportSession, session_id) is None
    assert not staged_file.exists()


@pytest.mark.asyncio
async def test_apply_departments_programs_import_replaces_duplicates_by_code(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    old_major = await _seed_major_department(
        db_session,
        university=admin_context.university,
        name='Old College',
        code='OLD',
    )
    new_major = await _seed_major_department(
        db_session,
        university=admin_context.university,
        name='College',
        code='COL',
    )
    department = Department(
        university_id=admin_context.university.id,
        major_department_id=old_major.id,
        name='Old Engineering',
        short_name='COE',
        head_user_id=None,
    )
    db_session.add(department)
    await db_session.flush()
    program = Program(
        university_id=admin_context.university.id,
        department_id=department.id,
        name='Old Chemical Engineering',
        program_code='BSCHE',
    )
    db_session.add(program)
    await db_session.commit()
    new_major_id = new_major.id

    csv_payload = (
        'row_type,entity_code,entity_name,education_level,major_department_alias,department_alias,head_school_id,head_first_name,head_last_name\n'
        'department,COE,College of Engineering,,COL,,,,\n'
        'program,BSCHE,BS Chemical Engineering,,,COE,,,\n'
    )
    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/analyze',
        files={'file': ('departments_programs.csv', csv_payload, 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_departments_programs_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/apply',
        json={'sessionId': session_id, 'duplicateMode': 'replace'},
    )
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_departments_programs_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/departments-programs/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()['result']
    assert body['departmentsUpdated'] == 1
    assert body['programsUpdated'] == 1
    await db_session.refresh(department)
    await db_session.refresh(program)
    assert department.name == 'College of Engineering'
    assert department.major_department_id == new_major_id
    assert program.name == 'BS Chemical Engineering'
    assert program.department_id == department.id


@pytest.mark.asyncio
async def test_apply_departments_programs_import_skips_duplicates_and_imports_new_rows(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    major = await _seed_major_department(
        db_session,
        university=admin_context.university,
        name='College',
        code='COL',
    )
    existing_department = Department(
        university_id=admin_context.university.id,
        major_department_id=major.id,
        name='Existing Engineering',
        short_name='COE',
        head_user_id=None,
    )
    db_session.add(existing_department)
    await db_session.flush()
    db_session.add(
        Program(
            university_id=admin_context.university.id,
            department_id=existing_department.id,
            name='Existing Chemical Engineering',
            program_code='BSCHE',
        )
    )
    await db_session.commit()
    university_id = admin_context.university.id

    csv_payload = (
        'row_type,entity_code,entity_name,education_level,major_department_alias,department_alias,head_school_id,head_first_name,head_last_name\n'
        'department,COE,College of Engineering,,COL,,,,\n'
        'program,BSCHE,BS Chemical Engineering,,,COE,,,\n'
        'department,CHTM,College of Hospitality and Tourism Management,,COL,,,,\n'
        'program,BSHRM,BS Hospitality Management,,,CHTM,,,\n'
    )
    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/analyze',
        files={'file': ('departments_programs.csv', csv_payload, 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_departments_programs_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/apply',
        json={'sessionId': session_id, 'duplicateMode': 'skip'},
    )
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_departments_programs_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/departments-programs/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()['result']
    assert body['departmentsSkipped'] == 1
    assert body['programsSkipped'] == 1
    assert body['departmentsCreated'] == 1
    assert body['programsCreated'] == 1
    created_department = await db_session.scalar(
        select(Department).where(
            Department.university_id == university_id,
            Department.short_name == 'CHTM',
        )
    )
    created_program = await db_session.scalar(
        select(Program).where(
            Program.university_id == university_id,
            Program.program_code == 'BSHRM',
        )
    )
    assert created_department is not None
    assert created_program is not None
    assert created_program.department_id == created_department.id


@pytest.mark.asyncio
async def test_analyze_departments_programs_import_supports_major_departments_and_head_duplicates(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    existing_head = User(
        university_id=admin_context.university.id,
        school_id='DH-1001',
        first_name='Dahlia',
        last_name='Head',
        username='dh1001',
        email=None,
        hashed_password='hashed',
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(existing_head)
    await db_session.flush()
    db_session.add(UserRole(user_id=existing_head.id, role_id=roles[RoleName.DEPARTMENT_HEAD].id))
    await db_session.commit()

    csv_payload = (
        'row_type,entity_code,entity_name,education_level,major_department_alias,department_alias,head_school_id,head_first_name,head_last_name\n'
        'major_department,GS,Graduate School,college,,,,,\n'
        'department,GSO,Graduate Studies Office,,GS,,DH-1001,Dahlia,Head\n'
        'program,MAED,Master of Arts in Education,,,GSO,,,\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/analyze',
        files={'file': ('departments_programs.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_departments_programs_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/departments-programs/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()
    assert body['rowsDetected'] == 3
    assert body['validRows'] == 3
    assert body['warningCount'] == 1
    assert body['errorCount'] == 0
    assert any(match['duplicateKind'] == 'head_user' for match in body['duplicateMatches'])


@pytest.mark.asyncio
async def test_analyze_departments_programs_import_rejects_partial_head_fields(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    await _seed_major_department(
        db_session,
        university=admin_context.university,
        name='College',
        code='COL',
    )
    await db_session.commit()

    csv_payload = (
        'row_type,entity_code,entity_name,education_level,major_department_alias,department_alias,head_school_id,head_first_name,head_last_name\n'
        'department,COE,College of Engineering,,COL,,DH-1001,Dahlia,\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/analyze',
        files={'file': ('departments_programs.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_departments_programs_import_analysis(db_session, session_id=session_id)

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/departments-programs/import/sessions/{session_id}/rows'
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    rows = rows_response.json()['rows']
    assert rows[0]['status'] == 'error'
    assert (
        'Department rows defining a head must include head_school_id, '
        'head_first_name, and head_last_name.' in rows[0]['messages']
    )


@pytest.mark.asyncio
async def test_apply_departments_programs_import_creates_major_department_and_head_user(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    university_id = admin_context.university.id
    csv_payload = (
        'row_type,entity_code,entity_name,education_level,major_department_alias,department_alias,head_school_id,head_first_name,head_last_name\n'
        'major_department,GS,Graduate School,college,,,,,\n'
        'department,GSO,Graduate Studies Office,,GS,,DH-1001,Dahlia,Head\n'
        'program,MAED,Master of Arts in Education,,,GSO,,,\n'
    )
    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/analyze',
        files={'file': ('departments_programs.csv', csv_payload, 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_departments_programs_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/apply',
        json={'sessionId': session_id, 'duplicateMode': 'replace'},
    )
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_departments_programs_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/departments-programs/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()['result']
    assert body['majorDepartmentsCreated'] == 1
    assert body['departmentsCreated'] == 1
    assert body['programsCreated'] == 1
    assert body['headUsersCreated'] == 1

    created_department = await db_session.scalar(
        select(Department).where(
            Department.university_id == university_id,
            Department.short_name == 'GSO',
        )
    )
    assert created_department is not None
    created_major_department = await db_session.scalar(
        select(MajorDepartment).where(
            MajorDepartment.university_id == university_id,
            MajorDepartment.code == 'GS',
        )
    )
    assert created_major_department is not None
    created_head = await db_session.scalar(
        select(User).where(
            User.university_id == university_id,
            User.school_id == 'DH-1001',
        )
    )
    assert created_head is not None
    assert created_department.major_department_id == created_major_department.id
    assert created_department.head_user_id == created_head.id
    assert created_head.department_id == created_department.id


@pytest.mark.asyncio
async def test_apply_departments_programs_import_skip_preserves_school_id_conflict_head_assignment(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    university_id = admin_context.university.id
    await _seed_major_department(
        db_session,
        university=admin_context.university,
        name='College',
        code='COL',
    )
    existing_head = User(
        university_id=admin_context.university.id,
        school_id='DH-1001',
        first_name='Old',
        last_name='Head',
        username='dh1001',
        email=None,
        hashed_password='hashed',
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(existing_head)
    await db_session.flush()
    db_session.add(UserRole(user_id=existing_head.id, role_id=roles[RoleName.DEPARTMENT_HEAD].id))
    await db_session.commit()

    csv_payload = (
        'row_type,entity_code,entity_name,education_level,major_department_alias,department_alias,head_school_id,head_first_name,head_last_name\n'
        'department,COE,College of Engineering,,COL,,DH-1001,Dahlia,Head\n'
    )
    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/analyze',
        files={'file': ('departments_programs.csv', csv_payload, 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_departments_programs_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments-programs/import/apply',
        json={'sessionId': session_id, 'duplicateMode': 'skip'},
    )
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_departments_programs_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/departments-programs/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()['result']
    assert body['departmentsCreated'] == 1
    assert body['headUsersSkipped'] == 1

    created_department = await db_session.scalar(
        select(Department).where(
            Department.university_id == university_id,
            Department.short_name == 'COE',
        )
    )
    assert created_department is not None
    assert created_department.head_user_id is None
    await db_session.refresh(existing_head)
    assert existing_head.department_id is None


@pytest.mark.asyncio
async def test_replacing_department_head_reassigns_new_head_and_clears_previous_assignment(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    previous_head = await _seed_department_head(
        db_session,
        university=admin_context.university,
        roles=roles,
        email='previous-head@example.edu',
    )
    next_head = await _seed_department_head(
        db_session,
        university=admin_context.university,
        roles=roles,
        email='next-head@example.edu',
    )
    major = await _seed_major_department(
        db_session,
        university=admin_context.university,
        name='College',
        code='COL',
    )
    department = Department(
        university_id=admin_context.university.id,
        major_department_id=major.id,
        name='College of Business',
        short_name='COB',
        head_user_id=previous_head.id,
    )
    db_session.add(department)
    await db_session.flush()
    previous_head.department_id = department.id
    previous_head.program_id = None
    await db_session.commit()

    response = await api_client.patch(
        f'/api/v1/university-admin/university-setup/departments/{department.id}',
        json={
            'name': 'College of Business',
            'shortName': 'COB',
            'majorDepartmentId': major.id,
            'headUserId': next_head.id,
        },
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    await db_session.refresh(previous_head)
    await db_session.refresh(next_head)
    assert previous_head.department_id is None
    assert previous_head.program_id is None
    assert next_head.department_id == department.id
    assert next_head.program_id is None


@pytest.mark.asyncio
async def test_department_crud_rejects_cross_tenant_parent_or_head_user(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
    university_factory,
) -> None:
    await login_admin(api_client, admin_context)
    other_university = await university_factory(name='Other Tenant')
    other_major = await _seed_major_department(
        db_session,
        university=other_university,
        name='Other College',
        code='OC',
    )
    other_head = await _seed_department_head(
        db_session,
        university=other_university,
        roles=roles,
        email='other-head@example.edu',
    )

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments',
        json={
            'name': 'College of Business',
            'shortName': 'COB',
            'majorDepartmentId': other_major.id,
            'headUserId': other_head.id,
        },
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST, response.text
    body = response.json()
    assert body['error']['code'] == 'MAJOR_DEPARTMENT_INVALID'
    assert body['requestId']


@pytest.mark.asyncio
async def test_major_department_create_update_delete_and_in_use_guard(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)

    create_response = await api_client.post(
        '/api/v1/university-admin/university-setup/major-departments',
        json={'name': 'Graduate School', 'shortName': 'GS', 'educationLevel': 'college'},
    )
    assert create_response.status_code == status.HTTP_201_CREATED, create_response.text
    created = create_response.json()
    assert created['name'] == 'Graduate School'
    assert created['shortName'] == 'GS'
    assert created['educationLevel'] == 'college'

    update_response = await api_client.patch(
        f'/api/v1/university-admin/university-setup/major-departments/{created["id"]}',
        json={'name': 'Graduate Studies', 'shortName': 'GSD', 'educationLevel': 'college'},
    )
    assert update_response.status_code == status.HTTP_200_OK, update_response.text
    assert update_response.json()['name'] == 'Graduate Studies'
    assert update_response.json()['educationLevel'] == 'college'

    major_department = await db_session.get(MajorDepartment, created['id'])
    assert major_department is not None
    linked_department = Department(
        university_id=admin_context.university.id,
        major_department_id=major_department.id,
        name='Graduate Programs Office',
        short_name='GPO',
    )
    db_session.add(linked_department)
    await db_session.commit()

    in_use_response = await api_client.delete(
        f'/api/v1/university-admin/university-setup/major-departments/{created["id"]}'
    )
    assert in_use_response.status_code == status.HTTP_400_BAD_REQUEST, in_use_response.text
    assert in_use_response.json()['error']['code'] == 'MAJOR_DEPARTMENT_IN_USE'

    await db_session.delete(linked_department)
    await db_session.commit()

    delete_response = await api_client.delete(
        f'/api/v1/university-admin/university-setup/major-departments/{created["id"]}'
    )
    assert delete_response.status_code == status.HTTP_204_NO_CONTENT, delete_response.text
    db_session.expire_all()
    archived = await db_session.get(MajorDepartment, created['id'])
    assert archived is not None
    assert archived.archived_at is not None


@pytest.mark.asyncio
async def test_department_and_program_conflicts_return_user_safe_errors(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    major = await _seed_major_department(
        db_session,
        university=admin_context.university,
        name='College',
        code='COL',
    )
    department = Department(
        university_id=admin_context.university.id,
        major_department_id=major.id,
        name='College of Computer Science',
        short_name='CCS',
    )
    db_session.add(department)
    await db_session.flush()
    db_session.add(
        Program(
            university_id=admin_context.university.id,
            department_id=department.id,
            name='BS Information Technology',
            program_code='BSIT',
        )
    )
    await db_session.commit()

    duplicate_department = await api_client.post(
        '/api/v1/university-admin/university-setup/departments',
        json={
            'name': 'College of Computer Science',
            'shortName': 'CCS2',
            'majorDepartmentId': major.id,
        },
    )
    assert duplicate_department.status_code == status.HTTP_409_CONFLICT, duplicate_department.text
    assert duplicate_department.json()['error']['code'] == 'DEPARTMENT_CONFLICT'

    duplicate_department_code = await api_client.post(
        '/api/v1/university-admin/university-setup/departments',
        json={
            'name': 'College of Computing',
            'shortName': 'CCS',
            'majorDepartmentId': major.id,
        },
    )
    assert duplicate_department_code.status_code == status.HTTP_409_CONFLICT, (
        duplicate_department_code.text
    )
    assert duplicate_department_code.json()['error']['code'] == 'DEPARTMENT_CODE_CONFLICT'

    duplicate_program = await api_client.post(
        f'/api/v1/university-admin/university-setup/departments/{department.id}/programs',
        json={'name': 'BS Information Technology', 'programCode': 'BSIT-EVE'},
    )
    assert duplicate_program.status_code == status.HTTP_409_CONFLICT, duplicate_program.text
    assert duplicate_program.json()['error']['code'] == 'PROGRAM_NAME_CONFLICT'

    duplicate_program_code = await api_client.post(
        f'/api/v1/university-admin/university-setup/departments/{department.id}/programs',
        json={'name': 'BSIT Evening', 'programCode': 'BSIT'},
    )
    assert duplicate_program_code.status_code == status.HTTP_409_CONFLICT, (
        duplicate_program_code.text
    )
    assert duplicate_program_code.json()['error']['code'] == 'PROGRAM_CONFLICT'


@pytest.mark.asyncio
async def test_university_setup_rejects_faculty_role(
    api_client: AsyncClient,
    faculty_context: AdminContext,
) -> None:
    await login_context(api_client, faculty_context)

    response = await api_client.get(
        '/api/v1/university-admin/university-setup/departments-programs'
    )

    assert response.status_code == status.HTTP_403_FORBIDDEN, response.text
    assert response.json()['error']['code'] == 'FORBIDDEN'


@pytest.mark.asyncio
async def test_university_setup_rejects_super_admin_role(
    api_client: AsyncClient,
    super_admin_context: AdminContext,
) -> None:
    await login_context(api_client, super_admin_context)

    response = await api_client.get(
        '/api/v1/university-admin/university-setup/departments-programs'
    )

    assert response.status_code == status.HTTP_403_FORBIDDEN, response.text
    assert response.json()['error']['code'] == 'FORBIDDEN'
