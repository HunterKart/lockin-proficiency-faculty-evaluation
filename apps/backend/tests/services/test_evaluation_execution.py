from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from app.core.config import get_settings
from app.core.timezone import ensure_timezone
from app.models.academic import Subject, SubjectOffering, SubjectType
from app.models.department import Department
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationSubmission,
    EvaluationTask,
    EvaluationTaskDraft,
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    PeriodState,
    QuestionType,
    TaskStatus,
    TemplateCriterion,
    TemplateQuestion,
)
from app.models.university import University
from app.models.user import User
from app.schemas.evaluations.execution import EvaluationSubmitRequest
from app.services.evaluations.assignments import normalize_assignment_record_datetime
from app.services.evaluations.execution import (
    EvaluationConflictError,
    EvaluationExecutionService,
    EvaluationNotFoundError,
    EvaluationValidationError,
)
from app.services.evaluations.integrity import compute_fast_completion_threshold_seconds
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

DEFAULT_TERM_ID = 1
DEFAULT_MODALITY_ID = 2


async def _create_department(
    db_session: AsyncSession,
    *,
    university: University,
) -> Department:
    department = Department(
        university_id=university.id,
        name='Evaluation Execution Department',
        short_name='EED',
    )
    db_session.add(department)
    await db_session.flush()
    return department


async def _load_template_source(
    db_session: AsyncSession,
    *,
    template_id: int,
) -> EvaluationTemplate:
    result = await db_session.execute(
        select(EvaluationTemplate)
        .options(
            selectinload(EvaluationTemplate.criteria),
            selectinload(EvaluationTemplate.questions),
        )
        .where(EvaluationTemplate.id == template_id)
    )
    return result.scalar_one()


async def _create_template_version(
    db_session: AsyncSession,
    *,
    template: EvaluationTemplate,
) -> tuple[EvaluationTemplateVersion, list[int]]:
    template_source = await _load_template_source(db_session, template_id=template.id)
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


async def _seed_student_execution_task(
    db_session: AsyncSession,
    *,
    evaluation_template_factory,
    user_factory,
    template: EvaluationTemplate | None = None,
) -> tuple[EvaluationExecutionService, int, User, EvaluationTask, list[int]]:
    settings = get_settings()
    template = template or await evaluation_template_factory(intended=IntendedEvaluator.STUDENT)
    university = await db_session.get(University, template.university_id)
    assert university is not None

    department = await _create_department(db_session, university=university)
    faculty = await user_factory(university=university, username='exec.faculty')
    faculty.department_id = department.id
    student = await user_factory(university=university, username='exec.student')

    subject = Subject(
        university_id=university.id,
        subject_name_abbreviated='EXEC101',
        subject_full_name='Evaluation Execution Subject',
    )
    db_session.add(subject)
    await db_session.flush()

    offering = SubjectOffering(
        university_id=university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=DEFAULT_TERM_ID,
        modality_id=DEFAULT_MODALITY_ID,
        edp_code='EXEC-OFR-001',
        subject_type=SubjectType.STANDARD,
        days='Mon,Wed',
        room='R-101',
    )
    db_session.add(offering)
    await db_session.flush()

    template_version, question_ids = await _create_template_version(db_session, template=template)
    current_time = datetime.now(tz=UTC)
    period = EvaluationPeriod(
        university_id=university.id,
        term_id=DEFAULT_TERM_ID,
        modality_id=DEFAULT_MODALITY_ID,
        assessment_period='midterm',
        state=PeriodState.ACTIVE,
        start_at=current_time - timedelta(days=1),
        end_at=current_time + timedelta(days=7),
        created_by=template.created_by,
        updated_by=template.created_by,
    )
    db_session.add(period)
    await db_session.flush()

    db_session.add(
        EvaluationPeriodTemplate(
            period_id=period.id,
            template_id=template.id,
            template_version_id=template_version.id,
            evaluator_role=IntendedEvaluator.STUDENT,
            assigned_by=template.created_by,
        )
    )

    task = EvaluationTask(
        period_id=period.id,
        template_id=template.id,
        template_version_id=template_version.id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=faculty.id,
        identity_key=f'subject_offering:{offering.id}',
        subject_id=subject.id,
        subject_offering_id=offering.id,
        status=TaskStatus.STARTED,
        due_at=current_time + timedelta(days=3),
    )
    db_session.add(task)
    await db_session.flush()

    draft = EvaluationTaskDraft(
        task_id=task.id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=faculty.id,
        subject_id=subject.id,
        subject_offering_id=offering.id,
        draft_payload={'responses': []},
        progress_pct=25,
        started_at=current_time - timedelta(hours=1),
        last_saved_at=current_time,
    )
    db_session.add(draft)
    await db_session.commit()

    service = EvaluationExecutionService(session=db_session, settings=settings)
    return service, university.id, student, task, question_ids


async def _extend_template_likert_questions(
    db_session: AsyncSession,
    *,
    template: EvaluationTemplate,
    criterion_question_counts: list[int],
) -> None:
    template_source = await _load_template_source(db_session, template_id=template.id)
    criteria = sorted(template_source.criteria, key=lambda criterion: criterion.order_index)

    while len(criteria) < len(criterion_question_counts):
        next_index = len(criteria)
        criterion = TemplateCriterion(
            template_id=template_source.id,
            order_index=next_index,
            title=f'Criterion {next_index + 1}',
            description='',
            weight_pct=Decimal('0.00'),
        )
        template_source.criteria.append(criterion)
        criteria.append(criterion)
    await db_session.flush()

    likert_counts_by_criterion = {
        int(criterion.id): 0 for criterion in criteria if criterion.id is not None
    }
    next_order_index = 0
    for question in sorted(template_source.questions, key=lambda item: item.order_index):
        if question.type == QuestionType.LIKERT:
            next_order_index = max(next_order_index, question.order_index + 1)
            if question.criterion_id is not None:
                likert_counts_by_criterion[int(question.criterion_id)] += 1

    for criterion_index, target_count in enumerate(criterion_question_counts):
        criterion = criteria[criterion_index]
        criterion_id = int(criterion.id)
        current_count = likert_counts_by_criterion.get(criterion_id, 0)
        while current_count < target_count:
            template_source.questions.append(
                TemplateQuestion(
                    template_id=template_source.id,
                    criterion=criterion,
                    type=QuestionType.LIKERT,
                    prompt=f'Question {next_order_index + 1}',
                    is_required=True,
                    order_index=next_order_index,
                )
            )
            next_order_index += 1
            current_count += 1
        likert_counts_by_criterion[criterion_id] = current_count

    await db_session.commit()


def _build_submit_responses(
    *,
    question_ids: list[int],
    likert_values: list[int],
    open_text: str | None = None,
) -> list[dict[str, int | str]]:
    responses: list[dict[str, int | str]] = []
    if len(question_ids) < len(likert_values):
        raise AssertionError('Likert value count exceeded the seeded question list.')

    for question_id, likert_value in zip(
        question_ids[: len(likert_values)],
        likert_values,
        strict=True,
    ):
        responses.append({'question_id': question_id, 'likert_value': likert_value})

    if open_text is not None and len(question_ids) > len(likert_values):
        responses.append({'question_id': question_ids[-1], 'text_value': open_text})

    if len(likert_values) != len(question_ids) and len(likert_values) != len(question_ids) - 1:
        raise AssertionError('Likert value count did not match the seeded template.')
    return responses


async def _create_role_bound_period(
    db_session: AsyncSession,
    *,
    university_id: int,
    template_id: int,
    template_version_id: int,
    evaluator_role: IntendedEvaluator,
    assigned_by: int,
    state: PeriodState,
    start_at: datetime,
    end_at: datetime,
) -> EvaluationPeriod:
    period = EvaluationPeriod(
        university_id=university_id,
        term_id=DEFAULT_TERM_ID,
        modality_id=DEFAULT_MODALITY_ID,
        assessment_period='midterm',
        state=state,
        start_at=start_at,
        end_at=end_at,
        created_by=assigned_by,
        updated_by=assigned_by,
    )
    db_session.add(period)
    await db_session.flush()
    db_session.add(
        EvaluationPeriodTemplate(
            period_id=period.id,
            template_id=template_id,
            template_version_id=template_version_id,
            evaluator_role=evaluator_role,
            assigned_by=assigned_by,
        )
    )
    await db_session.flush()
    return period


@pytest.mark.asyncio
async def test_list_pending_student_includes_offering_context_and_school_year(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
) -> None:
    service, university_id, student, task, question_ids = await _seed_student_execution_task(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
    )

    result = await service.list_pending(
        university_id=university_id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
    )

    assert len(result.items) == 1
    item = result.items[0]
    assert item.evaluation_id == task.id
    assert item.subject is not None
    assert item.subject.subject_name_abbreviated == 'EXEC101'
    assert item.subject_offering is not None
    assert item.subject_offering.edp_code == 'EXEC-OFR-001'
    assert item.subject_offering.days == 'Mon,Wed'
    assert item.period.school_year_label == 'AY 2024 - 2025'
    assert item.progress_pct == 25


@pytest.mark.asyncio
async def test_list_pending_excludes_tasks_for_ended_periods(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
) -> None:
    service, university_id, student, task, question_ids = await _seed_student_execution_task(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
    )

    period = await db_session.get(EvaluationPeriod, task.period_id)
    assert period is not None
    period.state = PeriodState.ENDED
    await db_session.commit()

    result = await service.list_pending(
        university_id=university_id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
    )

    assert result.items == []


@pytest.mark.asyncio
async def test_list_pending_excludes_tasks_outside_the_live_window(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
) -> None:
    service, university_id, student, task, question_ids = await _seed_student_execution_task(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
    )

    period = await db_session.get(EvaluationPeriod, task.period_id)
    assert period is not None
    period.end_at = datetime.now(tz=UTC) - timedelta(minutes=1)
    await db_session.commit()

    result = await service.list_pending(
        university_id=university_id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
    )

    assert result.items == []


@pytest.mark.asyncio
async def test_list_pending_excludes_past_due_tasks(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
) -> None:
    service, university_id, student, task, question_ids = await _seed_student_execution_task(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
    )

    task.due_at = datetime.now(tz=UTC) - timedelta(minutes=1)
    await db_session.commit()

    result = await service.list_pending(
        university_id=university_id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
    )

    assert result.items == []


@pytest.mark.asyncio
async def test_overview_returns_active_recently_ended_and_next_three_upcoming_periods(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
) -> None:
    service, university_id, student, task, _question_ids = await _seed_student_execution_task(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
    )

    current_time = datetime.now(tz=UTC)
    assigned_by = student.id
    await _create_role_bound_period(
        db_session,
        university_id=university_id,
        template_id=task.template_id,
        template_version_id=task.template_version_id,
        evaluator_role=IntendedEvaluator.STUDENT,
        assigned_by=assigned_by,
        state=PeriodState.ENDED,
        start_at=current_time - timedelta(days=4),
        end_at=current_time - timedelta(days=2),
    )
    await _create_role_bound_period(
        db_session,
        university_id=university_id,
        template_id=task.template_id,
        template_version_id=task.template_version_id,
        evaluator_role=IntendedEvaluator.STUDENT,
        assigned_by=assigned_by,
        state=PeriodState.ENDED,
        start_at=current_time - timedelta(days=12),
        end_at=current_time - timedelta(days=8),
    )
    first_upcoming = await _create_role_bound_period(
        db_session,
        university_id=university_id,
        template_id=task.template_id,
        template_version_id=task.template_version_id,
        evaluator_role=IntendedEvaluator.STUDENT,
        assigned_by=assigned_by,
        state=PeriodState.SCHEDULED,
        start_at=current_time + timedelta(days=2),
        end_at=current_time + timedelta(days=9),
    )
    second_upcoming = await _create_role_bound_period(
        db_session,
        university_id=university_id,
        template_id=task.template_id,
        template_version_id=task.template_version_id,
        evaluator_role=IntendedEvaluator.STUDENT,
        assigned_by=assigned_by,
        state=PeriodState.SCHEDULED,
        start_at=current_time + timedelta(days=4),
        end_at=current_time + timedelta(days=11),
    )
    third_upcoming = await _create_role_bound_period(
        db_session,
        university_id=university_id,
        template_id=task.template_id,
        template_version_id=task.template_version_id,
        evaluator_role=IntendedEvaluator.STUDENT,
        assigned_by=assigned_by,
        state=PeriodState.SCHEDULED,
        start_at=current_time + timedelta(days=6),
        end_at=current_time + timedelta(days=13),
    )
    await _create_role_bound_period(
        db_session,
        university_id=university_id,
        template_id=task.template_id,
        template_version_id=task.template_version_id,
        evaluator_role=IntendedEvaluator.STUDENT,
        assigned_by=assigned_by,
        state=PeriodState.SCHEDULED,
        start_at=current_time + timedelta(days=8),
        end_at=current_time + timedelta(days=15),
    )
    await db_session.commit()

    overview = await service.get_overview(
        university_id=university_id,
        evaluator_role=IntendedEvaluator.STUDENT,
    )

    assert overview.role == IntendedEvaluator.STUDENT
    assert len(overview.active_periods) == 1
    assert overview.active_periods[0].period_id == task.period_id
    assert overview.recently_ended_period is not None
    assert overview.recently_ended_period.state == PeriodState.ENDED.value
    assert len(overview.upcoming_periods) == 3
    assert [period.period_id for period in overview.upcoming_periods] == [
        first_upcoming.id,
        second_upcoming.id,
        third_upcoming.id,
    ]


@pytest.mark.asyncio
async def test_submit_rejects_short_open_ended_response(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
) -> None:
    service, university_id, student, task, question_ids = await _seed_student_execution_task(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
    )

    with pytest.raises(EvaluationValidationError, match='between 30 and 2000 characters'):
        await service.submit(
            university_id=university_id,
            evaluator_id=student.id,
            evaluator_role=IntendedEvaluator.STUDENT,
            evaluation_id=task.id,
            payload=EvaluationSubmitRequest(
                responses=[
                    {'question_id': question_ids[0], 'likert_value': 5},
                    {'question_id': question_ids[1], 'likert_value': 4},
                    {'question_id': question_ids[2], 'likert_value': 5},
                    {'question_id': question_ids[3], 'text_value': 'Too short'},
                ]
            ),
        )


@pytest.mark.asyncio
async def test_submit_persists_fast_completion_nudge_details(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service, university_id, student, task, question_ids = await _seed_student_execution_task(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
    )

    task.started_at = datetime.now(tz=UTC) - timedelta(seconds=5)
    await db_session.flush()
    submitted_at = task.started_at + timedelta(seconds=5)
    monkeypatch.setattr('app.services.evaluations.execution.now', lambda: submitted_at)

    result = await service.submit(
        university_id=university_id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        evaluation_id=task.id,
        payload=EvaluationSubmitRequest(
            responses=_build_submit_responses(
                question_ids=question_ids,
                likert_values=[5, 4, 3],
            )
        ),
    )

    submission = await db_session.scalar(
        select(EvaluationSubmission)
        .options(selectinload(EvaluationSubmission.flags))
        .where(EvaluationSubmission.id == result.submission_id)
    )
    assert submission is not None
    assert submission.nudges_triggered == {
        'version': 1,
        'codes': ['fast_completion'],
        'details': {
            'fast_completion': {
                'elapsed_seconds': 5,
                'threshold_seconds': 17,
            }
        },
    }
    assert submission.low_confidence is False
    assert submission.recycled_content is False
    assert submission.flags == []


@pytest.mark.asyncio
async def test_submit_normalizes_naive_started_at_before_detecting_nudges(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service, university_id, student, task, question_ids = await _seed_student_execution_task(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
    )

    started_at_utc = normalize_assignment_record_datetime(task.due_at).astimezone(UTC) - timedelta(
        days=1
    )
    naive_started_at = started_at_utc.replace(tzinfo=None)
    task.started_at = naive_started_at
    await db_session.flush()
    submitted_at = started_at_utc + timedelta(seconds=5)
    monkeypatch.setattr('app.services.evaluations.execution.now', lambda: submitted_at)

    result = await service.submit(
        university_id=university_id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        evaluation_id=task.id,
        payload=EvaluationSubmitRequest(
            responses=_build_submit_responses(
                question_ids=question_ids,
                likert_values=[5, 4, 3],
            )
        ),
    )

    submission = await db_session.get(EvaluationSubmission, result.submission_id)
    assert submission is not None
    assert task.started_at == ensure_timezone(naive_started_at)
    assert submission.nudges_triggered == {
        'version': 1,
        'codes': ['fast_completion'],
        'details': {
            'fast_completion': {
                'elapsed_seconds': 5,
                'threshold_seconds': 17,
            }
        },
    }


@pytest.mark.asyncio
async def test_submit_leaves_nudges_null_for_balanced_submission(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service, university_id, student, task, question_ids = await _seed_student_execution_task(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
    )

    task.started_at = datetime.now(tz=UTC) - timedelta(seconds=45)
    await db_session.flush()
    submitted_at = task.started_at + timedelta(seconds=45)
    monkeypatch.setattr('app.services.evaluations.execution.now', lambda: submitted_at)

    result = await service.submit(
        university_id=university_id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        evaluation_id=task.id,
        payload=EvaluationSubmitRequest(
            responses=_build_submit_responses(
                question_ids=question_ids,
                likert_values=[3, 4, 5],
            )
        ),
    )

    submission = await db_session.get(EvaluationSubmission, result.submission_id)
    assert submission is not None
    assert submission.nudges_triggered is None
    assert submission.low_confidence is False
    assert submission.recycled_content is False


@pytest.mark.asyncio
async def test_submit_persists_repetitive_rating_nudge_for_global_dominance(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    template = await evaluation_template_factory(intended=IntendedEvaluator.STUDENT)
    await _extend_template_likert_questions(
        db_session,
        template=template,
        criterion_question_counts=[2, 2, 2, 2, 2],
    )
    service, university_id, student, task, question_ids = await _seed_student_execution_task(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        template=template,
    )

    task.started_at = datetime.now(tz=UTC) - timedelta(seconds=90)
    await db_session.flush()
    submitted_at = task.started_at + timedelta(seconds=90)
    monkeypatch.setattr('app.services.evaluations.execution.now', lambda: submitted_at)

    result = await service.submit(
        university_id=university_id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        evaluation_id=task.id,
        payload=EvaluationSubmitRequest(
            responses=_build_submit_responses(
                question_ids=question_ids,
                likert_values=[5, 4, 5, 5, 5, 5, 5, 5, 5, 5],
            )
        ),
    )

    submission = await db_session.get(EvaluationSubmission, result.submission_id)
    assert submission is not None
    assert submission.nudges_triggered == {
        'version': 1,
        'codes': ['identical_ratings'],
        'details': {
            'identical_ratings': {
                'answered_likert_count': 10,
                'distinct_rating_count': 2,
                'dominant_share': 0.9,
                'trigger_reason': 'global_dominance',
                'uniform_section_keys': [],
            }
        },
    }


@pytest.mark.asyncio
async def test_submit_persists_repetitive_rating_nudge_for_two_uniform_sections(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    template = await evaluation_template_factory(intended=IntendedEvaluator.STUDENT)
    await _extend_template_likert_questions(
        db_session,
        template=template,
        criterion_question_counts=[3, 3],
    )
    service, university_id, student, task, question_ids = await _seed_student_execution_task(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        template=template,
    )

    task.started_at = datetime.now(tz=UTC) - timedelta(seconds=90)
    await db_session.flush()
    submitted_at = task.started_at + timedelta(seconds=90)
    monkeypatch.setattr('app.services.evaluations.execution.now', lambda: submitted_at)

    result = await service.submit(
        university_id=university_id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        evaluation_id=task.id,
        payload=EvaluationSubmitRequest(
            responses=_build_submit_responses(
                question_ids=question_ids,
                likert_values=[4, 2, 5, 4, 4, 2, 2],
            )
        ),
    )

    submission = await db_session.get(EvaluationSubmission, result.submission_id)
    assert submission is not None
    assert submission.nudges_triggered == {
        'version': 1,
        'codes': ['identical_ratings'],
        'details': {
            'identical_ratings': {
                'answered_likert_count': 7,
                'distinct_rating_count': 3,
                'dominant_share': 0.4286,
                'trigger_reason': 'uniform_sections',
                'uniform_section_keys': ['criterion-1', 'criterion-2'],
            }
        },
    }


def test_compute_fast_completion_threshold_seconds_respects_template_size() -> None:
    assert (
        compute_fast_completion_threshold_seconds(
            rating_question_count=1,
            required_open_question_count=0,
            optional_open_question_count=0,
        )
        == 15
    )
    assert (
        compute_fast_completion_threshold_seconds(
            rating_question_count=4,
            required_open_question_count=1,
            optional_open_question_count=0,
        )
        == 21
    )
    assert (
        compute_fast_completion_threshold_seconds(
            rating_question_count=40,
            required_open_question_count=3,
            optional_open_question_count=2,
        )
        == 60
    )


@pytest.mark.asyncio
async def test_history_uses_task_owned_identity_instead_of_denormalized_submission_columns(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
) -> None:
    service, university_id, student, task, _question_ids = await _seed_student_execution_task(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
    )
    university = await db_session.get(University, university_id)
    assert university is not None
    intruder = await user_factory(university=university, username='exec.intruder')

    submission = EvaluationSubmission(
        task_id=task.id,
        template_version_id=task.template_version_id,
        period_id=task.period_id,
        evaluator_id=intruder.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=9999,
        subject_id=task.subject_id,
        subject_offering_id=task.subject_offering_id,
        submitted_at=datetime.now(tz=UTC),
    )
    db_session.add(submission)
    await db_session.commit()

    history = await service.list_history(
        university_id=university_id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
    )
    assert len(history.items) == 1
    assert history.items[0].evaluation_id == task.id
    assert history.items[0].faculty.id == task.faculty_id
    assert history.items[0].subject is not None
    assert history.items[0].subject.id == task.subject_id
    assert history.items[0].subject_offering is not None
    assert history.items[0].subject_offering.id == task.subject_offering_id

    with pytest.raises(EvaluationNotFoundError):
        await service.get_history_detail(
            university_id=university_id,
            evaluator_id=intruder.id,
            evaluator_role=IntendedEvaluator.STUDENT,
            submission_id=submission.id,
        )


@pytest.mark.asyncio
async def test_save_draft_rejects_inconsistent_identity_key(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
) -> None:
    service, university_id, student, task, question_ids = await _seed_student_execution_task(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
    )
    task.identity_key = 'faculty:999'
    await db_session.commit()

    with pytest.raises(EvaluationConflictError, match='identity is inconsistent'):
        await service.save_draft(
            university_id=university_id,
            evaluator_id=student.id,
            evaluator_role=IntendedEvaluator.STUDENT,
            evaluation_id=task.id,
            payload={
                'responses': [
                    {'question_id': question_ids[0], 'likert_value': 4},
                ]
            },
        )
