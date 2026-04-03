from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
import pytest
from app.core.config import settings
from app.models.academic import Subject, SubjectOffering, SubjectType
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationSubmission,
    EvaluationSubmissionItem,
    EvaluationTask,
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    LikertScale,
    PeriodState,
    QuestionType,
    TaskStatus,
    TemplateCriterion,
    TemplateMode,
    TemplateQuestion,
    TemplateStatus,
)
from app.models.evaluations_analysis import (
    AnalysisEvaluatorRole,
    AnalysisRunStatus,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisQuantitativeAccumulator,
    EvaluationAnalysisQuantitativeCriterionAccumulator,
    EvaluationAnalysisRun,
)
from app.models.university import University
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

pytestmark = pytest.mark.anyio('asyncio')

DEFAULT_TERM_ID = 1
DEFAULT_MODALITY_ID = 2


@dataclass(frozen=True, slots=True)
class _SeededTemplate:
    template: EvaluationTemplate
    template_version: EvaluationTemplateVersion
    criterion_ids: tuple[int, ...]
    question_ids: tuple[int, ...]


@dataclass(frozen=True, slots=True)
class _SeededPeriod:
    period: EvaluationPeriod
    faculty_id: int
    shared_template: _SeededTemplate | None
    student_template: _SeededTemplate | None
    department_template: _SeededTemplate | None


def _analysis_test_settings(**updates: object):
    return settings.model_copy(
        update={
            'analysis_pipeline_enabled': True,
            'analysis_pipeline_batch_size': 1,
            **updates,
        }
    )


def _patch_task_materialization(monkeypatch) -> None:
    async def _noop_materialize(*args, **kwargs):
        _ = (args, kwargs)
        return lifecycle_jobs.AssignmentTaskMaterializationResult(
            created_student_task_count=0,
            created_department_head_task_count=0,
            created_task_ids=(),
        )

    monkeypatch.setattr(
        lifecycle_jobs.AssignmentTaskService,
        'materialize_period_tasks',
        _noop_materialize,
    )


async def _create_template(
    db_session: AsyncSession,
    *,
    university: University,
    created_by: int,
    code: str,
    name: str,
    intended: IntendedEvaluator,
    likert_scale: LikertScale,
    criterion_weights: tuple[Decimal, ...],
    question_criterion_indexes: tuple[int, ...],
) -> _SeededTemplate:
    template = EvaluationTemplate(
        university_id=university.id,
        code=code,
        name=name,
        intended_evaluator=intended,
        likert_scale=likert_scale,
        created_by=created_by,
        updated_by=created_by,
        status=TemplateStatus.ACTIVE,
        version=1,
    )
    db_session.add(template)
    await db_session.flush()

    criteria: list[TemplateCriterion] = []
    for index, weight in enumerate(criterion_weights):
        criterion = TemplateCriterion(
            template_id=template.id,
            order_index=index,
            title=f'{name} Criterion {index + 1}',
            description='',
            weight_pct=weight,
        )
        db_session.add(criterion)
        criteria.append(criterion)
    await db_session.flush()

    questions: list[TemplateQuestion] = []
    for index, criterion_index in enumerate(question_criterion_indexes):
        question = TemplateQuestion(
            template_id=template.id,
            criterion_id=criteria[criterion_index].id,
            type=QuestionType.LIKERT,
            prompt=f'{name} Question {index + 1}',
            is_required=True,
            order_index=index,
        )
        db_session.add(question)
        questions.append(question)

    db_session.add(
        TemplateQuestion(
            template_id=template.id,
            criterion_id=None,
            type=QuestionType.OPEN_ENDED,
            prompt=f'{name} Feedback',
            is_required=False,
            order_index=99,
        )
    )
    await db_session.flush()

    template = await db_session.scalar(
        select(EvaluationTemplate)
        .options(
            selectinload(EvaluationTemplate.criteria),
            selectinload(EvaluationTemplate.questions),
        )
        .where(EvaluationTemplate.id == template.id)
    )
    assert template is not None

    ordered_questions = sorted(template.questions, key=lambda question: question.order_index)
    template_version = EvaluationTemplateVersion(
        template_id=template.id,
        version_number=template.version,
        payload={
            'name': template.name,
            'intended_evaluator': template.intended_evaluator.value,
            'likert_scale': template.likert_scale.value,
            'criteria': [
                {
                    'id': criterion.id,
                    'order_index': criterion.order_index,
                    'title': criterion.title,
                    'description': criterion.description,
                    'weight_pct': float(criterion.weight_pct),
                }
                for criterion in template.criteria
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
        },
    )
    db_session.add(template_version)
    await db_session.flush()

    return _SeededTemplate(
        template=template,
        template_version=template_version,
        criterion_ids=tuple(
            criterion.id
            for criterion in sorted(template.criteria, key=lambda criterion: criterion.order_index)
        ),
        question_ids=tuple(
            question.id for question in ordered_questions if question.type is QuestionType.LIKERT
        ),
    )


async def _create_period(
    db_session: AsyncSession,
    *,
    university: University,
    created_by: int,
    template_mode: TemplateMode,
) -> EvaluationPeriod:
    reference_time = datetime.now(tz=UTC)
    period = EvaluationPeriod(
        university_id=university.id,
        term_id=DEFAULT_TERM_ID,
        modality_id=DEFAULT_MODALITY_ID,
        assessment_period='midterm',
        state=PeriodState.ACTIVE,
        start_at=reference_time - timedelta(days=7),
        end_at=reference_time - timedelta(minutes=5),
        template_mode=template_mode,
        notification_enabled=False,
        created_by=created_by,
        updated_by=created_by,
    )
    db_session.add(period)
    await db_session.flush()
    return period


async def _seed_shared_period(
    db_session: AsyncSession,
    *,
    university_factory,
    user_factory,
) -> _SeededPeriod:
    university = await university_factory(name='Analysis Shared University')
    admin = await user_factory(university=university, username='analysis.shared.admin')
    faculty = await user_factory(university=university, username='analysis.shared.faculty')
    student = await user_factory(university=university, username='analysis.shared.student')
    department_head = await user_factory(university=university, username='analysis.shared.head')

    shared_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='ANL-SHARED-001',
        name='Shared Analysis Template',
        intended=IntendedEvaluator.SHARED,
        likert_scale=LikertScale.FIVE_POINT,
        criterion_weights=(Decimal('30.00'), Decimal('60.00')),
        question_criterion_indexes=(0, 0, 1),
    )
    period = await _create_period(
        db_session,
        university=university,
        created_by=admin.id,
        template_mode=TemplateMode.SHARED,
    )

    db_session.add_all(
        [
            EvaluationPeriodTemplate(
                period_id=period.id,
                template_id=shared_template.template.id,
                template_version_id=shared_template.template_version.id,
                evaluator_role=IntendedEvaluator.STUDENT,
                assigned_by=admin.id,
            ),
            EvaluationPeriodTemplate(
                period_id=period.id,
                template_id=shared_template.template.id,
                template_version_id=shared_template.template_version.id,
                evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
                assigned_by=admin.id,
            ),
        ]
    )

    subject = Subject(
        university_id=university.id,
        subject_name_abbreviated='ASH101',
        subject_full_name='Analysis Shared Subject',
    )
    db_session.add(subject)
    await db_session.flush()

    offering = SubjectOffering(
        university_id=university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=DEFAULT_TERM_ID,
        modality_id=DEFAULT_MODALITY_ID,
        edp_code='ASH-OFR-001',
        subject_type=SubjectType.STANDARD,
    )
    db_session.add(offering)
    await db_session.flush()

    student_task = EvaluationTask(
        period_id=period.id,
        template_id=shared_template.template.id,
        template_version_id=shared_template.template_version.id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=faculty.id,
        identity_key=f'subject_offering:{offering.id}',
        subject_id=subject.id,
        subject_offering_id=offering.id,
        status=TaskStatus.SUBMITTED,
        due_at=period.end_at,
        submitted_at=period.end_at,
    )
    department_task = EvaluationTask(
        period_id=period.id,
        template_id=shared_template.template.id,
        template_version_id=shared_template.template_version.id,
        evaluator_id=department_head.id,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        faculty_id=faculty.id,
        identity_key=f'faculty:{faculty.id}',
        subject_id=None,
        subject_offering_id=None,
        status=TaskStatus.SUBMITTED,
        due_at=period.end_at,
        submitted_at=period.end_at,
    )
    db_session.add_all([student_task, department_task])
    await db_session.flush()

    student_submission = EvaluationSubmission(
        task_id=student_task.id,
        template_version_id=shared_template.template_version.id,
        period_id=period.id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=faculty.id,
        subject_id=subject.id,
        subject_offering_id=offering.id,
        submitted_at=period.end_at,
    )
    department_submission = EvaluationSubmission(
        task_id=department_task.id,
        template_version_id=shared_template.template_version.id,
        period_id=period.id,
        evaluator_id=department_head.id,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        faculty_id=faculty.id,
        subject_id=None,
        subject_offering_id=None,
        submitted_at=period.end_at,
    )
    db_session.add_all([student_submission, department_submission])
    await db_session.flush()

    for question_id, student_value, department_value in zip(
        shared_template.question_ids,
        (5, 3, 4),
        (3, 1, 2),
        strict=True,
    ):
        db_session.add(
            EvaluationSubmissionItem(
                submission_id=student_submission.id,
                template_question_id=question_id,
                question_prompt='Shared Likert',
                criterion_title='Criterion',
                response_type=QuestionType.LIKERT,
                likert_value=student_value,
            )
        )
        db_session.add(
            EvaluationSubmissionItem(
                submission_id=department_submission.id,
                template_question_id=question_id,
                question_prompt='Shared Likert',
                criterion_title='Criterion',
                response_type=QuestionType.LIKERT,
                likert_value=department_value,
            )
        )

    db_session.add_all(
        [
            EvaluationSubmissionItem(
                submission_id=student_submission.id,
                template_question_id=None,
                question_prompt='Shared Feedback',
                criterion_title=None,
                response_type=QuestionType.OPEN_ENDED,
                text_value='Shared student feedback that should be ignored during IP-3 ingestion.',
            ),
            EvaluationSubmissionItem(
                submission_id=department_submission.id,
                template_question_id=None,
                question_prompt='Shared Feedback',
                criterion_title=None,
                response_type=QuestionType.OPEN_ENDED,
                text_value='Shared head feedback that should be ignored during IP-3 ingestion.',
            ),
        ]
    )
    await db_session.commit()

    return _SeededPeriod(
        period=period,
        faculty_id=faculty.id,
        shared_template=shared_template,
        student_template=None,
        department_template=None,
    )


async def _seed_separate_period(
    db_session: AsyncSession,
    *,
    university_factory,
    user_factory,
) -> _SeededPeriod:
    university = await university_factory(name='Analysis Separate University')
    admin = await user_factory(university=university, username='analysis.separate.admin')
    faculty = await user_factory(university=university, username='analysis.separate.faculty')
    student = await user_factory(university=university, username='analysis.separate.student')
    department_head = await user_factory(university=university, username='analysis.separate.head')

    student_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='ANL-STUDENT-001',
        name='Student Analysis Template',
        intended=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FOUR_POINT,
        criterion_weights=(Decimal('60.00'), Decimal('40.00')),
        question_criterion_indexes=(0, 0, 1),
    )
    department_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='ANL-HEAD-001',
        name='Department Head Analysis Template',
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        likert_scale=LikertScale.SEVEN_POINT,
        criterion_weights=(Decimal('20.00'), Decimal('20.00')),
        question_criterion_indexes=(0, 1),
    )
    period = await _create_period(
        db_session,
        university=university,
        created_by=admin.id,
        template_mode=TemplateMode.SEPARATE,
    )

    db_session.add_all(
        [
            EvaluationPeriodTemplate(
                period_id=period.id,
                template_id=student_template.template.id,
                template_version_id=student_template.template_version.id,
                evaluator_role=IntendedEvaluator.STUDENT,
                assigned_by=admin.id,
            ),
            EvaluationPeriodTemplate(
                period_id=period.id,
                template_id=department_template.template.id,
                template_version_id=department_template.template_version.id,
                evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
                assigned_by=admin.id,
            ),
        ]
    )

    subject = Subject(
        university_id=university.id,
        subject_name_abbreviated='ASP101',
        subject_full_name='Analysis Separate Subject',
    )
    db_session.add(subject)
    await db_session.flush()

    offering = SubjectOffering(
        university_id=university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=DEFAULT_TERM_ID,
        modality_id=DEFAULT_MODALITY_ID,
        edp_code='ASP-OFR-001',
        subject_type=SubjectType.STANDARD,
    )
    db_session.add(offering)
    await db_session.flush()

    student_task = EvaluationTask(
        period_id=period.id,
        template_id=student_template.template.id,
        template_version_id=student_template.template_version.id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=faculty.id,
        identity_key=f'subject_offering:{offering.id}',
        subject_id=subject.id,
        subject_offering_id=offering.id,
        status=TaskStatus.SUBMITTED,
        due_at=period.end_at,
        submitted_at=period.end_at,
    )
    department_task = EvaluationTask(
        period_id=period.id,
        template_id=department_template.template.id,
        template_version_id=department_template.template_version.id,
        evaluator_id=department_head.id,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        faculty_id=faculty.id,
        identity_key=f'faculty:{faculty.id}',
        subject_id=None,
        subject_offering_id=None,
        status=TaskStatus.SUBMITTED,
        due_at=period.end_at,
        submitted_at=period.end_at,
    )
    db_session.add_all([student_task, department_task])
    await db_session.flush()

    student_submission = EvaluationSubmission(
        task_id=student_task.id,
        template_version_id=student_template.template_version.id,
        period_id=period.id,
        evaluator_id=student.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=faculty.id,
        subject_id=subject.id,
        subject_offering_id=offering.id,
        submitted_at=period.end_at,
    )
    department_submission = EvaluationSubmission(
        task_id=department_task.id,
        template_version_id=department_template.template_version.id,
        period_id=period.id,
        evaluator_id=department_head.id,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        faculty_id=faculty.id,
        subject_id=None,
        subject_offering_id=None,
        submitted_at=period.end_at,
    )
    db_session.add_all([student_submission, department_submission])
    await db_session.flush()

    for question_id, value in zip(student_template.question_ids, (4, 2, 3), strict=True):
        db_session.add(
            EvaluationSubmissionItem(
                submission_id=student_submission.id,
                template_question_id=question_id,
                question_prompt='Student Likert',
                criterion_title='Criterion',
                response_type=QuestionType.LIKERT,
                likert_value=value,
            )
        )

    for question_id, value in zip(department_template.question_ids, (7, 5), strict=True):
        db_session.add(
            EvaluationSubmissionItem(
                submission_id=department_submission.id,
                template_question_id=question_id,
                question_prompt='Department Likert',
                criterion_title='Criterion',
                response_type=QuestionType.LIKERT,
                likert_value=value,
            )
        )

    db_session.add_all(
        [
            EvaluationSubmissionItem(
                submission_id=student_submission.id,
                template_question_id=None,
                question_prompt='Student Feedback',
                criterion_title=None,
                response_type=QuestionType.OPEN_ENDED,
                text_value='Student feedback that remains absent from IP-3 qualitative storage.',
            ),
            EvaluationSubmissionItem(
                submission_id=department_submission.id,
                template_question_id=None,
                question_prompt='Department Feedback',
                criterion_title=None,
                response_type=QuestionType.OPEN_ENDED,
                text_value='Department feedback that remains absent from IP-3 qualitative storage.',
            ),
        ]
    )
    await db_session.commit()

    return _SeededPeriod(
        period=period,
        faculty_id=faculty.id,
        shared_template=None,
        student_template=student_template,
        department_template=department_template,
    )


async def _run_period_analysis(
    db_session: AsyncSession,
    *,
    period: EvaluationPeriod,
) -> EvaluationAnalysisRun:
    await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )
    run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == period.id)
    )
    assert run is not None
    result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )
    assert result.action == 'completed'
    assert result.status_after == 'completed'
    await db_session.refresh(run)
    assert run.status is AnalysisRunStatus.COMPLETED
    return run


def _assert_decimal(value, expected: str) -> None:
    assert Decimal(str(value)) == Decimal(expected)


@pytest.mark.asyncio
async def test_quantitative_ingestion_persists_exact_shared_template_intermediates(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)

    seeded = await _seed_shared_period(
        db_session,
        university_factory=university_factory,
        user_factory=user_factory,
    )
    run = await _run_period_analysis(db_session, period=seeded.period)

    assert run.weight_normalization_applied is True
    assert run.original_weights == {
        'student': {
            str(seeded.shared_template.criterion_ids[0]): 30.0,
            str(seeded.shared_template.criterion_ids[1]): 60.0,
        },
        'department_head': {
            str(seeded.shared_template.criterion_ids[0]): 30.0,
            str(seeded.shared_template.criterion_ids[1]): 60.0,
        },
    }
    assert run.normalized_weights == {
        'student': {
            str(seeded.shared_template.criterion_ids[0]): 33.3333,
            str(seeded.shared_template.criterion_ids[1]): 66.6667,
        },
        'department_head': {
            str(seeded.shared_template.criterion_ids[0]): 33.3333,
            str(seeded.shared_template.criterion_ids[1]): 66.6667,
        },
    }

    question_rows = (
        (
            await db_session.execute(
                select(EvaluationAnalysisQuantitativeAccumulator)
                .where(EvaluationAnalysisQuantitativeAccumulator.run_id == run.id)
                .order_by(
                    EvaluationAnalysisQuantitativeAccumulator.evaluator_role,
                    EvaluationAnalysisQuantitativeAccumulator.template_question_id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(question_rows) == 6

    expected_question_rows = {
        (AnalysisEvaluatorRole.STUDENT, seeded.shared_template.question_ids[0]): (
            '5.0000',
            1,
            '5.0000',
        ),
        (AnalysisEvaluatorRole.STUDENT, seeded.shared_template.question_ids[1]): (
            '3.0000',
            1,
            '3.0000',
        ),
        (AnalysisEvaluatorRole.STUDENT, seeded.shared_template.question_ids[2]): (
            '4.0000',
            1,
            '4.0000',
        ),
        (AnalysisEvaluatorRole.DEPARTMENT_HEAD, seeded.shared_template.question_ids[0]): (
            '3.0000',
            1,
            '3.0000',
        ),
        (AnalysisEvaluatorRole.DEPARTMENT_HEAD, seeded.shared_template.question_ids[1]): (
            '1.0000',
            1,
            '1.0000',
        ),
        (AnalysisEvaluatorRole.DEPARTMENT_HEAD, seeded.shared_template.question_ids[2]): (
            '2.0000',
            1,
            '2.0000',
        ),
    }
    for row in question_rows:
        expected_sum, expected_count, expected_average = expected_question_rows[
            (row.evaluator_role, row.template_question_id)
        ]
        _assert_decimal(row.quantitative_sum, expected_sum)
        assert row.response_count == expected_count
        _assert_decimal(row.question_average, expected_average)

    criterion_rows = (
        (
            await db_session.execute(
                select(EvaluationAnalysisQuantitativeCriterionAccumulator)
                .where(EvaluationAnalysisQuantitativeCriterionAccumulator.run_id == run.id)
                .order_by(
                    EvaluationAnalysisQuantitativeCriterionAccumulator.evaluator_role,
                    EvaluationAnalysisQuantitativeCriterionAccumulator.criterion_id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(criterion_rows) == 4

    expected_criterion_rows = {
        (AnalysisEvaluatorRole.STUDENT, seeded.shared_template.criterion_ids[0]): (
            {
                str(seeded.shared_template.question_ids[0]): 5.0,
                str(seeded.shared_template.question_ids[1]): 3.0,
            },
            '4.0000',
            '30.0000',
            '33.3333',
            '1.3333',
            2,
        ),
        (AnalysisEvaluatorRole.STUDENT, seeded.shared_template.criterion_ids[1]): (
            {str(seeded.shared_template.question_ids[2]): 4.0},
            '4.0000',
            '60.0000',
            '66.6667',
            '2.6667',
            1,
        ),
        (AnalysisEvaluatorRole.DEPARTMENT_HEAD, seeded.shared_template.criterion_ids[0]): (
            {
                str(seeded.shared_template.question_ids[0]): 3.0,
                str(seeded.shared_template.question_ids[1]): 1.0,
            },
            '2.0000',
            '30.0000',
            '33.3333',
            '0.6667',
            2,
        ),
        (AnalysisEvaluatorRole.DEPARTMENT_HEAD, seeded.shared_template.criterion_ids[1]): (
            {str(seeded.shared_template.question_ids[2]): 2.0},
            '2.0000',
            '60.0000',
            '66.6667',
            '1.3333',
            1,
        ),
    }
    for row in criterion_rows:
        (
            expected_map,
            expected_average,
            expected_weight,
            expected_weight_normalized,
            expected_weighted_sum,
            expected_question_count,
        ) = expected_criterion_rows[(row.evaluator_role, row.criterion_id)]
        assert row.question_average_map == expected_map
        _assert_decimal(row.criterion_average, expected_average)
        _assert_decimal(row.criterion_weight, expected_weight)
        _assert_decimal(row.criterion_weight_normalized, expected_weight_normalized)
        _assert_decimal(row.weighted_sum, expected_weighted_sum)
        assert row.question_count == expected_question_count

    assert (
        await db_session.scalar(select(EvaluationAnalysisQualitativeResponse.id).limit(1))
    ) is None


@pytest.mark.asyncio
async def test_quantitative_ingestion_persists_exact_separate_template_intermediates(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)

    seeded = await _seed_separate_period(
        db_session,
        university_factory=university_factory,
        user_factory=user_factory,
    )
    run = await _run_period_analysis(db_session, period=seeded.period)

    assert run.weight_normalization_applied is True
    assert run.normalized_weights == {
        'student': {
            str(seeded.student_template.criterion_ids[0]): 60.0,
            str(seeded.student_template.criterion_ids[1]): 40.0,
        },
        'department_head': {
            str(seeded.department_template.criterion_ids[0]): 50.0,
            str(seeded.department_template.criterion_ids[1]): 50.0,
        },
    }

    question_rows = (
        (
            await db_session.execute(
                select(EvaluationAnalysisQuantitativeAccumulator)
                .where(EvaluationAnalysisQuantitativeAccumulator.run_id == run.id)
                .order_by(
                    EvaluationAnalysisQuantitativeAccumulator.evaluator_role,
                    EvaluationAnalysisQuantitativeAccumulator.template_question_id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(question_rows) == 5
    assert {
        row.template_question_id
        for row in question_rows
        if row.evaluator_role is AnalysisEvaluatorRole.STUDENT
    } == set(seeded.student_template.question_ids)
    assert {
        row.template_question_id
        for row in question_rows
        if row.evaluator_role is AnalysisEvaluatorRole.DEPARTMENT_HEAD
    } == set(seeded.department_template.question_ids)

    expected_question_rows = {
        (AnalysisEvaluatorRole.STUDENT, seeded.student_template.question_ids[0]): (
            '4.0000',
            1,
            '4.0000',
        ),
        (AnalysisEvaluatorRole.STUDENT, seeded.student_template.question_ids[1]): (
            '2.0000',
            1,
            '2.0000',
        ),
        (AnalysisEvaluatorRole.STUDENT, seeded.student_template.question_ids[2]): (
            '3.0000',
            1,
            '3.0000',
        ),
        (AnalysisEvaluatorRole.DEPARTMENT_HEAD, seeded.department_template.question_ids[0]): (
            '7.0000',
            1,
            '7.0000',
        ),
        (AnalysisEvaluatorRole.DEPARTMENT_HEAD, seeded.department_template.question_ids[1]): (
            '5.0000',
            1,
            '5.0000',
        ),
    }
    for row in question_rows:
        expected_sum, expected_count, expected_average = expected_question_rows[
            (row.evaluator_role, row.template_question_id)
        ]
        _assert_decimal(row.quantitative_sum, expected_sum)
        assert row.response_count == expected_count
        _assert_decimal(row.question_average, expected_average)

    criterion_rows = (
        (
            await db_session.execute(
                select(EvaluationAnalysisQuantitativeCriterionAccumulator)
                .where(EvaluationAnalysisQuantitativeCriterionAccumulator.run_id == run.id)
                .order_by(
                    EvaluationAnalysisQuantitativeCriterionAccumulator.evaluator_role,
                    EvaluationAnalysisQuantitativeCriterionAccumulator.criterion_id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(criterion_rows) == 4

    expected_criterion_rows = {
        (AnalysisEvaluatorRole.STUDENT, seeded.student_template.criterion_ids[0]): (
            {
                str(seeded.student_template.question_ids[0]): 4.0,
                str(seeded.student_template.question_ids[1]): 2.0,
            },
            '3.0000',
            '60.0000',
            '60.0000',
            '1.8000',
            2,
        ),
        (AnalysisEvaluatorRole.STUDENT, seeded.student_template.criterion_ids[1]): (
            {str(seeded.student_template.question_ids[2]): 3.0},
            '3.0000',
            '40.0000',
            '40.0000',
            '1.2000',
            1,
        ),
        (AnalysisEvaluatorRole.DEPARTMENT_HEAD, seeded.department_template.criterion_ids[0]): (
            {str(seeded.department_template.question_ids[0]): 7.0},
            '7.0000',
            '20.0000',
            '50.0000',
            '3.5000',
            1,
        ),
        (AnalysisEvaluatorRole.DEPARTMENT_HEAD, seeded.department_template.criterion_ids[1]): (
            {str(seeded.department_template.question_ids[1]): 5.0},
            '5.0000',
            '20.0000',
            '50.0000',
            '2.5000',
            1,
        ),
    }
    for row in criterion_rows:
        (
            expected_map,
            expected_average,
            expected_weight,
            expected_weight_normalized,
            expected_weighted_sum,
            expected_question_count,
        ) = expected_criterion_rows[(row.evaluator_role, row.criterion_id)]
        assert row.question_average_map == expected_map
        _assert_decimal(row.criterion_average, expected_average)
        _assert_decimal(row.criterion_weight, expected_weight)
        _assert_decimal(row.criterion_weight_normalized, expected_weight_normalized)
        _assert_decimal(row.weighted_sum, expected_weighted_sum)
        assert row.question_count == expected_question_count

    assert (
        await db_session.scalar(select(EvaluationAnalysisQualitativeResponse.id).limit(1))
    ) is None
