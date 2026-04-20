from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.api.v1.endpoints import academic as academic_module
from app.models.academic import (
    Modality,
    SchoolTerm,
    SchoolYear,
    Subject,
    SubjectOffering,
    SubjectType,
    TermSemester,
)
from app.models.department import Department
from app.models.evaluations import EvaluationPeriod, PeriodState, TemplateMode
from app.models.major_department import MajorDepartment
from fastapi import status
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from .conftest import AdminContext, login_admin, login_context


async def _get_school_term(
    db_session: AsyncSession,
    *,
    school_year_id: int,
    semester: TermSemester,
) -> SchoolTerm:
    term = await db_session.scalar(
        select(SchoolTerm).where(
            SchoolTerm.school_year_id == school_year_id,
            SchoolTerm.semester == semester,
        )
    )
    assert term is not None
    return term


async def _get_modality_id(db_session: AsyncSession) -> int:
    modality_id = await db_session.scalar(select(Modality.id).limit(1))
    assert modality_id is not None
    return modality_id


@pytest.mark.asyncio
async def test_list_school_terms_returns_tenant_owned_years(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)

    response = await api_client.get('/api/v1/academic/terms')

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert [year['label'] for year in body['data']] == [
        'AY 2026 - 2027',
        'AY 2025 - 2026',
    ]
    first_year = body['data'][0]
    assert 'label' in first_year
    assert [term['label'] for term in first_year['terms']] == [
        '1st Semester',
        '2nd Semester',
        'Summer',
    ]
    assert all(year['owned_by_tenant'] is True for year in body['data'])
    assert {year['source'] for year in body['data']} == {'tenant'}


@pytest.mark.asyncio
async def test_list_modalities_returns_seeded_values(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)

    response = await api_client.get('/api/v1/academic/modalities')

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    modality_names = {entry['name'] for entry in body['data']}
    assert {'Online', 'Face-to-Face', 'Hybrid'}.issubset(modality_names)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('method', 'path', 'json'),
    [
        ('get', '/api/v1/academic/terms', None),
        ('get', '/api/v1/academic/modalities', None),
        ('get', '/api/v1/academic/school-years', None),
        ('get', '/api/v1/academic/school-years/validate-create?yearStart=2027', None),
        ('get', '/api/v1/academic/school-years/100/terms', None),
        (
            'post',
            '/api/v1/academic/school-years',
            {'year_start': 2027, 'terms': ['1st Semester', '2nd Semester', 'Summer']},
        ),
        (
            'patch',
            '/api/v1/academic/school-years/100',
            {'version': 1, 'is_active': False},
        ),
        (
            'patch',
            '/api/v1/academic/school-years/100/terms',
            {'version': 1, 'terms': ['1st Semester', '2nd Semester']},
        ),
    ],
)
async def test_planner_reads_require_university_admin_role(
    api_client: AsyncClient,
    faculty_context: AdminContext,
    super_admin_context: AdminContext,
    method: str,
    path: str,
    json: dict[str, object] | None,
) -> None:
    for context in (faculty_context, super_admin_context):
        await login_context(api_client, context)
        response = await api_client.request(method, path, json=json)
        assert response.status_code == status.HTTP_403_FORBIDDEN, response.text
        body = response.json()
        assert body['error']['code'] == 'FORBIDDEN'
        assert body['requestId']
        await api_client.post('/api/v1/auth/logout')


@pytest.mark.asyncio
async def test_school_year_manager_lists_tenant_only_rows_with_search_and_effective_status(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    university_factory,
) -> None:
    await login_admin(api_client, admin_context)

    other_university = await university_factory(name='Other School Year University')
    other_university_year = SchoolYear(
        university_id=other_university.id,
        year_start=2028,
        year_end=2029,
        is_active=True,
        version=1,
    )
    inactive_year = SchoolYear(
        university_id=admin_context.university.id,
        year_start=2027,
        year_end=2028,
        is_active=False,
        version=3,
    )
    db_session.add_all([other_university_year, inactive_year])
    await db_session.flush()
    db_session.add_all(
        [
            SchoolTerm(
                school_year_id=inactive_year.id,
                university_id=admin_context.university.id,
                semester=semester,
            )
            for semester in TermSemester
        ]
    )
    await db_session.commit()
    active_school_year_id = await db_session.scalar(
        select(SchoolYear.id).where(
            SchoolYear.university_id == admin_context.university.id,
            SchoolYear.year_start == 2025,
            SchoolYear.year_end == 2026,
        )
    )
    assert active_school_year_id is not None
    first_term = await _get_school_term(
        db_session,
        school_year_id=active_school_year_id,
        semester=TermSemester.FIRST,
    )
    modality_id = await _get_modality_id(db_session)
    db_session.add(
        EvaluationPeriod(
            university_id=admin_context.university.id,
            term_id=first_term.id,
            assessment_period='midterm',
            state=PeriodState.SCHEDULED,
            start_at=datetime.now(UTC) + timedelta(days=10),
            end_at=datetime.now(UTC) + timedelta(days=18),
            template_mode=TemplateMode.SEPARATE,
            notification_enabled=True,
            version=1,
            created_by=admin_context.user.id,
            updated_by=admin_context.user.id,
            modality_id=modality_id,
        )
    )
    await db_session.commit()

    default_response = await api_client.get('/api/v1/academic/school-years')
    assert default_response.status_code == status.HTTP_200_OK, default_response.text
    default_body = default_response.json()
    assert default_body['pagination'] == {
        'page': 1,
        'pageSize': 5,
        'totalItems': 4,
        'totalPages': 1,
    }
    assert [row['label'] for row in default_body['data']] == [
        'AY 2026 - 2027',
        'AY 2025 - 2026',
        'AY 2027 - 2028',
        'AY 2024 - 2025',
    ]
    assert [row['is_active'] for row in default_body['data']] == [
        True,
        True,
        False,
        False,
    ]
    assert [row['can_retire'] for row in default_body['data']] == [
        True,
        False,
        False,
        False,
    ]
    assert default_body['data'][0]['retire_lock_message'] is None
    assert default_body['data'][1]['retire_lock_message'] == (
        'This school year already has linked evaluation data and cannot be retired.'
    )
    assert default_body['data'][2]['retire_lock_message'] is None
    assert default_body['data'][3]['retire_lock_message'] is None
    assert all(row['owned_by_tenant'] is True for row in default_body['data'])
    assert {row['source'] for row in default_body['data']} == {'tenant'}

    inactive_response = await api_client.get(
        '/api/v1/academic/school-years',
        params={'status': 'inactive', 'q': '2027'},
    )
    assert inactive_response.status_code == status.HTTP_200_OK, inactive_response.text
    inactive_body = inactive_response.json()
    assert inactive_body['pagination']['totalItems'] == 1
    assert [row['label'] for row in inactive_body['data']] == ['AY 2027 - 2028']
    assert inactive_body['data'][0]['is_active'] is False
    assert inactive_body['data'][0]['can_retire'] is False
    assert inactive_body['data'][0]['retire_lock_message'] is None

    all_response = await api_client.get(
        '/api/v1/academic/school-years',
        params={'status': 'all', 'q': '2024', 'pageSize': 1},
    )
    assert all_response.status_code == status.HTTP_200_OK, all_response.text
    all_body = all_response.json()
    assert all_body['pagination'] == {
        'page': 1,
        'pageSize': 1,
        'totalItems': 1,
        'totalPages': 1,
    }
    assert [row['label'] for row in all_body['data']] == ['AY 2024 - 2025']
    assert all_body['data'][0]['is_active'] is False
    assert all_body['data'][0]['can_retire'] is False
    assert all_body['data'][0]['retire_lock_message'] is None


@pytest.mark.asyncio
async def test_school_year_create_validation_reports_duplicate_availability(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)

    duplicate_response = await api_client.get(
        '/api/v1/academic/school-years/validate-create',
        params={'yearStart': 2025},
    )
    assert duplicate_response.status_code == status.HTTP_200_OK, duplicate_response.text
    duplicate_body = duplicate_response.json()
    assert duplicate_body == {
        'year_start': 2025,
        'year_end': 2026,
        'can_create': False,
        'message': 'This school year already exists for your university.',
    }

    available_response = await api_client.get(
        '/api/v1/academic/school-years/validate-create',
        params={'yearStart': 2027},
    )
    assert available_response.status_code == status.HTTP_200_OK, available_response.text
    available_body = available_response.json()
    assert available_body == {
        'year_start': 2027,
        'year_end': 2028,
        'can_create': True,
        'message': None,
    }


@pytest.mark.asyncio
async def test_school_year_reads_auto_create_current_year_on_rollover(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_admin(api_client, admin_context)
    monkeypatch.setattr(academic_module, '_current_school_year_reference_year', lambda: 2027)

    preexisting = await db_session.scalar(
        select(SchoolYear.id).where(
            SchoolYear.university_id == admin_context.university.id,
            SchoolYear.year_start == 2027,
            SchoolYear.year_end == 2028,
        )
    )
    assert preexisting is None

    terms_response = await api_client.get('/api/v1/academic/terms')
    assert terms_response.status_code == status.HTTP_200_OK, terms_response.text
    assert [row['label'] for row in terms_response.json()['data']] == ['AY 2027 - 2028']

    created_year = await db_session.scalar(
        select(SchoolYear).where(
            SchoolYear.university_id == admin_context.university.id,
            SchoolYear.year_start == 2027,
            SchoolYear.year_end == 2028,
        )
    )
    assert created_year is not None
    assert created_year.is_active is True

    created_terms = (
        await db_session.execute(
            select(SchoolTerm.semester).where(SchoolTerm.school_year_id == created_year.id)
        )
    ).scalars()
    assert {
        semester.value if hasattr(semester, 'value') else str(semester)
        for semester in created_terms
    } == {semester.value for semester in TermSemester}

    validate_response = await api_client.get(
        '/api/v1/academic/school-years/validate-create',
        params={'yearStart': 2027},
    )
    assert validate_response.status_code == status.HTTP_200_OK, validate_response.text
    assert validate_response.json() == {
        'year_start': 2027,
        'year_end': 2028,
        'can_create': False,
        'message': 'This school year already exists for your university.',
    }


@pytest.mark.asyncio
async def test_school_year_create_returns_conflict_when_flush_loses_duplicate_race(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_admin(api_client, admin_context)

    original_flush = academic_module.AsyncSession.flush
    triggered = False

    async def flush_with_duplicate_race(
        session: AsyncSession,
        *args: object,
        **kwargs: object,
    ) -> object:
        nonlocal triggered
        if not triggered and any(
            isinstance(obj, SchoolYear)
            and obj.university_id == admin_context.university.id
            and obj.year_start == 2027
            and obj.year_end == 2028
            for obj in session.new
        ):
            triggered = True
            raise IntegrityError(
                statement='INSERT INTO school_years ...',
                params={},
                orig=Exception('(1062, "Duplicate entry for key \'uq_school_year_university\'")'),
            )
        return await original_flush(session, *args, **kwargs)

    monkeypatch.setattr(academic_module.AsyncSession, 'flush', flush_with_duplicate_race)

    response = await api_client.post(
        '/api/v1/academic/school-years',
        json={'year_start': 2027, 'terms': ['1st Semester', '2nd Semester']},
    )

    assert triggered is True
    assert response.status_code == status.HTTP_409_CONFLICT, response.text
    body = response.json()
    assert body['error']['code'] == 'SCHOOL_YEAR_DUPLICATE'
    assert body['error']['message'] == 'This school year already exists for your university.'
    assert body['requestId']

    created_year = await db_session.scalar(
        select(SchoolYear.id).where(
            SchoolYear.university_id == admin_context.university.id,
            SchoolYear.year_start == 2027,
            SchoolYear.year_end == 2028,
        )
    )
    assert created_year is None


@pytest.mark.asyncio
async def test_school_year_manager_create_reactivate_and_stale_write_refresh_planner_reads(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)

    duplicate_response = await api_client.post(
        '/api/v1/academic/school-years',
        json={'year_start': 2025, 'terms': ['1st Semester', '2nd Semester', 'Summer']},
    )
    assert duplicate_response.status_code == status.HTTP_409_CONFLICT, duplicate_response.text
    duplicate_body = duplicate_response.json()
    assert duplicate_body['error']['code'] == 'SCHOOL_YEAR_DUPLICATE'
    assert duplicate_body['requestId']

    invalid_terms_response = await api_client.post(
        '/api/v1/academic/school-years',
        json={'year_start': 2028, 'terms': []},
    )
    assert invalid_terms_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT

    created_response = await api_client.post(
        '/api/v1/academic/school-years',
        json={'year_start': 2027, 'terms': ['2nd Semester', '1st Semester']},
    )
    assert created_response.status_code == status.HTTP_201_CREATED, created_response.text
    created_body = created_response.json()
    assert created_body['year_start'] == 2027
    assert created_body['year_end'] == 2028
    assert created_body['is_active'] is True
    assert created_body['version'] == 1
    assert [term['label'] for term in created_body['terms']] == [
        '1st Semester',
        '2nd Semester',
    ]

    planner_response = await api_client.get('/api/v1/academic/terms')
    assert planner_response.status_code == status.HTTP_200_OK, planner_response.text
    planner_labels = [row['label'] for row in planner_response.json()['data']]
    assert 'AY 2027 - 2028' in planner_labels
    assert 'AY 2024 - 2025' not in planner_labels

    retired_response = await api_client.patch(
        f'/api/v1/academic/school-years/{created_body["id"]}',
        json={'version': created_body['version'], 'is_active': False},
    )
    assert retired_response.status_code == status.HTTP_200_OK, retired_response.text
    retired_body = retired_response.json()
    assert retired_body['is_active'] is False
    assert retired_body['version'] == 2

    stale_response = await api_client.patch(
        f'/api/v1/academic/school-years/{created_body["id"]}',
        json={'version': 1, 'is_active': True},
    )
    assert stale_response.status_code == status.HTTP_409_CONFLICT, stale_response.text
    stale_body = stale_response.json()
    assert stale_body['error']['code'] == 'SCHOOL_YEAR_VERSION_CONFLICT'
    assert stale_body['requestId']

    reactivated_response = await api_client.patch(
        f'/api/v1/academic/school-years/{created_body["id"]}',
        json={'version': retired_body['version'], 'is_active': True},
    )
    assert reactivated_response.status_code == status.HTTP_200_OK, reactivated_response.text
    reactivated_body = reactivated_response.json()
    assert reactivated_body['is_active'] is True
    assert reactivated_body['version'] == 3

    refreshed_planner_response = await api_client.get('/api/v1/academic/terms')
    assert refreshed_planner_response.status_code == status.HTTP_200_OK
    refreshed_labels = [row['label'] for row in refreshed_planner_response.json()['data']]
    assert 'AY 2027 - 2028' in refreshed_labels

    past_response = await api_client.post(
        '/api/v1/academic/school-years',
        json={'year_start': 2023, 'terms': ['Summer']},
    )
    assert past_response.status_code == status.HTTP_201_CREATED, past_response.text
    past_body = past_response.json()
    assert past_body['is_active'] is False
    assert [term['label'] for term in past_body['terms']] == ['Summer']

    past_planner_response = await api_client.get('/api/v1/academic/terms')
    assert past_planner_response.status_code == status.HTTP_200_OK
    assert 'AY 2023 - 2024' not in [row['label'] for row in past_planner_response.json()['data']]

    past_reactivate = await api_client.patch(
        f'/api/v1/academic/school-years/{past_body["id"]}',
        json={'version': past_body['version'], 'is_active': True},
    )
    assert past_reactivate.status_code == status.HTTP_409_CONFLICT, past_reactivate.text
    assert past_reactivate.json()['error']['code'] == 'SCHOOL_YEAR_NOT_ELIGIBLE'


@pytest.mark.asyncio
async def test_school_year_terms_edit_state_and_update_block_in_use_term_removal(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)

    created_response = await api_client.post(
        '/api/v1/academic/school-years',
        json={'year_start': 2027, 'terms': ['1st Semester', '2nd Semester', 'Summer']},
    )
    assert created_response.status_code == status.HTTP_201_CREATED, created_response.text
    created_body = created_response.json()
    school_year_id = created_body['id']

    first_term = await _get_school_term(
        db_session,
        school_year_id=school_year_id,
        semester=TermSemester.FIRST,
    )
    second_term = await _get_school_term(
        db_session,
        school_year_id=school_year_id,
        semester=TermSemester.SECOND,
    )
    modality_id = await _get_modality_id(db_session)

    db_session.add(
        EvaluationPeriod(
            university_id=admin_context.university.id,
            term_id=first_term.id,
            assessment_period='midterm',
            state=PeriodState.SCHEDULED,
            start_at=datetime.now(UTC) + timedelta(days=1),
            end_at=datetime.now(UTC) + timedelta(days=8),
            template_mode=TemplateMode.SEPARATE,
            notification_enabled=True,
            version=1,
            created_by=admin_context.user.id,
            updated_by=admin_context.user.id,
            modality_id=modality_id,
        )
    )
    major_department = MajorDepartment(
        university_id=admin_context.university.id,
        name='College',
        code='COL',
    )
    db_session.add(major_department)
    await db_session.flush()
    department = Department(
        university_id=admin_context.university.id,
        major_department_id=major_department.id,
        name='School Year Operations',
        short_name='SYOPS',
    )
    db_session.add(department)
    await db_session.flush()
    subject = Subject(
        university_id=admin_context.university.id,
        subject_name_abbreviated='SY-EDIT-001',
        subject_full_name='School Year Editing Subject',
    )
    db_session.add(subject)
    await db_session.flush()
    db_session.add(
        SubjectOffering(
            university_id=admin_context.university.id,
            subject_id=subject.id,
            faculty_id=admin_context.user.id,
            school_term_id=second_term.id,
            modality_id=modality_id,
            edp_code='SY-EDIT-001',
            subject_type=SubjectType.STANDARD,
        )
    )
    await db_session.commit()

    edit_state_response = await api_client.get(
        f'/api/v1/academic/school-years/{school_year_id}/terms'
    )
    assert edit_state_response.status_code == status.HTTP_200_OK, edit_state_response.text
    edit_state_body = edit_state_response.json()
    assert edit_state_body['label'] == 'AY 2027 - 2028'
    assert edit_state_body['version'] == 1
    assert edit_state_body['termOptions'] == [
        {
            'semester': '1st Semester',
            'label': '1st Semester',
            'selected': True,
            'locked': True,
            'lockedReason': 'This term already has linked records and cannot be removed.',
        },
        {
            'semester': '2nd Semester',
            'label': '2nd Semester',
            'selected': True,
            'locked': True,
            'lockedReason': 'This term already has linked records and cannot be removed.',
        },
        {
            'semester': 'Summer',
            'label': 'Summer',
            'selected': True,
            'locked': False,
            'lockedReason': None,
        },
    ]

    locked_removal_response = await api_client.patch(
        f'/api/v1/academic/school-years/{school_year_id}/terms',
        json={'version': 1, 'terms': ['Summer']},
    )
    assert locked_removal_response.status_code == status.HTTP_409_CONFLICT, (
        locked_removal_response.text
    )
    locked_removal_body = locked_removal_response.json()
    assert locked_removal_body['error']['code'] == 'SCHOOL_YEAR_TERM_IN_USE'
    assert locked_removal_body['requestId']

    updated_response = await api_client.patch(
        f'/api/v1/academic/school-years/{school_year_id}/terms',
        json={'version': 1, 'terms': ['1st Semester', '2nd Semester']},
    )
    assert updated_response.status_code == status.HTTP_200_OK, updated_response.text
    updated_body = updated_response.json()
    assert updated_body['version'] == 2
    assert [term['label'] for term in updated_body['terms']] == [
        '1st Semester',
        '2nd Semester',
    ]

    stale_response = await api_client.patch(
        f'/api/v1/academic/school-years/{school_year_id}/terms',
        json={'version': 1, 'terms': ['1st Semester', '2nd Semester', 'Summer']},
    )
    assert stale_response.status_code == status.HTTP_409_CONFLICT, stale_response.text
    assert stale_response.json()['error']['code'] == 'SCHOOL_YEAR_VERSION_CONFLICT'


@pytest.mark.asyncio
async def test_school_year_inactivation_is_blocked_once_assignments_exist(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)

    created_response = await api_client.post(
        '/api/v1/academic/school-years',
        json={'year_start': 2027, 'terms': ['1st Semester', '2nd Semester']},
    )
    assert created_response.status_code == status.HTTP_201_CREATED, created_response.text
    created_body = created_response.json()

    first_term = await _get_school_term(
        db_session,
        school_year_id=created_body['id'],
        semester=TermSemester.FIRST,
    )
    modality_id = await _get_modality_id(db_session)

    db_session.add(
        EvaluationPeriod(
            university_id=admin_context.university.id,
            term_id=first_term.id,
            assessment_period='midterm',
            state=PeriodState.SCHEDULED,
            start_at=datetime.now(UTC) + timedelta(days=10),
            end_at=datetime.now(UTC) + timedelta(days=18),
            template_mode=TemplateMode.SEPARATE,
            notification_enabled=True,
            version=1,
            created_by=admin_context.user.id,
            updated_by=admin_context.user.id,
            modality_id=modality_id,
        )
    )
    await db_session.commit()

    response = await api_client.patch(
        f'/api/v1/academic/school-years/{created_body["id"]}',
        json={'version': created_body['version'], 'is_active': False},
    )

    assert response.status_code == status.HTTP_409_CONFLICT, response.text
    body = response.json()
    assert body['error']['code'] == 'SCHOOL_YEAR_IN_USE'
    assert body['error']['message'] == (
        'This school year already has linked evaluation data and cannot be retired.'
    )
    assert body['requestId']
