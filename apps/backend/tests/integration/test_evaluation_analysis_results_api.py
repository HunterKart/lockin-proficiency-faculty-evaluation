from __future__ import annotations

import io
import json
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal

import app.api.v1.endpoints.evaluations_ai_suggestions as ai_suggestions_endpoint_module
import app.api.v1.endpoints.evaluations_analysis_results as analysis_results_endpoint_module
import app.api.v1.endpoints.faculty_directory as faculty_directory_endpoint_module
import app.api.v1.endpoints.reports as reports_endpoint_module
import pytest
from app.main import app
from app.models.academic import SchoolTerm, SchoolYear, Subject
from app.models.evaluations import (
    EvaluationPeriodTemplate,
    EvaluationSubmissionItem,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    LikertScale,
    QuestionType,
    TemplateMode,
)
from app.models.evaluations_ai_suggestions import (
    AISuggestionActorRole,
    EvaluationAISuggestionRun,
)
from app.models.evaluations_ai_suggestions import (
    AISuggestionScopeMode as SavedRunScopeMode,
)
from app.models.evaluations_analysis import (
    AnalysisEvaluatorRole,
    AnalysisKeyphraseSentimentSource,
    AnalysisRunStatus,
    AnalysisScoreComposition,
    AnalysisSentimentLabel,
    AnalysisSource,
    AnalysisTimeframeSourceKind,
    EvaluationAnalysisKeyphrase,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisQuantitativeAccumulator,
    EvaluationAnalysisQuantitativeCriterionAccumulator,
    EvaluationAnalysisRun,
    EvaluationAnalysisSubjectQuantitativeAccumulator,
    EvaluationAnalysisTimeframe,
    EvaluationFacultyResult,
)
from app.models.historical_evaluations import (
    HistoricalEvaluationArchive,
    HistoricalEvaluationRecord,
    HistoricalEvaluationSourceKind,
)
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.user import User
from app.schemas.evaluations.ai_suggestions import (
    AISuggestionResult,
    AISuggestionScopeMode,
    DepartmentHeadAISuggestionsScopeMetadata,
)
from app.schemas.evaluations.analysis_results import (
    AnalysisResultEvaluatorSource,
    AnalysisResultPeriodMetadata,
)
from app.services.evaluations.ai_suggestions import (
    DepartmentHeadAISuggestionsService,
    FacultyAISuggestionsService,
)
from httpx import ASGITransport, AsyncClient
from openpyxl import load_workbook
from pypdf import PdfReader
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from tests.api.conftest import (
    ADMIN_PIN,
    AdminContext,
    _create_context_user,
    login_admin,
    login_context,
)
from tests.integration.test_evaluation_analysis_aggregation import (
    _bind_period,
    _create_department,
    _create_student_subject,
    _create_submission_pair,
)
from tests.integration.test_evaluation_analysis_ingestion import (
    _analysis_test_settings,
    _create_period,
    _create_template,
)

pytestmark = pytest.mark.asyncio


async def _create_live_timeframe(
    db_session: AsyncSession,
    *,
    period,
) -> EvaluationAnalysisTimeframe:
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


async def _create_historical_timeframe_run(
    db_session: AsyncSession,
    *,
    university_id: int,
    template_period_id: int,
    created_by_user_id: int,
    archive_fingerprint: str,
    academic_year_label: str = 'AY 2025 - 2026',
    semester_label: str = '1st Semester',
    assessment_period: str = 'Midterm',
) -> EvaluationAnalysisRun:
    template_binding = (
        await db_session.execute(
            select(
                EvaluationPeriodTemplate.template_id,
                EvaluationPeriodTemplate.template_version_id,
                EvaluationTemplateVersion.version_number,
            )
            .join(
                EvaluationTemplateVersion,
                EvaluationTemplateVersion.id == EvaluationPeriodTemplate.template_version_id,
            )
            .where(EvaluationPeriodTemplate.period_id == template_period_id)
            .limit(1)
        )
    ).one_or_none()
    assert template_binding is not None
    template_id, template_version_id, template_version_number = template_binding

    archive = HistoricalEvaluationArchive(
        university_id=university_id,
        source_kind=HistoricalEvaluationSourceKind.IMPORTED_FILE,
        source_label=f'{archive_fingerprint}.csv',
        academic_year_label=academic_year_label,
        semester_label=semester_label,
        archive_fingerprint=archive_fingerprint,
        template_id=template_id,
        template_version_id=template_version_id,
        template_version_number=int(template_version_number),
        template_name_snapshot=f'Historical {archive_fingerprint}',
        created_by_user_id=created_by_user_id,
        row_count=0,
        warning_count=0,
        error_count=0,
    )
    db_session.add(archive)
    await db_session.flush()

    timeframe = EvaluationAnalysisTimeframe(
        university_id=university_id,
        source_kind=AnalysisTimeframeSourceKind.HISTORICAL_ARCHIVE,
        source_archive_id=archive.id,
        academic_year_label=academic_year_label,
        term_label=semester_label,
        assessment_period=assessment_period,
    )
    db_session.add(timeframe)
    await db_session.flush()

    run = EvaluationAnalysisRun(
        timeframe_id=timeframe.id,
        status=AnalysisRunStatus.COMPLETED,
        batch_size=1,
    )
    db_session.add(run)
    await db_session.flush()
    return run


async def _seed_historical_subject_options_run(
    db_session: AsyncSession,
    *,
    analysis_result_seed: ResultApiSeed,
    archive_fingerprint: str,
) -> int:
    run = await _create_historical_timeframe_run(
        db_session,
        university_id=analysis_result_seed.university.id,
        template_period_id=analysis_result_seed.completed_period_id,
        created_by_user_id=analysis_result_seed.admin_context.user.id,
        archive_fingerprint=archive_fingerprint,
        academic_year_label='AY 2024 - 2025',
        semester_label='2nd Semester',
        assessment_period='Final',
    )
    timeframe = await db_session.get(EvaluationAnalysisTimeframe, run.timeframe_id)
    assert timeframe is not None
    assert timeframe.source_archive_id is not None
    archive = await db_session.get(HistoricalEvaluationArchive, timeframe.source_archive_id)
    assert archive is not None
    subject = await db_session.scalar(
        select(Subject).where(
            Subject.subject_name_abbreviated == f'SH-{analysis_result_seed.completed_period_id}'
        )
    )
    assert subject is not None

    for row_number, subject_title in (
        (1, 'Historical Shared Result Subject'),
        (2, 'Historical Shared Result Subject Variant'),
    ):
        db_session.add(
            HistoricalEvaluationRecord(
                archive_id=archive.id,
                source_row_number=row_number,
                faculty_school_id=analysis_result_seed.faculty_context.user.school_id,
                faculty_first_name=analysis_result_seed.faculty_context.user.first_name,
                faculty_last_name=analysis_result_seed.faculty_context.user.last_name,
                subject_title=subject_title,
                department_label='Result Analytics',
                resolved_department_label='Result Analytics',
                registered_on=datetime(2025, 4, row_number, 8, 0, 0),
                raw_row_json={'row': row_number, 'archive': archive_fingerprint},
                faculty_user_id=analysis_result_seed.faculty_context.user.id,
                subject_id=subject.id,
                department_id=analysis_result_seed.department_id,
            )
        )

    archive.row_count = 2
    db_session.add(
        EvaluationFacultyResult(
            run_id=run.id,
            period_id=None,
            faculty_id=analysis_result_seed.faculty_context.user.id,
            overall_score=Decimal('4.2500'),
            score_composition=AnalysisScoreComposition.SINGLE_SOURCE_STUDENT,
        )
    )
    await db_session.commit()
    return int(timeframe.id)


@dataclass(slots=True)
class ResultApiSeed:
    university: University
    department_id: int
    other_department_id: int
    admin_context: AdminContext
    faculty_context: AdminContext
    other_faculty_context: AdminContext
    department_head_context: AdminContext
    completed_period_id: int
    completed_timeframe_id: int
    partial_period_id: int
    partial_timeframe_id: int
    single_source_period_id: int
    single_source_timeframe_id: int


@pytest.fixture(autouse=True)
def _enable_analysis_results_api(monkeypatch) -> None:
    def patched_settings():
        return _analysis_test_settings(analysis_pipeline_enabled=True)

    monkeypatch.setattr(analysis_results_endpoint_module, 'get_settings', patched_settings)
    monkeypatch.setattr(ai_suggestions_endpoint_module, 'get_settings', patched_settings)
    monkeypatch.setattr(reports_endpoint_module, 'get_settings', patched_settings)


class _AISuggestionsGeneratorStub:
    def __init__(self, result: AISuggestionResult) -> None:
        self.result = result
        self.calls: list[dict[str, object]] = []
        self.model_name = 'gemini-test'

    def generate(
        self,
        *,
        prompt_payload,
        metadata=None,
    ) -> AISuggestionResult:
        self.calls.append(
            {
                'prompt_payload': prompt_payload,
                'metadata': dict(metadata or {}),
            }
        )
        return self.result


async def _create_role_context(
    db_session: AsyncSession,
    *,
    university: University,
    role: Role,
    password: str,
    pin: str | None,
    username: str,
    email: str,
    first_name: str,
    last_name: str,
) -> AdminContext:
    return await _create_context_user(
        db_session,
        university=university,
        role=role,
        password=password,
        pin=pin,
        username=username,
        email=email,
        first_name=first_name,
        last_name=last_name,
    )


async def _open_ended_item_id(
    db_session: AsyncSession,
    *,
    submission_id: int,
) -> int:
    return int(
        await db_session.scalar(
            select(EvaluationSubmissionItem.id).where(
                EvaluationSubmissionItem.submission_id == submission_id,
                EvaluationSubmissionItem.response_type == QuestionType.OPEN_ENDED,
            )
        )
    )


async def _seed_shared_result_period(
    db_session: AsyncSession,
    *,
    university: University,
    department_id: int,
    admin_user_id: int,
    faculty_user_id: int,
    department_head_user_id: int,
    student_user: User,
    run_status: AnalysisRunStatus,
) -> tuple[int, int]:
    period = await _create_period(
        db_session,
        university=university,
        created_by=admin_user_id,
        template_mode=TemplateMode.SHARED,
    )
    status_code = {
        AnalysisRunStatus.COMPLETED: 'COMP',
        AnalysisRunStatus.COMPLETED_PARTIAL: 'PART',
    }.get(run_status, run_status.value[:4].upper())
    shared_template = await _create_template(
        db_session,
        university=university,
        created_by=admin_user_id,
        code=f'RES-SH-{status_code}-{period.id}',
        name=f'Result Shared {run_status.value} {period.id}',
        intended=IntendedEvaluator.SHARED,
        likert_scale=LikertScale.FIVE_POINT,
        criterion_weights=(Decimal('50.00'), Decimal('50.00')),
        question_criterion_indexes=(0, 1),
        open_ended_prompts=('Shared Result Feedback',),
    )
    period.summary_snapshot = {
        'school_year_label': 'AY 2025 - 2026',
        'semester': '1st Semester',
        'assessment_period_label': 'Midterm',
    }
    await _bind_period(
        db_session,
        period=period,
        student_template=shared_template,
        department_template=shared_template,
        assigned_by=admin_user_id,
    )
    subject, offering = await _create_student_subject(
        db_session,
        university_id=university.id,
        faculty_id=faculty_user_id,
        abbreviation=f'SH-{period.id}',
        full_name=f'Shared Result Subject {period.id}',
        edp_code=f'SHARED-{period.id}',
    )
    student_submission, department_submission = await _create_submission_pair(
        db_session,
        period=period,
        faculty_id=faculty_user_id,
        student_id=student_user.id,
        department_head_id=department_head_user_id,
        student_template=shared_template,
        department_template=shared_template,
        subject_id=subject.id,
        subject_offering_id=offering.id,
        student_likert_values=(5, 4),
        department_likert_values=(3, 2),
        student_open_ended_text=f'Student result feedback for period {period.id}',
        department_open_ended_text=f'Department result feedback for period {period.id}',
    )
    student_item_id = await _open_ended_item_id(
        db_session,
        submission_id=int(student_submission.id),
    )
    department_item_id = await _open_ended_item_id(
        db_session,
        submission_id=int(department_submission.id),
    )
    student_item = await db_session.get(EvaluationSubmissionItem, student_item_id)
    department_item = await db_session.get(EvaluationSubmissionItem, department_item_id)
    assert student_item is not None
    assert department_item is not None
    student_item.text_value = f'Student kept line 1 for period {period.id}\nStudent kept line 2'
    department_item.text_value = (
        f'Department kept line 1 for period {period.id}\nDepartment kept line 2'
    )

    weight_payload = {
        'student': {
            str(shared_template.criterion_ids[0]): 50.0,
            str(shared_template.criterion_ids[1]): 50.0,
        },
        'department_head': {
            str(shared_template.criterion_ids[0]): 50.0,
            str(shared_template.criterion_ids[1]): 50.0,
        },
    }
    timeframe = await _create_live_timeframe(db_session, period=period)
    run = EvaluationAnalysisRun(
        period_id=period.id,
        timeframe_id=timeframe.id,
        status=run_status,
        form_config_type=TemplateMode.SHARED,
        score_composition=AnalysisScoreComposition.COMPOSITE,
        batch_size=100,
        batch_count=1,
        batches_completed=1,
        batches_skipped=1 if run_status is AnalysisRunStatus.COMPLETED_PARTIAL else 0,
        no_responses=False,
        weight_normalization_applied=True,
        original_weights=weight_payload,
        normalized_weights=weight_payload,
        faculty_with_no_results=[],
    )
    db_session.add(run)
    await db_session.flush()

    db_session.add_all(
        [
            EvaluationAnalysisQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                template_question_id=shared_template.question_ids[0],
                criterion_id=shared_template.criterion_ids[0],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('5.0000'),
                response_count=1,
                question_average=Decimal('5.0000'),
            ),
            EvaluationAnalysisQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                template_question_id=shared_template.question_ids[1],
                criterion_id=shared_template.criterion_ids[1],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('4.0000'),
                response_count=1,
                question_average=Decimal('4.0000'),
            ),
            EvaluationAnalysisQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                template_question_id=shared_template.question_ids[0],
                criterion_id=shared_template.criterion_ids[0],
                evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                quantitative_sum=Decimal('3.0000'),
                response_count=1,
                question_average=Decimal('3.0000'),
            ),
            EvaluationAnalysisQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                template_question_id=shared_template.question_ids[1],
                criterion_id=shared_template.criterion_ids[1],
                evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                quantitative_sum=Decimal('2.0000'),
                response_count=1,
                question_average=Decimal('2.0000'),
            ),
            EvaluationAnalysisQuantitativeCriterionAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                criterion_id=shared_template.criterion_ids[0],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                question_average_map={str(shared_template.question_ids[0]): 5.0},
                criterion_average=Decimal('5.0000'),
                criterion_weight=Decimal('50.0000'),
                criterion_weight_normalized=Decimal('50.0000'),
                weighted_sum=Decimal('2.5000'),
                question_count=1,
            ),
            EvaluationAnalysisQuantitativeCriterionAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                criterion_id=shared_template.criterion_ids[1],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                question_average_map={str(shared_template.question_ids[1]): 4.0},
                criterion_average=Decimal('4.0000'),
                criterion_weight=Decimal('50.0000'),
                criterion_weight_normalized=Decimal('50.0000'),
                weighted_sum=Decimal('2.0000'),
                question_count=1,
            ),
            EvaluationAnalysisQuantitativeCriterionAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                criterion_id=shared_template.criterion_ids[0],
                evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                question_average_map={str(shared_template.question_ids[0]): 3.0},
                criterion_average=Decimal('3.0000'),
                criterion_weight=Decimal('50.0000'),
                criterion_weight_normalized=Decimal('50.0000'),
                weighted_sum=Decimal('1.5000'),
                question_count=1,
            ),
            EvaluationAnalysisQuantitativeCriterionAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                criterion_id=shared_template.criterion_ids[1],
                evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                question_average_map={str(shared_template.question_ids[1]): 2.0},
                criterion_average=Decimal('2.0000'),
                criterion_weight=Decimal('50.0000'),
                criterion_weight_normalized=Decimal('50.0000'),
                weighted_sum=Decimal('1.0000'),
                question_count=1,
            ),
            EvaluationAnalysisSubjectQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                subject_id=subject.id,
                template_question_id=shared_template.question_ids[0],
                criterion_id=shared_template.criterion_ids[0],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('5.0000'),
                response_count=1,
                question_average=Decimal('5.0000'),
            ),
            EvaluationAnalysisSubjectQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                subject_id=subject.id,
                template_question_id=shared_template.question_ids[1],
                criterion_id=shared_template.criterion_ids[1],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('4.0000'),
                response_count=1,
                question_average=Decimal('4.0000'),
            ),
            EvaluationAnalysisQualitativeResponse(
                run_id=run.id,
                period_id=period.id,
                response_id=student_submission.id,
                submission_item_id=student_item_id,
                template_question_id=shared_template.open_ended_question_ids[0],
                faculty_id=faculty_user_id,
                subject_id=subject.id,
                subject_offering_id=offering.id,
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                raw_text=f'Student result feedback for period {period.id}',
                skipped=False,
                truncated=False,
                primary_sentiment_label=AnalysisSentimentLabel.POSITIVE,
                primary_sentiment_distribution={
                    'positive': 1.0,
                    'neutral': 0.0,
                    'negative': 0.0,
                },
                primary_confidence_score=Decimal('0.9000'),
                sentiment_label=AnalysisSentimentLabel.POSITIVE,
                sentiment_distribution={
                    'positive': 1.0,
                    'neutral': 0.0,
                    'negative': 0.0,
                },
                confidence_score=Decimal('0.9000'),
                analysis_source=AnalysisSource.PRIMARY,
                low_confidence=False,
                qualitative_score=Decimal('0.9000'),
            ),
            EvaluationAnalysisQualitativeResponse(
                run_id=run.id,
                period_id=period.id,
                response_id=department_submission.id,
                submission_item_id=department_item_id,
                template_question_id=shared_template.open_ended_question_ids[0],
                faculty_id=faculty_user_id,
                subject_id=None,
                subject_offering_id=None,
                evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                raw_text=f'Department result feedback for period {period.id}',
                skipped=False,
                truncated=False,
                primary_sentiment_label=AnalysisSentimentLabel.POSITIVE,
                primary_sentiment_distribution={
                    'positive': 1.0,
                    'neutral': 0.0,
                    'negative': 0.0,
                },
                primary_confidence_score=Decimal('0.8000'),
                sentiment_label=AnalysisSentimentLabel.POSITIVE,
                sentiment_distribution={
                    'positive': 1.0,
                    'neutral': 0.0,
                    'negative': 0.0,
                },
                confidence_score=Decimal('0.8000'),
                analysis_source=AnalysisSource.PRIMARY,
                low_confidence=False,
                qualitative_score=Decimal('0.4000'),
            ),
            EvaluationFacultyResult(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                overall_score=Decimal('0.6350'),
                score_composition=AnalysisScoreComposition.COMPOSITE,
                partial_fallback=run_status is AnalysisRunStatus.COMPLETED_PARTIAL,
            ),
        ]
    )
    await db_session.flush()

    qualitative_rows = (
        (
            await db_session.execute(
                select(EvaluationAnalysisQualitativeResponse).where(
                    EvaluationAnalysisQualitativeResponse.run_id == run.id
                )
            )
        )
        .scalars()
        .all()
    )
    for row in qualitative_rows:
        db_session.add(
            EvaluationAnalysisKeyphrase(
                qualitative_response_id=row.id,
                keyphrase_index=0,
                keyphrase_text=(
                    'clarity' if row.evaluator_role is AnalysisEvaluatorRole.STUDENT else 'pacing'
                ),
                normalized_keyphrase='clarity'
                if row.evaluator_role is AnalysisEvaluatorRole.STUDENT
                else 'pacing',
                sentiment_source=AnalysisKeyphraseSentimentSource.INHERITED,
                sentiment_label=AnalysisSentimentLabel.POSITIVE,
                analysis_source=None,
                confidence_score=None,
                low_confidence=False,
            )
        )

    await db_session.commit()
    return int(period.id), int(timeframe.id)


async def _seed_single_source_result_period(
    db_session: AsyncSession,
    *,
    university: University,
    admin_user_id: int,
    faculty_user_id: int,
    student_user: User,
) -> tuple[int, int]:
    student_template = await _create_template(
        db_session,
        university=university,
        created_by=admin_user_id,
        code='RES-STUDENT-ONLY',
        name='Result Student Only',
        intended=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
        criterion_weights=(Decimal('50.00'), Decimal('50.00')),
        question_criterion_indexes=(0, 1),
        open_ended_prompts=('Student Only Feedback',),
    )
    department_template = await _create_template(
        db_session,
        university=university,
        created_by=admin_user_id,
        code='RES-HEAD-ONLY',
        name='Result Department Head Placeholder',
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        likert_scale=LikertScale.FIVE_POINT,
        criterion_weights=(Decimal('50.00'), Decimal('50.00')),
        question_criterion_indexes=(0, 1),
        open_ended_prompts=('Department Placeholder Feedback',),
    )
    period = await _create_period(
        db_session,
        university=university,
        created_by=admin_user_id,
        template_mode=TemplateMode.SEPARATE,
    )
    period.term_id = 5
    period.assessment_period = 'final'
    period.summary_snapshot = {
        'school_year_label': 'AY 2025 - 2026',
        'semester': '2nd Semester',
        'assessment_period_label': 'Final',
    }
    await _bind_period(
        db_session,
        period=period,
        student_template=student_template,
        department_template=department_template,
        assigned_by=admin_user_id,
    )
    subject, offering = await _create_student_subject(
        db_session,
        university_id=university.id,
        faculty_id=faculty_user_id,
        abbreviation=f'SS-{period.id}',
        full_name=f'Single Source Subject {period.id}',
        edp_code=f'SINGLE-{period.id}',
    )
    student_submission, _ = await _create_submission_pair(
        db_session,
        period=period,
        faculty_id=faculty_user_id,
        student_id=student_user.id,
        department_head_id=None,
        student_template=student_template,
        department_template=department_template,
        subject_id=subject.id,
        subject_offering_id=offering.id,
        student_likert_values=(5, 4),
        department_likert_values=None,
        student_open_ended_text=f'Single source student feedback {period.id}',
        department_open_ended_text=None,
    )
    student_item_id = await _open_ended_item_id(
        db_session,
        submission_id=int(student_submission.id),
    )
    student_item = await db_session.get(EvaluationSubmissionItem, student_item_id)
    assert student_item is not None
    student_item.text_value = f'Single source kept line 1 for period {period.id}\nLine 2'

    weight_payload = {
        'student': {
            str(student_template.criterion_ids[0]): 50.0,
            str(student_template.criterion_ids[1]): 50.0,
        },
        'department_head': {
            str(department_template.criterion_ids[0]): 50.0,
            str(department_template.criterion_ids[1]): 50.0,
        },
    }
    timeframe = await _create_live_timeframe(db_session, period=period)
    run = EvaluationAnalysisRun(
        period_id=period.id,
        timeframe_id=timeframe.id,
        status=AnalysisRunStatus.COMPLETED,
        form_config_type=TemplateMode.SEPARATE,
        score_composition=AnalysisScoreComposition.COMPOSITE,
        batch_size=100,
        batch_count=1,
        batches_completed=1,
        batches_skipped=0,
        no_responses=False,
        weight_normalization_applied=True,
        original_weights=weight_payload,
        normalized_weights=weight_payload,
        faculty_with_no_results=[],
    )
    db_session.add(run)
    await db_session.flush()

    db_session.add_all(
        [
            EvaluationAnalysisQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                template_question_id=student_template.question_ids[0],
                criterion_id=student_template.criterion_ids[0],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('5.0000'),
                response_count=1,
                question_average=Decimal('5.0000'),
            ),
            EvaluationAnalysisQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                template_question_id=student_template.question_ids[1],
                criterion_id=student_template.criterion_ids[1],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('4.0000'),
                response_count=1,
                question_average=Decimal('4.0000'),
            ),
            EvaluationAnalysisQuantitativeCriterionAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                criterion_id=student_template.criterion_ids[0],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                question_average_map={str(student_template.question_ids[0]): 5.0},
                criterion_average=Decimal('5.0000'),
                criterion_weight=Decimal('50.0000'),
                criterion_weight_normalized=Decimal('50.0000'),
                weighted_sum=Decimal('2.5000'),
                question_count=1,
            ),
            EvaluationAnalysisQuantitativeCriterionAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                criterion_id=student_template.criterion_ids[1],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                question_average_map={str(student_template.question_ids[1]): 4.0},
                criterion_average=Decimal('4.0000'),
                criterion_weight=Decimal('50.0000'),
                criterion_weight_normalized=Decimal('50.0000'),
                weighted_sum=Decimal('2.0000'),
                question_count=1,
            ),
            EvaluationAnalysisSubjectQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                subject_id=subject.id,
                template_question_id=student_template.question_ids[0],
                criterion_id=student_template.criterion_ids[0],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('5.0000'),
                response_count=1,
                question_average=Decimal('5.0000'),
            ),
            EvaluationAnalysisSubjectQuantitativeAccumulator(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                subject_id=subject.id,
                template_question_id=student_template.question_ids[1],
                criterion_id=student_template.criterion_ids[1],
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                quantitative_sum=Decimal('4.0000'),
                response_count=1,
                question_average=Decimal('4.0000'),
            ),
            EvaluationAnalysisQualitativeResponse(
                run_id=run.id,
                period_id=period.id,
                response_id=student_submission.id,
                submission_item_id=student_item_id,
                template_question_id=student_template.open_ended_question_ids[0],
                faculty_id=faculty_user_id,
                subject_id=subject.id,
                subject_offering_id=offering.id,
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                raw_text=f'Single source student feedback {period.id}',
                skipped=False,
                truncated=False,
                primary_sentiment_label=AnalysisSentimentLabel.POSITIVE,
                primary_sentiment_distribution={
                    'positive': 1.0,
                    'neutral': 0.0,
                    'negative': 0.0,
                },
                primary_confidence_score=Decimal('0.9000'),
                sentiment_label=AnalysisSentimentLabel.POSITIVE,
                sentiment_distribution={
                    'positive': 1.0,
                    'neutral': 0.0,
                    'negative': 0.0,
                },
                confidence_score=Decimal('0.9000'),
                analysis_source=AnalysisSource.PRIMARY,
                low_confidence=False,
                qualitative_score=Decimal('0.9000'),
            ),
            EvaluationFacultyResult(
                run_id=run.id,
                period_id=period.id,
                faculty_id=faculty_user_id,
                overall_score=Decimal('0.8850'),
                score_composition=AnalysisScoreComposition.COMPOSITE,
                partial_fallback=False,
            ),
        ]
    )
    await db_session.flush()
    response_row = await db_session.scalar(
        select(EvaluationAnalysisQualitativeResponse).where(
            EvaluationAnalysisQualitativeResponse.run_id == run.id
        )
    )
    db_session.add(
        EvaluationAnalysisKeyphrase(
            qualitative_response_id=int(response_row.id),
            keyphrase_index=0,
            keyphrase_text='clarity',
            normalized_keyphrase='clarity',
            sentiment_source=AnalysisKeyphraseSentimentSource.INHERITED,
            sentiment_label=AnalysisSentimentLabel.POSITIVE,
            analysis_source=None,
            confidence_score=None,
            low_confidence=False,
        )
    )
    await db_session.commit()
    return int(period.id), int(timeframe.id)


@pytest.fixture
async def analysis_result_seed(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    roles: dict[RoleName, Role],
) -> ResultApiSeed:
    university = await university_factory(name='Result Query University')
    department = await _create_department(
        db_session,
        university_id=university.id,
        name='Result Analytics',
        short_name='RA',
    )
    other_department = await _create_department(
        db_session,
        university_id=university.id,
        name='Other Analytics',
        short_name='OA',
    )
    admin_context = await _create_role_context(
        db_session,
        university=university,
        role=roles[RoleName.UNIVERSITY_ADMIN],
        password='SecurePass!2',
        pin=ADMIN_PIN,
        username='result.admin',
        email='result.admin@example.edu',
        first_name='Ava',
        last_name='Admin',
    )
    faculty_context = await _create_role_context(
        db_session,
        university=university,
        role=roles[RoleName.FACULTY],
        password='FacultyPass!2',
        pin=None,
        username='result.faculty',
        email='result.faculty@example.edu',
        first_name='Faye',
        last_name='Faculty',
    )
    other_faculty_context = await _create_role_context(
        db_session,
        university=university,
        role=roles[RoleName.FACULTY],
        password='FacultyPass!3',
        pin=None,
        username='result.faculty.other',
        email='result.faculty.other@example.edu',
        first_name='Olive',
        last_name='Otherfaculty',
    )
    department_head_context = await _create_role_context(
        db_session,
        university=university,
        role=roles[RoleName.DEPARTMENT_HEAD],
        password='DeptHeadPass!2',
        pin=None,
        username='result.head',
        email='result.head@example.edu',
        first_name='Dina',
        last_name='Head',
    )
    faculty_context.user.department_id = department.id
    other_faculty_context.user.department_id = other_department.id
    department_head_context.user.department_id = department.id
    await db_session.commit()

    student_user = await user_factory(university=university, username='result.student')

    completed_period_id, completed_timeframe_id = await _seed_shared_result_period(
        db_session,
        university=university,
        department_id=department.id,
        admin_user_id=admin_context.user.id,
        faculty_user_id=faculty_context.user.id,
        department_head_user_id=department_head_context.user.id,
        student_user=student_user,
        run_status=AnalysisRunStatus.COMPLETED,
    )
    partial_period_id, partial_timeframe_id = await _seed_shared_result_period(
        db_session,
        university=university,
        department_id=department.id,
        admin_user_id=admin_context.user.id,
        faculty_user_id=faculty_context.user.id,
        department_head_user_id=department_head_context.user.id,
        student_user=student_user,
        run_status=AnalysisRunStatus.COMPLETED_PARTIAL,
    )
    (
        single_source_period_id,
        single_source_timeframe_id,
    ) = await _seed_single_source_result_period(
        db_session,
        university=university,
        admin_user_id=admin_context.user.id,
        faculty_user_id=faculty_context.user.id,
        student_user=student_user,
    )
    await _seed_shared_result_period(
        db_session,
        university=university,
        department_id=other_department.id,
        admin_user_id=admin_context.user.id,
        faculty_user_id=other_faculty_context.user.id,
        department_head_user_id=department_head_context.user.id,
        student_user=student_user,
        run_status=AnalysisRunStatus.COMPLETED,
    )

    partial_run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == partial_period_id)
    )
    assert partial_run is not None
    partial_run.triggered_at = datetime(2030, 1, 15, 12, 0, 0)
    await db_session.commit()

    return ResultApiSeed(
        university=university,
        department_id=department.id,
        other_department_id=other_department.id,
        admin_context=admin_context,
        faculty_context=faculty_context,
        other_faculty_context=other_faculty_context,
        department_head_context=department_head_context,
        completed_period_id=completed_period_id,
        completed_timeframe_id=completed_timeframe_id,
        partial_period_id=partial_period_id,
        partial_timeframe_id=partial_timeframe_id,
        single_source_period_id=single_source_period_id,
        single_source_timeframe_id=single_source_timeframe_id,
    )


@pytest.mark.asyncio
async def test_summary_endpoints_return_normalized_envelopes_and_filtered_subsets(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_result_seed: ResultApiSeed,
) -> None:
    rows_before = {
        'runs': int(await db_session.scalar(select(func.count(EvaluationAnalysisRun.id))) or 0),
        'quantitative': int(
            await db_session.scalar(
                select(func.count(EvaluationAnalysisQuantitativeAccumulator.id))
            )
            or 0
        ),
        'qualitative': int(
            await db_session.scalar(select(func.count(EvaluationAnalysisQualitativeResponse.id)))
            or 0
        ),
    }

    await login_context(api_client, analysis_result_seed.faculty_context)
    combined = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/summary',
        params={'timeframe_id': analysis_result_seed.completed_timeframe_id},
    )
    student = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/summary',
        params={
            'timeframe_id': analysis_result_seed.completed_timeframe_id,
            'evaluator_source': 'student',
        },
    )
    department_head = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/summary',
        params={
            'timeframe_id': analysis_result_seed.completed_timeframe_id,
            'evaluator_source': 'department_head',
        },
    )

    assert combined.status_code == 200, combined.text
    assert student.status_code == 200, student.text
    assert department_head.status_code == 200, department_head.text

    combined_body = combined.json()
    student_body = student.json()
    department_head_body = department_head.json()

    assert list(combined_body.keys()) == [
        'scope',
        'period',
        'evaluator_source',
        'incomplete_result_warning',
        'empty_state',
        'summary',
        'collections',
    ]
    assert combined_body['evaluator_source']['selected'] == 'combined'
    assert student_body['evaluator_source']['selected'] == 'student'
    assert department_head_body['evaluator_source']['selected'] == 'department_head'
    assert combined_body['summary']['quantitative_score_normalized'] == 0.625
    assert student_body['summary']['quantitative_score_normalized'] == 0.875
    assert department_head_body['summary']['quantitative_score_normalized'] == 0.375
    assert combined_body['summary']['overall_score'] == 0.635
    assert student_body['summary']['overall_score'] == 0.885
    assert department_head_body['summary']['overall_score'] == 0.385
    assert [item['average_score'] for item in combined_body['collections']['criterion_scores']] == [
        4.0,
        3.0,
    ]
    assert [item['average_score'] for item in student_body['collections']['criterion_scores']] == [
        5.0,
        4.0,
    ]
    assert [
        item['average_score'] for item in department_head_body['collections']['criterion_scores']
    ] == [3.0, 2.0]

    await login_context(api_client, analysis_result_seed.department_head_context)
    department_response = await api_client.get(
        '/api/v1/evaluations/analysis/results/department/summary',
        params={'timeframe_id': analysis_result_seed.completed_timeframe_id},
    )
    assert department_response.status_code == 200, department_response.text
    department_body = department_response.json()
    assert list(department_body.keys()) == list(combined_body.keys())
    assert department_body['summary']['overall_score'] == 0.635
    assert department_body['summary']['faculty_evaluated_count'] == 1
    assert len(department_body['collections']['faculty_results_preview']) == 1

    await login_admin(api_client, analysis_result_seed.admin_context)
    university_response = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/summary',
        params={'timeframe_id': analysis_result_seed.completed_timeframe_id},
    )
    assert university_response.status_code == 200, university_response.text
    university_body = university_response.json()
    assert list(university_body.keys()) == list(combined_body.keys())
    assert university_body['summary']['overall_score'] == 0.635
    assert university_body['summary']['departments_evaluated_count'] == 1
    assert len(university_body['collections']['department_results_preview']) == 1

    rows_after = {
        'runs': int(await db_session.scalar(select(func.count(EvaluationAnalysisRun.id))) or 0),
        'quantitative': int(
            await db_session.scalar(
                select(func.count(EvaluationAnalysisQuantitativeAccumulator.id))
            )
            or 0
        ),
        'qualitative': int(
            await db_session.scalar(select(func.count(EvaluationAnalysisQualitativeResponse.id)))
            or 0
        ),
    }
    assert rows_after == rows_before


@pytest.mark.asyncio
async def test_detail_endpoints_return_scope_specific_collections(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.faculty_context)
    faculty_detail = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/detail',
        params={'timeframe_id': analysis_result_seed.completed_timeframe_id},
    )
    faculty_filtered_detail = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/detail',
        params={
            'timeframe_id': analysis_result_seed.completed_timeframe_id,
            'evaluator_source': 'student',
        },
    )
    assert faculty_detail.status_code == 200, faculty_detail.text
    assert faculty_filtered_detail.status_code == 200, faculty_filtered_detail.text
    faculty_body = faculty_detail.json()
    faculty_filtered_body = faculty_filtered_detail.json()
    assert list(faculty_body.keys()) == [
        'scope',
        'period',
        'evaluator_source',
        'incomplete_result_warning',
        'empty_state',
        'summary',
        'collections',
    ]
    assert len(faculty_body['collections']['subject_results']) == 1
    assert faculty_body['collections']['subject_results'][0]['subject_code'].startswith('SH-')
    assert len(faculty_body['collections']['qualitative_responses']) == 2
    assert len(faculty_filtered_body['collections']['qualitative_responses']) == 1
    assert (
        faculty_filtered_body['collections']['qualitative_responses'][0]['evaluator_role']
        == 'student'
    )

    await login_context(api_client, analysis_result_seed.department_head_context)
    department_detail = await api_client.get(
        '/api/v1/evaluations/analysis/results/department/detail',
        params={'timeframe_id': analysis_result_seed.completed_timeframe_id},
    )
    assert department_detail.status_code == 200, department_detail.text
    department_body = department_detail.json()
    assert list(department_body.keys()) == list(faculty_body.keys())
    assert len(department_body['collections']['faculty_results']) == 1
    assert department_body['collections']['faculty_results'][0]['faculty_name'] == 'Faye Faculty'

    await login_admin(api_client, analysis_result_seed.admin_context)
    university_detail = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/detail',
        params={'timeframe_id': analysis_result_seed.completed_timeframe_id},
    )
    assert university_detail.status_code == 200, university_detail.text
    university_body = university_detail.json()
    assert list(university_body.keys()) == list(faculty_body.keys())
    assert len(university_body['collections']['department_results']) == 1
    assert (
        university_body['collections']['department_results'][0]['department_name']
        == 'Result Analytics'
    )


@pytest.mark.asyncio
async def test_partial_warning_and_valid_empty_envelopes_are_explicit(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.faculty_context)
    partial_response = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/summary',
        params={'timeframe_id': analysis_result_seed.partial_timeframe_id},
    )
    assert partial_response.status_code == 200, partial_response.text
    partial_body = partial_response.json()
    assert partial_body['incomplete_result_warning'] == {
        'has_warning': True,
        'run_status': 'completed_partial',
    }

    empty_response = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/summary',
        params={
            'timeframe_id': analysis_result_seed.single_source_timeframe_id,
            'evaluator_source': 'department_head',
        },
    )
    assert empty_response.status_code == 200, empty_response.text
    empty_body = empty_response.json()
    assert empty_body['empty_state'] == {
        'is_empty': True,
        'reason': 'no_results_for_filter',
    }
    assert empty_body['summary'] == {
        'overall_score': None,
        'quantitative_score_normalized': None,
        'qualitative_score': None,
        'score_composition': None,
        'dominant_sentiment': None,
        'low_confidence_response_count': 0,
        'partial_fallback': False,
    }
    assert empty_body['collections'] == {
        'criterion_scores': [],
        'sentiment_distribution': [],
        'keyword_summary': [],
    }

    await login_context(api_client, analysis_result_seed.department_head_context)
    department_empty = await api_client.get(
        '/api/v1/evaluations/analysis/results/department/summary',
        params={
            'timeframe_id': analysis_result_seed.single_source_timeframe_id,
            'evaluator_source': 'department_head',
        },
    )
    assert department_empty.status_code == 200, department_empty.text
    department_empty_body = department_empty.json()
    assert department_empty_body['empty_state'] == {
        'is_empty': True,
        'reason': 'no_results_for_filter',
    }
    assert department_empty_body['collections'] == {
        'criterion_scores': [],
        'faculty_results_preview': [],
    }

    await login_admin(api_client, analysis_result_seed.admin_context)
    university_empty = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/detail',
        params={
            'timeframe_id': analysis_result_seed.single_source_timeframe_id,
            'evaluator_source': 'department_head',
        },
    )
    assert university_empty.status_code == 200, university_empty.text
    university_empty_body = university_empty.json()
    assert university_empty_body['empty_state'] == {
        'is_empty': True,
        'reason': 'no_results_for_filter',
    }
    assert university_empty_body['collections'] == {'department_results': []}


@pytest.mark.asyncio
async def test_records_and_dashboard_endpoints_return_role_scoped_contracts(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.faculty_context)
    faculty_records = await api_client.get('/api/v1/evaluations/analysis/results/faculty/records')
    assert faculty_records.status_code == 200, faculty_records.text
    faculty_records_body = faculty_records.json()
    assert list(faculty_records_body.keys()) == [
        'scope',
        'empty_state',
        'filters',
        'pagination',
        'records',
    ]
    assert faculty_records_body['empty_state'] == {'is_empty': False, 'reason': None}
    assert faculty_records_body['pagination']['total_items'] == 2
    assert faculty_records_body['filters']['school_year_labels']
    assert faculty_records_body['records'][0]['period']['period_id'] == (
        analysis_result_seed.single_source_period_id
    )
    assert faculty_records_body['records'][1]['period']['period_id'] is None
    assert faculty_records_body['records'][1]['period']['school_year_label'] == 'AY 2025 - 2026'
    assert faculty_records_body['records'][1]['period']['semester'] == '1st Semester'
    assert faculty_records_body['records'][1]['period']['assessment_period'] == 'midterm'
    assert faculty_records_body['records'][0]['department_head_overall_score'] is None
    assert faculty_records_body['records'][1]['period']['selection_kind'] == 'rollup'
    assert faculty_records_body['records'][1]['period']['matched_run_count'] == 3

    filtered_faculty_records = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/records',
        params={'assessment_period': 'midterm'},
    )
    assert filtered_faculty_records.status_code == 200, filtered_faculty_records.text
    filtered_faculty_body = filtered_faculty_records.json()
    assert filtered_faculty_body['pagination']['total_items'] == 1
    assert [
        record['period']['assessment_period'] for record in filtered_faculty_body['records']
    ] == [
        'midterm',
    ]

    faculty_dashboard = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/dashboard',
        params={'period_id': analysis_result_seed.completed_period_id},
    )
    assert faculty_dashboard.status_code == 200, faculty_dashboard.text
    faculty_dashboard_body = faculty_dashboard.json()
    assert faculty_dashboard_body['summary']['response_count'] == 2
    assert len(faculty_dashboard_body['collections']['comparison_chart']['items']) == 2
    assert len(faculty_dashboard_body['collections']['trend_points']) == 1
    assert (
        faculty_dashboard_body['collections']['trend_points'][0]['period']['period_id']
        == analysis_result_seed.completed_period_id
    )

    await login_context(api_client, analysis_result_seed.department_head_context)
    department_records = await api_client.get(
        '/api/v1/evaluations/analysis/results/department/records'
    )
    assert department_records.status_code == 200, department_records.text
    department_records_body = department_records.json()
    assert list(department_records_body.keys()) == [
        'scope',
        'empty_state',
        'filters',
        'pagination',
        'records',
    ]
    assert len(department_records_body['records']) == 2

    department_dashboard = await api_client.get(
        '/api/v1/evaluations/analysis/results/department/dashboard',
        params={
            'period_id': analysis_result_seed.completed_period_id,
            'scope': 'self',
        },
    )
    assert department_dashboard.status_code == 200, department_dashboard.text
    department_dashboard_body = department_dashboard.json()
    assert department_dashboard_body['self_available'] is False
    assert department_dashboard_body['empty_state'] == {
        'is_empty': True,
        'reason': 'no_scope_results',
    }

    await login_admin(api_client, analysis_result_seed.admin_context)
    university_records = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/records'
    )
    assert university_records.status_code == 200, university_records.text
    university_records_body = university_records.json()
    assert list(university_records_body.keys()) == [
        'scope',
        'empty_state',
        'filters',
        'pagination',
        'records',
    ]
    assert len(university_records_body['records']) == 2

    university_dashboard = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/dashboard',
        params={'period_id': analysis_result_seed.completed_period_id},
    )
    assert university_dashboard.status_code == 200, university_dashboard.text
    university_dashboard_body = university_dashboard.json()
    assert university_dashboard_body['available_departments'] == [
        {
            'department_id': analysis_result_seed.faculty_context.user.department_id,
            'department_name': 'Result Analytics',
        }
    ]
    assert university_dashboard_body['summary']['response_count'] == 2

    university_overview = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/overview',
        params={'timeframe_id': analysis_result_seed.completed_timeframe_id},
    )
    assert university_overview.status_code == 200, university_overview.text
    assert university_overview.json()['available_departments'] == [
        {
            'department_id': analysis_result_seed.faculty_context.user.department_id,
            'department_name': 'Result Analytics',
        }
    ]


@pytest.mark.asyncio
async def test_faculty_directory_list_is_scoped_and_uses_latest_period_ordering(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_admin(api_client, analysis_result_seed.admin_context)
    admin_response = await api_client.get('/api/v1/faculty-directory')

    assert admin_response.status_code == 200, admin_response.text
    admin_body = admin_response.json()
    assert admin_body['pagination']['total_items'] == 2
    assert admin_body['available_departments'] == [
        {
            'department_id': analysis_result_seed.other_faculty_context.user.department_id,
            'department_name': 'Other Analytics',
        },
        {
            'department_id': analysis_result_seed.faculty_context.user.department_id,
            'department_name': 'Result Analytics',
        },
    ]

    faculty_item = next(
        item
        for item in admin_body['items']
        if item['faculty_id'] == analysis_result_seed.faculty_context.user.school_id
    )
    other_faculty_item = next(
        item
        for item in admin_body['items']
        if item['faculty_id'] == analysis_result_seed.other_faculty_context.user.school_id
    )
    assert faculty_item['latest_evaluation_period'] == {
        'timeframe_id': analysis_result_seed.single_source_timeframe_id,
        'period_id': analysis_result_seed.single_source_period_id,
        'academic_year_id': faculty_item['latest_evaluation_period']['academic_year_id'],
        'semester_id': faculty_item['latest_evaluation_period']['semester_id'],
        'academic_year_label': '2025 - 2026',
        'semester_label': '2nd Semester',
        'assessment_period': 'final',
        'assessment_period_label': 'Final',
    }
    assert other_faculty_item['department'] == 'Other Analytics'

    search_response = await api_client.get(
        '/api/v1/faculty-directory',
        params={'search': 'Olive', 'page_size': 10},
    )
    assert search_response.status_code == 200, search_response.text
    search_body = search_response.json()
    assert search_body['pagination']['total_items'] == 1
    assert (
        search_body['items'][0]['faculty_id']
        == analysis_result_seed.other_faculty_context.user.school_id
    )

    department_response = await api_client.get(
        '/api/v1/faculty-directory',
        params={'department_id': analysis_result_seed.other_faculty_context.user.department_id},
    )
    assert department_response.status_code == 200, department_response.text
    department_body = department_response.json()
    assert department_body['pagination']['total_items'] == 1
    assert (
        department_body['items'][0]['faculty_id']
        == analysis_result_seed.other_faculty_context.user.school_id
    )

    await login_context(api_client, analysis_result_seed.department_head_context)
    scoped_response = await api_client.get('/api/v1/faculty-directory')
    assert scoped_response.status_code == 200, scoped_response.text
    scoped_body = scoped_response.json()
    assert scoped_body['pagination']['total_items'] == 1
    assert (
        scoped_body['items'][0]['faculty_id'] == analysis_result_seed.faculty_context.user.school_id
    )


@pytest.mark.asyncio
async def test_faculty_directory_detail_reuses_template_detail_contract(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_admin(api_client, analysis_result_seed.admin_context)
    response = await api_client.get(
        f'/api/v1/faculty-directory/{analysis_result_seed.faculty_context.user.id}',
        params={'evaluation_source': 'student'},
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body['faculty_info']['faculty_id'] == analysis_result_seed.faculty_context.user.school_id
    assert body['faculty_info']['department_name'] == 'Result Analytics'
    assert body['default_values']['evaluation_source'] == 'student'
    assert body['respondent_count'] == body['report']['summary']['respondents_count']
    assert body['rating_legend'][0] == {'label': 'Excellent', 'range': '4.20 - 5.00'}
    assert body['filter_options']['subjects']
    assert body['report']['collections']['sections']
    assert all(
        section['evaluator_source'] == 'student'
        for section in body['report']['collections']['sections']
    )

    await login_context(api_client, analysis_result_seed.department_head_context)
    forbidden_response = await api_client.get(
        f'/api/v1/faculty-directory/{analysis_result_seed.other_faculty_context.user.id}'
    )
    assert forbidden_response.status_code == 404, forbidden_response.text


@pytest.mark.asyncio
async def test_historical_faculty_directory_detail_loads_subject_options_without_duplicate_rows(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_result_seed: ResultApiSeed,
) -> None:
    historical_timeframe_id = await _seed_historical_subject_options_run(
        db_session,
        analysis_result_seed=analysis_result_seed,
        archive_fingerprint='historical-faculty-directory-subjects',
    )

    await login_admin(api_client, analysis_result_seed.admin_context)
    response = await api_client.get(
        f'/api/v1/faculty-directory/{analysis_result_seed.faculty_context.user.id}',
        params={
            'timeframe_id': historical_timeframe_id,
            'evaluation_source': 'student',
        },
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert len(body['filter_options']['subjects']) == 1
    assert body['filter_options']['subjects'][0]['subject_code'] == (
        f'SH-{analysis_result_seed.completed_period_id}'
    )


@pytest.mark.asyncio
async def test_faculty_directory_generate_report_context_requires_same_user_for_resolution(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_admin(api_client, analysis_result_seed.admin_context)
    handoff_response = await api_client.post(
        f'/api/v1/faculty-directory/{analysis_result_seed.faculty_context.user.id}/generate-report-context',
        json={'evaluation_source': 'combined'},
    )

    assert handoff_response.status_code == 200, handoff_response.text
    handoff_body = handoff_response.json()
    assert handoff_body['report_context_token']
    assert (
        handoff_body['redirect_url_to_reports_center_step_3']
        == f'?view=reports_center&report_context_token={handoff_body["report_context_token"]}'
    )

    resolve_response = await api_client.get(
        '/api/v1/faculty-directory/report-context',
        params={'token': handoff_body['report_context_token']},
    )
    assert resolve_response.status_code == 200, resolve_response.text
    resolve_body = resolve_response.json()
    assert resolve_body['origin'] == 'faculty_directory'
    assert resolve_body['faculty_user_id'] == analysis_result_seed.faculty_context.user.id
    assert resolve_body['faculty_id'] == analysis_result_seed.faculty_context.user.school_id
    assert resolve_body['faculty_name'] == 'Faye Faculty'
    assert resolve_body['scope'] == 'self'

    await login_context(api_client, analysis_result_seed.department_head_context)
    forbidden_response = await api_client.get(
        '/api/v1/faculty-directory/report-context',
        params={'token': handoff_body['report_context_token']},
    )
    assert forbidden_response.status_code == 403, forbidden_response.text


@pytest.mark.asyncio
async def test_faculty_directory_generate_report_context_rejects_empty_template_detail(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_admin(api_client, analysis_result_seed.admin_context)

    detail_response = await api_client.get(
        f'/api/v1/faculty-directory/{analysis_result_seed.faculty_context.user.id}',
        params={
            'timeframe_id': analysis_result_seed.single_source_timeframe_id,
            'evaluation_source': 'department_head',
        },
    )
    assert detail_response.status_code == 200, detail_response.text
    assert detail_response.json()['report']['empty_state'] == {
        'is_empty': True,
        'reason': 'no_results_for_filter',
    }

    handoff_response = await api_client.post(
        f'/api/v1/faculty-directory/{analysis_result_seed.faculty_context.user.id}/generate-report-context',
        json={
            'timeframe_id': analysis_result_seed.single_source_timeframe_id,
            'evaluation_source': 'department_head',
        },
    )

    assert handoff_response.status_code == 409, handoff_response.text
    assert handoff_response.json()['error'] == {
        'code': 'FACULTY_DIRECTORY_REPORT_UNAVAILABLE',
        'message': 'No template-based report is available for the selected faculty filters yet.',
        'meta': None,
    }


@pytest.mark.asyncio
async def test_reports_availability_endpoints_use_live_scope_data(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.faculty_context)

    timeframe_response = await api_client.get(
        '/api/v1/reports/available-timeframes',
        params={'scope': 'self'},
    )
    assert timeframe_response.status_code == 200, timeframe_response.text
    timeframe_body = timeframe_response.json()
    assert timeframe_body['academic_years'][0]['value'] == '2025-2026'
    assert timeframe_body['semesters']['2025-2026'][0]['value'] == 'first-semester'

    source_response = await api_client.get(
        '/api/v1/reports/available-sources',
        params={
            'scope': 'self',
            'academic_year': '2025-2026',
            'semester': 'first-semester',
            'period': 'midterm',
        },
    )
    assert source_response.status_code == 200, source_response.text
    assert source_response.json() == {
        'combined': True,
        'students': True,
        'department_head': True,
    }

    subject_response = await api_client.get(
        '/api/v1/reports/available-subjects',
        params={
            'academic_year': '2025-2026',
            'semester': 'first-semester',
            'period': 'midterm',
            'source': 'students',
        },
    )
    assert subject_response.status_code == 200, subject_response.text
    assert subject_response.json()['subjects']

    await login_admin(api_client, analysis_result_seed.admin_context)
    departments_response = await api_client.get('/api/v1/reports/available-departments')
    assert departments_response.status_code == 200, departments_response.text
    departments_body = departments_response.json()
    assert any(
        department['label'] == 'Result Analytics' and department['available'] is True
        for department in departments_body['departments']
    )


@pytest.mark.asyncio
async def test_reports_available_subjects_support_historical_self_scope(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await _seed_historical_subject_options_run(
        db_session,
        analysis_result_seed=analysis_result_seed,
        archive_fingerprint='historical-reports-subjects',
    )

    await login_context(api_client, analysis_result_seed.faculty_context)
    response = await api_client.get(
        '/api/v1/reports/available-subjects',
        params={
            'academic_year': '2024-2025',
            'semester': 'second-semester',
            'period': 'final',
            'source': 'students',
        },
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body['subjects'] == [
        {
            'value': f'SH-{analysis_result_seed.completed_period_id}',
            'label': (
                f'SH-{analysis_result_seed.completed_period_id}'
                f' · Shared Result Subject {analysis_result_seed.completed_period_id}'
            ),
            'code': f'SH-{analysis_result_seed.completed_period_id}',
            'name': f'Shared Result Subject {analysis_result_seed.completed_period_id}',
        }
    ]


@pytest.mark.asyncio
async def test_summary_preview_returns_self_scope_preview(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.faculty_context)

    response = await api_client.post(
        '/api/v1/reports/summary-preview',
        json={
            'scope': 'self',
            'academic_year': '2025-2026',
            'semester': 'first-semester',
            'period': 'midterm',
            'source': 'combined',
            'subjects': [],
        },
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body['university_name'] == 'Result Query University'
    assert body['identity'] == {
        'label': 'Faculty Name',
        'value': 'Faye Faculty',
        'subtext': 'Result Analytics',
    }
    assert body['legend'][0]['label'] == 'Excellence'
    assert body['periods']
    assert body['periods'][0]['template_detail']['summary']['respondents_count'] == 2


@pytest.mark.asyncio
async def test_summary_preview_returns_department_scope_preview_for_department_head(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.department_head_context)

    response = await api_client.post(
        '/api/v1/reports/summary-preview',
        json={
            'scope': 'department',
            'academic_year': '2025-2026',
            'semester': 'first-semester',
            'period': 'midterm',
            'source': 'combined',
            'subjects': [],
        },
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body['identity'] == {
        'label': 'Department',
        'value': 'Result Analytics',
        'subtext': None,
    }
    assert body['periods']


@pytest.mark.asyncio
async def test_summary_preview_returns_university_scope_preview_for_admin(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_admin(api_client, analysis_result_seed.admin_context)

    response = await api_client.post(
        '/api/v1/reports/summary-preview',
        json={
            'scope': 'university',
            'academic_year': '2025-2026',
            'semester': 'first-semester',
            'period': 'midterm',
            'source': 'combined',
            'subjects': [],
        },
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body['identity'] == {
        'label': 'Scope',
        'value': 'University-Wide',
        'subtext': None,
    }
    assert body['periods']


@pytest.mark.asyncio
async def test_summary_preview_returns_periods_in_newest_first_order(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.faculty_context)

    response = await api_client.post(
        '/api/v1/reports/summary-preview',
        json={
            'scope': 'self',
            'academic_year': '2025-2026',
            'semester': 'first-semester',
            'period': 'midterm',
            'source': 'combined',
            'subjects': [],
        },
    )

    assert response.status_code == 200, response.text
    period_ids = [period['period_id'] for period in response.json()['periods']]
    assert period_ids == [
        analysis_result_seed.partial_period_id,
        analysis_result_seed.completed_period_id,
    ]


@pytest.mark.asyncio
async def test_summary_preview_reuses_report_access_errors(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.faculty_context)
    forbidden = await api_client.post(
        '/api/v1/reports/summary-preview',
        json={
            'scope': 'university',
            'academic_year': '2025-2026',
            'semester': 'first-semester',
            'period': 'midterm',
            'source': 'combined',
            'subjects': [],
        },
    )
    assert forbidden.status_code == 403, forbidden.text
    assert forbidden.json()['error']['code'] == 'FORBIDDEN'

    await login_admin(api_client, analysis_result_seed.admin_context)
    missing_department = await api_client.post(
        '/api/v1/reports/summary-preview',
        json={
            'scope': 'department',
            'academic_year': '2025-2026',
            'semester': 'first-semester',
            'period': 'midterm',
            'source': 'combined',
            'subjects': [],
        },
    )
    assert missing_department.status_code == 422, missing_department.text
    assert missing_department.json()['error']['code'] == 'REPORT_DEPARTMENT_REQUIRED'

    await login_context(api_client, analysis_result_seed.faculty_context)
    no_data = await api_client.post(
        '/api/v1/reports/summary-preview',
        json={
            'scope': 'self',
            'academic_year': '2030-2031',
            'source': 'combined',
            'subjects': [],
        },
    )
    assert no_data.status_code == 404, no_data.text
    assert no_data.json()['error']['code'] == 'REPORT_DATA_UNAVAILABLE'


@pytest.mark.asyncio
async def test_generate_summary_report_returns_pdf_attachment(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.faculty_context)

    response = await api_client.post(
        '/api/v1/reports/generate',
        json={
            'report_type': 'summary',
            'scope': 'self',
            'academic_year': '2025-2026',
            'semester': 'first-semester',
            'period': 'midterm',
            'source': 'combined',
            'subjects': [],
            'include_open_ended': False,
        },
    )

    assert response.status_code == 200, response.text
    assert response.headers['content-type'].startswith('application/pdf')
    assert response.headers['content-disposition'].endswith('.pdf"')

    reader = PdfReader(io.BytesIO(response.content))
    extracted_text = '\n'.join(page.extract_text() or '' for page in reader.pages)
    assert 'Evaluation Report' in extracted_text
    assert 'Faye Faculty' in extracted_text
    assert 'Rating Scale Legend' in extracted_text
    assert 'Open-Ended Questions' in extracted_text
    assert 'Evaluation Result' in extracted_text


@pytest.mark.asyncio
async def test_generate_data_export_returns_xlsx_attachment(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.faculty_context)

    response = await api_client.post(
        '/api/v1/reports/generate',
        json={
            'report_type': 'data_export',
            'scope': 'self',
            'academic_year': '2025-2026',
            'semester': 'first-semester',
            'period': 'midterm',
            'source': 'combined',
            'subjects': [],
            'include_open_ended': False,
        },
    )

    assert response.status_code == 200, response.text
    assert response.headers['content-type'].startswith(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    )
    assert response.headers['content-disposition'].endswith('.xlsx"')

    workbook = load_workbook(io.BytesIO(response.content))
    assert workbook.sheetnames == ['Raw Evaluation Results', 'Summary and Analysis']
    raw_sheet = workbook['Raw Evaluation Results']
    summary_sheet = workbook['Summary and Analysis']
    assert raw_sheet['A1'].value == 'Academic Year'
    assert raw_sheet['B1'].value == 'Semester'
    assert raw_sheet['A2'].value == '2024 - 2025'
    assert raw_sheet.row_dimensions[1].height == 18
    assert raw_sheet.row_dimensions[2].height == 16
    assert summary_sheet['A1'].value == 'Report Type'
    assert summary_sheet['B1'].value == 'Data Export'


@pytest.mark.asyncio
async def test_overview_and_template_detail_use_text_value_and_hide_author_identity(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.faculty_context)
    overview = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/overview',
        params={'timeframe_id': analysis_result_seed.completed_timeframe_id},
    )
    assert overview.status_code == 200, overview.text
    overview_body = overview.json()
    feedback_item = overview_body['collections']['student_feedback']['positive'][0]
    remark_item = overview_body['collections']['department_head_remarks'][0]
    assert feedback_item['text'].startswith('Student kept line 1')
    assert '\n' in feedback_item['text']
    assert feedback_item['text'] != (
        f'Student result feedback for period {analysis_result_seed.completed_period_id}'
    )
    assert feedback_item['authored_by_current_user'] is False
    assert remark_item['text'].startswith('Department kept line 1')
    assert '\n' in remark_item['text']
    assert remark_item['authored_by_current_user'] is False
    for forbidden_key in (
        'author_name',
        'author_id',
        'user_id',
        'avatar',
        'initials',
        'faculty_name',
    ):
        assert forbidden_key not in feedback_item
        assert forbidden_key not in remark_item

    template_detail = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/template-detail',
        params={
            'timeframe_id': analysis_result_seed.completed_timeframe_id,
            'evaluator_source': 'student',
        },
    )
    assert template_detail.status_code == 200, template_detail.text
    template_detail_body = template_detail.json()
    subject_id = template_detail_body['subject_options'][0]['subject_id']
    first_section = template_detail_body['collections']['sections'][0]
    open_ended_question = first_section['open_ended_questions'][0]
    assert first_section['scale_max'] == 5.0
    assert first_section['criteria'][0]['weight_pct'] == 50.0
    assert open_ended_question['response_count'] == 1
    assert open_ended_question['sentiment_counts'] == {
        'positive': 1,
        'neutral': 0,
        'negative': 0,
    }

    open_ended_responses = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/open-ended-responses',
        params={
            'timeframe_id': analysis_result_seed.completed_timeframe_id,
            'evaluator_source': 'student',
            'template_question_id': open_ended_question['template_question_id'],
        },
    )
    assert open_ended_responses.status_code == 200, open_ended_responses.text
    open_ended_body = open_ended_responses.json()
    assert open_ended_body['pagination']['total_items'] == 1
    assert open_ended_body['items'][0]['text'].startswith('Student kept line 1')

    subject_detail = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/template-detail',
        params={
            'timeframe_id': analysis_result_seed.completed_timeframe_id,
            'evaluator_source': 'student',
            'subject_id': subject_id,
        },
    )
    assert subject_detail.status_code == 200, subject_detail.text
    subject_detail_body = subject_detail.json()
    assert subject_detail_body['selected_subject_id'] == subject_id
    assert subject_detail_body['summary']['numerical_weight'] == 0.6
    assert subject_detail_body['summary']['qualitative_weight'] == 0.4
    assert subject_detail_body['summary']['overall_numerical_score_context'] == 'selected_subject'
    assert subject_detail_body['summary']['qualitative_score_context'] == 'overall'
    assert subject_detail_body['summary']['overall_evaluation_score_context'] == 'overall'
    assert subject_detail_body['collections']['sections'][0]['context_label'] == 'selected_subject'

    await login_admin(api_client, analysis_result_seed.admin_context)
    university_overview = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/overview',
        params={'timeframe_id': analysis_result_seed.completed_timeframe_id},
    )
    assert university_overview.status_code == 200, university_overview.text
    university_overview_body = university_overview.json()
    combined_feedback = university_overview_body['collections']['feedback']['positive']
    assert len(combined_feedback) == 2
    for item in combined_feedback:
        assert 'author_name' not in item
        assert 'user_id' not in item


@pytest.mark.asyncio
async def test_university_template_detail_advertises_combined_only_source(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_admin(api_client, analysis_result_seed.admin_context)

    response = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/template-detail',
        params={
            'timeframe_id': analysis_result_seed.completed_timeframe_id,
            'evaluator_source': 'combined',
        },
    )

    assert response.status_code == 200, response.text
    assert response.json()['evaluator_source'] == {
        'selected': 'combined',
        'available': ['combined'],
    }


@pytest.mark.asyncio
async def test_new_endpoint_scope_and_validation_failures_are_explicit(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.faculty_context)
    forbidden = await api_client.get(
        '/api/v1/evaluations/analysis/results/department/dashboard',
        params={'period_id': analysis_result_seed.completed_period_id},
    )
    assert forbidden.status_code == 403, forbidden.text
    assert forbidden.json()['error']['code'] == 'FORBIDDEN'

    invalid_faculty_subject = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/template-detail',
        params={
            'timeframe_id': analysis_result_seed.completed_timeframe_id,
            'evaluator_source': 'department_head',
            'subject_id': 1,
        },
    )
    assert invalid_faculty_subject.status_code == 422, invalid_faculty_subject.text
    assert invalid_faculty_subject.json()['error']['code'] == 'INVALID_ANALYSIS_RESULTS_QUERY'

    await login_context(api_client, analysis_result_seed.department_head_context)
    invalid_department_subject = await api_client.get(
        '/api/v1/evaluations/analysis/results/department/template-detail',
        params={
            'timeframe_id': analysis_result_seed.completed_timeframe_id,
            'scope': 'department',
            'subject_id': 1,
        },
    )
    assert invalid_department_subject.status_code == 422, invalid_department_subject.text
    assert invalid_department_subject.json()['error']['code'] == 'INVALID_ANALYSIS_RESULTS_QUERY'

    await login_admin(api_client, analysis_result_seed.admin_context)
    missing_department_id = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/dashboard',
        params={
            'period_id': analysis_result_seed.completed_period_id,
            'scope': 'department',
        },
    )
    assert missing_department_id.status_code == 422, missing_department_id.text
    assert missing_department_id.json()['error']['code'] == 'INVALID_ANALYSIS_RESULTS_QUERY'

    invalid_university_source = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/template-detail',
        params={
            'timeframe_id': analysis_result_seed.completed_timeframe_id,
            'evaluator_source': 'student',
        },
    )
    assert invalid_university_source.status_code == 422, invalid_university_source.text
    assert invalid_university_source.json()['error']['code'] == 'INVALID_ANALYSIS_RESULTS_QUERY'


@pytest.mark.asyncio
async def test_result_query_failure_paths_are_explicit(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.faculty_context)
    forbidden = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/summary',
        params={'timeframe_id': analysis_result_seed.completed_timeframe_id},
    )
    assert forbidden.status_code == 403, forbidden.text
    assert forbidden.json()['error']['code'] == 'FORBIDDEN'

    department_head_role = await db_session.scalar(
        select(Role).where(Role.name == RoleName.DEPARTMENT_HEAD.value)
    )
    assert department_head_role is not None
    departmentless_head = await _create_role_context(
        db_session,
        university=analysis_result_seed.university,
        role=department_head_role,
        password='NoDeptPass!2',
        pin=None,
        username='result.head.nodept',
        email='result.head.nodept@example.edu',
        first_name='Nora',
        last_name='NoDept',
    )
    await login_context(api_client, departmentless_head)
    missing_department = await api_client.get(
        '/api/v1/evaluations/analysis/results/department/summary',
        params={'timeframe_id': analysis_result_seed.completed_timeframe_id},
    )
    assert missing_department.status_code == 409, missing_department.text
    assert missing_department.json()['error']['code'] == 'ANALYSIS_SCOPE_UNAVAILABLE'

    analysis_results_endpoint_module.get_settings = lambda: _analysis_test_settings(
        analysis_pipeline_enabled=False
    )
    await login_admin(api_client, analysis_result_seed.admin_context)
    disabled = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/summary',
        params={'timeframe_id': analysis_result_seed.completed_timeframe_id},
    )
    assert disabled.status_code == 404, disabled.text
    assert disabled.json()['error']['code'] == 'ANALYSIS_PIPELINE_DISABLED'


@pytest.mark.asyncio
async def test_unexpected_results_failures_return_request_traced_json_envelope(
    analysis_result_seed: ResultApiSeed,
) -> None:
    class _ExplodingFacultyDirectoryService:
        async def get_faculty_directory_detail(self, **kwargs):
            del kwargs
            raise RuntimeError('boom')

    app.dependency_overrides[faculty_directory_endpoint_module.get_faculty_directory_service] = (
        lambda: _ExplodingFacultyDirectoryService()
    )
    try:
        transport = ASGITransport(app=app, raise_app_exceptions=False)
        async with AsyncClient(
            transport=transport,
            base_url='https://testserver',
        ) as api_client:
            await login_admin(api_client, analysis_result_seed.admin_context)
            response = await api_client.get(
                f'/api/v1/faculty-directory/{analysis_result_seed.faculty_context.user.id}'
            )
    finally:
        app.dependency_overrides.pop(
            faculty_directory_endpoint_module.get_faculty_directory_service,
            None,
        )

    assert response.status_code == 500, response.text
    body = response.json()
    assert body['error']['code'] == 'INTERNAL_SERVER_ERROR'
    assert (
        body['error']['message'] == 'An unexpected server error occurred. Please try again later.'
    )
    assert body['requestId']


@pytest.mark.asyncio
async def test_latest_visible_run_selection_stays_tenant_scoped_and_hides_foreign_periods(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_result_seed: ResultApiSeed,
    university_factory,
    user_factory,
    roles: dict[RoleName, Role],
) -> None:
    other_university = await university_factory(name='Result Query Foreign University')
    other_department = await _create_department(
        db_session,
        university_id=other_university.id,
        name='Foreign Result Analytics',
        short_name='FRA',
    )
    other_admin_context = await _create_role_context(
        db_session,
        university=other_university,
        role=roles[RoleName.UNIVERSITY_ADMIN],
        password='ForeignAdminPass!2',
        pin=ADMIN_PIN,
        username='foreign.result.admin',
        email='foreign.result.admin@example.edu',
        first_name='Farah',
        last_name='Admin',
    )
    other_faculty_context = await _create_role_context(
        db_session,
        university=other_university,
        role=roles[RoleName.FACULTY],
        password='ForeignFacultyPass!2',
        pin=None,
        username='foreign.result.faculty',
        email='foreign.result.faculty@example.edu',
        first_name='Felix',
        last_name='Faculty',
    )
    other_department_head_context = await _create_role_context(
        db_session,
        university=other_university,
        role=roles[RoleName.DEPARTMENT_HEAD],
        password='ForeignDeptHeadPass!2',
        pin=None,
        username='foreign.result.head',
        email='foreign.result.head@example.edu',
        first_name='Hazel',
        last_name='Head',
    )
    other_faculty_context.user.department_id = other_department.id
    other_department_head_context.user.department_id = other_department.id
    await db_session.commit()

    other_student = await user_factory(
        university=other_university,
        username='foreign.result.student',
    )
    foreign_period_id, foreign_timeframe_id = await _seed_shared_result_period(
        db_session,
        university=other_university,
        department_id=other_department.id,
        admin_user_id=other_admin_context.user.id,
        faculty_user_id=other_faculty_context.user.id,
        department_head_user_id=other_department_head_context.user.id,
        student_user=other_student,
        run_status=AnalysisRunStatus.COMPLETED,
    )

    await login_context(api_client, analysis_result_seed.faculty_context)
    latest_local = await api_client.get('/api/v1/evaluations/analysis/results/faculty/summary')
    assert latest_local.status_code == 200, latest_local.text
    latest_local_body = latest_local.json()
    assert latest_local_body['period']['period_id'] == analysis_result_seed.single_source_period_id
    assert latest_local_body['period']['run_status'] == 'completed'
    assert latest_local_body['scope']['faculty_id'] == analysis_result_seed.faculty_context.user.id

    foreign_period = await api_client.get(
        '/api/v1/evaluations/analysis/results/faculty/summary',
        params={'timeframe_id': foreign_timeframe_id},
    )
    assert foreign_period.status_code == 200, foreign_period.text
    foreign_body = foreign_period.json()
    assert foreign_body['period']['timeframe_id'] is None
    assert foreign_body['period']['period_id'] is None
    assert foreign_body['period']['run_id'] is None
    assert foreign_body['period']['period_label'] is None
    assert foreign_body['period']['school_year_label'] is None
    assert foreign_body['period']['semester'] is None
    assert foreign_body['period']['assessment_period'] is None
    assert foreign_body['period']['run_status'] is None
    assert foreign_body['period']['selection_kind'] == 'single_run'
    assert foreign_body['period']['matched_run_count'] == 0
    assert foreign_body['period']['detail_available'] is True
    assert foreign_body['period']['rollup_notice_code'] is None
    assert foreign_body['period']['rollup_notice_message'] is None
    assert foreign_body['period']['source_kind'] is None
    assert foreign_body['empty_state'] == {
        'is_empty': True,
        'reason': 'no_completed_run',
    }
    assert foreign_body['summary'] == {
        'overall_score': None,
        'quantitative_score_normalized': None,
        'qualitative_score': None,
        'score_composition': None,
        'dominant_sentiment': None,
        'low_confidence_response_count': 0,
        'partial_fallback': False,
    }
    assert foreign_body['collections'] == {
        'criterion_scores': [],
        'sentiment_distribution': [],
        'keyword_summary': [],
    }


@pytest.mark.asyncio
async def test_university_records_handles_historical_rollups_without_async_lazy_loads(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await _create_historical_timeframe_run(
        db_session,
        university_id=analysis_result_seed.university.id,
        template_period_id=analysis_result_seed.completed_period_id,
        created_by_user_id=analysis_result_seed.admin_context.user.id,
        archive_fingerprint='historical-rollup-a',
    )
    await _create_historical_timeframe_run(
        db_session,
        university_id=analysis_result_seed.university.id,
        template_period_id=analysis_result_seed.completed_period_id,
        created_by_user_id=analysis_result_seed.admin_context.user.id,
        archive_fingerprint='historical-rollup-b',
    )
    await db_session.commit()

    await login_admin(api_client, analysis_result_seed.admin_context)
    response = await api_client.get('/api/v1/evaluations/analysis/results/university/records')

    assert response.status_code == 200, response.text
    body = response.json()
    assert list(body.keys()) == ['scope', 'empty_state', 'filters', 'pagination', 'records']
    assert body['pagination']['total_items'] == 2


@pytest.mark.asyncio
async def test_department_head_ai_suggestions_endpoints_enforce_scope_and_empty_states(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_result_seed: ResultApiSeed,
) -> None:
    generator = _AISuggestionsGeneratorStub(
        AISuggestionResult(
            summary='Summary',
            key_takeaway='Key takeaway',
            confidence_percentage=82,
            strengths=[
                {'title': 'Strength 1', 'description': 'Description 1'},
                {'title': 'Strength 2', 'description': 'Description 2'},
                {'title': 'Strength 3', 'description': 'Description 3'},
            ],
            growth_areas=[
                {'title': 'Growth 1', 'description': 'Description 1'},
                {'title': 'Growth 2', 'description': 'Description 2'},
                {'title': 'Growth 3', 'description': 'Description 3'},
            ],
            suggestions=[
                {'title': 'Suggestion 1', 'description': 'Description 1'},
                {'title': 'Suggestion 2', 'description': 'Description 2'},
                {'title': 'Suggestion 3', 'description': 'Description 3'},
            ],
        )
    )
    service = DepartmentHeadAISuggestionsService(
        session=db_session,
        settings=_analysis_test_settings(
            analysis_pipeline_enabled=True,
            gemini_api_keys_ai_suggestions=['test-ai-key'],
        ),
        generator=generator,
    )
    app.dependency_overrides[ai_suggestions_endpoint_module.get_ai_suggestions_service] = (
        lambda: service
    )
    try:
        await login_context(api_client, analysis_result_seed.department_head_context)

        faculty_options = await api_client.get(
            '/api/v1/evaluations/ai-suggestions/department-head/faculty-options'
        )
        assert faculty_options.status_code == 200, faculty_options.text
        assert faculty_options.json()['items'] == [
            {
                'faculty_id': analysis_result_seed.faculty_context.user.id,
                'faculty_name': 'Faye Faculty',
            }
        ]

        readiness_success = await api_client.get(
            '/api/v1/evaluations/ai-suggestions/department-head/readiness',
            params={
                'scope': 'faculty',
                'faculty_id': analysis_result_seed.faculty_context.user.id,
                'period_id': analysis_result_seed.completed_period_id,
                'evaluator_source': 'combined',
            },
        )
        assert readiness_success.status_code == 200, readiness_success.text
        readiness_success_body = readiness_success.json()
        assert readiness_success_body['scope']['mode'] == 'faculty'
        assert (
            readiness_success_body['scope']['faculty_id']
            == analysis_result_seed.faculty_context.user.id
        )
        assert readiness_success_body['respondent_count'] > 0
        assert readiness_success_body['empty_state'] == {
            'is_empty': False,
            'reason': None,
        }
        assert len(generator.calls) == 0

        success = await api_client.post(
            '/api/v1/evaluations/ai-suggestions/department-head/generate',
            json={
                'scope': 'faculty',
                'faculty_id': analysis_result_seed.faculty_context.user.id,
                'period_id': analysis_result_seed.completed_period_id,
                'evaluator_source': 'combined',
            },
        )
        assert success.status_code == 200, success.text
        success_body = success.json()
        assert success_body['scope']['mode'] == 'faculty'
        assert success_body['scope']['faculty_id'] == analysis_result_seed.faculty_context.user.id
        assert success_body['empty_state'] == {'is_empty': False, 'reason': None}
        assert success_body['suggestion_result']['summary'] == 'Summary'
        assert success_body['saved_suggestion']['id'] > 0
        assert len(generator.calls) == 1
        prompt_payload_json = json.dumps(generator.calls[0]['prompt_payload']).lower()
        assert 'evaluator_role' not in prompt_payload_json
        assert 'analysis_response_id' not in prompt_payload_json
        assert 'response_id' not in prompt_payload_json
        assert 'author_name' not in prompt_payload_json

        readiness_unauthorized_faculty = await api_client.get(
            '/api/v1/evaluations/ai-suggestions/department-head/readiness',
            params={
                'scope': 'faculty',
                'faculty_id': analysis_result_seed.other_faculty_context.user.id,
                'period_id': analysis_result_seed.completed_period_id,
                'evaluator_source': 'combined',
            },
        )
        assert readiness_unauthorized_faculty.status_code == 404, (
            readiness_unauthorized_faculty.text
        )
        assert readiness_unauthorized_faculty.json()['error']['code'] == (
            'AI_SUGGESTIONS_FACULTY_UNAVAILABLE'
        )

        unauthorized_faculty = await api_client.post(
            '/api/v1/evaluations/ai-suggestions/department-head/generate',
            json={
                'scope': 'faculty',
                'faculty_id': analysis_result_seed.other_faculty_context.user.id,
                'period_id': analysis_result_seed.completed_period_id,
                'evaluator_source': 'combined',
            },
        )
        assert unauthorized_faculty.status_code == 404, unauthorized_faculty.text
        assert unauthorized_faculty.json()['error']['code'] == 'AI_SUGGESTIONS_FACULTY_UNAVAILABLE'

        readiness_no_completed_run = await api_client.get(
            '/api/v1/evaluations/ai-suggestions/department-head/readiness',
            params={
                'scope': 'faculty',
                'faculty_id': analysis_result_seed.faculty_context.user.id,
                'period_id': 999999,
                'evaluator_source': 'combined',
            },
        )
        assert readiness_no_completed_run.status_code == 200, readiness_no_completed_run.text
        assert readiness_no_completed_run.json()['empty_state'] == {
            'is_empty': True,
            'reason': 'no_completed_run',
        }
        assert len(generator.calls) == 1

        no_completed_run = await api_client.post(
            '/api/v1/evaluations/ai-suggestions/department-head/generate',
            json={
                'scope': 'faculty',
                'faculty_id': analysis_result_seed.faculty_context.user.id,
                'period_id': 999999,
                'evaluator_source': 'combined',
            },
        )
        assert no_completed_run.status_code == 200, no_completed_run.text
        assert no_completed_run.json()['empty_state'] == {
            'is_empty': True,
            'reason': 'no_completed_run',
        }
        assert len(generator.calls) == 1

        readiness_no_scope_results = await api_client.get(
            '/api/v1/evaluations/ai-suggestions/department-head/readiness',
            params={
                'scope': 'self',
                'period_id': analysis_result_seed.completed_period_id,
                'evaluator_source': 'combined',
            },
        )
        assert readiness_no_scope_results.status_code == 200, readiness_no_scope_results.text
        assert readiness_no_scope_results.json()['scope']['mode'] == 'self'
        assert readiness_no_scope_results.json()['empty_state'] == {
            'is_empty': True,
            'reason': 'no_scope_results',
        }
        assert len(generator.calls) == 1

        no_scope_results = await api_client.post(
            '/api/v1/evaluations/ai-suggestions/department-head/generate',
            json={
                'scope': 'self',
                'period_id': analysis_result_seed.completed_period_id,
                'evaluator_source': 'combined',
            },
        )
        assert no_scope_results.status_code == 200, no_scope_results.text
        assert no_scope_results.json()['scope']['mode'] == 'self'
        assert no_scope_results.json()['empty_state'] == {
            'is_empty': True,
            'reason': 'no_scope_results',
        }
        assert len(generator.calls) == 1

        readiness_no_results_for_filter = await api_client.get(
            '/api/v1/evaluations/ai-suggestions/department-head/readiness',
            params={
                'scope': 'faculty',
                'faculty_id': analysis_result_seed.faculty_context.user.id,
                'period_id': analysis_result_seed.single_source_period_id,
                'evaluator_source': 'department_head',
            },
        )
        assert readiness_no_results_for_filter.status_code == 200, (
            readiness_no_results_for_filter.text
        )
        assert readiness_no_results_for_filter.json()['empty_state'] == {
            'is_empty': True,
            'reason': 'no_results_for_filter',
        }
        assert len(generator.calls) == 1

        no_results_for_filter = await api_client.post(
            '/api/v1/evaluations/ai-suggestions/department-head/generate',
            json={
                'scope': 'faculty',
                'faculty_id': analysis_result_seed.faculty_context.user.id,
                'period_id': analysis_result_seed.single_source_period_id,
                'evaluator_source': 'department_head',
            },
        )
        assert no_results_for_filter.status_code == 200, no_results_for_filter.text
        assert no_results_for_filter.json()['empty_state'] == {
            'is_empty': True,
            'reason': 'no_results_for_filter',
        }
        assert len(generator.calls) == 1
    finally:
        app.dependency_overrides.pop(
            ai_suggestions_endpoint_module.get_ai_suggestions_service,
            None,
        )


@pytest.mark.asyncio
async def test_department_head_ai_suggestions_requires_department_head_role(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.faculty_context)

    response = await api_client.get(
        '/api/v1/evaluations/ai-suggestions/department-head/faculty-options'
    )

    assert response.status_code == 403, response.text
    assert response.json()['error']['code'] == 'FORBIDDEN'


@pytest.mark.asyncio
async def test_faculty_ai_suggestions_support_self_scope_and_subject_filters(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_result_seed: ResultApiSeed,
) -> None:
    generator = _AISuggestionsGeneratorStub(
        AISuggestionResult(
            summary='Faculty Summary',
            key_takeaway='Faculty Key takeaway',
            confidence_percentage=79,
            strengths=[
                {'title': 'Strength 1', 'description': 'Description 1'},
                {'title': 'Strength 2', 'description': 'Description 2'},
                {'title': 'Strength 3', 'description': 'Description 3'},
            ],
            growth_areas=[
                {'title': 'Growth 1', 'description': 'Description 1'},
                {'title': 'Growth 2', 'description': 'Description 2'},
                {'title': 'Growth 3', 'description': 'Description 3'},
            ],
            suggestions=[
                {'title': 'Suggestion 1', 'description': 'Description 1'},
                {'title': 'Suggestion 2', 'description': 'Description 2'},
                {'title': 'Suggestion 3', 'description': 'Description 3'},
            ],
        )
    )
    service = FacultyAISuggestionsService(
        session=db_session,
        settings=_analysis_test_settings(
            analysis_pipeline_enabled=True,
            gemini_api_keys_ai_suggestions=['test-ai-key'],
        ),
        generator=generator,
    )
    app.dependency_overrides[ai_suggestions_endpoint_module.get_faculty_ai_suggestions_service] = (
        lambda: service
    )
    try:
        await login_context(api_client, analysis_result_seed.faculty_context)
        subject_id = await db_session.scalar(
            select(EvaluationAnalysisSubjectQuantitativeAccumulator.subject_id).where(
                EvaluationAnalysisSubjectQuantitativeAccumulator.period_id
                == analysis_result_seed.completed_period_id,
                EvaluationAnalysisSubjectQuantitativeAccumulator.faculty_id
                == analysis_result_seed.faculty_context.user.id,
            )
        )
        assert subject_id is not None

        readiness_success = await api_client.get(
            '/api/v1/evaluations/ai-suggestions/faculty/readiness',
            params={
                'period_id': analysis_result_seed.completed_period_id,
                'subject_id': int(subject_id),
                'evaluator_source': 'combined',
            },
        )
        assert readiness_success.status_code == 200, readiness_success.text
        readiness_success_body = readiness_success.json()
        assert readiness_success_body['scope']['mode'] == 'self'
        assert (
            readiness_success_body['scope']['faculty_id']
            == analysis_result_seed.faculty_context.user.id
        )
        assert readiness_success_body['selected_subject']['subject_id'] == int(subject_id)
        assert readiness_success_body['respondent_count'] > 0
        assert readiness_success_body['empty_state'] == {
            'is_empty': False,
            'reason': None,
        }
        assert len(generator.calls) == 0

        success = await api_client.post(
            '/api/v1/evaluations/ai-suggestions/faculty/generate',
            json={
                'period_id': analysis_result_seed.completed_period_id,
                'subject_id': int(subject_id),
                'evaluator_source': 'combined',
            },
        )
        assert success.status_code == 200, success.text
        success_body = success.json()
        assert success_body['scope']['mode'] == 'self'
        assert success_body['scope']['faculty_id'] == analysis_result_seed.faculty_context.user.id
        assert success_body['selected_subject']['subject_id'] == int(subject_id)
        assert success_body['empty_state'] == {'is_empty': False, 'reason': None}
        assert success_body['suggestion_result']['summary'] == 'Faculty Summary'
        assert success_body['saved_suggestion']['id'] > 0
        assert len(generator.calls) == 1
        prompt_payload_json = json.dumps(generator.calls[0]['prompt_payload']).lower()
        assert 'evaluator_role' not in prompt_payload_json
        assert 'analysis_response_id' not in prompt_payload_json
        assert 'response_id' not in prompt_payload_json
        assert 'author_name' not in prompt_payload_json

        readiness_no_completed_run = await api_client.get(
            '/api/v1/evaluations/ai-suggestions/faculty/readiness',
            params={
                'period_id': 999999,
                'evaluator_source': 'combined',
            },
        )
        assert readiness_no_completed_run.status_code == 200, readiness_no_completed_run.text
        assert readiness_no_completed_run.json()['empty_state'] == {
            'is_empty': True,
            'reason': 'no_completed_run',
        }
        assert len(generator.calls) == 1

        no_completed_run = await api_client.post(
            '/api/v1/evaluations/ai-suggestions/faculty/generate',
            json={
                'period_id': 999999,
                'evaluator_source': 'combined',
            },
        )
        assert no_completed_run.status_code == 200, no_completed_run.text
        assert no_completed_run.json()['empty_state'] == {
            'is_empty': True,
            'reason': 'no_completed_run',
        }
        assert len(generator.calls) == 1

        readiness_no_results_for_filter = await api_client.get(
            '/api/v1/evaluations/ai-suggestions/faculty/readiness',
            params={
                'period_id': analysis_result_seed.single_source_period_id,
                'evaluator_source': 'department_head',
            },
        )
        assert readiness_no_results_for_filter.status_code == 200, (
            readiness_no_results_for_filter.text
        )
        assert readiness_no_results_for_filter.json()['empty_state'] == {
            'is_empty': True,
            'reason': 'no_results_for_filter',
        }
        assert len(generator.calls) == 1

        no_results_for_filter = await api_client.post(
            '/api/v1/evaluations/ai-suggestions/faculty/generate',
            json={
                'period_id': analysis_result_seed.single_source_period_id,
                'evaluator_source': 'department_head',
            },
        )
        assert no_results_for_filter.status_code == 200, no_results_for_filter.text
        assert no_results_for_filter.json()['empty_state'] == {
            'is_empty': True,
            'reason': 'no_results_for_filter',
        }
        assert len(generator.calls) == 1

        readiness_invalid_subject = await api_client.get(
            '/api/v1/evaluations/ai-suggestions/faculty/readiness',
            params={
                'period_id': analysis_result_seed.completed_period_id,
                'subject_id': 999999,
                'evaluator_source': 'combined',
            },
        )
        assert readiness_invalid_subject.status_code == 404, readiness_invalid_subject.text
        assert readiness_invalid_subject.json()['error']['code'] == (
            'AI_SUGGESTIONS_SUBJECT_UNAVAILABLE'
        )

        invalid_subject = await api_client.post(
            '/api/v1/evaluations/ai-suggestions/faculty/generate',
            json={
                'period_id': analysis_result_seed.completed_period_id,
                'subject_id': 999999,
                'evaluator_source': 'combined',
            },
        )
        assert invalid_subject.status_code == 404, invalid_subject.text
        assert invalid_subject.json()['error']['code'] == 'AI_SUGGESTIONS_SUBJECT_UNAVAILABLE'
    finally:
        app.dependency_overrides.pop(
            ai_suggestions_endpoint_module.get_faculty_ai_suggestions_service,
            None,
        )


@pytest.mark.asyncio
async def test_faculty_ai_suggestions_requires_faculty_role(
    api_client: AsyncClient,
    analysis_result_seed: ResultApiSeed,
) -> None:
    await login_context(api_client, analysis_result_seed.department_head_context)

    response = await api_client.post(
        '/api/v1/evaluations/ai-suggestions/faculty/generate',
        json={
            'period_id': analysis_result_seed.completed_period_id,
            'evaluator_source': 'combined',
        },
    )

    assert response.status_code == 403, response.text
    assert response.json()['error']['code'] == 'FORBIDDEN'


@pytest.mark.asyncio
async def test_faculty_ai_suggestions_saved_runs_support_archive_delete_and_export(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_result_seed: ResultApiSeed,
) -> None:
    generator = _AISuggestionsGeneratorStub(
        AISuggestionResult(
            summary='Faculty Summary',
            key_takeaway='Faculty Key takeaway',
            confidence_percentage=79,
            strengths=[
                {'title': 'Strength 1', 'description': 'Description 1'},
                {'title': 'Strength 2', 'description': 'Description 2'},
                {'title': 'Strength 3', 'description': 'Description 3'},
            ],
            growth_areas=[
                {'title': 'Growth 1', 'description': 'Description 1'},
                {'title': 'Growth 2', 'description': 'Description 2'},
                {'title': 'Growth 3', 'description': 'Description 3'},
            ],
            suggestions=[
                {'title': 'Suggestion 1', 'description': 'Description 1'},
                {'title': 'Suggestion 2', 'description': 'Description 2'},
                {'title': 'Suggestion 3', 'description': 'Description 3'},
            ],
        )
    )
    service = FacultyAISuggestionsService(
        session=db_session,
        settings=_analysis_test_settings(
            analysis_pipeline_enabled=True,
            ai_suggestions_generate_rate_limit='100/minute',
            gemini_api_keys_ai_suggestions=['test-ai-key'],
        ),
        generator=generator,
    )
    app.dependency_overrides[ai_suggestions_endpoint_module.get_faculty_ai_suggestions_service] = (
        lambda: service
    )
    try:
        await login_context(api_client, analysis_result_seed.faculty_context)
        subject_id = await db_session.scalar(
            select(EvaluationAnalysisSubjectQuantitativeAccumulator.subject_id).where(
                EvaluationAnalysisSubjectQuantitativeAccumulator.period_id
                == analysis_result_seed.completed_period_id,
                EvaluationAnalysisSubjectQuantitativeAccumulator.faculty_id
                == analysis_result_seed.faculty_context.user.id,
            )
        )
        assert subject_id is not None

        first = await api_client.post(
            '/api/v1/evaluations/ai-suggestions/faculty/generate',
            json={
                'period_id': analysis_result_seed.completed_period_id,
                'subject_id': int(subject_id),
                'evaluator_source': 'combined',
            },
        )
        assert first.status_code == 200, first.text
        first_body = first.json()
        first_run_id = int(first_body['saved_suggestion']['id'])

        duplicate = await api_client.post(
            '/api/v1/evaluations/ai-suggestions/faculty/generate',
            json={
                'period_id': analysis_result_seed.completed_period_id,
                'subject_id': int(subject_id),
                'evaluator_source': 'combined',
            },
        )
        assert duplicate.status_code == 409, duplicate.text
        duplicate_body = duplicate.json()
        assert duplicate_body['error']['code'] == 'AI_SUGGESTIONS_DUPLICATE_FILTER_EXISTS'
        assert duplicate_body['error']['meta']['saved_run_id'] == first_run_id

        regenerated = await api_client.post(
            '/api/v1/evaluations/ai-suggestions/faculty/generate',
            json={
                'period_id': analysis_result_seed.completed_period_id,
                'subject_id': int(subject_id),
                'evaluator_source': 'combined',
                'confirm_regenerate': True,
            },
        )
        assert regenerated.status_code == 200, regenerated.text
        regenerated_body = regenerated.json()
        regenerated_run_id = int(regenerated_body['saved_suggestion']['id'])
        assert regenerated_run_id != first_run_id

        list_response = await api_client.get('/api/v1/evaluations/ai-suggestions/faculty/runs')
        assert list_response.status_code == 200, list_response.text
        list_body = list_response.json()
        assert list_body['pagination']['total_items'] == 2
        assert {item['id'] for item in list_body['data']} == {
            first_run_id,
            regenerated_run_id,
        }

        detail_response = await api_client.get(
            f'/api/v1/evaluations/ai-suggestions/faculty/runs/{first_run_id}'
        )
        assert detail_response.status_code == 200, detail_response.text
        detail_body = detail_response.json()
        assert detail_body['model_name'] == 'gemini-test'
        assert detail_body['suggestion_result']['key_takeaway'] == 'Faculty Key takeaway'

        delete_active = await api_client.delete(
            f'/api/v1/evaluations/ai-suggestions/faculty/runs/{regenerated_run_id}'
        )
        assert delete_active.status_code == 409, delete_active.text
        assert delete_active.json()['error']['code'] == 'AI_SUGGESTIONS_DELETE_REQUIRES_ARCHIVE'

        export_response = await api_client.get(
            f'/api/v1/evaluations/ai-suggestions/faculty/runs/{first_run_id}/export/pdf'
        )
        assert export_response.status_code == 200, export_response.text
        assert export_response.headers['content-type'].startswith('application/pdf')
        pdf_text = ''.join(
            page.extract_text() or ''
            for page in PdfReader(io.BytesIO(export_response.content)).pages
        )
        assert 'AI Suggestions' in pdf_text
        assert 'Faculty Key takeaway' in pdf_text

        archive_response = await api_client.post(
            f'/api/v1/evaluations/ai-suggestions/faculty/runs/{first_run_id}/archive'
        )
        assert archive_response.status_code == 200, archive_response.text
        archive_body = archive_response.json()
        assert archive_body['status'] == 'archived'
        assert archive_body['can_delete'] is True

        delete_response = await api_client.delete(
            f'/api/v1/evaluations/ai-suggestions/faculty/runs/{first_run_id}'
        )
        assert delete_response.status_code == 204, delete_response.text

        remaining = await db_session.scalars(
            select(EvaluationAISuggestionRun.id).where(
                EvaluationAISuggestionRun.generated_by_user_id
                == analysis_result_seed.faculty_context.user.id
            )
        )
        assert set(remaining.all()) == {regenerated_run_id}
    finally:
        app.dependency_overrides.pop(
            ai_suggestions_endpoint_module.get_faculty_ai_suggestions_service,
            None,
        )


@pytest.mark.asyncio
async def test_department_head_ai_suggestions_saved_runs_support_scope_filters_and_delete_rules(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_result_seed: ResultApiSeed,
) -> None:
    generator = _AISuggestionsGeneratorStub(
        AISuggestionResult(
            summary='Summary',
            key_takeaway='Key takeaway',
            confidence_percentage=82,
            strengths=[
                {'title': 'Strength 1', 'description': 'Description 1'},
                {'title': 'Strength 2', 'description': 'Description 2'},
                {'title': 'Strength 3', 'description': 'Description 3'},
            ],
            growth_areas=[
                {'title': 'Growth 1', 'description': 'Description 1'},
                {'title': 'Growth 2', 'description': 'Description 2'},
                {'title': 'Growth 3', 'description': 'Description 3'},
            ],
            suggestions=[
                {'title': 'Suggestion 1', 'description': 'Description 1'},
                {'title': 'Suggestion 2', 'description': 'Description 2'},
                {'title': 'Suggestion 3', 'description': 'Description 3'},
            ],
        )
    )
    service = DepartmentHeadAISuggestionsService(
        session=db_session,
        settings=_analysis_test_settings(
            analysis_pipeline_enabled=True,
            ai_suggestions_generate_rate_limit='100/minute',
            gemini_api_keys_ai_suggestions=['test-ai-key'],
        ),
        generator=generator,
    )
    app.dependency_overrides[ai_suggestions_endpoint_module.get_ai_suggestions_service] = (
        lambda: service
    )
    try:
        await login_context(api_client, analysis_result_seed.department_head_context)

        faculty_run = await api_client.post(
            '/api/v1/evaluations/ai-suggestions/department-head/generate',
            json={
                'scope': 'faculty',
                'faculty_id': analysis_result_seed.faculty_context.user.id,
                'period_id': analysis_result_seed.completed_period_id,
                'evaluator_source': 'combined',
            },
        )
        assert faculty_run.status_code == 200, faculty_run.text
        faculty_run_body = faculty_run.json()
        faculty_run_id = int(faculty_run_body['saved_suggestion']['id'])
        period_meta = AnalysisResultPeriodMetadata.model_validate(faculty_run_body['period'])

        self_scope_run = await service._save_generated_run(
            actor_role=AISuggestionActorRole.DEPARTMENT_HEAD,
            generated_by_user_id=int(analysis_result_seed.department_head_context.user.id),
            generated_for_user_id=int(analysis_result_seed.department_head_context.user.id),
            university_id=int(analysis_result_seed.university.id),
            scope_mode=SavedRunScopeMode.SELF,
            period_id=analysis_result_seed.completed_period_id,
            timeframe_id=period_meta.timeframe_id,
            analysis_run_id=int(period_meta.run_id or 0),
            subject_id=None,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            filter_fingerprint='dept-head-self-scope-test-run',
            filter_context_label='Self · AY 2025 - 2026 · 1st Semester · midterm',
            respondent_count=12,
            scope=DepartmentHeadAISuggestionsScopeMetadata(
                mode=AISuggestionScopeMode.SELF,
                faculty_id=int(analysis_result_seed.department_head_context.user.id),
                faculty_name=(
                    f'{analysis_result_seed.department_head_context.user.first_name} '
                    f'{analysis_result_seed.department_head_context.user.last_name}'
                ),
            ),
            period=period_meta,
            selected_subject=None,
            suggestion_result=generator.result,
        )
        assert self_scope_run.id > 0

        all_runs = await api_client.get('/api/v1/evaluations/ai-suggestions/department-head/runs')
        assert all_runs.status_code == 200, all_runs.text
        assert all_runs.json()['pagination']['total_items'] == 2

        self_only = await api_client.get(
            '/api/v1/evaluations/ai-suggestions/department-head/runs',
            params={'scope': 'self'},
        )
        assert self_only.status_code == 200, self_only.text
        assert len(self_only.json()['data']) == 1
        assert self_only.json()['data'][0]['scope']['mode'] == 'self'

        faculty_only = await api_client.get(
            '/api/v1/evaluations/ai-suggestions/department-head/runs',
            params={'scope': 'faculty'},
        )
        assert faculty_only.status_code == 200, faculty_only.text
        assert len(faculty_only.json()['data']) == 1
        assert faculty_only.json()['data'][0]['scope']['mode'] == 'faculty'

        delete_active = await api_client.delete(
            f'/api/v1/evaluations/ai-suggestions/department-head/runs/{faculty_run_id}'
        )
        assert delete_active.status_code == 409, delete_active.text
        assert delete_active.json()['error']['code'] == 'AI_SUGGESTIONS_DELETE_REQUIRES_ARCHIVE'

        archive_response = await api_client.post(
            f'/api/v1/evaluations/ai-suggestions/department-head/runs/{faculty_run_id}/archive'
        )
        assert archive_response.status_code == 200, archive_response.text
        assert archive_response.json()['status'] == 'archived'

        archived_filter = await api_client.get(
            '/api/v1/evaluations/ai-suggestions/department-head/runs',
            params={'status': 'archived'},
        )
        assert archived_filter.status_code == 200, archived_filter.text
        assert archived_filter.json()['pagination']['total_items'] == 1

        delete_response = await api_client.delete(
            f'/api/v1/evaluations/ai-suggestions/department-head/runs/{faculty_run_id}'
        )
        assert delete_response.status_code == 204, delete_response.text
    finally:
        app.dependency_overrides.pop(
            ai_suggestions_endpoint_module.get_ai_suggestions_service,
            None,
        )
