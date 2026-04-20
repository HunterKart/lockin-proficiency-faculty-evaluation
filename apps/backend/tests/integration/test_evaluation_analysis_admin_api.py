from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import app.api.v1.endpoints.evaluations_analysis as analysis_endpoint_module
import app.services.evaluations.analysis_alerts as analysis_alerts_module
import pytest
from app.models.academic import (
    SchoolTerm,
    SchoolYear,
    Subject,
    SubjectOffering,
    SubjectType,
)
from app.models.audit_log import AuditLog
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationSubmission,
    EvaluationSubmissionItem,
    EvaluationTask,
    IntendedEvaluator,
    PeriodState,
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
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisRun,
    EvaluationAnalysisTimeframe,
    EvaluationFacultyResult,
)
from app.models.historical_evaluations import (
    HistoricalEvaluationArchive,
    HistoricalEvaluationSourceKind,
)
from app.models.notification import Notification
from app.models.role import Role, RoleName
from app.models.university import University
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from tests.api.conftest import (
    ADMIN_PIN,
    AdminContext,
    _create_context_user,
    login_admin,
)
from tests.integration.test_evaluation_analysis_runs import (
    _analysis_test_settings,
    _create_template_version,
)

pytestmark = pytest.mark.asyncio


async def _create_live_timeframe(
    db_session: AsyncSession,
    *,
    period: EvaluationPeriod,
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


@pytest.fixture(autouse=True)
def _enable_analysis_admin_api(monkeypatch) -> None:
    monkeypatch.setattr(
        analysis_endpoint_module,
        'get_settings',
        lambda: _analysis_test_settings(analysis_pipeline_enabled=True),
    )


@pytest.fixture
async def analysis_admin_context(
    db_session: AsyncSession,
    university_factory,
    roles: dict[RoleName, Role],
) -> AdminContext:
    university = await university_factory(name='Analysis Admin University')
    return await _create_context_user(
        db_session,
        university=university,
        role=roles[RoleName.UNIVERSITY_ADMIN],
        password='SecurePass!2',
        pin=ADMIN_PIN,
        username='analysis.admin',
        email='analysis.admin@example.edu',
        first_name='Anika',
        last_name='Admin',
    )


@pytest.fixture
async def faculty_analysis_context(
    db_session: AsyncSession,
    university_factory,
    roles: dict[RoleName, Role],
) -> AdminContext:
    university = await university_factory(name='Analysis Faculty University')
    return await _create_context_user(
        db_session,
        university=university,
        role=roles[RoleName.FACULTY],
        password='FacultyPass!2',
        pin=None,
        username='analysis.faculty',
        email='analysis.faculty@example.edu',
        first_name='Faye',
        last_name='Faculty',
    )


async def _seed_run(
    db_session: AsyncSession,
    *,
    university: University,
    creator_id: int,
    status: AnalysisRunStatus,
    batch_count: int,
    batches_completed: int,
    batches_skipped: int,
    error_summary: list[dict] | None = None,
    assessment_period: str = 'midterm',
    school_year_label: str = 'AY 2025 - 2026',
    semester: str = '1st Semester',
    triggered_at: datetime | None = None,
    source_record_count: int = 0,
) -> tuple[EvaluationPeriod, EvaluationAnalysisRun]:
    reference_time = triggered_at or datetime.now(tz=UTC)
    period = EvaluationPeriod(
        university_id=university.id,
        term_id=1,
        modality_id=2,
        assessment_period=assessment_period,
        state=PeriodState.ENDED,
        start_at=reference_time - timedelta(days=7),
        end_at=reference_time - timedelta(days=1),
        template_mode=TemplateMode.SHARED,
        notification_enabled=False,
        created_by=creator_id,
        updated_by=creator_id,
        summary_snapshot={
            'school_year_label': school_year_label,
            'semester': semester,
            'assessment_period': assessment_period,
            'assessment_period_label': 'Midterm' if assessment_period == 'midterm' else 'Final',
        },
    )
    db_session.add(period)
    await db_session.flush()
    timeframe = await _create_live_timeframe(db_session, period=period)

    run = EvaluationAnalysisRun(
        period_id=period.id,
        timeframe_id=timeframe.id,
        status=status,
        batch_size=2,
        batch_count=batch_count,
        source_record_count=source_record_count,
        batches_completed=batches_completed,
        batches_skipped=batches_skipped,
        no_responses=False,
        error_summary=error_summary,
        triggered_at=reference_time - timedelta(hours=1),
        started_at=reference_time - timedelta(minutes=55),
        completed_at=reference_time - timedelta(minutes=5),
    )
    db_session.add(run)
    await db_session.flush()
    return period, run


async def _seed_run_volume_records(
    db_session: AsyncSession,
    *,
    university: University,
    period: EvaluationPeriod,
    run: EvaluationAnalysisRun,
    evaluation_template_factory,
    user_factory,
    submission_count: int = 2,
    qualitative_response_count: int = 2,
) -> None:
    template = await evaluation_template_factory(
        university=university,
        intended=IntendedEvaluator.SHARED,
    )
    template_version, question_ids = await _create_template_version(db_session, template=template)
    open_ended_question_id = question_ids[-1]

    faculty = await user_factory(
        university=university,
        username=f'analysis.admin-api.faculty.{run.id}',
    )
    subject = Subject(
        university_id=university.id,
        subject_name_abbreviated=f'ANA{run.id}',
        subject_full_name=f'Analysis Admin Subject {run.id}',
    )
    db_session.add(subject)
    await db_session.flush()

    offering = SubjectOffering(
        university_id=university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=period.term_id,
        modality_id=period.modality_id,
        edp_code=f'ANA-ADMIN-{run.id}',
        subject_type=SubjectType.STANDARD,
    )
    db_session.add(offering)
    await db_session.flush()

    submission_ids: list[int] = []
    submission_item_ids: list[int] = []
    for index in range(submission_count):
        evaluator = await user_factory(
            university=university,
            username=f'analysis.admin-api.student.{run.id}.{index}',
        )
        task = EvaluationTask(
            period_id=period.id,
            template_id=template.id,
            template_version_id=template_version.id,
            evaluator_id=evaluator.id,
            evaluator_role=IntendedEvaluator.STUDENT,
            faculty_id=faculty.id,
            identity_key=f'subject_offering:{offering.id}:{index}',
            subject_id=subject.id,
            subject_offering_id=offering.id,
            status=TaskStatus.SUBMITTED,
            due_at=period.end_at,
            submitted_at=period.end_at,
        )
        db_session.add(task)
        await db_session.flush()

        submission = EvaluationSubmission(
            task_id=task.id,
            template_version_id=template_version.id,
            period_id=period.id,
            evaluator_id=evaluator.id,
            evaluator_role=IntendedEvaluator.STUDENT,
            faculty_id=faculty.id,
            subject_id=subject.id,
            subject_offering_id=offering.id,
            submitted_at=period.end_at,
        )
        db_session.add(submission)
        await db_session.flush()
        submission_ids.append(submission.id)

        submission_item = EvaluationSubmissionItem(
            submission_id=submission.id,
            template_question_id=open_ended_question_id,
            question_prompt='General feedback',
            criterion_title=None,
            response_type=QuestionType.OPEN_ENDED,
            text_value=f'Qualitative response {index} for run {run.id}',
        )
        db_session.add(submission_item)
        await db_session.flush()
        submission_item_ids.append(submission_item.id)

    db_session.add(
        EvaluationAnalysisBatch(
            run_id=run.id,
            batch_index=0,
            status=AnalysisBatchStatus.COMPLETED,
            response_id_start=min(submission_ids),
            response_id_end=max(submission_ids),
        )
    )

    for index in range(min(qualitative_response_count, len(submission_ids))):
        db_session.add(
            EvaluationAnalysisQualitativeResponse(
                run_id=run.id,
                period_id=period.id,
                response_id=submission_ids[index],
                submission_item_id=submission_item_ids[index],
                template_question_id=open_ended_question_id,
                faculty_id=faculty.id,
                subject_id=subject.id,
                subject_offering_id=offering.id,
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                raw_text=f'Qualitative response {index} for run {run.id}',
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
            )
        )
    run.source_record_count = submission_count


async def _load_run_with_alert_context(
    db_session: AsyncSession,
    *,
    run_id: int,
) -> EvaluationAnalysisRun:
    result = await db_session.execute(
        select(EvaluationAnalysisRun)
        .options(
            selectinload(EvaluationAnalysisRun.batches),
            selectinload(EvaluationAnalysisRun.period)
            .selectinload(EvaluationPeriod.term)
            .selectinload(SchoolTerm.school_year),
        )
        .where(EvaluationAnalysisRun.id == run_id)
    )
    return result.scalar_one()


@pytest.mark.asyncio
async def test_admin_run_list_and_detail_return_real_metadata(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_admin_context: AdminContext,
    evaluation_template_factory,
    user_factory,
) -> None:
    _, failed_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.FAILED,
        batch_count=2,
        batches_completed=1,
        batches_skipped=1,
        error_summary=[{'code': 'analysis_enqueue_failed'}],
    )
    completed_period, completed_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.COMPLETED,
        batch_count=1,
        batches_completed=1,
        batches_skipped=0,
        assessment_period='final',
        semester='2nd Semester',
    )
    _, partial_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.COMPLETED_PARTIAL,
        batch_count=2,
        batches_completed=1,
        batches_skipped=1,
        error_summary=[{'code': 'ANALYSIS_BATCH_TRANSIENT_FAILURE'}],
    )
    await _seed_run_volume_records(
        db_session,
        university=analysis_admin_context.university,
        period=completed_period,
        run=completed_run,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
    )
    db_session.add_all(
        [
            EvaluationAnalysisBatch(
                run_id=partial_run.id,
                batch_index=0,
                status=AnalysisBatchStatus.COMPLETED,
                response_id_start=1,
                response_id_end=1,
            ),
            EvaluationAnalysisBatch(
                run_id=partial_run.id,
                batch_index=1,
                status=AnalysisBatchStatus.SKIPPED,
                response_id_start=2,
                response_id_end=2,
                error_summary={'code': 'ANALYSIS_BATCH_TRANSIENT_FAILURE'},
            ),
        ]
    )
    await db_session.commit()

    await login_admin(api_client, analysis_admin_context)

    list_response = await api_client.get('/api/v1/evaluations/analysis/runs')
    assert list_response.status_code == 200, list_response.text
    list_body = list_response.json()
    assert list_body['pagination']['total_items'] == 3
    assert list_body['filters'] == {
        'school_year_labels': ['AY 2025 - 2026'],
        'semesters': ['1st Semester', '2nd Semester'],
    }
    returned_statuses = {item['id']: item['status'] for item in list_body['data']}
    assert returned_statuses == {
        partial_run.id: 'completed_partial',
        completed_run.id: 'completed',
        failed_run.id: 'failed',
    }
    completed_list_item = next(item for item in list_body['data'] if item['id'] == completed_run.id)
    assert completed_list_item['submission_count'] == 2
    assert completed_list_item['qualitative_response_count'] == 2

    detail_response = await api_client.get(f'/api/v1/evaluations/analysis/runs/{partial_run.id}')
    assert detail_response.status_code == 200, detail_response.text
    detail_body = detail_response.json()
    assert detail_body['id'] == partial_run.id
    assert detail_body['status'] == 'completed_partial'
    assert detail_body['has_incomplete_results_warning'] is True
    assert detail_body['batch_summary'] == {
        'total': 2,
        'pending': 0,
        'in_progress': 0,
        'completed': 1,
        'skipped': 1,
        'failed': 0,
    }
    assert detail_body['error_count'] == 1
    assert detail_body['can_rerun'] is False
    assert detail_body['requires_explicit_escalation'] is True
    assert detail_body['school_year_label'] == 'AY 2025 - 2026'
    assert detail_body['semester'] == '1st Semester'
    assert detail_body['assessment_period'] == 'midterm'

    completed_detail_response = await api_client.get(
        f'/api/v1/evaluations/analysis/runs/{completed_run.id}'
    )
    assert completed_detail_response.status_code == 200, completed_detail_response.text
    completed_detail_body = completed_detail_response.json()
    assert completed_detail_body['submission_count'] == 2
    assert completed_detail_body['qualitative_response_count'] == 2
    assert completed_detail_body['assessment_period'] == 'final'
    assert completed_detail_body['semester'] == '2nd Semester'


@pytest.mark.asyncio
async def test_admin_run_list_supports_search_filters_and_filtered_pagination(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_admin_context: AdminContext,
) -> None:
    reference_time = datetime.now(tz=UTC)
    await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.FAILED,
        batch_count=1,
        batches_completed=0,
        batches_skipped=1,
        assessment_period='midterm',
        school_year_label='AY 2025 - 2026',
        semester='1st Semester',
        triggered_at=reference_time - timedelta(hours=1),
    )
    _, summer_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.COMPLETED,
        batch_count=1,
        batches_completed=1,
        batches_skipped=0,
        assessment_period='final',
        school_year_label='AY 2025 - 2026',
        semester='Summer',
        triggered_at=reference_time - timedelta(hours=2),
    )
    _, target_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.COMPLETED,
        batch_count=1,
        batches_completed=1,
        batches_skipped=0,
        assessment_period='final',
        school_year_label='AY 2026 - 2027',
        semester='1st Semester',
        triggered_at=reference_time - timedelta(hours=3),
    )
    await db_session.commit()

    await login_admin(api_client, analysis_admin_context)

    filtered_response = await api_client.get(
        '/api/v1/evaluations/analysis/runs',
        params={
            'search': '2026 - 2027',
            'school_year_label': 'AY 2026 - 2027',
            'semester': '1st Semester',
            'assessment_period': 'final',
            'status': 'completed',
            'page': 1,
            'page_size': 1,
        },
    )
    assert filtered_response.status_code == 200, filtered_response.text
    filtered_body = filtered_response.json()
    assert filtered_body['pagination'] == {
        'page': 1,
        'page_size': 1,
        'total_items': 1,
        'total_pages': 1,
    }
    assert [item['id'] for item in filtered_body['data']] == [target_run.id]
    assert filtered_body['filters'] == {
        'school_year_labels': ['AY 2025 - 2026', 'AY 2026 - 2027'],
        'semesters': ['1st Semester', 'Summer'],
    }

    paged_response = await api_client.get(
        '/api/v1/evaluations/analysis/runs',
        params={'status': 'completed', 'page': 2, 'page_size': 1},
    )
    assert paged_response.status_code == 200, paged_response.text
    paged_body = paged_response.json()
    assert paged_body['pagination'] == {
        'page': 2,
        'page_size': 1,
        'total_items': 2,
        'total_pages': 2,
    }
    assert [item['id'] for item in paged_body['data']] == [target_run.id]
    assert summer_run.id != target_run.id


@pytest.mark.asyncio
async def test_admin_run_list_and_detail_use_persisted_source_record_counts(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_admin_context: AdminContext,
) -> None:
    _, cached_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.COMPLETED,
        batch_count=1,
        batches_completed=1,
        batches_skipped=0,
        assessment_period='final',
        semester='2nd Semester',
        source_record_count=9,
    )
    await db_session.commit()

    await login_admin(api_client, analysis_admin_context)

    list_response = await api_client.get('/api/v1/evaluations/analysis/runs')
    assert list_response.status_code == 200, list_response.text
    list_body = list_response.json()
    cached_list_item = next(item for item in list_body['data'] if item['id'] == cached_run.id)
    assert cached_list_item['submission_count'] == 9
    assert cached_list_item['qualitative_response_count'] == 0

    detail_response = await api_client.get(f'/api/v1/evaluations/analysis/runs/{cached_run.id}')
    assert detail_response.status_code == 200, detail_response.text
    detail_body = detail_response.json()
    assert detail_body['submission_count'] == 9
    assert detail_body['qualitative_response_count'] == 0


@pytest.mark.asyncio
async def test_rerun_succeeds_only_for_failed_runs_and_completed_is_rejected(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_admin_context: AdminContext,
    monkeypatch,
) -> None:
    _, failed_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.FAILED,
        batch_count=1,
        batches_completed=0,
        batches_skipped=1,
    )
    _, completed_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.COMPLETED,
        batch_count=1,
        batches_completed=1,
        batches_skipped=0,
    )
    await db_session.commit()

    queued_period_ids: list[int] = []

    def _capture_queue(*, period_id: int, request_id: str | None = None) -> str:
        _ = request_id
        queued_period_ids.append(period_id)
        return f'analysis-job-{period_id}'

    monkeypatch.setattr(analysis_endpoint_module, 'queue_period_analysis_job', _capture_queue)

    await login_admin(api_client, analysis_admin_context)

    rerun_response = await api_client.post(
        f'/api/v1/evaluations/analysis/runs/{failed_run.id}/rerun'
    )
    assert rerun_response.status_code == 202, rerun_response.text
    rerun_body = rerun_response.json()
    assert rerun_body['run']['id'] == failed_run.id
    assert rerun_body['run']['status'] == 'pending'

    await db_session.refresh(failed_run)
    assert failed_run.status is AnalysisRunStatus.PENDING
    assert queued_period_ids == [failed_run.period_id]

    completed_response = await api_client.post(
        f'/api/v1/evaluations/analysis/runs/{completed_run.id}/rerun'
    )
    assert completed_response.status_code == 409, completed_response.text
    assert completed_response.json()['error'] == {
        'code': 'ANALYSIS_RUN_RERUN_NOT_ALLOWED',
        'message': 'Only failed analysis runs can be re-triggered.',
        'meta': {'status': 'completed'},
    }


@pytest.mark.asyncio
async def test_partial_escalation_is_auditable_and_alerts_create_side_effects(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_admin_context: AdminContext,
    monkeypatch,
) -> None:
    _, failed_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.FAILED,
        batch_count=1,
        batches_completed=0,
        batches_skipped=1,
        error_summary=[{'code': 'analysis_enqueue_failed'}],
    )
    _, partial_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.COMPLETED_PARTIAL,
        batch_count=2,
        batches_completed=1,
        batches_skipped=1,
        error_summary=[{'code': 'ANALYSIS_BATCH_TRANSIENT_FAILURE'}],
    )
    await db_session.commit()

    queued_emails: list[dict[str, object]] = []

    def _capture_enqueue_email_job(*args, **kwargs):
        queued_emails.append({'args': args, 'kwargs': kwargs})
        return f'email-job-{len(queued_emails)}'

    monkeypatch.setattr(analysis_alerts_module, 'enqueue_email_job', _capture_enqueue_email_job)

    alert_service = analysis_alerts_module.EvaluationAnalysisAlertService(
        session=db_session,
        settings=_analysis_test_settings(analysis_pipeline_enabled=True),
    )
    loaded_failed_run = await _load_run_with_alert_context(db_session, run_id=failed_run.id)
    loaded_partial_run = await _load_run_with_alert_context(db_session, run_id=partial_run.id)
    await alert_service.dispatch_run_alert(run=loaded_failed_run, request_id='failed-alert')
    await alert_service.dispatch_run_alert(run=loaded_partial_run, request_id='partial-alert')
    await db_session.commit()

    notification_count = int(
        await db_session.scalar(
            select(func.count(Notification.id)).where(
                Notification.recipient_id == analysis_admin_context.user.id
            )
        )
        or 0
    )
    assert notification_count == 2
    assert len(queued_emails) == 2

    await login_admin(api_client, analysis_admin_context)
    escalate_response = await api_client.post(
        f'/api/v1/evaluations/analysis/runs/{partial_run.id}/escalate-to-failed'
    )
    assert escalate_response.status_code == 200, escalate_response.text
    assert escalate_response.json()['run']['id'] == partial_run.id
    assert escalate_response.json()['run']['status'] == 'failed'

    await db_session.refresh(partial_run)
    assert partial_run.status is AnalysisRunStatus.FAILED
    assert partial_run.error_summary[-1]['stage'] == 'admin_escalation'
    assert partial_run.error_summary[-1]['code'] == 'analysis_run_escalated_to_failed'

    action_types = (
        (
            await db_session.execute(
                select(Notification.action_type).where(
                    Notification.recipient_id == analysis_admin_context.user.id
                )
            )
        )
        .scalars()
        .all()
    )
    assert action_types.count('EVALUATION_ANALYSIS_RUN_FAILED') == 2
    assert action_types.count('EVALUATION_ANALYSIS_RUN_COMPLETED_PARTIAL') == 1
    assert len(queued_emails) == 3

    audit_row = await db_session.scalar(
        select(AuditLog).where(
            AuditLog.action == 'EVALUATION_ANALYSIS_RUN_ESCALATED_TO_FAILED',
            AuditLog.target_entity == 'EvaluationAnalysisRun',
            AuditLog.target_id == partial_run.id,
        )
    )
    assert audit_row is not None
    assert audit_row.actor_user_id == analysis_admin_context.user.id
    assert audit_row.details == {
        'previous_status': 'completed_partial',
        'next_status': 'failed',
    }


@pytest.mark.asyncio
async def test_analysis_alerts_support_historical_partial_runs_without_live_period(
    db_session: AsyncSession,
    analysis_admin_context: AdminContext,
    monkeypatch,
) -> None:
    queued_emails: list[dict[str, object]] = []

    def _capture_enqueue_email_job(*args, **kwargs):
        queued_emails.append({'args': args, 'kwargs': kwargs})
        return f'email-job-{len(queued_emails)}'

    monkeypatch.setattr(analysis_alerts_module, 'enqueue_email_job', _capture_enqueue_email_job)

    timeframe = EvaluationAnalysisTimeframe(
        id=9991,
        university_id=analysis_admin_context.university.id,
        source_kind=AnalysisTimeframeSourceKind.HISTORICAL_ARCHIVE,
        source_period_id=None,
        source_archive_id=777,
        academic_year_label='2022-2023',
        term_label='2nd Semester',
        assessment_period=None,
    )
    historical_run = EvaluationAnalysisRun(
        id=9992,
        period_id=None,
        timeframe_id=timeframe.id,
        timeframe=timeframe,
        status=AnalysisRunStatus.COMPLETED_PARTIAL,
        batch_size=100,
        batch_count=2,
        batches_completed=1,
        batches_skipped=1,
        error_summary=[{'code': 'ANALYSIS_BATCH_PERMANENT_FAILURE'}],
    )
    historical_run.batches = [
        EvaluationAnalysisBatch(batch_index=0, status=AnalysisBatchStatus.COMPLETED),
        EvaluationAnalysisBatch(batch_index=1, status=AnalysisBatchStatus.SKIPPED),
    ]

    alert_service = analysis_alerts_module.EvaluationAnalysisAlertService(
        session=db_session,
        settings=_analysis_test_settings(analysis_pipeline_enabled=True),
    )
    await alert_service.dispatch_run_alert(run=historical_run, request_id='historical-partial')
    await db_session.commit()

    notification_rows = (
        (
            await db_session.execute(
                select(Notification).where(
                    Notification.recipient_id == analysis_admin_context.user.id
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(notification_rows) == 1
    assert notification_rows[0].action_type == 'EVALUATION_ANALYSIS_RUN_COMPLETED_PARTIAL'
    assert 'Historical evaluation analysis for AY 2022 - 2023 · 2nd Semester' in (
        notification_rows[0].content
    )
    assert len(queued_emails) == 1


@pytest.mark.asyncio
async def test_historical_partial_escalation_uses_timeframe_tenant_and_succeeds(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_admin_context: AdminContext,
    evaluation_template_factory,
    monkeypatch,
) -> None:
    queued_emails: list[dict[str, object]] = []

    def _capture_enqueue_email_job(*args, **kwargs):
        queued_emails.append({'args': args, 'kwargs': kwargs})
        return f'email-job-{len(queued_emails)}'

    monkeypatch.setattr(analysis_alerts_module, 'enqueue_email_job', _capture_enqueue_email_job)

    template = await evaluation_template_factory(
        university=analysis_admin_context.university,
        intended=IntendedEvaluator.SHARED,
    )
    template_version, _ = await _create_template_version(db_session, template=template)
    archive = HistoricalEvaluationArchive(
        university_id=analysis_admin_context.university.id,
        source_kind=HistoricalEvaluationSourceKind.IMPORTED_FILE,
        source_label='historical.csv',
        major_department_label='College',
        academic_year_label='2022-2023',
        semester_label='2nd Semester',
        archive_fingerprint='historical-admin-api-escalation',
        template_id=template.id,
        template_version_id=template_version.id,
        template_version_number=template_version.version_number,
        template_name_snapshot=template.name,
        source_period_id=None,
        created_by_user_id=analysis_admin_context.user.id,
        row_count=0,
        warning_count=0,
        error_count=0,
    )
    db_session.add(archive)
    await db_session.flush()

    timeframe = EvaluationAnalysisTimeframe(
        university_id=analysis_admin_context.university.id,
        source_kind=AnalysisTimeframeSourceKind.HISTORICAL_ARCHIVE,
        source_period_id=None,
        source_archive_id=archive.id,
        academic_year_label='2022-2023',
        term_label='2nd Semester',
        assessment_period=None,
    )
    db_session.add(timeframe)
    await db_session.flush()

    historical_run = EvaluationAnalysisRun(
        period_id=None,
        timeframe_id=timeframe.id,
        status=AnalysisRunStatus.COMPLETED_PARTIAL,
        batch_size=100,
        batch_count=2,
        batches_completed=1,
        batches_skipped=1,
        error_summary=[{'code': 'ANALYSIS_BATCH_PERMANENT_FAILURE'}],
    )
    db_session.add(historical_run)
    await db_session.flush()

    batches = [
        EvaluationAnalysisBatch(
            run_id=historical_run.id,
            batch_index=0,
            status=AnalysisBatchStatus.COMPLETED,
        ),
        EvaluationAnalysisBatch(
            run_id=historical_run.id,
            batch_index=1,
            status=AnalysisBatchStatus.SKIPPED,
        ),
    ]
    db_session.add_all(batches)
    await db_session.commit()

    await login_admin(api_client, analysis_admin_context)
    escalate_response = await api_client.post(
        f'/api/v1/evaluations/analysis/runs/{historical_run.id}/escalate-to-failed'
    )
    assert escalate_response.status_code == 200, escalate_response.text
    assert escalate_response.json()['run']['id'] == historical_run.id
    assert escalate_response.json()['run']['status'] == 'failed'

    await db_session.refresh(historical_run)
    assert historical_run.status is AnalysisRunStatus.FAILED
    assert historical_run.error_summary[-1]['stage'] == 'admin_escalation'
    assert historical_run.error_summary[-1]['code'] == 'analysis_run_escalated_to_failed'

    notification_rows = (
        (
            await db_session.execute(
                select(Notification).where(
                    Notification.recipient_id == analysis_admin_context.user.id
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(notification_rows) == 1
    assert notification_rows[0].action_type == 'EVALUATION_ANALYSIS_RUN_FAILED'
    assert len(queued_emails) == 1

    audit_row = await db_session.scalar(
        select(AuditLog).where(
            AuditLog.action == 'EVALUATION_ANALYSIS_RUN_ESCALATED_TO_FAILED',
            AuditLog.target_entity == 'EvaluationAnalysisRun',
            AuditLog.target_id == historical_run.id,
        )
    )
    assert audit_row is not None
    assert audit_row.university_id == analysis_admin_context.university.id
    assert audit_row.actor_user_id == analysis_admin_context.user.id
    assert audit_row.details == {
        'previous_status': 'completed_partial',
        'next_status': 'failed',
    }


@pytest.mark.asyncio
async def test_results_available_alert_targets_visible_faculty_leads_and_admins_by_tenant(
    db_session: AsyncSession,
    analysis_admin_context: AdminContext,
    university_factory,
    roles: dict[RoleName, Role],
    monkeypatch,
) -> None:
    period, run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.COMPLETED,
        batch_count=1,
        batches_completed=1,
        batches_skipped=0,
    )
    faculty = await _create_context_user(
        db_session,
        university=analysis_admin_context.university,
        role=roles[RoleName.FACULTY],
        password='FacultyPass!3',
        pin=None,
        username='analysis.results.faculty',
        email='analysis.results.faculty@example.edu',
        first_name='Rhea',
        last_name='Results',
    )
    faculty_without_result = await _create_context_user(
        db_session,
        university=analysis_admin_context.university,
        role=roles[RoleName.FACULTY],
        password='FacultyPass!4',
        pin=None,
        username='analysis.results.faculty.empty',
        email='analysis.results.faculty.empty@example.edu',
        first_name='Nora',
        last_name='Noresult',
    )
    department_head = await _create_context_user(
        db_session,
        university=analysis_admin_context.university,
        role=roles[RoleName.DEPARTMENT_HEAD],
        password='DeptHeadPass!3',
        pin=None,
        username='analysis.results.department_head',
        email='analysis.results.department_head@example.edu',
        first_name='Dara',
        last_name='Head',
    )
    other_university = await university_factory(name='Other Results University')
    other_admin = await _create_context_user(
        db_session,
        university=other_university,
        role=roles[RoleName.UNIVERSITY_ADMIN],
        password='AdminPass!3',
        pin=ADMIN_PIN,
        username='analysis.results.other.admin',
        email='analysis.results.other.admin@example.edu',
        first_name='Ora',
        last_name='Other',
    )
    db_session.add(
        EvaluationFacultyResult(
            run_id=run.id,
            period_id=period.id,
            faculty_id=faculty.user.id,
            overall_score=Decimal('4.5000'),
            score_composition=AnalysisScoreComposition.QUANTITATIVE_ONLY,
            partial_fallback=False,
        )
    )
    await db_session.commit()

    queued_emails: list[dict[str, object]] = []

    def _capture_enqueue_email_job(*args, **kwargs):
        queued_emails.append({'args': args, 'kwargs': kwargs})
        return f'email-job-{len(queued_emails)}'

    monkeypatch.setattr(analysis_alerts_module, 'enqueue_email_job', _capture_enqueue_email_job)

    loaded_run = await _load_run_with_alert_context(db_session, run_id=run.id)
    alert_service = analysis_alerts_module.EvaluationAnalysisAlertService(
        session=db_session,
        settings=_analysis_test_settings(analysis_pipeline_enabled=True),
    )
    first_dispatch = await alert_service.dispatch_results_available_alert(
        run=loaded_run,
        request_id='results-alert',
    )
    second_dispatch = await alert_service.dispatch_results_available_alert(
        run=loaded_run,
        request_id='results-alert-replay',
    )

    notifications = (
        (
            await db_session.execute(
                select(Notification).where(
                    Notification.action_type
                    == analysis_alerts_module.ANALYSIS_RESULTS_AVAILABLE_NOTIFICATION
                )
            )
        )
        .scalars()
        .all()
    )

    assert first_dispatch.created_notification_count == 3
    assert second_dispatch.created_notification_count == 0
    assert len(notifications) == 3
    assert {notification.recipient_id for notification in notifications} == {
        faculty.user.id,
        department_head.user.id,
        analysis_admin_context.user.id,
    }
    assert faculty_without_result.user.id not in {
        notification.recipient_id for notification in notifications
    }
    assert other_admin.user.id not in {notification.recipient_id for notification in notifications}
    assert {
        notification.recipient_id: notification.recipient_type for notification in notifications
    } == {
        faculty.user.id: 'Faculty',
        department_head.user.id: 'DepartmentHead',
        analysis_admin_context.user.id: 'UniversityAdmin',
    }
    assert {notification.university_id for notification in notifications} == {
        analysis_admin_context.university.id
    }
    assert all(
        isinstance(notification.metadata_, dict)
        and notification.metadata_.get('eventKey', '').startswith(f'results_available:{period.id}:')
        for notification in notifications
    )
    assert len(queued_emails) == 3


@pytest.mark.asyncio
async def test_results_available_alert_skips_no_visible_results(
    db_session: AsyncSession,
    analysis_admin_context: AdminContext,
    monkeypatch,
) -> None:
    _, run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.COMPLETED,
        batch_count=1,
        batches_completed=1,
        batches_skipped=0,
    )
    await db_session.commit()

    queued_emails: list[dict[str, object]] = []

    def _capture_enqueue_email_job(*args, **kwargs):
        queued_emails.append({'args': args, 'kwargs': kwargs})
        return f'email-job-{len(queued_emails)}'

    monkeypatch.setattr(analysis_alerts_module, 'enqueue_email_job', _capture_enqueue_email_job)

    loaded_run = await _load_run_with_alert_context(db_session, run_id=run.id)
    alert_service = analysis_alerts_module.EvaluationAnalysisAlertService(
        session=db_session,
        settings=_analysis_test_settings(analysis_pipeline_enabled=True),
    )
    dispatch = await alert_service.dispatch_results_available_alert(
        run=loaded_run,
        request_id='results-alert-empty',
    )

    notification_count = int(
        await db_session.scalar(
            select(func.count(Notification.id)).where(
                Notification.action_type
                == analysis_alerts_module.ANALYSIS_RESULTS_AVAILABLE_NOTIFICATION
            )
        )
        or 0
    )

    assert dispatch.created_notification_count == 0
    assert notification_count == 0
    assert queued_emails == []


@pytest.mark.asyncio
async def test_rerun_queue_failure_returns_503_and_restores_failed_state_with_alerts(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_admin_context: AdminContext,
    monkeypatch,
) -> None:
    _, failed_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.FAILED,
        batch_count=1,
        batches_completed=0,
        batches_skipped=1,
        error_summary=[{'code': 'initial_failure'}],
    )
    await db_session.commit()

    queued_emails: list[dict[str, object]] = []

    def _capture_enqueue_email_job(*args, **kwargs):
        queued_emails.append({'args': args, 'kwargs': kwargs})
        return f'email-job-{len(queued_emails)}'

    def _fail_queue(*, period_id: int, request_id: str | None = None) -> str:
        _ = period_id
        _ = request_id
        raise RuntimeError('queue offline')

    monkeypatch.setattr(analysis_alerts_module, 'enqueue_email_job', _capture_enqueue_email_job)
    monkeypatch.setattr(analysis_endpoint_module, 'queue_period_analysis_job', _fail_queue)

    await login_admin(api_client, analysis_admin_context)

    rerun_response = await api_client.post(
        f'/api/v1/evaluations/analysis/runs/{failed_run.id}/rerun'
    )
    assert rerun_response.status_code == 503, rerun_response.text
    assert rerun_response.json()['error'] == {
        'code': 'ANALYSIS_RUN_QUEUE_FAILED',
        'message': 'The analysis run was reset but could not be queued for rerun.',
        'meta': None,
    }

    await db_session.refresh(failed_run)
    assert failed_run.status is AnalysisRunStatus.FAILED
    assert failed_run.error_summary == [
        {
            'stage': 'enqueue',
            'code': 'analysis_enqueue_failed',
            'message': 'queue offline',
            'exception_type': 'RuntimeError',
        }
    ]

    notification_rows = (
        (
            await db_session.execute(
                select(Notification).where(
                    Notification.recipient_id == analysis_admin_context.user.id
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(notification_rows) == 1
    assert notification_rows[0].action_type == 'EVALUATION_ANALYSIS_RUN_FAILED'
    assert len(queued_emails) == 1


@pytest.mark.asyncio
async def test_other_university_admin_cannot_access_or_mutate_foreign_runs(
    api_client: AsyncClient,
    db_session: AsyncSession,
    analysis_admin_context: AdminContext,
    university_factory,
    roles: dict[RoleName, Role],
) -> None:
    _, failed_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.FAILED,
        batch_count=1,
        batches_completed=0,
        batches_skipped=1,
    )
    other_university = await university_factory(name='Other Analysis University')
    other_admin_context = await _create_context_user(
        db_session,
        university=other_university,
        role=roles[RoleName.UNIVERSITY_ADMIN],
        password='SecurePass!3',
        pin=ADMIN_PIN,
        username='other.analysis.admin',
        email='other.analysis.admin@example.edu',
        first_name='Ona',
        last_name='Other',
    )
    await db_session.commit()

    await login_admin(api_client, other_admin_context)

    list_response = await api_client.get('/api/v1/evaluations/analysis/runs')
    assert list_response.status_code == 200, list_response.text
    assert list_response.json()['data'] == []

    detail_response = await api_client.get(f'/api/v1/evaluations/analysis/runs/{failed_run.id}')
    assert detail_response.status_code == 404, detail_response.text
    assert detail_response.json()['error']['code'] == 'ANALYSIS_RUN_NOT_FOUND'

    rerun_response = await api_client.post(
        f'/api/v1/evaluations/analysis/runs/{failed_run.id}/rerun'
    )
    assert rerun_response.status_code == 404, rerun_response.text
    assert rerun_response.json()['error']['code'] == 'ANALYSIS_RUN_NOT_FOUND'


@pytest.mark.asyncio
async def test_alert_service_does_not_queue_email_before_commit(
    db_session: AsyncSession,
    analysis_admin_context: AdminContext,
    monkeypatch,
) -> None:
    _, failed_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.FAILED,
        batch_count=1,
        batches_completed=0,
        batches_skipped=1,
        error_summary=[{'code': 'analysis_enqueue_failed'}],
    )
    await db_session.commit()

    queued_emails: list[dict[str, object]] = []

    def _capture_enqueue_email_job(*args, **kwargs):
        queued_emails.append({'args': args, 'kwargs': kwargs})
        return f'email-job-{len(queued_emails)}'

    alert_service = analysis_alerts_module.EvaluationAnalysisAlertService(
        session=db_session,
        settings=_analysis_test_settings(analysis_pipeline_enabled=True),
    )
    loaded_failed_run = await _load_run_with_alert_context(db_session, run_id=failed_run.id)

    async def _fail_commit() -> None:
        raise RuntimeError('commit failed')

    monkeypatch.setattr(analysis_alerts_module, 'enqueue_email_job', _capture_enqueue_email_job)
    monkeypatch.setattr(db_session, 'commit', _fail_commit)

    with pytest.raises(RuntimeError, match='commit failed'):
        await alert_service.dispatch_run_alert(run=loaded_failed_run, request_id='failed-alert')

    assert queued_emails == []
    await type(db_session).rollback(db_session)


@pytest.mark.asyncio
async def test_analysis_admin_api_requires_university_admin_role(
    api_client: AsyncClient,
    faculty_analysis_context: AdminContext,
) -> None:
    await login_admin(api_client, faculty_analysis_context)

    response = await api_client.get('/api/v1/evaluations/analysis/runs')
    assert response.status_code == 403, response.text
    assert response.json()['error'] == {
        'code': 'FORBIDDEN',
        'message': 'You are not allowed to manage evaluation analysis runs.',
        'meta': None,
    }


@pytest.mark.asyncio
async def test_analysis_admin_api_returns_not_found_when_pipeline_disabled(
    api_client: AsyncClient,
    analysis_admin_context: AdminContext,
    monkeypatch,
) -> None:
    monkeypatch.setattr(
        analysis_endpoint_module,
        'get_settings',
        lambda: _analysis_test_settings(analysis_pipeline_enabled=False),
    )

    await login_admin(api_client, analysis_admin_context)

    response = await api_client.get('/api/v1/evaluations/analysis/runs')
    assert response.status_code == 404, response.text
    assert response.json()['error'] == {
        'code': 'ANALYSIS_PIPELINE_DISABLED',
        'message': (
            'Evaluation analysis APIs are unavailable while the analysis pipeline flag is off.'
        ),
        'meta': None,
    }
