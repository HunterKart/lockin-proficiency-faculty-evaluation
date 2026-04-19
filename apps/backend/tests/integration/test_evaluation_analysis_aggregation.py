from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
import app.services.evaluations.analysis_ingestion as analysis_ingestion_service
import app.services.evaluations.analysis_sentiment as analysis_sentiment_service
import pytest
from app.core.config import settings
from app.models.academic import (
    SchoolTerm,
    SchoolYear,
    Subject,
    SubjectOffering,
    SubjectType,
)
from app.models.department import Department
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationSubmission,
    EvaluationSubmissionItem,
    EvaluationTask,
    IntendedEvaluator,
    LikertScale,
    QuestionType,
    TaskStatus,
    TemplateMode,
)
from app.models.evaluations_analysis import (
    AnalysisBatchStatus,
    AnalysisEvaluatorRole,
    AnalysisRunStatus,
    AnalysisScoreComposition,
    AnalysisSentimentLabel,
    AnalysisSource,
    AnalysisTimeframeSourceKind,
    EvaluationAnalysisBatch,
    EvaluationAnalysisKeyphrase,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisQuantitativeAccumulator,
    EvaluationAnalysisQuantitativeCriterionAccumulator,
    EvaluationAnalysisRun,
    EvaluationAnalysisSubjectQuantitativeAccumulator,
    EvaluationAnalysisTimeframe,
    EvaluationDepartmentResult,
    EvaluationFacultyQualitativeResult,
    EvaluationFacultyQuantitativeResult,
    EvaluationFacultyResult,
    EvaluationSubjectResult,
    EvaluationUniversityResult,
)
from app.models.major_department import MajorDepartment
from app.services.evaluations.analysis_aggregation import (
    EvaluationAnalysisAggregationService,
)
from app.services.evaluations.analysis_results import (
    EvaluationAnalysisResultMaterializationService,
)
from app.services.evaluations.analysis_sentiment import AuthoritativeSentimentResult
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from tests.integration.analysis_keyphrase_fakes import (
    patch_generic_keyphrase_service,
    patch_noop_keyphrase_service,
)
from tests.integration.test_evaluation_analysis_ingestion import (
    DEFAULT_MODALITY_ID,
    DEFAULT_TERM_ID,
    _analysis_test_settings,
    _assert_decimal,
    _create_period,
    _create_template,
    _patch_task_materialization,
)

pytestmark = pytest.mark.asyncio


class _FakeAuthoritativeSentimentService:
    def __init__(
        self,
        *,
        prepared_text: dict[str, tuple[str, bool]],
        results: dict[str, AuthoritativeSentimentResult],
    ) -> None:
        self._prepared_text = prepared_text
        self._results = results

    def prepare_text(self, text: str):
        prepared_text, truncated = self._prepared_text[text]
        return type('PreparedText', (), {'text': prepared_text, 'truncated': truncated})()

    def analyze(
        self,
        text: str,
        *,
        metadata: dict[str, object] | None = None,
    ) -> AuthoritativeSentimentResult:
        _ = metadata
        return self._results[text]


def _patch_authoritative_sentiment_service(
    monkeypatch,
    *,
    prepared_text: dict[str, tuple[str, bool]],
    results: dict[str, AuthoritativeSentimentResult],
) -> None:
    fake_service = _FakeAuthoritativeSentimentService(
        prepared_text=prepared_text,
        results=results,
    )
    monkeypatch.setattr(
        analysis_sentiment_service.AuthoritativeSentimentService,
        'from_settings',
        classmethod(lambda cls, *, settings: fake_service),
    )


async def _create_department(
    db_session: AsyncSession,
    *,
    university_id: int,
    name: str,
    short_name: str,
) -> Department:
    major_department = await db_session.scalar(
        select(MajorDepartment).where(
            MajorDepartment.university_id == university_id,
            MajorDepartment.code == 'COL',
        )
    )
    if major_department is None:
        major_department = MajorDepartment(
            university_id=university_id,
            name='College',
            code='COL',
        )
        db_session.add(major_department)
        await db_session.flush()

    department = Department(
        university_id=university_id,
        major_department_id=major_department.id,
        name=name,
        short_name=short_name,
    )
    db_session.add(department)
    await db_session.flush()
    return department


async def _bind_period(
    db_session: AsyncSession,
    *,
    period: EvaluationPeriod,
    student_template,
    department_template,
    assigned_by: int,
) -> None:
    db_session.add_all(
        [
            EvaluationPeriodTemplate(
                period_id=period.id,
                template_id=student_template.template.id,
                template_version_id=student_template.template_version.id,
                evaluator_role=IntendedEvaluator.STUDENT,
                assigned_by=assigned_by,
            ),
            EvaluationPeriodTemplate(
                period_id=period.id,
                template_id=department_template.template.id,
                template_version_id=department_template.template_version.id,
                evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
                assigned_by=assigned_by,
            ),
        ]
    )
    await db_session.flush()


async def _create_student_subject(
    db_session: AsyncSession,
    *,
    university_id: int,
    faculty_id: int,
    abbreviation: str,
    full_name: str,
    edp_code: str,
) -> tuple[Subject, SubjectOffering]:
    subject = Subject(
        university_id=university_id,
        subject_name_abbreviated=abbreviation,
        subject_full_name=full_name,
    )
    db_session.add(subject)
    await db_session.flush()

    offering = SubjectOffering(
        university_id=university_id,
        subject_id=subject.id,
        faculty_id=faculty_id,
        school_term_id=DEFAULT_TERM_ID,
        modality_id=DEFAULT_MODALITY_ID,
        edp_code=edp_code,
        subject_type=SubjectType.STANDARD,
    )
    db_session.add(offering)
    await db_session.flush()
    return subject, offering


async def _create_submission_pair(
    db_session: AsyncSession,
    *,
    period: EvaluationPeriod,
    faculty_id: int,
    student_id: int,
    department_head_id: int | None,
    student_template,
    department_template,
    subject_id: int,
    subject_offering_id: int,
    student_likert_values: tuple[int, ...],
    department_likert_values: tuple[int, ...] | None,
    student_open_ended_text: str | None,
    department_open_ended_text: str | None,
) -> tuple[EvaluationSubmission, EvaluationSubmission | None]:
    student_task = EvaluationTask(
        period_id=period.id,
        template_id=student_template.template.id,
        template_version_id=student_template.template_version.id,
        evaluator_id=student_id,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=faculty_id,
        identity_key=f'subject_offering:{subject_offering_id}:{student_id}',
        subject_id=subject_id,
        subject_offering_id=subject_offering_id,
        status=TaskStatus.SUBMITTED,
        due_at=period.end_at,
        submitted_at=period.end_at,
    )
    db_session.add(student_task)
    await db_session.flush()

    student_submission = EvaluationSubmission(
        task_id=student_task.id,
        template_version_id=student_template.template_version.id,
        period_id=period.id,
        evaluator_id=student_id,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=faculty_id,
        subject_id=subject_id,
        subject_offering_id=subject_offering_id,
        submitted_at=period.end_at,
    )
    db_session.add(student_submission)
    await db_session.flush()

    for question_id, value in zip(
        student_template.question_ids,
        student_likert_values,
        strict=True,
    ):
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

    if student_open_ended_text is not None and student_template.open_ended_question_ids:
        db_session.add(
            EvaluationSubmissionItem(
                submission_id=student_submission.id,
                template_question_id=student_template.open_ended_question_ids[0],
                question_prompt='Student Feedback',
                criterion_title=None,
                response_type=QuestionType.OPEN_ENDED,
                text_value=student_open_ended_text,
            )
        )

    department_submission: EvaluationSubmission | None = None
    if department_head_id is not None:
        department_task = EvaluationTask(
            period_id=period.id,
            template_id=department_template.template.id,
            template_version_id=department_template.template_version.id,
            evaluator_id=department_head_id,
            evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
            faculty_id=faculty_id,
            identity_key=f'faculty:{faculty_id}:{department_head_id}',
            subject_id=None,
            subject_offering_id=None,
            status=TaskStatus.SUBMITTED,
            due_at=period.end_at,
            submitted_at=period.end_at,
        )
        db_session.add(department_task)
        await db_session.flush()

        department_submission = EvaluationSubmission(
            task_id=department_task.id,
            template_version_id=department_template.template_version.id,
            period_id=period.id,
            evaluator_id=department_head_id,
            evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
            faculty_id=faculty_id,
            subject_id=None,
            subject_offering_id=None,
            submitted_at=period.end_at,
        )
        db_session.add(department_submission)
        await db_session.flush()

        if department_likert_values is not None:
            for question_id, value in zip(
                department_template.question_ids,
                department_likert_values,
                strict=True,
            ):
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

        if department_open_ended_text is not None and department_template.open_ended_question_ids:
            db_session.add(
                EvaluationSubmissionItem(
                    submission_id=department_submission.id,
                    template_question_id=department_template.open_ended_question_ids[0],
                    question_prompt='Department Feedback',
                    criterion_title=None,
                    response_type=QuestionType.OPEN_ENDED,
                    text_value=department_open_ended_text,
                )
            )

    await db_session.flush()
    return student_submission, department_submission


async def _create_live_timeframe(
    db_session: AsyncSession,
    *,
    period_id: int,
) -> EvaluationAnalysisTimeframe:
    period = await db_session.scalar(
        select(EvaluationPeriod).where(EvaluationPeriod.id == period_id)
    )
    assert period is not None
    school_year_result = await db_session.execute(
        select(SchoolYear.year_start, SchoolYear.year_end, SchoolTerm.semester)
        .join(SchoolTerm, SchoolTerm.school_year_id == SchoolYear.id)
        .where(SchoolTerm.id == period.term_id)
    )
    school_year_start, school_year_end, semester = school_year_result.one()
    timeframe = EvaluationAnalysisTimeframe(
        university_id=period.university_id,
        source_kind=AnalysisTimeframeSourceKind.LIVE_PERIOD,
        source_period_id=period.id,
        source_archive_id=None,
        academic_year_label=f'{school_year_start}-{school_year_end}',
        term_label=semester.value,
        assessment_period=period.assessment_period,
    )
    db_session.add(timeframe)
    await db_session.flush()
    return timeframe


async def _make_run(
    db_session: AsyncSession,
    *,
    period_id: int,
    score_composition: AnalysisScoreComposition,
    normalized_weights: dict[str, dict[str, float]],
) -> EvaluationAnalysisRun:
    timeframe = await _create_live_timeframe(db_session, period_id=period_id)
    return EvaluationAnalysisRun(
        period_id=period_id,
        timeframe_id=timeframe.id,
        timeframe=timeframe,
        status=AnalysisRunStatus.IN_PROGRESS,
        form_config_type=TemplateMode.SEPARATE,
        score_composition=score_composition,
        batch_size=100,
        batch_count=1,
        batches_completed=1,
        batches_skipped=0,
        no_responses=False,
        weight_normalization_applied=True,
        original_weights=normalized_weights,
        normalized_weights=normalized_weights,
        faculty_with_no_results=[],
    )


@pytest.mark.asyncio
async def test_aggregation_materializes_exact_composite_results_and_subject_exclusions(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)
    patch_generic_keyphrase_service(monkeypatch)

    university = await university_factory(name='Aggregation Shared University')
    department = await _create_department(
        db_session,
        university_id=university.id,
        name='Analytics',
        short_name='AN',
    )
    admin = await user_factory(university=university, username='aggregation.shared.admin')
    faculty = await user_factory(university=university, username='aggregation.shared.faculty')
    faculty.department_id = department.id
    student = await user_factory(university=university, username='aggregation.shared.student')
    department_head = await user_factory(university=university, username='aggregation.shared.head')

    shared_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='AGG-SHARED-001',
        name='Aggregation Shared Template',
        intended=IntendedEvaluator.SHARED,
        likert_scale=LikertScale.FIVE_POINT,
        criterion_weights=(Decimal('30.00'), Decimal('60.00')),
        question_criterion_indexes=(0, 0, 1),
        open_ended_prompts=('Shared Feedback',),
    )
    period = await _create_period(
        db_session,
        university=university,
        created_by=admin.id,
        template_mode=TemplateMode.SHARED,
    )
    await _bind_period(
        db_session,
        period=period,
        student_template=shared_template,
        department_template=shared_template,
        assigned_by=admin.id,
    )
    subject, offering = await _create_student_subject(
        db_session,
        university_id=university.id,
        faculty_id=faculty.id,
        abbreviation='AGG101',
        full_name='Aggregation Shared Subject',
        edp_code='AGG-SHARED-001',
    )
    await _create_submission_pair(
        db_session,
        period=period,
        faculty_id=faculty.id,
        student_id=student.id,
        department_head_id=department_head.id,
        student_template=shared_template,
        department_template=shared_template,
        subject_id=subject.id,
        subject_offering_id=offering.id,
        student_likert_values=(5, 3, 4),
        department_likert_values=(3, 1, 2),
        student_open_ended_text='Student answer with strong praise for teaching clarity.',
        department_open_ended_text='Department answer stayed ambiguous and triggered fallback.',
    )
    await db_session.commit()

    _patch_authoritative_sentiment_service(
        monkeypatch,
        prepared_text={
            'Student answer with strong praise for teaching clarity.': (
                'Student answer with strong praise for teaching clarity.',
                False,
            ),
            'Department answer stayed ambiguous and triggered fallback.': (
                'Department answer stayed ambiguous and triggered fallback.',
                False,
            ),
        },
        results={
            'Student answer with strong praise for teaching clarity.': AuthoritativeSentimentResult(
                primary_sentiment_label='positive',
                primary_confidence_score=0.9,
                primary_sentiment_distribution={
                    'positive': 0.8,
                    'neutral': 0.2,
                    'negative': 0.0,
                },
                sentiment_label='positive',
                confidence_score=0.9,
                sentiment_distribution={
                    'positive': 0.8,
                    'neutral': 0.2,
                    'negative': 0.0,
                },
                analysis_source='primary',
                low_confidence=False,
            ),
            'Department answer stayed ambiguous and triggered fallback.': (
                AuthoritativeSentimentResult(
                    primary_sentiment_label='positive',
                    primary_confidence_score=0.4,
                    primary_sentiment_distribution={
                        'positive': 0.5,
                        'neutral': 0.4,
                        'negative': 0.1,
                    },
                    sentiment_label='positive',
                    confidence_score=0.4,
                    sentiment_distribution={
                        'positive': 0.5,
                        'neutral': 0.4,
                        'negative': 0.1,
                    },
                    analysis_source='primary',
                    low_confidence=True,
                )
            ),
        },
    )

    lifecycle_result = await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )
    assert lifecycle_result.action == 'ended'

    analysis_result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )
    assert analysis_result.action == 'completed'
    assert analysis_result.status_after == AnalysisRunStatus.COMPLETED.value

    run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == period.id)
    )
    assert run is not None
    assert run.faculty_with_no_results == []

    faculty_quantitative = await db_session.scalar(
        select(EvaluationFacultyQuantitativeResult).where(
            EvaluationFacultyQuantitativeResult.run_id == run.id
        )
    )
    faculty_qualitative = await db_session.scalar(
        select(EvaluationFacultyQualitativeResult).where(
            EvaluationFacultyQualitativeResult.run_id == run.id
        )
    )
    faculty_composite = await db_session.scalar(
        select(EvaluationFacultyResult).where(EvaluationFacultyResult.run_id == run.id)
    )
    subject_result = await db_session.scalar(
        select(EvaluationSubjectResult).where(EvaluationSubjectResult.run_id == run.id)
    )
    department_result = await db_session.scalar(
        select(EvaluationDepartmentResult).where(EvaluationDepartmentResult.run_id == run.id)
    )
    university_result = await db_session.scalar(
        select(EvaluationUniversityResult).where(EvaluationUniversityResult.run_id == run.id)
    )

    assert faculty_quantitative is not None
    assert faculty_qualitative is not None
    assert faculty_composite is not None
    assert subject_result is not None
    assert department_result is not None
    assert university_result is not None

    _assert_decimal(faculty_quantitative.quantitative_score, '3.0000')
    _assert_decimal(faculty_quantitative.quantitative_score_normalized, '0.5000')
    assert faculty_quantitative.score_composition is AnalysisScoreComposition.COMPOSITE
    assert faculty_quantitative.partial_fallback is False

    _assert_decimal(faculty_qualitative.qualitative_score, '0.8000')
    assert faculty_qualitative.dominant_sentiment is AnalysisSentimentLabel.POSITIVE
    assert faculty_qualitative.low_confidence_response_count == 1
    assert faculty_qualitative.top_keywords == [
        {
            'normalized_keyphrase': 'clarity',
            'frequency': 2,
            'sentiment_label': 'positive',
        },
        {
            'normalized_keyphrase': 'steady guidance',
            'frequency': 2,
            'sentiment_label': 'positive',
        },
    ]

    _assert_decimal(faculty_composite.overall_score, '0.6200')
    assert faculty_composite.score_composition is AnalysisScoreComposition.COMPOSITE
    assert faculty_composite.partial_fallback is False

    _assert_decimal(subject_result.quantitative_score_normalized, '0.7500')
    _assert_decimal(subject_result.overall_score, '0.7500')
    assert subject_result.score_composition is AnalysisScoreComposition.QUANTITATIVE_ONLY

    subject_columns = set(EvaluationSubjectResult.__table__.columns.keys())
    assert 'partial_fallback' not in subject_columns
    assert 'qualitative_score' not in subject_columns
    assert 'dominant_sentiment' not in subject_columns
    assert 'low_confidence_response_count' not in subject_columns

    _assert_decimal(department_result.dept_overall_score, '0.6200')
    assert department_result.criterion_averages == {'1': 3.0, '2': 3.0}
    assert department_result.faculty_evaluated_count == 1
    assert department_result.faculty_total_count == 1
    assert department_result.score_composition is AnalysisScoreComposition.COMPOSITE

    _assert_decimal(university_result.university_overall_score, '0.6200')
    assert university_result.department_score_breakdown == {str(department.id): 0.62}
    assert university_result.criterion_averages == {'1': 3.0, '2': 3.0}
    assert university_result.departments_evaluated_count == 1
    assert university_result.departments_total_count == 1
    assert university_result.total_faculty_evaluated == 1
    assert university_result.score_composition is AnalysisScoreComposition.COMPOSITE


@pytest.mark.asyncio
async def test_aggregation_excludes_faculty_with_no_intermediates_and_keeps_single_source_student(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    monkeypatch,
) -> None:
    patch_noop_keyphrase_service(monkeypatch)

    university = await university_factory(name='Aggregation Separate University')
    department = await _create_department(
        db_session,
        university_id=university.id,
        name='Applied Analytics',
        short_name='AA',
    )
    admin = await user_factory(university=university, username='aggregation.separate.admin')
    faculty_primary = await user_factory(
        university=university,
        username='aggregation.separate.faculty.primary',
    )
    faculty_primary.department_id = department.id
    faculty_missing = await user_factory(
        university=university,
        username='aggregation.separate.faculty.missing',
    )
    faculty_missing.department_id = department.id
    student_primary = await user_factory(
        university=university,
        username='aggregation.separate.student.primary',
    )
    student_missing = await user_factory(
        university=university,
        username='aggregation.separate.student.missing',
    )

    student_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='AGG-STUDENT-001',
        name='Aggregation Student Template',
        intended=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.SEVEN_POINT,
        criterion_weights=(Decimal('60.00'), Decimal('40.00')),
        question_criterion_indexes=(0, 0, 1),
        open_ended_prompts=('Student Feedback',),
    )
    department_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='AGG-HEAD-001',
        name='Aggregation Department Template',
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        likert_scale=LikertScale.SEVEN_POINT,
        criterion_weights=(Decimal('20.00'), Decimal('20.00')),
        question_criterion_indexes=(0, 1),
        open_ended_prompts=('Department Feedback',),
    )
    period = await _create_period(
        db_session,
        university=university,
        created_by=admin.id,
        template_mode=TemplateMode.SEPARATE,
    )
    await _bind_period(
        db_session,
        period=period,
        student_template=student_template,
        department_template=department_template,
        assigned_by=admin.id,
    )

    primary_subject, primary_offering = await _create_student_subject(
        db_session,
        university_id=university.id,
        faculty_id=faculty_primary.id,
        abbreviation='AGG201',
        full_name='Aggregation Primary Subject',
        edp_code='AGG-SEP-001',
    )
    missing_subject, missing_offering = await _create_student_subject(
        db_session,
        university_id=university.id,
        faculty_id=faculty_missing.id,
        abbreviation='AGG202',
        full_name='Aggregation Missing Subject',
        edp_code='AGG-SEP-002',
    )
    await _create_submission_pair(
        db_session,
        period=period,
        faculty_id=faculty_primary.id,
        student_id=student_primary.id,
        department_head_id=None,
        student_template=student_template,
        department_template=department_template,
        subject_id=primary_subject.id,
        subject_offering_id=primary_offering.id,
        student_likert_values=(7, 5, 6),
        department_likert_values=None,
        student_open_ended_text=None,
        department_open_ended_text=None,
    )
    await _create_submission_pair(
        db_session,
        period=period,
        faculty_id=faculty_missing.id,
        student_id=student_missing.id,
        department_head_id=None,
        student_template=student_template,
        department_template=department_template,
        subject_id=missing_subject.id,
        subject_offering_id=missing_offering.id,
        student_likert_values=(6, 4, 5),
        department_likert_values=None,
        student_open_ended_text=None,
        department_open_ended_text=None,
    )

    run = await _make_run(
        db_session,
        period_id=period.id,
        score_composition=AnalysisScoreComposition.QUANTITATIVE_ONLY,
        normalized_weights={
            'student': {
                str(student_template.criterion_ids[0]): 60.0,
                str(student_template.criterion_ids[1]): 40.0,
            },
            'department_head': {
                str(department_template.criterion_ids[0]): 50.0,
                str(department_template.criterion_ids[1]): 50.0,
            },
        },
    )
    db_session.add(run)
    await db_session.flush()

    db_session.add_all(
        [
            EvaluationAnalysisQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_primary.id,
                template_question_id=student_template.question_ids[0],
                criterion_id=student_template.criterion_ids[0],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('7.0000'),
                response_count=1,
                question_average=Decimal('7.0000'),
            ),
            EvaluationAnalysisQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_primary.id,
                template_question_id=student_template.question_ids[1],
                criterion_id=student_template.criterion_ids[0],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('5.0000'),
                response_count=1,
                question_average=Decimal('5.0000'),
            ),
            EvaluationAnalysisQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_primary.id,
                template_question_id=student_template.question_ids[2],
                criterion_id=student_template.criterion_ids[1],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('6.0000'),
                response_count=1,
                question_average=Decimal('6.0000'),
            ),
            EvaluationAnalysisQuantitativeCriterionAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_primary.id,
                criterion_id=student_template.criterion_ids[0],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                question_average_map={
                    str(student_template.question_ids[0]): 7.0,
                    str(student_template.question_ids[1]): 5.0,
                },
                criterion_average=Decimal('6.0000'),
                criterion_weight=Decimal('60.0000'),
                criterion_weight_normalized=Decimal('60.0000'),
                weighted_sum=Decimal('3.6000'),
                question_count=2,
            ),
            EvaluationAnalysisQuantitativeCriterionAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_primary.id,
                criterion_id=student_template.criterion_ids[1],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                question_average_map={str(student_template.question_ids[2]): 6.0},
                criterion_average=Decimal('6.0000'),
                criterion_weight=Decimal('40.0000'),
                criterion_weight_normalized=Decimal('40.0000'),
                weighted_sum=Decimal('2.4000'),
                question_count=1,
            ),
            EvaluationAnalysisSubjectQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_primary.id,
                subject_id=primary_subject.id,
                template_question_id=student_template.question_ids[0],
                criterion_id=student_template.criterion_ids[0],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('7.0000'),
                response_count=1,
                question_average=Decimal('7.0000'),
            ),
            EvaluationAnalysisSubjectQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_primary.id,
                subject_id=primary_subject.id,
                template_question_id=student_template.question_ids[1],
                criterion_id=student_template.criterion_ids[0],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('5.0000'),
                response_count=1,
                question_average=Decimal('5.0000'),
            ),
            EvaluationAnalysisSubjectQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_primary.id,
                subject_id=primary_subject.id,
                template_question_id=student_template.question_ids[2],
                criterion_id=student_template.criterion_ids[1],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('6.0000'),
                response_count=1,
                question_average=Decimal('6.0000'),
            ),
        ]
    )
    await db_session.flush()

    aggregation_service = EvaluationAnalysisAggregationService(
        session=db_session,
        settings=settings,
    )
    results_service = EvaluationAnalysisResultMaterializationService(
        session=db_session,
        settings=settings,
    )

    aggregates = await aggregation_service.aggregate_run(run=run)
    await results_service.materialize_results(
        run_id=run.id,
        period_id=run.period_id,
        aggregation=aggregates,
    )
    await db_session.refresh(run)

    assert run.faculty_with_no_results == [faculty_missing.id]

    faculty_rows = (
        (
            await db_session.execute(
                select(EvaluationFacultyResult)
                .where(EvaluationFacultyResult.run_id == run.id)
                .order_by(EvaluationFacultyResult.faculty_id)
            )
        )
        .scalars()
        .all()
    )
    assert [row.faculty_id for row in faculty_rows] == [faculty_primary.id]
    assert faculty_rows[0].score_composition is AnalysisScoreComposition.SINGLE_SOURCE_STUDENT
    _assert_decimal(faculty_rows[0].overall_score, '0.8333')

    quantitative_row = await db_session.scalar(
        select(EvaluationFacultyQuantitativeResult).where(
            EvaluationFacultyQuantitativeResult.run_id == run.id,
            EvaluationFacultyQuantitativeResult.faculty_id == faculty_primary.id,
        )
    )
    assert quantitative_row is not None
    assert quantitative_row.score_composition is AnalysisScoreComposition.SINGLE_SOURCE_STUDENT
    _assert_decimal(quantitative_row.quantitative_score_normalized, '0.8333')

    qualitative_row = await db_session.scalar(
        select(EvaluationFacultyQualitativeResult).where(
            EvaluationFacultyQualitativeResult.run_id == run.id,
            EvaluationFacultyQualitativeResult.faculty_id == faculty_primary.id,
        )
    )
    assert qualitative_row is not None
    assert qualitative_row.qualitative_score is None
    assert qualitative_row.low_confidence_response_count == 0

    subject_rows = (
        (
            await db_session.execute(
                select(EvaluationSubjectResult)
                .where(EvaluationSubjectResult.run_id == run.id)
                .order_by(EvaluationSubjectResult.faculty_id)
            )
        )
        .scalars()
        .all()
    )
    assert [row.faculty_id for row in subject_rows] == [faculty_primary.id]
    _assert_decimal(subject_rows[0].overall_score, '0.8333')

    department_row = await db_session.scalar(
        select(EvaluationDepartmentResult).where(EvaluationDepartmentResult.run_id == run.id)
    )
    assert department_row is not None
    assert department_row.faculty_total_count == 2
    assert department_row.faculty_evaluated_count == 1
    assert department_row.score_composition is AnalysisScoreComposition.SINGLE_SOURCE_STUDENT
    _assert_decimal(department_row.dept_overall_score, '0.8333')

    university_row = await db_session.scalar(
        select(EvaluationUniversityResult).where(EvaluationUniversityResult.run_id == run.id)
    )
    assert university_row is not None
    assert university_row.total_faculty_evaluated == 1
    assert university_row.departments_total_count == 1
    assert university_row.departments_evaluated_count == 1
    assert university_row.score_composition is AnalysisScoreComposition.SINGLE_SOURCE_STUDENT
    _assert_decimal(university_row.university_overall_score, '0.8333')


@pytest.mark.asyncio
async def test_aggregation_materializes_qualitative_only_when_quantitative_rows_are_absent(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    monkeypatch,
) -> None:
    patch_noop_keyphrase_service(monkeypatch)

    university = await university_factory(name='Aggregation Qualitative University')
    department = await _create_department(
        db_session,
        university_id=university.id,
        name='Qualitative Studies',
        short_name='QS',
    )
    admin = await user_factory(university=university, username='aggregation.qual.admin')
    faculty = await user_factory(university=university, username='aggregation.qual.faculty')
    faculty.department_id = department.id
    student = await user_factory(university=university, username='aggregation.qual.student')
    department_head = await user_factory(university=university, username='aggregation.qual.head')

    shared_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='AGG-QUAL-001',
        name='Aggregation Qualitative Template',
        intended=IntendedEvaluator.SHARED,
        likert_scale=LikertScale.FIVE_POINT,
        criterion_weights=(Decimal('50.00'), Decimal('50.00')),
        question_criterion_indexes=(0, 1),
        open_ended_prompts=('Shared Feedback',),
    )
    period = await _create_period(
        db_session,
        university=university,
        created_by=admin.id,
        template_mode=TemplateMode.SHARED,
    )
    await _bind_period(
        db_session,
        period=period,
        student_template=shared_template,
        department_template=shared_template,
        assigned_by=admin.id,
    )
    subject, offering = await _create_student_subject(
        db_session,
        university_id=university.id,
        faculty_id=faculty.id,
        abbreviation='AGG301',
        full_name='Aggregation Qualitative Subject',
        edp_code='AGG-QUAL-001',
    )
    student_submission, _ = await _create_submission_pair(
        db_session,
        period=period,
        faculty_id=faculty.id,
        student_id=student.id,
        department_head_id=department_head.id,
        student_template=shared_template,
        department_template=shared_template,
        subject_id=subject.id,
        subject_offering_id=offering.id,
        student_likert_values=(5, 5),
        department_likert_values=(5, 5),
        student_open_ended_text='Only qualitative output should drive this case.',
        department_open_ended_text=None,
    )

    qualitative_item = await db_session.scalar(
        select(EvaluationSubmissionItem).where(
            EvaluationSubmissionItem.submission_id == student_submission.id,
            EvaluationSubmissionItem.response_type == QuestionType.OPEN_ENDED,
        )
    )
    assert qualitative_item is not None

    run = await _make_run(
        db_session,
        period_id=period.id,
        score_composition=AnalysisScoreComposition.QUALITATIVE_ONLY,
        normalized_weights={
            'student': {
                str(shared_template.criterion_ids[0]): 50.0,
                str(shared_template.criterion_ids[1]): 50.0,
            },
            'department_head': {
                str(shared_template.criterion_ids[0]): 50.0,
                str(shared_template.criterion_ids[1]): 50.0,
            },
        },
    )
    run.form_config_type = TemplateMode.SHARED
    db_session.add(run)
    await db_session.flush()

    qualitative_row = EvaluationAnalysisQualitativeResponse(
        run_id=run.id,
        period_id=period.id,
        response_id=student_submission.id,
        submission_item_id=qualitative_item.id,
        template_question_id=qualitative_item.template_question_id,
        faculty_id=faculty.id,
        subject_id=subject.id,
        subject_offering_id=offering.id,
        evaluator_role=AnalysisEvaluatorRole.STUDENT,
        raw_text='Only qualitative output should drive this case.',
        skipped=False,
        skip_reason=None,
        truncated=False,
        primary_sentiment_label=AnalysisSentimentLabel.POSITIVE,
        primary_sentiment_distribution={
            'positive': 0.7,
            'neutral': 0.2,
            'negative': 0.1,
        },
        primary_confidence_score=Decimal('0.7000'),
        sentiment_label=AnalysisSentimentLabel.POSITIVE,
        sentiment_distribution={'positive': 0.7, 'neutral': 0.2, 'negative': 0.1},
        confidence_score=Decimal('0.7000'),
        analysis_source=AnalysisSource.PRIMARY,
        low_confidence=False,
        qualitative_score=Decimal('0.8000'),
    )
    db_session.add(qualitative_row)
    await db_session.flush()
    db_session.add(
        EvaluationAnalysisKeyphrase(
            qualitative_response_id=qualitative_row.id,
            keyphrase_index=0,
            keyphrase_text='clear support',
            normalized_keyphrase='clear support',
            sentiment_source='analyzed',
            sentiment_label=AnalysisSentimentLabel.POSITIVE,
            analysis_source=AnalysisSource.PRIMARY,
            confidence_score=Decimal('0.7000'),
            low_confidence=False,
        )
    )
    await db_session.flush()

    aggregation_service = EvaluationAnalysisAggregationService(
        session=db_session,
        settings=settings,
    )
    results_service = EvaluationAnalysisResultMaterializationService(
        session=db_session,
        settings=settings,
    )

    aggregates = await aggregation_service.aggregate_run(run=run)
    await results_service.materialize_results(
        run_id=run.id,
        period_id=run.period_id,
        aggregation=aggregates,
    )
    await db_session.refresh(run)

    faculty_quantitative = await db_session.scalar(
        select(EvaluationFacultyQuantitativeResult).where(
            EvaluationFacultyQuantitativeResult.run_id == run.id
        )
    )
    faculty_qualitative = await db_session.scalar(
        select(EvaluationFacultyQualitativeResult).where(
            EvaluationFacultyQualitativeResult.run_id == run.id
        )
    )
    faculty_composite = await db_session.scalar(
        select(EvaluationFacultyResult).where(EvaluationFacultyResult.run_id == run.id)
    )
    department_result = await db_session.scalar(
        select(EvaluationDepartmentResult).where(EvaluationDepartmentResult.run_id == run.id)
    )
    university_result = await db_session.scalar(
        select(EvaluationUniversityResult).where(EvaluationUniversityResult.run_id == run.id)
    )

    assert faculty_quantitative is not None
    assert faculty_quantitative.quantitative_score is None
    assert faculty_quantitative.quantitative_score_normalized is None
    assert faculty_quantitative.score_composition is AnalysisScoreComposition.QUALITATIVE_ONLY

    assert faculty_qualitative is not None
    _assert_decimal(faculty_qualitative.qualitative_score, '0.8000')
    assert faculty_qualitative.top_keywords == [
        {
            'normalized_keyphrase': 'clear support',
            'frequency': 1,
            'sentiment_label': 'positive',
        }
    ]
    assert faculty_qualitative.low_confidence_response_count == 0

    assert faculty_composite is not None
    _assert_decimal(faculty_composite.overall_score, '0.8000')
    assert faculty_composite.score_composition is AnalysisScoreComposition.QUALITATIVE_ONLY
    assert faculty_composite.partial_fallback is False

    assert (
        await db_session.scalar(
            select(EvaluationSubjectResult).where(EvaluationSubjectResult.run_id == run.id)
        )
        is None
    )

    assert department_result is not None
    _assert_decimal(department_result.dept_overall_score, '0.8000')
    assert department_result.score_composition is AnalysisScoreComposition.QUALITATIVE_ONLY

    assert university_result is not None
    _assert_decimal(university_result.university_overall_score, '0.8000')
    assert university_result.score_composition is AnalysisScoreComposition.QUALITATIVE_ONLY


@pytest.mark.asyncio
async def test_aggregation_marks_partial_fallback_when_all_qualitative_answers_are_skipped(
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

    university = await university_factory(name='Aggregation Partial Fallback University')
    department = await _create_department(
        db_session,
        university_id=university.id,
        name='Partial Analytics',
        short_name='PA',
    )
    admin = await user_factory(university=university, username='aggregation.partial.admin')
    faculty = await user_factory(university=university, username='aggregation.partial.faculty')
    faculty.department_id = department.id
    student = await user_factory(university=university, username='aggregation.partial.student')
    department_head = await user_factory(university=university, username='aggregation.partial.head')

    shared_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='AGG-PARTIAL-001',
        name='Aggregation Partial Template',
        intended=IntendedEvaluator.SHARED,
        likert_scale=LikertScale.FIVE_POINT,
        criterion_weights=(Decimal('30.00'), Decimal('60.00')),
        question_criterion_indexes=(0, 0, 1),
        open_ended_prompts=('Shared Feedback',),
    )
    period = await _create_period(
        db_session,
        university=university,
        created_by=admin.id,
        template_mode=TemplateMode.SHARED,
    )
    await _bind_period(
        db_session,
        period=period,
        student_template=shared_template,
        department_template=shared_template,
        assigned_by=admin.id,
    )
    subject, offering = await _create_student_subject(
        db_session,
        university_id=university.id,
        faculty_id=faculty.id,
        abbreviation='AGG401',
        full_name='Aggregation Partial Subject',
        edp_code='AGG-PARTIAL-001',
    )
    await _create_submission_pair(
        db_session,
        period=period,
        faculty_id=faculty.id,
        student_id=student.id,
        department_head_id=department_head.id,
        student_template=shared_template,
        department_template=shared_template,
        subject_id=subject.id,
        subject_offering_id=offering.id,
        student_likert_values=(5, 3, 4),
        department_likert_values=(3, 1, 2),
        student_open_ended_text='   ',
        department_open_ended_text='Too short.',
    )
    await db_session.commit()

    lifecycle_result = await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )
    assert lifecycle_result.action == 'ended'

    analysis_result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )
    assert analysis_result.action == 'completed'
    assert analysis_result.status_after == AnalysisRunStatus.COMPLETED.value

    run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == period.id)
    )
    assert run is not None

    faculty_qualitative = await db_session.scalar(
        select(EvaluationFacultyQualitativeResult).where(
            EvaluationFacultyQualitativeResult.run_id == run.id
        )
    )
    faculty_composite = await db_session.scalar(
        select(EvaluationFacultyResult).where(EvaluationFacultyResult.run_id == run.id)
    )
    assert faculty_qualitative is not None
    assert faculty_composite is not None

    assert faculty_qualitative.qualitative_score is None
    assert faculty_qualitative.low_confidence_response_count == 0
    _assert_decimal(faculty_composite.overall_score, '0.5000')
    assert faculty_composite.score_composition is AnalysisScoreComposition.COMPOSITE
    assert faculty_composite.partial_fallback is True


@pytest.mark.asyncio
async def test_subject_materialization_uses_retained_subject_intermediates(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings()
    patch_noop_keyphrase_service(monkeypatch)

    university = await university_factory(name='Aggregation Subject Intermediate University')
    admin = await user_factory(university=university, username='aggregation.subject.admin')
    faculty = await user_factory(university=university, username='aggregation.subject.faculty')
    student = await user_factory(university=university, username='aggregation.subject.student')

    student_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='AGG-SUBJECT-STUDENT-001',
        name='Aggregation Subject Student Template',
        intended=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
        criterion_weights=(Decimal('50.00'), Decimal('50.00')),
        question_criterion_indexes=(0, 1),
        open_ended_prompts=('Student Feedback',),
    )
    department_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='AGG-SUBJECT-HEAD-001',
        name='Aggregation Subject Head Template',
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        likert_scale=LikertScale.FIVE_POINT,
        criterion_weights=(Decimal('50.00'), Decimal('50.00')),
        question_criterion_indexes=(0, 1),
        open_ended_prompts=('Department Feedback',),
    )
    period = await _create_period(
        db_session,
        university=university,
        created_by=admin.id,
        template_mode=TemplateMode.SEPARATE,
    )
    await _bind_period(
        db_session,
        period=period,
        student_template=student_template,
        department_template=department_template,
        assigned_by=admin.id,
    )
    subject, offering = await _create_student_subject(
        db_session,
        university_id=university.id,
        faculty_id=faculty.id,
        abbreviation='AGG501',
        full_name='Aggregation Subject Intermediate',
        edp_code='AGG-SUBJECT-001',
    )
    student_submission, _ = await _create_submission_pair(
        db_session,
        period=period,
        faculty_id=faculty.id,
        student_id=student.id,
        department_head_id=None,
        student_template=student_template,
        department_template=department_template,
        subject_id=subject.id,
        subject_offering_id=offering.id,
        student_likert_values=(5, 3),
        department_likert_values=None,
        student_open_ended_text=None,
        department_open_ended_text=None,
    )

    timeframe = await _create_live_timeframe(db_session, period_id=period.id)
    run = EvaluationAnalysisRun(
        period_id=period.id,
        timeframe_id=timeframe.id,
        timeframe=timeframe,
        status=AnalysisRunStatus.IN_PROGRESS,
        form_config_type=TemplateMode.SEPARATE,
        score_composition=AnalysisScoreComposition.COMPOSITE,
        batch_size=1,
        batch_count=1,
        batches_completed=0,
        batches_skipped=0,
        no_responses=False,
        weight_normalization_applied=False,
        original_weights={
            'student': {
                str(student_template.criterion_ids[0]): 50.0,
                str(student_template.criterion_ids[1]): 50.0,
            },
            'department_head': {
                str(department_template.criterion_ids[0]): 50.0,
                str(department_template.criterion_ids[1]): 50.0,
            },
        },
        normalized_weights={
            'student': {
                str(student_template.criterion_ids[0]): 50.0,
                str(student_template.criterion_ids[1]): 50.0,
            },
            'department_head': {
                str(department_template.criterion_ids[0]): 50.0,
                str(department_template.criterion_ids[1]): 50.0,
            },
        },
        faculty_with_no_results=[],
    )
    db_session.add(run)
    await db_session.flush()
    batch = EvaluationAnalysisBatch(
        run_id=run.id,
        batch_index=0,
        status=AnalysisBatchStatus.PENDING,
        response_id_start=student_submission.id,
        response_id_end=student_submission.id,
    )
    db_session.add(batch)
    await db_session.flush()

    ingestion_service = analysis_ingestion_service.EvaluationAnalysisIngestionService(
        session=db_session,
        settings=patched_settings,
    )
    aggregation_service = EvaluationAnalysisAggregationService(
        session=db_session,
        settings=patched_settings,
    )
    result_service = EvaluationAnalysisResultMaterializationService(
        session=db_session,
        settings=patched_settings,
    )

    await ingestion_service.ingest_quantitative_batch(
        run=run,
        batch=batch,
        submission_ids=(student_submission.id,),
    )

    student_items = (
        (
            await db_session.execute(
                select(EvaluationSubmissionItem)
                .where(EvaluationSubmissionItem.submission_id == student_submission.id)
                .where(EvaluationSubmissionItem.response_type == QuestionType.LIKERT)
                .order_by(EvaluationSubmissionItem.id)
            )
        )
        .scalars()
        .all()
    )
    for item in student_items:
        item.likert_value = 1

    aggregation = await aggregation_service.aggregate_run(run=run)
    await result_service.materialize_results(
        run_id=run.id,
        period_id=run.period_id,
        aggregation=aggregation,
    )
    await db_session.flush()

    subject_result = await db_session.scalar(
        select(EvaluationSubjectResult).where(EvaluationSubjectResult.run_id == run.id)
    )
    assert subject_result is not None
    _assert_decimal(subject_result.quantitative_score_normalized, '0.7500')
    _assert_decimal(subject_result.overall_score, '0.7500')


@pytest.mark.asyncio
async def test_aggregation_keeps_single_source_department_head_across_rollups(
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

    university = await university_factory(name='Aggregation Head Only University')
    department = await _create_department(
        db_session,
        university_id=university.id,
        name='Head Analytics',
        short_name='HA',
    )
    admin = await user_factory(university=university, username='aggregation.head.admin')
    faculty = await user_factory(university=university, username='aggregation.head.faculty')
    faculty.department_id = department.id
    department_head = await user_factory(university=university, username='aggregation.head.user')

    student_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='AGG-HEAD-STUDENT-001',
        name='Aggregation Head Student Template',
        intended=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.SEVEN_POINT,
        criterion_weights=(Decimal('60.00'), Decimal('40.00')),
        question_criterion_indexes=(0, 0, 1),
        open_ended_prompts=('Student Feedback',),
    )
    department_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='AGG-HEAD-ONLY-001',
        name='Aggregation Head Only Template',
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        likert_scale=LikertScale.SEVEN_POINT,
        criterion_weights=(Decimal('20.00'), Decimal('20.00')),
        question_criterion_indexes=(0, 1),
        open_ended_prompts=('Department Feedback',),
    )
    period = await _create_period(
        db_session,
        university=university,
        created_by=admin.id,
        template_mode=TemplateMode.SEPARATE,
    )
    await _bind_period(
        db_session,
        period=period,
        student_template=student_template,
        department_template=department_template,
        assigned_by=admin.id,
    )

    department_task = EvaluationTask(
        period_id=period.id,
        template_id=department_template.template.id,
        template_version_id=department_template.template_version.id,
        evaluator_id=department_head.id,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        faculty_id=faculty.id,
        identity_key=f'faculty:{faculty.id}:{department_head.id}',
        subject_id=None,
        subject_offering_id=None,
        status=TaskStatus.SUBMITTED,
        due_at=period.end_at,
        submitted_at=period.end_at,
    )
    db_session.add(department_task)
    await db_session.flush()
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
    db_session.add(department_submission)
    await db_session.flush()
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
    await db_session.commit()

    lifecycle_result = await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )
    assert lifecycle_result.action == 'ended'

    analysis_result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )
    assert analysis_result.action == 'completed'

    run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == period.id)
    )
    assert run is not None

    faculty_quantitative = await db_session.scalar(
        select(EvaluationFacultyQuantitativeResult).where(
            EvaluationFacultyQuantitativeResult.run_id == run.id
        )
    )
    faculty_composite = await db_session.scalar(
        select(EvaluationFacultyResult).where(EvaluationFacultyResult.run_id == run.id)
    )
    department_result = await db_session.scalar(
        select(EvaluationDepartmentResult).where(EvaluationDepartmentResult.run_id == run.id)
    )
    university_result = await db_session.scalar(
        select(EvaluationUniversityResult).where(EvaluationUniversityResult.run_id == run.id)
    )

    assert faculty_quantitative is not None
    assert faculty_composite is not None
    assert department_result is not None
    assert university_result is not None

    _assert_decimal(faculty_quantitative.quantitative_score, '6.0000')
    _assert_decimal(faculty_quantitative.quantitative_score_normalized, '0.8333')
    assert (
        faculty_quantitative.score_composition
        is AnalysisScoreComposition.SINGLE_SOURCE_DEPARTMENT_HEAD
    )

    _assert_decimal(faculty_composite.overall_score, '0.8333')
    assert (
        faculty_composite.score_composition
        is AnalysisScoreComposition.SINGLE_SOURCE_DEPARTMENT_HEAD
    )
    assert faculty_composite.partial_fallback is True

    assert (
        await db_session.scalar(
            select(EvaluationSubjectResult).where(EvaluationSubjectResult.run_id == run.id)
        )
        is None
    )

    _assert_decimal(department_result.dept_overall_score, '0.8333')
    assert (
        department_result.score_composition
        is AnalysisScoreComposition.SINGLE_SOURCE_DEPARTMENT_HEAD
    )

    _assert_decimal(university_result.university_overall_score, '0.8333')
    assert (
        university_result.score_composition
        is AnalysisScoreComposition.SINGLE_SOURCE_DEPARTMENT_HEAD
    )


@pytest.mark.asyncio
async def test_department_and_university_rollups_null_score_composition_for_mixed_faculty_sources(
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

    university = await university_factory(name='Aggregation Mixed Composition University')
    department = await _create_department(
        db_session,
        university_id=university.id,
        name='Mixed Analytics',
        short_name='MA',
    )
    admin = await user_factory(university=university, username='aggregation.mixed.admin')
    faculty_a = await user_factory(university=university, username='aggregation.mixed.faculty.a')
    faculty_b = await user_factory(university=university, username='aggregation.mixed.faculty.b')
    faculty_a.department_id = department.id
    faculty_b.department_id = department.id
    student_a = await user_factory(university=university, username='aggregation.mixed.student.a')
    student_b = await user_factory(university=university, username='aggregation.mixed.student.b')
    department_head = await user_factory(university=university, username='aggregation.mixed.head')

    student_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='AGG-MIXED-STUDENT-001',
        name='Aggregation Mixed Student Template',
        intended=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.SEVEN_POINT,
        criterion_weights=(Decimal('60.00'), Decimal('40.00')),
        question_criterion_indexes=(0, 0, 1),
        open_ended_prompts=('Student Feedback',),
    )
    department_template = await _create_template(
        db_session,
        university=university,
        created_by=admin.id,
        code='AGG-MIXED-HEAD-001',
        name='Aggregation Mixed Head Template',
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        likert_scale=LikertScale.SEVEN_POINT,
        criterion_weights=(Decimal('20.00'), Decimal('20.00')),
        question_criterion_indexes=(0, 1),
        open_ended_prompts=('Department Feedback',),
    )
    period = await _create_period(
        db_session,
        university=university,
        created_by=admin.id,
        template_mode=TemplateMode.SEPARATE,
    )
    await _bind_period(
        db_session,
        period=period,
        student_template=student_template,
        department_template=department_template,
        assigned_by=admin.id,
    )

    subject_a, offering_a = await _create_student_subject(
        db_session,
        university_id=university.id,
        faculty_id=faculty_a.id,
        abbreviation='AGG601',
        full_name='Aggregation Mixed Subject A',
        edp_code='AGG-MIXED-001',
    )
    subject_b, offering_b = await _create_student_subject(
        db_session,
        university_id=university.id,
        faculty_id=faculty_b.id,
        abbreviation='AGG602',
        full_name='Aggregation Mixed Subject B',
        edp_code='AGG-MIXED-002',
    )
    await _create_submission_pair(
        db_session,
        period=period,
        faculty_id=faculty_a.id,
        student_id=student_a.id,
        department_head_id=None,
        student_template=student_template,
        department_template=department_template,
        subject_id=subject_a.id,
        subject_offering_id=offering_a.id,
        student_likert_values=(4, 2, 3),
        department_likert_values=None,
        student_open_ended_text=None,
        department_open_ended_text=None,
    )
    await _create_submission_pair(
        db_session,
        period=period,
        faculty_id=faculty_b.id,
        student_id=student_b.id,
        department_head_id=department_head.id,
        student_template=student_template,
        department_template=department_template,
        subject_id=subject_b.id,
        subject_offering_id=offering_b.id,
        student_likert_values=(6, 4, 5),
        department_likert_values=(7, 5),
        student_open_ended_text=None,
        department_open_ended_text=None,
    )
    await db_session.commit()

    lifecycle_result = await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )
    assert lifecycle_result.action == 'ended'

    analysis_result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )
    assert analysis_result.action == 'completed'

    run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == period.id)
    )
    assert run is not None

    department_result = await db_session.scalar(
        select(EvaluationDepartmentResult).where(EvaluationDepartmentResult.run_id == run.id)
    )
    university_result = await db_session.scalar(
        select(EvaluationUniversityResult).where(EvaluationUniversityResult.run_id == run.id)
    )

    assert department_result is not None
    assert university_result is not None
    assert department_result.score_composition is None
    assert university_result.score_composition is None
