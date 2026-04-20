from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import pytest
from app.core.timezone import ensure_timezone
from app.models.academic import (
    Modality,
    SchoolTerm,
    Subject,
    SubjectOffering,
    SubjectType,
)
from app.models.department import Department
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationTask,
    EvaluationTaskDraft,
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    PeriodState,
    TaskStatus,
)
from app.models.major_department import MajorDepartment
from app.models.role import Role, RoleName
from app.models.university import University
from app.services.evaluations.assignments import normalize_assignment_record_datetime
from fastapi import status
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from .conftest import AdminContext, _create_context_user, login_context


@dataclass(slots=True)
class ExecutionApiFixture:
    university: University
    owner: AdminContext
    other_student: AdminContext
    faculty: AdminContext
    task: EvaluationTask
    question_ids: list[int]


async def _get_term_id(db_session: AsyncSession, *, university_id: int) -> int:
    term_id = await db_session.scalar(
        select(SchoolTerm.id)
        .where(SchoolTerm.university_id == university_id)
        .order_by(SchoolTerm.id)
        .limit(1)
    )
    assert term_id is not None
    return int(term_id)


async def _get_modality_id(db_session: AsyncSession) -> int:
    modality_id = await db_session.scalar(select(Modality.id).limit(1))
    assert modality_id is not None
    return int(modality_id)


async def _create_template_version(
    db_session: AsyncSession,
    *,
    template: EvaluationTemplate,
) -> tuple[EvaluationTemplateVersion, list[int]]:
    template_source = await db_session.scalar(
        select(EvaluationTemplate)
        .options(
            selectinload(EvaluationTemplate.criteria),
            selectinload(EvaluationTemplate.questions),
        )
        .where(EvaluationTemplate.id == template.id)
    )
    assert template_source is not None

    ordered_questions = sorted(template_source.questions, key=lambda question: question.order_index)
    payload = {
        'name': template_source.name,
        'intended_evaluator': template_source.intended_evaluator.value,
        'likert_scale': template_source.likert_scale.value,
        'criteria': [
            {
                'id': criterion.id,
                'order_index': criterion.order_index,
                'title': criterion.title,
                'description': criterion.description,
                'weight_pct': float(criterion.weight_pct),
            }
            for criterion in template_source.criteria
        ],
        'questions': [
            {
                'id': question.id,
                'criterion_id': question.criterion_id,
                'type': question.type.value,
                'prompt': question.prompt,
                'placeholder': question.placeholder,
                'is_required': question.is_required,
                'order_index': question.order_index,
            }
            for question in ordered_questions
        ],
    }
    template_version = EvaluationTemplateVersion(
        template_id=template.id,
        version_number=template.version,
        payload=payload,
    )
    db_session.add(template_version)
    await db_session.flush()
    return template_version, [question.id for question in ordered_questions]


async def _seed_student_execution_fixture(
    db_session: AsyncSession,
    *,
    university_factory,
    evaluation_template_factory,
    roles: dict[RoleName, Role],
) -> ExecutionApiFixture:
    university = await university_factory(name='Execution API University')
    owner = await _create_context_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        password='StudentPass!2',
        pin=None,
        username='exec.owner',
        email='exec.owner@example.edu',
        first_name='Owner',
        last_name='Student',
    )
    other_student = await _create_context_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        password='OtherPass!2',
        pin=None,
        username='exec.other',
        email='exec.other@example.edu',
        first_name='Other',
        last_name='Student',
    )
    faculty = await _create_context_user(
        db_session,
        university=university,
        role=roles[RoleName.FACULTY],
        password='FacultyPass!2',
        pin=None,
        username='exec.faculty',
        email='exec.faculty@example.edu',
        first_name='Faculty',
        last_name='Member',
    )
    major_department = MajorDepartment(
        university_id=university.id,
        name='College',
        code='COL',
    )
    db_session.add(major_department)
    await db_session.flush()

    department = Department(
        university_id=university.id,
        major_department_id=major_department.id,
        name='Execution API Department',
        short_name='EAD',
    )
    db_session.add(department)
    await db_session.flush()
    faculty.user.department_id = department.id

    subject = Subject(
        university_id=university.id,
        subject_name_abbreviated='EXEC-API-101',
        subject_full_name='Execution API Subject',
    )
    db_session.add(subject)
    await db_session.flush()

    term_id = await _get_term_id(db_session, university_id=university.id)
    modality_id = await _get_modality_id(db_session)
    offering = SubjectOffering(
        university_id=university.id,
        subject_id=subject.id,
        faculty_id=faculty.user.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='EXEC-API-001',
        subject_type=SubjectType.STANDARD,
        days='Mon,Wed',
        room='R-201',
    )
    db_session.add(offering)
    await db_session.flush()

    template = await evaluation_template_factory(
        university=university,
        created_by=owner.user,
        intended=IntendedEvaluator.STUDENT,
    )
    template_version, question_ids = await _create_template_version(db_session, template=template)

    now = datetime.now(UTC)
    period = EvaluationPeriod(
        university_id=university.id,
        term_id=term_id,
        modality_id=modality_id,
        assessment_period='midterm',
        state=PeriodState.ACTIVE,
        start_at=now - timedelta(days=1),
        end_at=now + timedelta(days=7),
        created_by=owner.user.id,
        updated_by=owner.user.id,
    )
    db_session.add(period)
    await db_session.flush()
    db_session.add(
        EvaluationPeriodTemplate(
            period_id=period.id,
            template_id=template.id,
            template_version_id=template_version.id,
            evaluator_role=IntendedEvaluator.STUDENT,
            assigned_by=owner.user.id,
        )
    )

    task = EvaluationTask(
        period_id=period.id,
        template_id=template.id,
        template_version_id=template_version.id,
        evaluator_id=owner.user.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=faculty.user.id,
        identity_key=f'subject_offering:{offering.id}',
        subject_id=subject.id,
        subject_offering_id=offering.id,
        status=TaskStatus.STARTED,
        due_at=now + timedelta(days=3),
    )
    db_session.add(task)
    await db_session.commit()
    await db_session.refresh(task)

    return ExecutionApiFixture(
        university=university,
        owner=owner,
        other_student=other_student,
        faculty=faculty,
        task=task,
        question_ids=question_ids,
    )


async def _create_student_overview_period(
    db_session: AsyncSession,
    *,
    fixture: ExecutionApiFixture,
    state: PeriodState,
    start_at: datetime,
    end_at: datetime,
) -> EvaluationPeriod:
    term_id = await _get_term_id(db_session, university_id=fixture.university.id)
    modality_id = await _get_modality_id(db_session)
    period = EvaluationPeriod(
        university_id=fixture.university.id,
        term_id=term_id,
        modality_id=modality_id,
        assessment_period='midterm',
        state=state,
        start_at=start_at,
        end_at=end_at,
        created_by=fixture.owner.user.id,
        updated_by=fixture.owner.user.id,
    )
    db_session.add(period)
    await db_session.flush()
    db_session.add(
        EvaluationPeriodTemplate(
            period_id=period.id,
            template_id=fixture.task.template_id,
            template_version_id=fixture.task.template_version_id,
            evaluator_role=IntendedEvaluator.STUDENT,
            assigned_by=fixture.owner.user.id,
        )
    )
    await db_session.commit()
    return period


@pytest.mark.asyncio
async def test_pending_list_requires_matching_evaluator_role(
    api_client: AsyncClient,
    faculty_context: AdminContext,
) -> None:
    await login_context(api_client, faculty_context)

    response = await api_client.get('/api/v1/me/evaluations/pending', params={'role': 'student'})

    assert response.status_code == status.HTTP_403_FORBIDDEN, response.text
    body = response.json()
    assert body['error']['code'] == 'FORBIDDEN'
    assert body['requestId']


@pytest.mark.asyncio
async def test_pending_list_supports_search_filter(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university_factory,
    evaluation_template_factory,
    roles: dict[RoleName, Role],
) -> None:
    fixture = await _seed_student_execution_fixture(
        db_session,
        university_factory=university_factory,
        evaluation_template_factory=evaluation_template_factory,
        roles=roles,
    )
    await login_context(api_client, fixture.owner)

    response = await api_client.get(
        '/api/v1/me/evaluations/pending',
        params={'role': 'student', 'q': 'EXEC-API-001'},
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['pagination']['total_items'] == 1
    assert len(body['items']) == 1
    assert body['items'][0]['subject_offering']['edp_code'] == 'EXEC-API-001'

    empty_response = await api_client.get(
        '/api/v1/me/evaluations/pending',
        params={'role': 'student', 'q': 'missing-record'},
    )

    assert empty_response.status_code == status.HTTP_200_OK, empty_response.text
    empty_body = empty_response.json()
    assert empty_body['pagination']['total_items'] == 0
    assert empty_body['items'] == []


@pytest.mark.asyncio
async def test_history_list_supports_filters_and_returns_filter_metadata(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university_factory,
    evaluation_template_factory,
    roles: dict[RoleName, Role],
) -> None:
    fixture = await _seed_student_execution_fixture(
        db_session,
        university_factory=university_factory,
        evaluation_template_factory=evaluation_template_factory,
        roles=roles,
    )
    await login_context(api_client, fixture.owner)

    valid_payload = {
        'responses': [
            {'question_id': fixture.question_ids[0], 'likert_value': 5},
            {'question_id': fixture.question_ids[1], 'likert_value': 4},
            {'question_id': fixture.question_ids[2], 'likert_value': 5},
            {
                'question_id': fixture.question_ids[3],
                'text_value': (
                    'The practical examples and structured walkthroughs made the lessons much '
                    'easier to understand throughout the term.'
                ),
            },
        ]
    }
    submit_response = await api_client.post(
        f'/api/v1/me/evaluations/pending/{fixture.task.id}/submission',
        json=valid_payload,
    )
    assert submit_response.status_code == status.HTTP_201_CREATED, submit_response.text

    response = await api_client.get('/api/v1/me/evaluations/history', params={'role': 'student'})

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['pagination']['total_items'] == 1
    assert body['items'][0]['subject_offering']['edp_code'] == 'EXEC-API-001'
    assert body['filters']['school_year_labels']
    assert body['filters']['semesters']
    assert body['filters']['assessment_periods'] == ['midterm']

    filtered_response = await api_client.get(
        '/api/v1/me/evaluations/history',
        params={
            'role': 'student',
            'q': 'Faculty Member',
            'school_year_label': body['filters']['school_year_labels'][0],
            'semester': body['filters']['semesters'][0],
            'assessment_period': 'midterm',
        },
    )

    assert filtered_response.status_code == status.HTTP_200_OK, filtered_response.text
    filtered_body = filtered_response.json()
    assert filtered_body['pagination']['total_items'] == 1
    assert filtered_body['items'][0]['faculty']['display_name'] == 'Faculty Member'


@pytest.mark.asyncio
async def test_overview_returns_role_scoped_active_recently_ended_and_upcoming_periods(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university_factory,
    evaluation_template_factory,
    roles: dict[RoleName, Role],
) -> None:
    fixture = await _seed_student_execution_fixture(
        db_session,
        university_factory=university_factory,
        evaluation_template_factory=evaluation_template_factory,
        roles=roles,
    )
    await login_context(api_client, fixture.owner)

    current_time = datetime.now(UTC)
    recent_period = await _create_student_overview_period(
        db_session,
        fixture=fixture,
        state=PeriodState.ENDED,
        start_at=current_time - timedelta(days=4),
        end_at=current_time - timedelta(days=2),
    )
    first_upcoming = await _create_student_overview_period(
        db_session,
        fixture=fixture,
        state=PeriodState.SCHEDULED,
        start_at=current_time + timedelta(days=2),
        end_at=current_time + timedelta(days=7),
    )
    second_upcoming = await _create_student_overview_period(
        db_session,
        fixture=fixture,
        state=PeriodState.SCHEDULED,
        start_at=current_time + timedelta(days=4),
        end_at=current_time + timedelta(days=9),
    )
    third_upcoming = await _create_student_overview_period(
        db_session,
        fixture=fixture,
        state=PeriodState.SCHEDULED,
        start_at=current_time + timedelta(days=6),
        end_at=current_time + timedelta(days=11),
    )
    await _create_student_overview_period(
        db_session,
        fixture=fixture,
        state=PeriodState.SCHEDULED,
        start_at=current_time + timedelta(days=8),
        end_at=current_time + timedelta(days=13),
    )

    response = await api_client.get('/api/v1/me/evaluations/overview', params={'role': 'student'})

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['role'] == 'student'
    assert [period['period_id'] for period in body['active_periods']] == [fixture.task.period_id]
    assert body['recently_ended_period']['period_id'] == recent_period.id
    assert [period['period_id'] for period in body['upcoming_periods']] == [
        first_upcoming.id,
        second_upcoming.id,
        third_upcoming.id,
    ]


@pytest.mark.asyncio
async def test_pending_detail_returns_404_for_unowned_task(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university_factory,
    evaluation_template_factory,
    roles: dict[RoleName, Role],
) -> None:
    fixture = await _seed_student_execution_fixture(
        db_session,
        university_factory=university_factory,
        evaluation_template_factory=evaluation_template_factory,
        roles=roles,
    )
    await login_context(api_client, fixture.other_student)

    response = await api_client.get(f'/api/v1/me/evaluations/pending/{fixture.task.id}')

    assert response.status_code == status.HTTP_404_NOT_FOUND, response.text
    body = response.json()
    assert body['error']['code'] == 'EVALUATION_NOT_FOUND'
    assert body['requestId']


@pytest.mark.asyncio
async def test_pending_detail_normalizes_naive_draft_timestamps(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university_factory,
    evaluation_template_factory,
    roles: dict[RoleName, Role],
) -> None:
    fixture = await _seed_student_execution_fixture(
        db_session,
        university_factory=university_factory,
        evaluation_template_factory=evaluation_template_factory,
        roles=roles,
    )
    draft_started_at = datetime(2026, 4, 4, 5, 0, 0)
    draft_saved_at = datetime(2026, 4, 4, 5, 10, 0)
    fixture.task.started_at = draft_started_at
    db_session.add(
        EvaluationTaskDraft(
            task_id=fixture.task.id,
            evaluator_id=fixture.owner.user.id,
            evaluator_role=IntendedEvaluator.STUDENT,
            faculty_id=fixture.faculty.user.id,
            subject_id=fixture.task.subject_id,
            subject_offering_id=fixture.task.subject_offering_id,
            draft_payload={'responses': []},
            progress_pct=25,
            started_at=draft_started_at,
            last_saved_at=draft_saved_at,
        )
    )
    await db_session.commit()
    await login_context(api_client, fixture.owner)

    response = await api_client.get(f'/api/v1/me/evaluations/pending/{fixture.task.id}')

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['draft']['started_at'] == ensure_timezone(draft_started_at).isoformat()
    assert body['draft']['draft_saved_at'] == ensure_timezone(draft_saved_at).isoformat()
    assert body['draft_saved_at'] == ensure_timezone(draft_saved_at).isoformat()


@pytest.mark.asyncio
async def test_submit_returns_409_when_task_is_already_submitted(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university_factory,
    evaluation_template_factory,
    roles: dict[RoleName, Role],
) -> None:
    fixture = await _seed_student_execution_fixture(
        db_session,
        university_factory=university_factory,
        evaluation_template_factory=evaluation_template_factory,
        roles=roles,
    )
    await login_context(api_client, fixture.owner)
    fixture.task.started_at = datetime.now(UTC) - timedelta(seconds=60)
    await db_session.commit()

    valid_payload = {
        'responses': [
            {'question_id': fixture.question_ids[0], 'likert_value': 5},
            {'question_id': fixture.question_ids[1], 'likert_value': 4},
            {'question_id': fixture.question_ids[2], 'likert_value': 5},
            {
                'question_id': fixture.question_ids[3],
                'text_value': (
                    'The practical examples and structured walkthroughs made the lessons much '
                    'easier to understand throughout the term.'
                ),
            },
        ]
    }

    first_response = await api_client.post(
        f'/api/v1/me/evaluations/pending/{fixture.task.id}/submission',
        json=valid_payload,
    )
    assert first_response.status_code == status.HTTP_201_CREATED, first_response.text

    second_response = await api_client.post(
        f'/api/v1/me/evaluations/pending/{fixture.task.id}/submission',
        json=valid_payload,
    )

    assert second_response.status_code == status.HTTP_409_CONFLICT, second_response.text
    body = second_response.json()
    assert body['error']['code'] == 'EVALUATION_CONFLICT'
    assert body['requestId']


@pytest.mark.asyncio
async def test_submit_succeeds_with_naive_persisted_started_at(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university_factory,
    evaluation_template_factory,
    roles: dict[RoleName, Role],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fixture = await _seed_student_execution_fixture(
        db_session,
        university_factory=university_factory,
        evaluation_template_factory=evaluation_template_factory,
        roles=roles,
    )
    started_at_utc = normalize_assignment_record_datetime(fixture.task.due_at).astimezone(
        UTC
    ) - timedelta(days=1)
    fixture.task.started_at = started_at_utc.replace(tzinfo=None)
    await db_session.commit()
    await login_context(api_client, fixture.owner)

    submitted_at = started_at_utc + timedelta(seconds=60)
    monkeypatch.setattr('app.services.evaluations.execution.now', lambda: submitted_at)

    response = await api_client.post(
        f'/api/v1/me/evaluations/pending/{fixture.task.id}/submission',
        json={
            'responses': [
                {'question_id': fixture.question_ids[0], 'likert_value': 5},
                {'question_id': fixture.question_ids[1], 'likert_value': 4},
                {'question_id': fixture.question_ids[2], 'likert_value': 5},
                {
                    'question_id': fixture.question_ids[3],
                    'text_value': (
                        'The practical examples and structured walkthroughs made the lessons much '
                        'easier to understand throughout the term.'
                    ),
                },
            ]
        },
    )

    assert response.status_code == status.HTTP_201_CREATED, response.text
    assert response.json()['submitted_at'] == ensure_timezone(submitted_at).isoformat()


@pytest.mark.asyncio
async def test_submit_returns_200_warn_when_confirmation_is_required(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university_factory,
    evaluation_template_factory,
    roles: dict[RoleName, Role],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fixture = await _seed_student_execution_fixture(
        db_session,
        university_factory=university_factory,
        evaluation_template_factory=evaluation_template_factory,
        roles=roles,
    )
    fixture.task.started_at = datetime.now(UTC) - timedelta(seconds=5)
    await db_session.commit()
    await login_context(api_client, fixture.owner)
    submitted_at = fixture.task.started_at + timedelta(seconds=5)
    monkeypatch.setattr('app.services.evaluations.execution.now', lambda: submitted_at)

    response = await api_client.post(
        f'/api/v1/me/evaluations/pending/{fixture.task.id}/submission',
        json={
            'responses': [
                {'question_id': fixture.question_ids[0], 'likert_value': 5},
                {'question_id': fixture.question_ids[1], 'likert_value': 4},
                {'question_id': fixture.question_ids[2], 'likert_value': 5},
            ]
        },
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['outcome'] == 'warn'
    assert body['confirmation_required'] is True
    assert body['validation']['outcome'] == 'warn'
    assert body['validation']['submission_flags'] == ['TOO_FAST_COMPLETION']


@pytest.mark.asyncio
async def test_submit_returns_200_block_for_invalid_open_ended_response(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university_factory,
    evaluation_template_factory,
    roles: dict[RoleName, Role],
) -> None:
    fixture = await _seed_student_execution_fixture(
        db_session,
        university_factory=university_factory,
        evaluation_template_factory=evaluation_template_factory,
        roles=roles,
    )
    fixture.task.started_at = datetime.now(UTC) - timedelta(seconds=60)
    await db_session.commit()
    await login_context(api_client, fixture.owner)

    response = await api_client.post(
        f'/api/v1/me/evaluations/pending/{fixture.task.id}/submission',
        json={
            'responses': [
                {'question_id': fixture.question_ids[0], 'likert_value': 5},
                {'question_id': fixture.question_ids[1], 'likert_value': 4},
                {'question_id': fixture.question_ids[2], 'likert_value': 5},
                {
                    'question_id': fixture.question_ids[3],
                    'text_value': 'asdf qwerty zxcv asdf qwerty zxcv',
                },
            ]
        },
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['outcome'] == 'block'
    assert body['confirmation_required'] is False
    assert body['validation']['outcome'] == 'block'
    assert body['validation']['question_issues'][str(fixture.question_ids[3])][0]['code'] == (
        'invalid_text_detected'
    )


@pytest.mark.asyncio
async def test_submit_returns_422_for_short_open_ended_response(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university_factory,
    evaluation_template_factory,
    roles: dict[RoleName, Role],
) -> None:
    fixture = await _seed_student_execution_fixture(
        db_session,
        university_factory=university_factory,
        evaluation_template_factory=evaluation_template_factory,
        roles=roles,
    )
    await login_context(api_client, fixture.owner)

    response = await api_client.post(
        f'/api/v1/me/evaluations/pending/{fixture.task.id}/submission',
        json={
            'responses': [
                {'question_id': fixture.question_ids[0], 'likert_value': 5},
                {'question_id': fixture.question_ids[1], 'likert_value': 4},
                {'question_id': fixture.question_ids[2], 'likert_value': 5},
                {'question_id': fixture.question_ids[3], 'text_value': 'Too short'},
            ]
        },
    )

    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT, response.text
    body = response.json()
    assert body['error']['code'] == 'EVALUATION_VALIDATION'
    assert body['requestId']
