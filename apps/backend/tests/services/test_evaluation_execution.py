from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.core.config import get_settings
from app.models.academic import Subject, SubjectOffering, SubjectType
from app.models.department import Department
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationSubmission,
    EvaluationTask,
    EvaluationTaskDraft,
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    PeriodState,
    TaskStatus,
)
from app.models.major_department import MajorDepartment
from app.models.university import University
from app.models.user import User
from app.schemas.evaluations.execution import EvaluationSubmitRequest
from app.services.evaluations.execution import (
    EvaluationConflictError,
    EvaluationExecutionService,
    EvaluationNotFoundError,
    EvaluationValidationError,
)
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
) -> tuple[EvaluationExecutionService, int, User, EvaluationTask, list[int]]:
    settings = get_settings()
    template = await evaluation_template_factory(intended=IntendedEvaluator.STUDENT)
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


@pytest.mark.asyncio
async def test_list_pending_student_includes_offering_context_and_school_year(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
) -> None:
    service, university_id, student, task, _question_ids = await _seed_student_execution_task(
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
