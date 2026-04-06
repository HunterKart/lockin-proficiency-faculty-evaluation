from __future__ import annotations

from datetime import UTC, datetime, timedelta

import app.api.v1.endpoints.evaluations_analysis as analysis_endpoint_module
import app.services.evaluations.analysis_alerts as analysis_alerts_module
import pytest
from app.models.academic import SchoolTerm
from app.models.audit_log import AuditLog
from app.models.evaluations import EvaluationPeriod, PeriodState, TemplateMode
from app.models.evaluations_analysis import (
    AnalysisBatchStatus,
    AnalysisRunStatus,
    EvaluationAnalysisBatch,
    EvaluationAnalysisRun,
)
from app.models.notification import Notification
from app.models.role import Role, RoleName
from app.models.university import University
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from tests.api.conftest import ADMIN_PIN, AdminContext, _create_context_user, login_admin
from tests.integration.test_evaluation_analysis_runs import _analysis_test_settings

pytestmark = pytest.mark.anyio('asyncio')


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
) -> tuple[EvaluationPeriod, EvaluationAnalysisRun]:
    reference_time = datetime.now(tz=UTC)
    period = EvaluationPeriod(
        university_id=university.id,
        term_id=1,
        modality_id=2,
        assessment_period='midterm',
        state=PeriodState.ENDED,
        start_at=reference_time - timedelta(days=7),
        end_at=reference_time - timedelta(days=1),
        template_mode=TemplateMode.SHARED,
        notification_enabled=False,
        created_by=creator_id,
        updated_by=creator_id,
        summary_snapshot={
            'school_year_label': 'AY 2025 - 2026',
            'semester': '1st Semester',
            'assessment_period': 'midterm',
            'assessment_period_label': 'Midterm',
        },
    )
    db_session.add(period)
    await db_session.flush()

    run = EvaluationAnalysisRun(
        period_id=period.id,
        status=status,
        batch_size=2,
        batch_count=batch_count,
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
    _, completed_run = await _seed_run(
        db_session,
        university=analysis_admin_context.university,
        creator_id=analysis_admin_context.user.id,
        status=AnalysisRunStatus.COMPLETED,
        batch_count=1,
        batches_completed=1,
        batches_skipped=0,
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
    returned_statuses = {item['id']: item['status'] for item in list_body['data']}
    assert returned_statuses == {
        partial_run.id: 'completed_partial',
        completed_run.id: 'completed',
        failed_run.id: 'failed',
    }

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
    assert detail_body['fallback_summary'] == {
        'response_gemini_count': 0,
        'response_primary_fallback_count': 0,
        'keyphrase_gemini_count': 0,
        'keyphrase_primary_fallback_count': 0,
        'total_fallback_count': 0,
    }
    assert detail_body['error_count'] == 1
    assert detail_body['can_rerun'] is False
    assert detail_body['requires_explicit_escalation'] is True
    assert detail_body['school_year_label'] == 'AY 2025 - 2026'
    assert detail_body['semester'] == '1st Semester'
    assert detail_body['assessment_period'] == 'midterm'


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
