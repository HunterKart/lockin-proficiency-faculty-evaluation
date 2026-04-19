from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.core.timezone import PREFERRED_TIMEZONE
from app.models.academic import (
    Modality,
    ModalityName,
    SchoolTerm,
    SchoolYear,
    TermSemester,
)
from app.models.evaluations import (
    AssignmentState,
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    PeriodState,
    TemplateStatus,
)
from fastapi import status
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .conftest import AdminContext, login_admin, login_context


async def _get_tenant_assignment_slice(
    *,
    db_session: AsyncSession,
    admin_context: AdminContext,
) -> tuple[int, int]:
    row = (
        await db_session.execute(
            select(SchoolYear.id, SchoolTerm.id)
            .join(SchoolTerm, SchoolTerm.school_year_id == SchoolYear.id)
            .where(
                SchoolYear.university_id == admin_context.university.id,
                SchoolTerm.university_id == admin_context.university.id,
                SchoolTerm.semester == TermSemester.FIRST,
                SchoolYear.year_start == 2025,
            )
        )
    ).first()
    assert row is not None
    return int(row[0]), int(row[1])


async def _get_tenant_term_lookup(
    *,
    db_session: AsyncSession,
    admin_context: AdminContext,
) -> dict[tuple[int, TermSemester], tuple[int, int]]:
    rows = (
        await db_session.execute(
            select(
                SchoolYear.year_start,
                SchoolYear.id,
                SchoolTerm.semester,
                SchoolTerm.id,
            )
            .join(SchoolTerm, SchoolTerm.school_year_id == SchoolYear.id)
            .where(
                SchoolYear.university_id == admin_context.university.id,
                SchoolTerm.university_id == admin_context.university.id,
            )
        )
    ).all()
    return {
        (int(year_start), semester): (int(school_year_id), int(term_id))
        for year_start, school_year_id, semester, term_id in rows
    }


async def _get_modality_id(
    *,
    db_session: AsyncSession,
    modality_name: ModalityName,
) -> int:
    modality_id = await db_session.scalar(select(Modality.id).where(Modality.name == modality_name))
    assert modality_id is not None
    return int(modality_id)


def _build_assignment_create_payload(
    *,
    school_year_id: int,
    term_id: int,
    modality_id: int,
    student_template_id: int,
    department_template_id: int,
    start_at: datetime,
    end_at: datetime,
) -> dict[str, object]:
    return {
        'school_year_id': school_year_id,
        'term_id': term_id,
        'modality_id': modality_id,
        'assessment_period': 'midterm',
        'start_at': start_at.isoformat(),
        'end_at': end_at.isoformat(),
        'template_setup': {
            'mode': 'separate',
            'student_template_id': student_template_id,
            'department_head_template_id': department_template_id,
        },
        'notification_enabled': True,
        'confirmation_phrase': 'SCHEDULE',
    }


async def _seed_periods(
    *,
    db_session: AsyncSession,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> dict[str, int]:
    term_lookup = await _get_tenant_term_lookup(
        db_session=db_session,
        admin_context=admin_context,
    )
    _, first_term_2024_id = term_lookup[(2024, TermSemester.FIRST)]
    school_year_2024_id, second_term_2024_id = term_lookup[(2024, TermSemester.SECOND)]
    _, summer_term_2024_id = term_lookup[(2024, TermSemester.SUMMER)]
    _, first_term_2025_id = term_lookup[(2025, TermSemester.FIRST)]
    online_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.ONLINE,
    )
    face_to_face_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.FACE_TO_FACE,
    )
    hybrid_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.HYBRID,
    )

    student_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.STUDENT,
    )
    department_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
    )
    student_template_version = EvaluationTemplateVersion(
        template_id=student_template.id,
        version_number=student_template.version,
        payload={
            'template_id': student_template.id,
            'version': student_template.version,
        },
    )
    department_template_version = EvaluationTemplateVersion(
        template_id=department_template.id,
        version_number=department_template.version,
        payload={
            'template_id': department_template.id,
            'version': department_template.version,
        },
    )
    db_session.add_all([student_template_version, department_template_version])
    await db_session.flush()

    now = datetime.now(tz=UTC)
    periods = [
        EvaluationPeriod(
            university_id=admin_context.university.id,
            term_id=first_term_2024_id,
            modality_id=online_modality_id,
            assessment_period='midterm',
            state=PeriodState.SCHEDULED,
            start_at=now + timedelta(days=14),
            end_at=now + timedelta(days=24),
            created_by=admin_context.user.id,
            updated_by=admin_context.user.id,
            summary_snapshot={
                'assessment_period': 'midterm',
                'assessment_period_label': 'Midterm',
                'start_at': (now + timedelta(days=14)).isoformat(),
                'end_at': (now + timedelta(days=24)).isoformat(),
                'school_year_label': 'AY 2024 - 2025',
                'semester': '1st Semester',
                'notification_enabled': True,
                'template_mode': 'separate',
                'template_setup': {
                    'mode': 'separate',
                    'student_template': {
                        'template_id': student_template.id,
                        'template_name': student_template.name,
                        'intended_evaluator': 'student',
                        'template_version_id': student_template_version.id,
                        'template_version_number': student_template.version,
                        'legacy_backfill_used': True,
                    },
                    'department_head_template': {
                        'template_id': department_template.id,
                        'template_name': department_template.name,
                        'intended_evaluator': 'department_head',
                        'template_version_id': department_template_version.id,
                        'template_version_number': department_template.version,
                        'legacy_backfill_used': True,
                    },
                },
            },
        ),
        EvaluationPeriod(
            university_id=admin_context.university.id,
            term_id=first_term_2025_id,
            modality_id=face_to_face_modality_id,
            assessment_period='final',
            state=PeriodState.ACTIVE,
            start_at=now + timedelta(days=6),
            end_at=now + timedelta(days=16),
            created_by=admin_context.user.id,
            updated_by=admin_context.user.id,
        ),
        EvaluationPeriod(
            university_id=admin_context.university.id,
            term_id=second_term_2024_id,
            modality_id=hybrid_modality_id,
            assessment_period='midterm',
            state=PeriodState.ENDED,
            start_at=now - timedelta(days=30),
            end_at=now - timedelta(days=10),
            created_by=admin_context.user.id,
            updated_by=admin_context.user.id,
        ),
        EvaluationPeriod(
            university_id=admin_context.university.id,
            term_id=second_term_2024_id,
            modality_id=hybrid_modality_id,
            assessment_period='final',
            state=PeriodState.SCHEDULED,
            start_at=now + timedelta(days=60),
            end_at=now + timedelta(days=70),
            created_by=admin_context.user.id,
            updated_by=admin_context.user.id,
        ),
        EvaluationPeriod(
            university_id=admin_context.university.id,
            term_id=summer_term_2024_id,
            modality_id=hybrid_modality_id,
            assessment_period='midterm',
            state=PeriodState.SCHEDULED,
            start_at=now + timedelta(days=90),
            end_at=now + timedelta(days=100),
            created_by=admin_context.user.id,
            updated_by=admin_context.user.id,
        ),
    ]
    db_session.add_all(periods)
    await db_session.flush()

    db_session.add_all(
        [
            EvaluationPeriodTemplate(
                period_id=periods[0].id,
                template_id=student_template.id,
                template_version_id=student_template_version.id,
                evaluator_role=IntendedEvaluator.STUDENT,
                assigned_state=AssignmentState.SCHEDULED,
                assigned_by=admin_context.user.id,
                assigned_at=now,
            ),
            EvaluationPeriodTemplate(
                period_id=periods[1].id,
                template_id=department_template.id,
                template_version_id=department_template_version.id,
                evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
                assigned_state=AssignmentState.ACTIVE,
                assigned_by=admin_context.user.id,
                assigned_at=now,
            ),
            EvaluationPeriodTemplate(
                period_id=periods[2].id,
                template_id=student_template.id,
                template_version_id=student_template_version.id,
                evaluator_role=IntendedEvaluator.STUDENT,
                assigned_state=AssignmentState.RELEASED,
                assigned_by=admin_context.user.id,
                assigned_at=now,
                released_at=now - timedelta(days=10),
            ),
            EvaluationPeriodTemplate(
                period_id=periods[0].id,
                template_id=department_template.id,
                template_version_id=department_template_version.id,
                evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
                assigned_state=AssignmentState.SCHEDULED,
                assigned_by=admin_context.user.id,
                assigned_at=now,
            ),
            EvaluationPeriodTemplate(
                period_id=periods[3].id,
                template_id=student_template.id,
                template_version_id=student_template_version.id,
                evaluator_role=IntendedEvaluator.STUDENT,
                assigned_state=AssignmentState.SCHEDULED,
                assigned_by=admin_context.user.id,
                assigned_at=now,
            ),
            EvaluationPeriodTemplate(
                period_id=periods[4].id,
                template_id=student_template.id,
                template_version_id=student_template_version.id,
                evaluator_role=IntendedEvaluator.STUDENT,
                assigned_state=AssignmentState.SCHEDULED,
                assigned_by=admin_context.user.id,
                assigned_at=now,
            ),
        ]
    )
    await db_session.commit()
    return {
        'school_year_2024_id': school_year_2024_id,
        'first_term_2024_id': first_term_2024_id,
        'second_term_2024_id': second_term_2024_id,
        'summer_term_2024_id': summer_term_2024_id,
        'first_term_2025_id': first_term_2025_id,
        'online_modality_id': online_modality_id,
        'face_to_face_modality_id': face_to_face_modality_id,
        'hybrid_modality_id': hybrid_modality_id,
        'student_template_id': student_template.id,
        'department_template_id': department_template.id,
    }


@pytest.mark.asyncio
async def test_assignment_meta_returns_configured_limits(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)

    response = await api_client.get('/api/v1/evaluations/periods/meta')
    assert response.status_code == status.HTTP_200_OK
    body = response.json()

    assert body['min_window_days'] == 3
    assert body['max_window_days'] == 365
    assert body['allowed_assessment_periods'] == ['midterm', 'final']
    assert body['min_start_lead_hours'] == 2
    assert body['action_lock_minutes'] == 30
    assert body['default_start_time'] == '06:00'
    assert body['default_end_time'] == '23:59'
    assert body['min_end_offset_days'] == 3
    assert body['default_notification_enabled'] is True
    assert body['server_now']
    assert body['planner_occupancy'] == {
        'occupied_slots': [],
        'occupied_windows': [],
    }
    assert body['template_availability'] == {
        'has_any_eligible_templates': False,
        'has_shared_templates': False,
        'has_separate_templates': False,
        'shared_count': 0,
        'student_count': 0,
        'department_head_count': 0,
    }


@pytest.mark.asyncio
async def test_assignment_template_mode_availability_is_enforced_in_meta_validate_and_create(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_admin(api_client, admin_context)
    fixed_now = datetime(2025, 6, 1, 0, 0, tzinfo=UTC)
    monkeypatch.setattr('app.services.evaluations.assignments.now', lambda: fixed_now)

    student_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.STUDENT,
        status=TemplateStatus.ACTIVE,
    )
    await db_session.commit()

    school_year_id, term_id = await _get_tenant_assignment_slice(
        db_session=db_session,
        admin_context=admin_context,
    )
    online_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.ONLINE,
    )
    start_at = fixed_now + timedelta(days=14)
    end_at = start_at + timedelta(days=5)

    meta_response = await api_client.get('/api/v1/evaluations/periods/meta')
    assert meta_response.status_code == status.HTTP_200_OK
    assert meta_response.json()['template_availability'] == {
        'has_any_eligible_templates': True,
        'has_shared_templates': False,
        'has_separate_templates': False,
        'shared_count': 0,
        'student_count': 1,
        'department_head_count': 0,
    }

    shared_validate_response = await api_client.post(
        '/api/v1/evaluations/periods/validate',
        json={
            'school_year_id': school_year_id,
            'term_id': term_id,
            'modality_id': online_modality_id,
            'assessment_period': 'midterm',
            'start_at': start_at.isoformat(),
            'end_at': end_at.isoformat(),
            'template_setup': {
                'mode': 'shared',
                'shared_template_id': student_template.id,
            },
            'notification_enabled': True,
        },
    )
    assert shared_validate_response.status_code == status.HTTP_409_CONFLICT
    shared_validate_body = shared_validate_response.json()
    assert shared_validate_body['error']['code'] == 'ASSIGNMENT_SHARED_TEMPLATE_UNAVAILABLE'
    assert shared_validate_body['requestId']

    separate_create_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json={
            'school_year_id': school_year_id,
            'term_id': term_id,
            'modality_id': online_modality_id,
            'assessment_period': 'midterm',
            'start_at': start_at.isoformat(),
            'end_at': end_at.isoformat(),
            'template_setup': {
                'mode': 'separate',
                'student_template_id': student_template.id,
                'department_head_template_id': student_template.id,
            },
            'notification_enabled': True,
            'confirmation_phrase': 'SCHEDULE',
        },
    )
    assert separate_create_response.status_code == status.HTTP_409_CONFLICT
    separate_create_body = separate_create_response.json()
    assert separate_create_body['error']['code'] == 'ASSIGNMENT_SEPARATE_TEMPLATES_UNAVAILABLE'
    assert separate_create_body['error']['meta']['missing_roles'] == ['department_head']
    assert separate_create_body['requestId']


@pytest.mark.asyncio
async def test_assignment_validate_prechecks_without_persisting_and_returns_contract_errors(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_admin(api_client, admin_context)

    fixed_now = datetime(2025, 6, 1, 0, 0, tzinfo=UTC)
    monkeypatch.setattr('app.services.evaluations.assignments.now', lambda: fixed_now)

    student_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.STUDENT,
        status=TemplateStatus.ACTIVE,
    )
    department_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        status=TemplateStatus.ACTIVE,
    )
    await db_session.commit()

    school_year_id, term_id = await _get_tenant_assignment_slice(
        db_session=db_session,
        admin_context=admin_context,
    )
    online_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.ONLINE,
    )
    start_at = fixed_now + timedelta(hours=2)
    end_at = start_at + timedelta(days=4)
    payload = {
        key: value
        for key, value in _build_assignment_create_payload(
            school_year_id=school_year_id,
            term_id=term_id,
            modality_id=online_modality_id,
            student_template_id=student_template.id,
            department_template_id=department_template.id,
            start_at=start_at,
            end_at=end_at,
        ).items()
        if key != 'confirmation_phrase'
    }

    count_before = await db_session.scalar(select(func.count()).select_from(EvaluationPeriod))
    validate_response = await api_client.post('/api/v1/evaluations/periods/validate', json=payload)
    count_after = await db_session.scalar(select(func.count()).select_from(EvaluationPeriod))

    assert validate_response.status_code == status.HTTP_204_NO_CONTENT
    assert validate_response.content == b''
    assert count_before == count_after == 0

    too_long_response = await api_client.post(
        '/api/v1/evaluations/periods/validate',
        json={
            **payload,
            'end_at': (start_at + timedelta(days=366)).isoformat(),
        },
    )
    assert too_long_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert too_long_response.json()['error']['code'] == 'ASSIGNMENT_WINDOW_TOO_LONG'

    too_soon_response = await api_client.post(
        '/api/v1/evaluations/periods/validate',
        json={
            **payload,
            'start_at': (fixed_now + timedelta(hours=1, minutes=59)).isoformat(),
            'end_at': (fixed_now + timedelta(days=4)).isoformat(),
        },
    )
    assert too_soon_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert too_soon_response.json()['error']['code'] == 'ASSIGNMENT_START_TOO_SOON'

    too_early_end_response = await api_client.post(
        '/api/v1/evaluations/periods/validate',
        json={
            **payload,
            'end_at': (start_at + timedelta(days=3)).isoformat(),
        },
    )
    assert too_early_end_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    too_early_end_body = too_early_end_response.json()
    assert too_early_end_body['error']['code'] == 'ASSIGNMENT_END_TOO_SOON'
    assert too_early_end_body['error']['meta']['minimum_end_at']

    overlapping_period = EvaluationPeriod(
        university_id=admin_context.university.id,
        term_id=term_id,
        modality_id=online_modality_id,
        assessment_period='midterm',
        state=PeriodState.SCHEDULED,
        start_at=start_at,
        end_at=end_at,
        created_by=admin_context.user.id,
        updated_by=admin_context.user.id,
    )
    db_session.add(overlapping_period)
    await db_session.commit()

    overlap_response = await api_client.post('/api/v1/evaluations/periods/validate', json=payload)
    assert overlap_response.status_code == status.HTTP_409_CONFLICT
    overlap_body = overlap_response.json()
    assert overlap_body['error']['code'] == 'ASSIGNMENT_SLOT_OCCUPIED'
    assert overlap_body['requestId']


@pytest.mark.asyncio
async def test_assignment_validate_rejects_cross_school_year_overlap(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_admin(api_client, admin_context)
    fixed_now = datetime(2025, 6, 1, 0, 0, tzinfo=UTC)
    monkeypatch.setattr('app.services.evaluations.assignments.now', lambda: fixed_now)

    student_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.STUDENT,
        status=TemplateStatus.ACTIVE,
    )
    department_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        status=TemplateStatus.ACTIVE,
    )
    await db_session.commit()

    term_lookup = await _get_tenant_term_lookup(
        db_session=db_session,
        admin_context=admin_context,
    )
    school_year_id, second_term_id = term_lookup[(2025, TermSemester.SECOND)]
    next_school_year = SchoolYear(
        university_id=admin_context.university.id,
        year_start=2026,
        year_end=2027,
        is_active=True,
    )
    db_session.add(next_school_year)
    await db_session.flush()
    next_first_term = SchoolTerm(
        school_year_id=next_school_year.id,
        university_id=admin_context.university.id,
        semester=TermSemester.FIRST,
    )
    db_session.add(next_first_term)
    await db_session.flush()
    await db_session.commit()
    online_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.ONLINE,
    )
    face_to_face_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.FACE_TO_FACE,
    )
    existing_start = datetime(2026, 3, 28, 8, 0, tzinfo=PREFERRED_TIMEZONE)
    existing_end = datetime(2026, 3, 31, 8, 0, tzinfo=PREFERRED_TIMEZONE)
    db_session.add(
        EvaluationPeriod(
            university_id=admin_context.university.id,
            term_id=second_term_id,
            modality_id=online_modality_id,
            assessment_period='midterm',
            state=PeriodState.SCHEDULED,
            start_at=existing_start,
            end_at=existing_end,
            created_by=admin_context.user.id,
            updated_by=admin_context.user.id,
        )
    )
    await db_session.commit()

    payload = {
        key: value
        for key, value in _build_assignment_create_payload(
            school_year_id=next_school_year.id,
            term_id=next_first_term.id,
            modality_id=face_to_face_modality_id,
            student_template_id=student_template.id,
            department_template_id=department_template.id,
            start_at=existing_start + timedelta(hours=1),
            end_at=existing_end + timedelta(days=4),
        ).items()
        if key != 'confirmation_phrase'
    }

    response = await api_client.post('/api/v1/evaluations/periods/validate', json=payload)

    assert response.status_code == status.HTTP_409_CONFLICT
    body = response.json()
    assert body['error']['code'] == 'ASSIGNMENT_WINDOW_OVERLAP'
    assert body['error']['meta']['conflicting_period_id']
    assert body['requestId']


@pytest.mark.asyncio
async def test_assignment_list_supports_pagination_filters_and_search(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    seeded = await _seed_periods(
        db_session=db_session,
        admin_context=admin_context,
        evaluation_template_factory=evaluation_template_factory,
    )

    first_page = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'page': 1, 'page_size': 2},
    )
    assert first_page.status_code == status.HTTP_200_OK
    first_page_body = first_page.json()
    assert first_page_body['pagination'] == {
        'page': 1,
        'page_size': 2,
        'total_items': 5,
        'total_pages': 3,
    }
    assert first_page_body['summary'] == {
        'total': 5,
        'scheduled': 3,
        'active': 1,
        'ended': 1,
        'archived': 0,
    }
    assert len(first_page_body['data']) == 2
    assert first_page_body['data'][0]['school_year_label'] == 'AY 2025 - 2026'
    assert first_page_body['data'][0]['semester'] == '1st Semester'
    assert first_page_body['data'][0]['assessment_period'] == 'final'
    assert first_page_body['data'][1]['school_year_label'] == 'AY 2024 - 2025'
    assert first_page_body['data'][1]['semester'] == 'Summer'
    assert first_page_body['data'][0]['template_setup']['mode'] == 'separate'
    assert (
        first_page_body['data'][1]['template_setup']['student_template']['template_id']
        == (seeded['student_template_id'])
    )

    second_page = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'page': 2, 'page_size': 2},
    )
    assert second_page.status_code == status.HTTP_200_OK
    second_page_body = second_page.json()
    assert second_page_body['pagination']['total_items'] == 5
    assert len(second_page_body['data']) == 2
    assert [(row['semester'], row['assessment_period']) for row in second_page_body['data']] == [
        ('2nd Semester', 'final'),
        ('2nd Semester', 'midterm'),
    ]

    ordered = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'page': 1, 'page_size': 10},
    )
    assert ordered.status_code == status.HTTP_200_OK
    assert [
        (
            row['school_year_label'],
            row['semester'],
            row['assessment_period'],
        )
        for row in ordered.json()['data']
    ] == [
        ('AY 2025 - 2026', '1st Semester', 'final'),
        ('AY 2024 - 2025', 'Summer', 'midterm'),
        ('AY 2024 - 2025', '2nd Semester', 'final'),
        ('AY 2024 - 2025', '2nd Semester', 'midterm'),
        ('AY 2024 - 2025', '1st Semester', 'midterm'),
    ]

    by_state = await api_client.get('/api/v1/evaluations/periods', params={'state': 'active'})
    assert by_state.status_code == status.HTTP_200_OK
    by_state_body = by_state.json()
    assert by_state_body['pagination']['total_items'] == 1
    assert by_state_body['summary'] == {
        'total': 5,
        'scheduled': 3,
        'active': 1,
        'ended': 1,
        'archived': 0,
    }
    assert by_state_body['data'][0]['state'] == 'active'

    by_student_role = await api_client.get(
        '/api/v1/evaluations/periods', params={'role': 'student'}
    )
    assert by_student_role.status_code == status.HTTP_200_OK
    by_student_role_body = by_student_role.json()
    assert by_student_role_body['pagination']['total_items'] == 4
    assert {row['state'] for row in by_student_role_body['data']} == {
        'scheduled',
        'ended',
    }

    by_department_role = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'role': 'department_head'},
    )
    assert by_department_role.status_code == status.HTTP_200_OK
    by_department_role_body = by_department_role.json()
    assert by_department_role_body['pagination']['total_items'] == 2
    assert {row['state'] for row in by_department_role_body['data']} == {
        'scheduled',
        'active',
    }

    by_term = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'term_id': seeded['second_term_2024_id']},
    )
    assert by_term.status_code == status.HTTP_200_OK
    by_term_body = by_term.json()
    assert by_term_body['pagination']['total_items'] == 2
    assert {row['assessment_period'] for row in by_term_body['data']} == {
        'midterm',
        'final',
    }

    by_search = await api_client.get('/api/v1/evaluations/periods', params={'q': 'closed'})
    assert by_search.status_code == status.HTTP_200_OK
    by_search_body = by_search.json()
    assert by_search_body['pagination']['total_items'] == 1
    assert by_search_body['data'][0]['state'] == 'ended'

    by_modality = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'modality_id': seeded['face_to_face_modality_id']},
    )
    assert by_modality.status_code == status.HTTP_200_OK
    by_modality_body = by_modality.json()
    assert by_modality_body['pagination']['total_items'] == 1
    assert by_modality_body['data'][0]['modality_id'] == seeded['face_to_face_modality_id']

    by_assessment = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'assessment_period': 'final'},
    )
    assert by_assessment.status_code == status.HTTP_200_OK
    by_assessment_body = by_assessment.json()
    assert by_assessment_body['pagination']['total_items'] == 2
    assert {row['assessment_period'] for row in by_assessment_body['data']} == {'final'}

    by_template = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'template_id': seeded['student_template_id']},
    )
    assert by_template.status_code == status.HTTP_200_OK
    by_template_body = by_template.json()
    assert by_template_body['pagination']['total_items'] == 4
    assert {row['state'] for row in by_template_body['data']} == {'scheduled', 'ended'}

    by_school_year = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'school_year_id': seeded['school_year_2024_id']},
    )
    assert by_school_year.status_code == status.HTTP_200_OK
    by_school_year_body = by_school_year.json()
    assert by_school_year_body['pagination']['total_items'] == 4
    assert {row['term_id'] for row in by_school_year_body['data']} == {
        seeded['first_term_2024_id'],
        seeded['second_term_2024_id'],
        seeded['summer_term_2024_id'],
    }


@pytest.mark.asyncio
async def test_assignment_create_returns_live_detail_and_refreshes_list(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_admin(api_client, admin_context)
    fixed_now = datetime(2025, 6, 1, 0, 0, tzinfo=UTC)
    monkeypatch.setattr('app.services.evaluations.assignments.now', lambda: fixed_now)
    monkeypatch.setattr('app.services.evaluations.assignment_lifecycle.now', lambda: fixed_now)

    student_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.STUDENT,
        status=TemplateStatus.ACTIVE,
    )
    department_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        status=TemplateStatus.ACTIVE,
    )
    await db_session.commit()

    school_year_id, term_id = await _get_tenant_assignment_slice(
        db_session=db_session,
        admin_context=admin_context,
    )
    face_to_face_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.FACE_TO_FACE,
    )
    start_at = fixed_now + timedelta(days=14)
    end_at = start_at + timedelta(days=5)
    create_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json={
            'school_year_id': school_year_id,
            'term_id': term_id,
            'modality_id': face_to_face_modality_id,
            'assessment_period': 'midterm',
            'start_at': start_at.isoformat(),
            'end_at': end_at.isoformat(),
            'template_setup': {
                'mode': 'separate',
                'student_template_id': student_template.id,
                'department_head_template_id': department_template.id,
            },
            'notification_enabled': True,
            'confirmation_phrase': 'SCHEDULE',
        },
    )
    assert create_response.status_code == status.HTTP_201_CREATED
    body = create_response.json()

    assert body['school_year_id'] == school_year_id
    assert body['school_year_label'] == 'AY 2025 - 2026'
    assert body['term_id'] == term_id
    assert body['semester'] == '1st Semester'
    assert body['modality_id'] == face_to_face_modality_id
    assert body['modality_label'] == 'Face-to-Face'
    assert body['assessment_period'] == 'midterm'
    assert body['state'] == 'scheduled'
    assert body['notification_enabled'] is True
    assert body['version'] == 1
    assert body['template_setup']['mode'] == 'separate'
    assert body['template_setup']['student_template']['template_id'] == student_template.id
    assert (
        body['template_setup']['department_head_template']['template_id'] == department_template.id
    )
    assert body['template_setup']['student_template']['template_version_number'] == 1
    assert body['template_setup']['department_head_template']['template_version_number'] == 1
    assert body['can_edit'] is True
    assert body['can_archive'] is True
    assert body['can_restore'] is False
    assert len(body['audit_events']) == 1
    assert body['audit_events'][0]['action'] == 'EVALUATION_ASSIGNMENT_CREATED'

    list_response = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'template_id': student_template.id},
    )
    assert list_response.status_code == status.HTTP_200_OK
    list_body = list_response.json()
    assert list_body['pagination'] == {
        'page': 1,
        'page_size': 20,
        'total_items': 1,
        'total_pages': 1,
    }
    assert list_body['summary'] == {
        'total': 1,
        'scheduled': 1,
        'active': 0,
        'ended': 0,
        'archived': 0,
    }
    assert len(list_body['data']) == 1
    assert list_body['data'][0]['template_setup']['mode'] == 'separate'
    assert list_body['data'][0]['school_year_label'] == 'AY 2025 - 2026'
    assert list_body['data'][0]['semester'] == '1st Semester'


@pytest.mark.asyncio
async def test_assignment_detail_and_archive_honor_action_lock_for_naive_persisted_windows(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    create_now = datetime(2025, 5, 31, 5, 0, tzinfo=PREFERRED_TIMEZONE)
    locked_now = datetime(2025, 6, 1, 7, 45, tzinfo=PREFERRED_TIMEZONE)
    monkeypatch.setattr('app.services.evaluations.assignments.now', lambda: create_now)
    monkeypatch.setattr('app.services.evaluations.assignment_lifecycle.now', lambda: create_now)
    await login_admin(api_client, admin_context)

    student_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.STUDENT,
        status=TemplateStatus.ACTIVE,
    )
    department_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        status=TemplateStatus.ACTIVE,
    )
    await db_session.commit()

    school_year_id, term_id = await _get_tenant_assignment_slice(
        db_session=db_session,
        admin_context=admin_context,
    )
    face_to_face_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.FACE_TO_FACE,
    )
    create_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json=_build_assignment_create_payload(
            school_year_id=school_year_id,
            term_id=term_id,
            modality_id=face_to_face_modality_id,
            student_template_id=student_template.id,
            department_template_id=department_template.id,
            start_at=datetime(2025, 6, 1, 8, 0, tzinfo=PREFERRED_TIMEZONE),
            end_at=datetime(2025, 6, 5, 23, 59, tzinfo=PREFERRED_TIMEZONE),
        ),
    )
    assert create_response.status_code == status.HTTP_201_CREATED
    created = create_response.json()
    assignment_id = created['id']

    period = await db_session.get(EvaluationPeriod, assignment_id)
    assert period is not None
    period.start_at = datetime(2025, 6, 1, 8, 0)
    period.end_at = datetime(2025, 6, 5, 23, 59)
    await db_session.commit()

    monkeypatch.setattr('app.services.evaluations.assignment_lifecycle.now', lambda: locked_now)
    detail_response = await api_client.get(f'/api/v1/evaluations/periods/{assignment_id}')
    assert detail_response.status_code == status.HTTP_200_OK
    detail = detail_response.json()
    assert detail['can_edit'] is False
    assert detail['can_archive'] is False
    assert detail['start_at'].endswith('+08:00')

    archive_response = await api_client.post(
        f'/api/v1/evaluations/periods/{assignment_id}/archive',
        json={
            'version': detail['version'],
            'confirmation_phrase': 'Archive Assignment',
        },
    )
    assert archive_response.status_code == status.HTTP_409_CONFLICT
    assert archive_response.json()['error']['code'] == 'ASSIGNMENT_ARCHIVE_BLOCKED'


@pytest.mark.asyncio
async def test_assignment_update_allows_non_schedule_edits_after_create_lead_time_has_elapsed(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    create_now = datetime(2025, 6, 1, 0, 0, tzinfo=UTC)
    edit_now = create_now + timedelta(hours=1, minutes=10)
    monkeypatch.setattr('app.services.evaluations.assignments.now', lambda: create_now)
    monkeypatch.setattr('app.services.evaluations.assignment_lifecycle.now', lambda: create_now)
    await login_admin(api_client, admin_context)

    student_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.STUDENT,
        status=TemplateStatus.ACTIVE,
    )
    department_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        status=TemplateStatus.ACTIVE,
    )
    await db_session.commit()

    school_year_id, term_id = await _get_tenant_assignment_slice(
        db_session=db_session,
        admin_context=admin_context,
    )
    face_to_face_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.FACE_TO_FACE,
    )
    start_at = create_now + timedelta(hours=2)
    end_at = create_now + timedelta(days=4)
    create_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json=_build_assignment_create_payload(
            school_year_id=school_year_id,
            term_id=term_id,
            modality_id=face_to_face_modality_id,
            student_template_id=student_template.id,
            department_template_id=department_template.id,
            start_at=start_at,
            end_at=end_at,
        ),
    )
    assert create_response.status_code == status.HTTP_201_CREATED
    created = create_response.json()

    monkeypatch.setattr('app.services.evaluations.assignments.now', lambda: edit_now)
    monkeypatch.setattr('app.services.evaluations.assignment_lifecycle.now', lambda: edit_now)
    update_response = await api_client.put(
        f'/api/v1/evaluations/periods/{created["id"]}',
        json={
            'version': created['version'],
            'school_year_id': school_year_id,
            'term_id': term_id,
            'modality_id': face_to_face_modality_id,
            'assessment_period': 'final',
            'start_at': created['start_at'],
            'end_at': created['end_at'],
            'template_setup': {
                'mode': 'separate',
                'student_template_id': student_template.id,
                'department_head_template_id': department_template.id,
            },
            'notification_enabled': False,
        },
    )
    assert update_response.status_code == status.HTTP_200_OK
    updated = update_response.json()
    assert updated['assessment_period'] == 'final'
    assert updated['notification_enabled'] is False
    assert updated['version'] == 2


@pytest.mark.asyncio
async def test_assignment_create_rejects_cross_school_year_overlap_and_allows_boundary_touching(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_admin(api_client, admin_context)
    fixed_now = datetime(2025, 6, 1, 0, 0, tzinfo=UTC)
    monkeypatch.setattr('app.services.evaluations.assignments.now', lambda: fixed_now)

    shared_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.SHARED,
        status=TemplateStatus.ACTIVE,
    )
    await db_session.commit()

    term_lookup = await _get_tenant_term_lookup(
        db_session=db_session,
        admin_context=admin_context,
    )
    school_year_id, second_term_id = term_lookup[(2025, TermSemester.SECOND)]
    next_school_year = SchoolYear(
        university_id=admin_context.university.id,
        year_start=2026,
        year_end=2027,
        is_active=True,
    )
    db_session.add(next_school_year)
    await db_session.flush()
    next_first_term = SchoolTerm(
        school_year_id=next_school_year.id,
        university_id=admin_context.university.id,
        semester=TermSemester.FIRST,
    )
    db_session.add(next_first_term)
    await db_session.flush()
    await db_session.commit()
    face_to_face_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.FACE_TO_FACE,
    )
    start_at = datetime(2026, 3, 28, 8, 0, tzinfo=PREFERRED_TIMEZONE)
    end_at = start_at + timedelta(days=6)
    boundary_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json={
            'school_year_id': school_year_id,
            'term_id': second_term_id,
            'modality_id': face_to_face_modality_id,
            'assessment_period': 'final',
            'start_at': start_at.isoformat(),
            'end_at': end_at.isoformat(),
            'template_setup': {
                'mode': 'shared',
                'shared_template_id': shared_template.id,
            },
            'notification_enabled': True,
            'confirmation_phrase': 'SCHEDULE',
        },
    )
    assert boundary_response.status_code == status.HTTP_201_CREATED

    overlapping_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json={
            'school_year_id': next_school_year.id,
            'term_id': next_first_term.id,
            'modality_id': face_to_face_modality_id,
            'assessment_period': 'midterm',
            'start_at': (end_at - timedelta(minutes=1)).isoformat(),
            'end_at': (end_at + timedelta(days=4)).isoformat(),
            'template_setup': {
                'mode': 'shared',
                'shared_template_id': shared_template.id,
            },
            'notification_enabled': True,
            'confirmation_phrase': 'SCHEDULE',
        },
    )
    assert overlapping_response.status_code == status.HTTP_409_CONFLICT
    overlapping_body = overlapping_response.json()
    assert overlapping_body['error']['code'] == 'ASSIGNMENT_WINDOW_OVERLAP'

    touching_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json={
            'school_year_id': next_school_year.id,
            'term_id': next_first_term.id,
            'modality_id': face_to_face_modality_id,
            'assessment_period': 'midterm',
            'start_at': end_at.isoformat(),
            'end_at': (end_at + timedelta(days=6)).isoformat(),
            'template_setup': {
                'mode': 'shared',
                'shared_template_id': shared_template.id,
            },
            'notification_enabled': True,
            'confirmation_phrase': 'SCHEDULE',
        },
    )
    assert touching_response.status_code == status.HTTP_201_CREATED
    assert overlapping_body['requestId']


@pytest.mark.asyncio
async def test_cross_school_year_boundary_touching_allows_create_and_blocks_overlap_update(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_admin(api_client, admin_context)
    fixed_now = datetime(2025, 6, 1, 0, 0, tzinfo=UTC)
    monkeypatch.setattr('app.services.evaluations.assignments.now', lambda: fixed_now)
    monkeypatch.setattr('app.services.evaluations.assignment_lifecycle.now', lambda: fixed_now)

    student_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.STUDENT,
        status=TemplateStatus.ACTIVE,
    )
    department_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        status=TemplateStatus.ACTIVE,
    )
    await db_session.commit()

    term_lookup = await _get_tenant_term_lookup(
        db_session=db_session,
        admin_context=admin_context,
    )
    _, second_term_id = term_lookup[(2025, TermSemester.SECOND)]
    next_school_year = SchoolYear(
        university_id=admin_context.university.id,
        year_start=2026,
        year_end=2027,
        is_active=True,
    )
    db_session.add(next_school_year)
    await db_session.flush()
    next_first_term = SchoolTerm(
        school_year_id=next_school_year.id,
        university_id=admin_context.university.id,
        semester=TermSemester.FIRST,
    )
    db_session.add(next_first_term)
    await db_session.flush()
    await db_session.commit()
    online_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.ONLINE,
    )
    face_to_face_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.FACE_TO_FACE,
    )
    existing_start = datetime(2026, 3, 28, 8, 0, tzinfo=PREFERRED_TIMEZONE)
    existing_end = datetime(2026, 3, 31, 8, 0, tzinfo=PREFERRED_TIMEZONE)
    db_session.add(
        EvaluationPeriod(
            university_id=admin_context.university.id,
            term_id=second_term_id,
            modality_id=online_modality_id,
            assessment_period='midterm',
            state=PeriodState.SCHEDULED,
            start_at=existing_start,
            end_at=existing_end,
            created_by=admin_context.user.id,
            updated_by=admin_context.user.id,
        )
    )
    await db_session.commit()

    create_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json={
            **_build_assignment_create_payload(
                school_year_id=next_school_year.id,
                term_id=next_first_term.id,
                modality_id=face_to_face_modality_id,
                student_template_id=student_template.id,
                department_template_id=department_template.id,
                start_at=existing_end,
                end_at=existing_end + timedelta(days=6),
            ),
            'assessment_period': 'final',
        },
    )

    assert create_response.status_code == status.HTTP_201_CREATED
    created = create_response.json()

    update_response = await api_client.put(
        f'/api/v1/evaluations/periods/{created["id"]}',
        json={
            'version': created['version'],
            'school_year_id': next_school_year.id,
            'term_id': next_first_term.id,
            'modality_id': face_to_face_modality_id,
            'assessment_period': 'final',
            'start_at': (existing_end - timedelta(minutes=1)).isoformat(),
            'end_at': (existing_end + timedelta(days=4)).isoformat(),
            'template_setup': {
                'mode': 'separate',
                'student_template_id': student_template.id,
                'department_head_template_id': department_template.id,
            },
            'notification_enabled': True,
        },
    )

    assert update_response.status_code == status.HTTP_409_CONFLICT
    update_body = update_response.json()
    assert update_body['error']['code'] == 'ASSIGNMENT_WINDOW_OVERLAP'
    assert update_body['error']['meta']['conflicting_period_id']
    assert update_body['requestId']


@pytest.mark.asyncio
async def test_assignment_validate_treats_ended_as_reserved_and_archived_as_released(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_admin(api_client, admin_context)
    fixed_now = datetime(2025, 6, 1, 0, 0, tzinfo=UTC)
    monkeypatch.setattr('app.services.evaluations.assignments.now', lambda: fixed_now)

    student_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.STUDENT,
        status=TemplateStatus.ACTIVE,
    )
    department_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        status=TemplateStatus.ACTIVE,
    )
    await db_session.commit()

    term_lookup = await _get_tenant_term_lookup(
        db_session=db_session,
        admin_context=admin_context,
    )
    school_year_id, second_term_id = term_lookup[(2025, TermSemester.SECOND)]
    _, summer_term_id = term_lookup[(2025, TermSemester.SUMMER)]
    online_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.ONLINE,
    )
    hybrid_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.HYBRID,
    )
    ended_period = EvaluationPeriod(
        university_id=admin_context.university.id,
        term_id=second_term_id,
        modality_id=online_modality_id,
        assessment_period='midterm',
        state=PeriodState.ENDED,
        start_at=datetime(2026, 3, 28, 8, 0, tzinfo=PREFERRED_TIMEZONE),
        end_at=datetime(2026, 3, 31, 8, 0, tzinfo=PREFERRED_TIMEZONE),
        created_by=admin_context.user.id,
        updated_by=admin_context.user.id,
    )
    db_session.add(ended_period)
    await db_session.commit()

    slot_payload = {
        key: value
        for key, value in _build_assignment_create_payload(
            school_year_id=school_year_id,
            term_id=second_term_id,
            modality_id=hybrid_modality_id,
            student_template_id=student_template.id,
            department_template_id=department_template.id,
            start_at=datetime(2026, 4, 10, 8, 0, tzinfo=PREFERRED_TIMEZONE),
            end_at=datetime(2026, 4, 14, 8, 0, tzinfo=PREFERRED_TIMEZONE),
        ).items()
        if key != 'confirmation_phrase'
    }
    window_payload = {
        **slot_payload,
        'term_id': summer_term_id,
        'assessment_period': 'final',
        'start_at': datetime(2026, 3, 29, 8, 0, tzinfo=PREFERRED_TIMEZONE).isoformat(),
        'end_at': datetime(2026, 4, 2, 8, 0, tzinfo=PREFERRED_TIMEZONE).isoformat(),
    }

    slot_response = await api_client.post('/api/v1/evaluations/periods/validate', json=slot_payload)
    assert slot_response.status_code == status.HTTP_409_CONFLICT
    assert slot_response.json()['error']['code'] == 'ASSIGNMENT_SLOT_OCCUPIED'

    window_response = await api_client.post(
        '/api/v1/evaluations/periods/validate',
        json=window_payload,
    )
    assert window_response.status_code == status.HTTP_409_CONFLICT
    assert window_response.json()['error']['code'] == 'ASSIGNMENT_WINDOW_OVERLAP'

    ended_period.state = PeriodState.ARCHIVED
    await db_session.commit()

    released_slot_response = await api_client.post(
        '/api/v1/evaluations/periods/validate',
        json=slot_payload,
    )
    assert released_slot_response.status_code == status.HTTP_204_NO_CONTENT

    released_window_response = await api_client.post(
        '/api/v1/evaluations/periods/validate',
        json=window_payload,
    )
    assert released_window_response.status_code == status.HTTP_204_NO_CONTENT


@pytest.mark.asyncio
async def test_assignment_create_rejects_reachable_validation_failures(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_admin(api_client, admin_context)
    fixed_now = datetime(2025, 6, 1, 0, 0, tzinfo=UTC)
    monkeypatch.setattr('app.services.evaluations.assignments.now', lambda: fixed_now)

    active_student_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.STUDENT,
        status=TemplateStatus.ACTIVE,
    )
    archived_student_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.STUDENT,
        status=TemplateStatus.ARCHIVED,
    )
    department_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        status=TemplateStatus.ACTIVE,
    )
    await db_session.commit()

    term_lookup = await _get_tenant_term_lookup(
        db_session=db_session,
        admin_context=admin_context,
    )
    school_year_2024_id, _ = term_lookup[(2024, TermSemester.FIRST)]
    school_year_2025_id, first_term_2025_id = term_lookup[(2025, TermSemester.FIRST)]
    online_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.ONLINE,
    )

    now = fixed_now
    base_payload = _build_assignment_create_payload(
        school_year_id=school_year_2025_id,
        term_id=first_term_2025_id,
        modality_id=online_modality_id,
        student_template_id=active_student_template.id,
        department_template_id=department_template.id,
        start_at=now + timedelta(days=14),
        end_at=now + timedelta(days=19),
    )

    mismatch_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json={
            **base_payload,
            'school_year_id': school_year_2024_id,
            'term_id': first_term_2025_id,
        },
    )
    assert mismatch_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert mismatch_response.json()['error']['code'] == 'ASSIGNMENT_TERM_SCHOOL_YEAR_MISMATCH'

    ineligible_template_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json={
            **base_payload,
            'template_setup': {
                'mode': 'separate',
                'student_template_id': archived_student_template.id,
                'department_head_template_id': department_template.id,
            },
        },
    )
    assert ineligible_template_response.status_code == status.HTTP_409_CONFLICT
    assert (
        ineligible_template_response.json()['error']['code'] == 'ASSIGNMENT_TEMPLATE_NOT_ELIGIBLE'
    )

    too_short_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json={
            **base_payload,
            'start_at': (now + timedelta(days=21)).isoformat(),
            'end_at': (now + timedelta(days=23)).isoformat(),
        },
    )
    assert too_short_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert too_short_response.json()['error']['code'] == 'ASSIGNMENT_END_TOO_SOON'

    too_long_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json={
            **base_payload,
            'start_at': (now + timedelta(days=21)).isoformat(),
            'end_at': (now + timedelta(days=387)).isoformat(),
        },
    )
    assert too_long_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert too_long_response.json()['error']['code'] == 'ASSIGNMENT_WINDOW_TOO_LONG'

    past_start_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json={
            **base_payload,
            'start_at': (now - timedelta(days=1)).isoformat(),
            'end_at': (now + timedelta(days=4)).isoformat(),
        },
    )
    assert past_start_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert past_start_response.json()['error']['code'] == 'ASSIGNMENT_START_IN_PAST'

    too_soon_start_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json={
            **base_payload,
            'start_at': (now + timedelta(hours=1)).isoformat(),
            'end_at': (now + timedelta(days=5)).isoformat(),
        },
    )
    assert too_soon_start_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert too_soon_start_response.json()['error']['code'] == 'ASSIGNMENT_START_TOO_SOON'


@pytest.mark.asyncio
async def test_template_usage_returns_distinct_period_counts_and_filter_context(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)

    shared_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.SHARED,
        status=TemplateStatus.ASSIGNED,
    )
    shared_version = EvaluationTemplateVersion(
        template_id=shared_template.id,
        version_number=shared_template.version,
        payload={'template_id': shared_template.id, 'version': shared_template.version},
    )
    db_session.add(shared_version)
    await db_session.flush()

    _, term_id = await _get_tenant_assignment_slice(
        db_session=db_session,
        admin_context=admin_context,
    )
    face_to_face_modality_id = await _get_modality_id(
        db_session=db_session,
        modality_name=ModalityName.FACE_TO_FACE,
    )
    now = datetime.now(tz=UTC)
    scheduled_period = EvaluationPeriod(
        university_id=admin_context.university.id,
        term_id=term_id,
        modality_id=face_to_face_modality_id,
        assessment_period='midterm',
        state=PeriodState.SCHEDULED,
        start_at=now + timedelta(days=14),
        end_at=now + timedelta(days=20),
        template_mode='shared',
        notification_enabled=True,
        created_by=admin_context.user.id,
        updated_by=admin_context.user.id,
    )
    active_period = EvaluationPeriod(
        university_id=admin_context.university.id,
        term_id=term_id,
        modality_id=face_to_face_modality_id,
        assessment_period='final',
        state=PeriodState.ACTIVE,
        start_at=now + timedelta(days=3),
        end_at=now + timedelta(days=9),
        template_mode='shared',
        notification_enabled=True,
        created_by=admin_context.user.id,
        updated_by=admin_context.user.id,
    )
    db_session.add_all([scheduled_period, active_period])
    await db_session.flush()

    db_session.add_all(
        [
            EvaluationPeriodTemplate(
                period_id=scheduled_period.id,
                template_id=shared_template.id,
                template_version_id=shared_version.id,
                evaluator_role=IntendedEvaluator.STUDENT,
                assigned_state=AssignmentState.SCHEDULED,
                assigned_by=admin_context.user.id,
                assigned_at=now,
            ),
            EvaluationPeriodTemplate(
                period_id=scheduled_period.id,
                template_id=shared_template.id,
                template_version_id=shared_version.id,
                evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
                assigned_state=AssignmentState.SCHEDULED,
                assigned_by=admin_context.user.id,
                assigned_at=now,
            ),
            EvaluationPeriodTemplate(
                period_id=active_period.id,
                template_id=shared_template.id,
                template_version_id=shared_version.id,
                evaluator_role=IntendedEvaluator.STUDENT,
                assigned_state=AssignmentState.ACTIVE,
                assigned_by=admin_context.user.id,
                assigned_at=now,
            ),
            EvaluationPeriodTemplate(
                period_id=active_period.id,
                template_id=shared_template.id,
                template_version_id=shared_version.id,
                evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
                assigned_state=AssignmentState.ACTIVE,
                assigned_by=admin_context.user.id,
                assigned_at=now,
            ),
        ]
    )
    await db_session.commit()

    response = await api_client.get(f'/api/v1/evaluations/templates/{shared_template.id}/usage')
    assert response.status_code == status.HTTP_200_OK
    body = response.json()

    assert body['template_id'] == shared_template.id
    assert body['scheduled_count'] == 1
    assert body['active_count'] == 1
    assert body['filter_context'] == {'template_id': shared_template.id}
    assert len(body['periods']) == 2
    assert {item['state'] for item in body['periods']} == {'scheduled', 'active'}
    assert {item['assessment_period'] for item in body['periods']} == {
        'midterm',
        'final',
    }
    scheduled_row = next(item for item in body['periods'] if item['state'] == 'scheduled')
    active_row = next(item for item in body['periods'] if item['state'] == 'active')

    assert scheduled_row['template_mode'] == 'shared'
    assert scheduled_row['affected_roles'] == ['student', 'department_head']
    assert scheduled_row['pinned_template_version_id'] == shared_version.id
    assert scheduled_row['pinned_template_version_number'] == 1

    assert active_row['template_mode'] == 'shared'
    assert active_row['affected_roles'] == ['student', 'department_head']
    assert active_row['pinned_template_version_id'] == shared_version.id
    assert active_row['pinned_template_version_number'] == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('method', 'path', 'payload'),
    [
        ('get', '/api/v1/evaluations/periods/meta', None),
        ('get', '/api/v1/evaluations/periods', None),
        ('get', '/api/v1/evaluations/templates/1/usage', None),
        (
            'post',
            '/api/v1/evaluations/periods',
            {
                'school_year_id': 2,
                'term_id': 4,
                'modality_id': 2,
                'assessment_period': 'midterm',
                'start_at': (datetime.now(tz=UTC) + timedelta(days=7)).isoformat(),
                'end_at': (datetime.now(tz=UTC) + timedelta(days=12)).isoformat(),
                'template_setup': {
                    'mode': 'shared',
                    'shared_template_id': 1,
                },
                'notification_enabled': True,
                'confirmation_phrase': 'SCHEDULE',
            },
        ),
    ],
)
async def test_assignment_endpoints_require_university_admin_role(
    api_client: AsyncClient,
    super_admin_context: AdminContext,
    method: str,
    path: str,
    payload: dict[str, object] | None,
) -> None:
    await login_context(api_client, super_admin_context)

    response = await api_client.request(method, path, json=payload)

    assert response.status_code == status.HTTP_403_FORBIDDEN
    body = response.json()
    assert body['error']['code'] == 'FORBIDDEN'
    assert body['requestId']


@pytest.mark.asyncio
async def test_assignment_endpoints_require_authentication(
    api_client: AsyncClient,
) -> None:
    list_response = await api_client.get('/api/v1/evaluations/periods')
    assert list_response.status_code == status.HTTP_401_UNAUTHORIZED

    meta_response = await api_client.get('/api/v1/evaluations/periods/meta')
    assert meta_response.status_code == status.HTTP_401_UNAUTHORIZED
