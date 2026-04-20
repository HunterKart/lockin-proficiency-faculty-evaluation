from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
import app.services.evaluations.analysis_sentiment as analysis_sentiment_service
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
    AnalysisSentimentLabel,
    AnalysisSkipReason,
    AnalysisSource,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisQuantitativeAccumulator,
    EvaluationAnalysisQuantitativeCriterionAccumulator,
    EvaluationAnalysisRun,
    EvaluationAnalysisSubjectQuantitativeAccumulator,
)
from app.models.university import University
from app.services.evaluations.analysis_sentiment import (
    AuthoritativeSentimentResult,
    PreparedPrimarySentimentText,
    PrimarySentimentInferenceResult,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from tests.integration.analysis_keyphrase_fakes import patch_noop_keyphrase_service

pytestmark = pytest.mark.asyncio

DEFAULT_TERM_ID = 1
DEFAULT_MODALITY_ID = 2


@dataclass(frozen=True, slots=True)
class _SeededTemplate:
    template: EvaluationTemplate
    template_version: EvaluationTemplateVersion
    criterion_ids: tuple[int, ...]
    question_ids: tuple[int, ...]
    open_ended_question_ids: tuple[int, ...]


@dataclass(frozen=True, slots=True)
class _SeededPeriod:
    period: EvaluationPeriod
    faculty_id: int
    shared_template: _SeededTemplate | None
    student_template: _SeededTemplate | None
    department_template: _SeededTemplate | None


@dataclass(frozen=True, slots=True)
class _PreparedPrimaryCase:
    prepared_text: str
    inference: PrimarySentimentInferenceResult
    truncated: bool = False


class _FakePrimarySentimentService:
    def __init__(
        self,
        prepared_cases: dict[str, _PreparedPrimaryCase],
        *,
        threshold: float,
    ) -> None:
        self._prepared_cases = prepared_cases
        self._threshold = threshold

    def prepare_text(self, text: str) -> PreparedPrimarySentimentText:
        case = self._prepared_cases[text]
        return PreparedPrimarySentimentText(
            text=case.prepared_text,
            truncated=case.truncated,
        )

    def infer(self, text: str) -> PrimarySentimentInferenceResult:
        for case in self._prepared_cases.values():
            if case.prepared_text == text:
                return case.inference
        raise AssertionError(f'Unexpected inference text: {text!r}')

    def analyze(
        self,
        text: str,
        *,
        metadata: dict[str, object] | None = None,
    ) -> AuthoritativeSentimentResult:
        _ = metadata
        inference = self.infer(text)
        return AuthoritativeSentimentResult(
            primary_sentiment_label=inference.primary_sentiment_label,
            primary_confidence_score=inference.primary_confidence_score,
            primary_sentiment_distribution=inference.primary_sentiment_distribution,
            sentiment_label=inference.primary_sentiment_label,
            confidence_score=inference.primary_confidence_score,
            sentiment_distribution=inference.primary_sentiment_distribution,
            analysis_source='primary',
            low_confidence=inference.primary_confidence_score < self._threshold,
        )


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


def _patch_primary_sentiment_service(
    monkeypatch,
    prepared_cases: dict[str, _PreparedPrimaryCase],
    *,
    threshold: float,
) -> None:
    fake_service = _FakePrimarySentimentService(prepared_cases, threshold=threshold)
    monkeypatch.setattr(
        analysis_sentiment_service.AuthoritativeSentimentService,
        'from_settings',
        classmethod(lambda cls, *, settings: fake_service),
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
    open_ended_prompts: tuple[str, ...] | None = None,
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

    prompts = open_ended_prompts or (f'{name} Feedback',)
    for index, prompt in enumerate(prompts, start=1):
        db_session.add(
            TemplateQuestion(
                template_id=template.id,
                criterion_id=None,
                type=QuestionType.OPEN_ENDED,
                prompt=prompt,
                is_required=False,
                order_index=99 + index,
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
        open_ended_question_ids=tuple(
            question.id
            for question in ordered_questions
            if question.type is QuestionType.OPEN_ENDED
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
    open_ended_prompts: tuple[str, ...] | None = None,
    student_open_ended_texts: tuple[str, ...] | None = None,
    department_open_ended_texts: tuple[str, ...] | None = None,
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
        open_ended_prompts=open_ended_prompts,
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

    resolved_student_texts = student_open_ended_texts or (
        'Shared student qualitative fixture for coexistence coverage.',
    )
    resolved_department_texts = department_open_ended_texts or (
        'Shared department-head qualitative fixture for coexistence coverage.',
    )
    assert len(shared_template.open_ended_question_ids) == len(resolved_student_texts)
    assert len(shared_template.open_ended_question_ids) == len(resolved_department_texts)

    for question_id, prompt_index, text_value in zip(
        shared_template.open_ended_question_ids,
        range(len(shared_template.open_ended_question_ids)),
        resolved_student_texts,
        strict=True,
    ):
        db_session.add(
            EvaluationSubmissionItem(
                submission_id=student_submission.id,
                template_question_id=question_id,
                question_prompt=f'Shared Feedback {prompt_index + 1}',
                criterion_title=None,
                response_type=QuestionType.OPEN_ENDED,
                text_value=text_value,
            )
        )

    for question_id, prompt_index, text_value in zip(
        shared_template.open_ended_question_ids,
        range(len(shared_template.open_ended_question_ids)),
        resolved_department_texts,
        strict=True,
    ):
        db_session.add(
            EvaluationSubmissionItem(
                submission_id=department_submission.id,
                template_question_id=question_id,
                question_prompt=f'Shared Feedback {prompt_index + 1}',
                criterion_title=None,
                response_type=QuestionType.OPEN_ENDED,
                text_value=text_value,
            )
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
                text_value='Student qualitative fixture for coexistence coverage.',
            ),
            EvaluationSubmissionItem(
                submission_id=department_submission.id,
                template_question_id=None,
                question_prompt='Department Feedback',
                criterion_title=None,
                response_type=QuestionType.OPEN_ENDED,
                text_value='Department qualitative fixture for coexistence coverage.',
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
    patch_noop_keyphrase_service(monkeypatch)
    _patch_primary_sentiment_service(
        monkeypatch,
        {
            'Shared student qualitative fixture for coexistence coverage.': (
                _PreparedPrimaryCase(
                    prepared_text=('Shared student qualitative fixture for coexistence coverage.'),
                    inference=PrimarySentimentInferenceResult(
                        primary_sentiment_label='positive',
                        primary_confidence_score=0.7,
                        primary_sentiment_distribution={
                            'positive': 0.7,
                            'neutral': 0.2,
                            'negative': 0.1,
                        },
                    ),
                )
            ),
            'Shared department-head qualitative fixture for coexistence coverage.': (
                _PreparedPrimaryCase(
                    prepared_text=(
                        'Shared department-head qualitative fixture for coexistence coverage.'
                    ),
                    inference=PrimarySentimentInferenceResult(
                        primary_sentiment_label='neutral',
                        primary_confidence_score=0.6,
                        primary_sentiment_distribution={
                            'positive': 0.2,
                            'neutral': 0.6,
                            'negative': 0.2,
                        },
                    ),
                )
            ),
        },
        threshold=patched_settings.analysis_pipeline_primary_confidence_threshold,
    )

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
        (
            AnalysisEvaluatorRole.DEPARTMENT_HEAD,
            seeded.shared_template.question_ids[0],
        ): (
            '3.0000',
            1,
            '3.0000',
        ),
        (
            AnalysisEvaluatorRole.DEPARTMENT_HEAD,
            seeded.shared_template.question_ids[1],
        ): (
            '1.0000',
            1,
            '1.0000',
        ),
        (
            AnalysisEvaluatorRole.DEPARTMENT_HEAD,
            seeded.shared_template.question_ids[2],
        ): (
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
        (
            AnalysisEvaluatorRole.DEPARTMENT_HEAD,
            seeded.shared_template.criterion_ids[0],
        ): (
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
        (
            AnalysisEvaluatorRole.DEPARTMENT_HEAD,
            seeded.shared_template.criterion_ids[1],
        ): (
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

    qualitative_count = await db_session.scalar(
        select(EvaluationAnalysisQualitativeResponse.id)
        .where(EvaluationAnalysisQualitativeResponse.run_id == run.id)
        .limit(1)
    )
    assert qualitative_count is not None

    subject_question_rows = (
        (
            await db_session.execute(
                select(EvaluationAnalysisSubjectQuantitativeAccumulator)
                .where(EvaluationAnalysisSubjectQuantitativeAccumulator.run_id == run.id)
                .order_by(
                    EvaluationAnalysisSubjectQuantitativeAccumulator.subject_id,
                    EvaluationAnalysisSubjectQuantitativeAccumulator.template_question_id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(subject_question_rows) == 3
    for row, expected_sum in zip(
        subject_question_rows,
        ('5.0000', '3.0000', '4.0000'),
        strict=True,
    ):
        assert row.evaluator_role is AnalysisEvaluatorRole.STUDENT
        _assert_decimal(row.quantitative_sum, expected_sum)
        assert row.response_count == 1
        _assert_decimal(row.question_average, expected_sum)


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
    patch_noop_keyphrase_service(monkeypatch)
    _patch_primary_sentiment_service(
        monkeypatch,
        {
            'Student qualitative fixture for coexistence coverage.': (
                _PreparedPrimaryCase(
                    prepared_text=('Student qualitative fixture for coexistence coverage.'),
                    inference=PrimarySentimentInferenceResult(
                        primary_sentiment_label='positive',
                        primary_confidence_score=0.7,
                        primary_sentiment_distribution={
                            'positive': 0.7,
                            'neutral': 0.2,
                            'negative': 0.1,
                        },
                    ),
                )
            ),
            'Department qualitative fixture for coexistence coverage.': (
                _PreparedPrimaryCase(
                    prepared_text=('Department qualitative fixture for coexistence coverage.'),
                    inference=PrimarySentimentInferenceResult(
                        primary_sentiment_label='neutral',
                        primary_confidence_score=0.6,
                        primary_sentiment_distribution={
                            'positive': 0.2,
                            'neutral': 0.6,
                            'negative': 0.2,
                        },
                    ),
                )
            ),
        },
        threshold=patched_settings.analysis_pipeline_primary_confidence_threshold,
    )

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
        (
            AnalysisEvaluatorRole.DEPARTMENT_HEAD,
            seeded.department_template.question_ids[0],
        ): (
            '7.0000',
            1,
            '7.0000',
        ),
        (
            AnalysisEvaluatorRole.DEPARTMENT_HEAD,
            seeded.department_template.question_ids[1],
        ): (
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
        (
            AnalysisEvaluatorRole.DEPARTMENT_HEAD,
            seeded.department_template.criterion_ids[0],
        ): (
            {str(seeded.department_template.question_ids[0]): 7.0},
            '7.0000',
            '20.0000',
            '50.0000',
            '3.5000',
            1,
        ),
        (
            AnalysisEvaluatorRole.DEPARTMENT_HEAD,
            seeded.department_template.criterion_ids[1],
        ): (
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

    qualitative_count = await db_session.scalar(
        select(EvaluationAnalysisQualitativeResponse.id)
        .where(EvaluationAnalysisQualitativeResponse.run_id == run.id)
        .limit(1)
    )
    assert qualitative_count is not None

    subject_question_rows = (
        (
            await db_session.execute(
                select(EvaluationAnalysisSubjectQuantitativeAccumulator)
                .where(EvaluationAnalysisSubjectQuantitativeAccumulator.run_id == run.id)
                .order_by(
                    EvaluationAnalysisSubjectQuantitativeAccumulator.subject_id,
                    EvaluationAnalysisSubjectQuantitativeAccumulator.template_question_id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(subject_question_rows) == 3
    for row, expected_sum in zip(
        subject_question_rows,
        ('4.0000', '2.0000', '3.0000'),
        strict=True,
    ):
        assert row.evaluator_role is AnalysisEvaluatorRole.STUDENT
        _assert_decimal(row.quantitative_sum, expected_sum)
        assert row.response_count == 1
        _assert_decimal(row.question_average, expected_sum)


@pytest.mark.asyncio
async def test_primary_only_qualitative_ingestion_persists_processed_and_skipped_rows(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings(
        analysis_pipeline_primary_confidence_threshold=0.55,
        evaluation_low_confidence_threshold=0.99,
    )
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)
    patch_noop_keyphrase_service(monkeypatch)

    high_confidence_text = 'Student answer with clear praise for teaching clarity and support.'
    below_threshold_text = (
        'Student answer that stays mixed and uncertain despite being long enough.'
    )
    sanitized_text = 'Great & steady guidance\nSecond line'
    long_feedback = ' '.join(f'token{index}' for index in range(300))
    truncated_text = ' '.join(f'token{index}' for index in range(256))

    _patch_primary_sentiment_service(
        monkeypatch,
        {
            high_confidence_text: _PreparedPrimaryCase(
                prepared_text=high_confidence_text,
                inference=PrimarySentimentInferenceResult(
                    primary_sentiment_label='positive',
                    primary_confidence_score=0.8,
                    primary_sentiment_distribution={
                        'positive': 0.8,
                        'neutral': 0.15,
                        'negative': 0.05,
                    },
                ),
            ),
            below_threshold_text: _PreparedPrimaryCase(
                prepared_text=below_threshold_text,
                inference=PrimarySentimentInferenceResult(
                    primary_sentiment_label='positive',
                    primary_confidence_score=0.4,
                    primary_sentiment_distribution={
                        'positive': 0.4,
                        'neutral': 0.35,
                        'negative': 0.25,
                    },
                ),
            ),
            sanitized_text: _PreparedPrimaryCase(
                prepared_text=sanitized_text,
                inference=PrimarySentimentInferenceResult(
                    primary_sentiment_label='neutral',
                    primary_confidence_score=0.7,
                    primary_sentiment_distribution={
                        'positive': 0.2,
                        'neutral': 0.7,
                        'negative': 0.1,
                    },
                ),
            ),
            long_feedback: _PreparedPrimaryCase(
                prepared_text=truncated_text,
                truncated=True,
                inference=PrimarySentimentInferenceResult(
                    primary_sentiment_label='negative',
                    primary_confidence_score=0.9,
                    primary_sentiment_distribution={
                        'positive': 0.05,
                        'neutral': 0.1,
                        'negative': 0.85,
                    },
                ),
            ),
        },
        threshold=patched_settings.analysis_pipeline_primary_confidence_threshold,
    )

    seeded = await _seed_shared_period(
        db_session,
        university_factory=university_factory,
        user_factory=user_factory,
        open_ended_prompts=(
            'High confidence feedback',
            'Below threshold feedback',
            'Whitespace or skipped feedback',
        ),
        student_open_ended_texts=(
            high_confidence_text,
            below_threshold_text,
            '   \n\t  ',
        ),
        department_open_ended_texts=(
            'Needs more examples soon.',
            '  <p>Great&nbsp;&amp;&nbsp;steady\x00\tguidance</p>\nSecond\tline  ',
            long_feedback,
        ),
    )
    run = await _run_period_analysis(db_session, period=seeded.period)

    question_count = await db_session.scalar(
        select(EvaluationAnalysisQuantitativeAccumulator.id)
        .where(EvaluationAnalysisQuantitativeAccumulator.run_id == run.id)
        .limit(1)
    )
    assert question_count is not None

    qualitative_rows = (
        (
            await db_session.execute(
                select(EvaluationAnalysisQualitativeResponse)
                .where(EvaluationAnalysisQualitativeResponse.run_id == run.id)
                .order_by(EvaluationAnalysisQualitativeResponse.submission_item_id)
            )
        )
        .scalars()
        .all()
    )
    assert len(qualitative_rows) == 6

    row_by_raw_text = {row.raw_text: row for row in qualitative_rows}
    high_row = row_by_raw_text[high_confidence_text]
    assert high_row.evaluator_role is AnalysisEvaluatorRole.STUDENT
    assert high_row.subject_id is not None
    assert high_row.subject_offering_id is not None
    assert high_row.skipped is False
    assert high_row.skip_reason is None
    assert high_row.truncated is False
    assert high_row.analysis_source is AnalysisSource.PRIMARY
    assert high_row.low_confidence is False
    assert high_row.primary_sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert high_row.sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert high_row.primary_sentiment_distribution == {
        'positive': 0.8,
        'neutral': 0.15,
        'negative': 0.05,
    }
    assert high_row.sentiment_distribution == high_row.primary_sentiment_distribution
    _assert_decimal(high_row.primary_confidence_score, '0.8000')
    _assert_decimal(high_row.confidence_score, '0.8000')
    _assert_decimal(high_row.qualitative_score, '0.8750')

    below_threshold_row = row_by_raw_text[below_threshold_text]
    assert below_threshold_row.evaluator_role is AnalysisEvaluatorRole.STUDENT
    assert below_threshold_row.skipped is False
    assert below_threshold_row.skip_reason is None
    assert below_threshold_row.truncated is False
    assert below_threshold_row.analysis_source is AnalysisSource.PRIMARY
    assert below_threshold_row.low_confidence is True
    assert below_threshold_row.primary_sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert below_threshold_row.sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert below_threshold_row.primary_sentiment_distribution == {
        'positive': 0.4,
        'neutral': 0.35,
        'negative': 0.25,
    }
    assert (
        below_threshold_row.sentiment_distribution
        == below_threshold_row.primary_sentiment_distribution
    )
    _assert_decimal(below_threshold_row.primary_confidence_score, '0.4000')
    _assert_decimal(below_threshold_row.confidence_score, '0.4000')
    _assert_decimal(below_threshold_row.qualitative_score, '0.5750')
    assert Decimal(str(below_threshold_row.primary_confidence_score)) < Decimal(
        str(patched_settings.analysis_pipeline_primary_confidence_threshold)
    )
    assert Decimal(str(below_threshold_row.primary_confidence_score)) < Decimal(
        str(patched_settings.evaluation_low_confidence_threshold)
    )

    whitespace_row = next(
        row for row in qualitative_rows if row.skip_reason is AnalysisSkipReason.EMPTY_RESPONSE
    )
    assert whitespace_row.skipped is True
    assert whitespace_row.skip_reason is AnalysisSkipReason.EMPTY_RESPONSE
    assert whitespace_row.truncated is False
    assert whitespace_row.analysis_source is AnalysisSource.PRIMARY
    assert whitespace_row.low_confidence is False
    assert whitespace_row.primary_sentiment_label is None
    assert whitespace_row.primary_sentiment_distribution is None
    assert whitespace_row.primary_confidence_score is None
    assert whitespace_row.sentiment_label is None
    assert whitespace_row.sentiment_distribution is None
    assert whitespace_row.confidence_score is None
    assert whitespace_row.qualitative_score is None

    below_minimum_row = next(
        row
        for row in qualitative_rows
        if row.skip_reason is AnalysisSkipReason.BELOW_MINIMUM_LENGTH
    )
    assert below_minimum_row.skipped is True
    assert below_minimum_row.skip_reason is AnalysisSkipReason.BELOW_MINIMUM_LENGTH
    assert below_minimum_row.truncated is False
    assert below_minimum_row.analysis_source is AnalysisSource.PRIMARY
    assert below_minimum_row.low_confidence is False
    assert below_minimum_row.primary_sentiment_label is None
    assert below_minimum_row.sentiment_label is None
    assert below_minimum_row.qualitative_score is None

    sanitized_row = row_by_raw_text[sanitized_text]
    assert sanitized_row.evaluator_role is AnalysisEvaluatorRole.DEPARTMENT_HEAD
    assert sanitized_row.subject_id is None
    assert sanitized_row.subject_offering_id is None
    assert sanitized_row.skipped is False
    assert sanitized_row.skip_reason is None
    assert sanitized_row.truncated is False
    assert sanitized_row.analysis_source is AnalysisSource.PRIMARY
    assert sanitized_row.low_confidence is False
    assert sanitized_row.primary_sentiment_label is AnalysisSentimentLabel.NEUTRAL
    assert sanitized_row.sentiment_label is AnalysisSentimentLabel.NEUTRAL
    assert sanitized_row.primary_sentiment_distribution == {
        'positive': 0.2,
        'neutral': 0.7,
        'negative': 0.1,
    }
    assert sanitized_row.sentiment_distribution == sanitized_row.primary_sentiment_distribution
    _assert_decimal(sanitized_row.primary_confidence_score, '0.7000')
    _assert_decimal(sanitized_row.confidence_score, '0.7000')
    _assert_decimal(sanitized_row.qualitative_score, '0.5500')

    truncated_row = row_by_raw_text[truncated_text]
    assert truncated_row.evaluator_role is AnalysisEvaluatorRole.DEPARTMENT_HEAD
    assert truncated_row.skipped is False
    assert truncated_row.skip_reason is None
    assert truncated_row.truncated is True
    assert truncated_row.analysis_source is AnalysisSource.PRIMARY
    assert truncated_row.low_confidence is False
    assert truncated_row.primary_sentiment_label is AnalysisSentimentLabel.NEGATIVE
    assert truncated_row.sentiment_label is AnalysisSentimentLabel.NEGATIVE
    assert truncated_row.primary_sentiment_distribution == {
        'positive': 0.05,
        'neutral': 0.1,
        'negative': 0.85,
    }
    assert truncated_row.sentiment_distribution == truncated_row.primary_sentiment_distribution
    _assert_decimal(truncated_row.primary_confidence_score, '0.9000')
    _assert_decimal(truncated_row.confidence_score, '0.9000')
    _assert_decimal(truncated_row.qualitative_score, '0.1000')
