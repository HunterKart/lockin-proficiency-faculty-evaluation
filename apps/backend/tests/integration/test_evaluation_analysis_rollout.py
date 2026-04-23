from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
import app.main as main_module
import app.services.evaluations.analysis_alerts as analysis_alerts_module
import pytest
from app.core.timezone import now as timezone_now
from app.models.evaluations_analysis import AnalysisRunStatus, EvaluationAnalysisRun
from app.models.notification import Notification
from app.models.role import Role, RoleName
from app.models.university import University
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from tests.api.conftest import ADMIN_PIN, AdminContext, _create_context_user
from tests.integration.analysis_keyphrase_fakes import patch_noop_keyphrase_service
from tests.integration.test_evaluation_analysis_reconciliation import (
    _count_runs_for_period,
    _create_analysis_run,
    _mark_period_ended,
    _reconciliation_settings,
)
from tests.integration.test_evaluation_analysis_runs import (
    _analysis_test_settings,
    _count_analysis_result_rows,
    _patch_task_materialization,
    _seed_analysis_period,
)

pytestmark = pytest.mark.anyio('asyncio')

BACKEND_ROOT = Path(__file__).resolve().parents[2]


async def _create_analysis_admin(
    db_session: AsyncSession,
    *,
    university: University,
    roles: dict[RoleName, Role],
    username: str,
) -> AdminContext:
    return await _create_context_user(
        db_session,
        university=university,
        role=roles[RoleName.UNIVERSITY_ADMIN],
        password='SecurePass!2',
        pin=ADMIN_PIN,
        username=username,
        email=f'{username}@example.edu',
        first_name='Rollout',
        last_name='Admin',
    )


@pytest.mark.asyncio
async def test_rollout_normal_path_completes_without_alert_side_effects(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    roles: dict[RoleName, Role],
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)
    patch_noop_keyphrase_service(monkeypatch)

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=True,
    )
    university = await db_session.get(University, period.university_id)
    assert university is not None
    admin_context = await _create_analysis_admin(
        db_session,
        university=university,
        roles=roles,
        username='rollout.normal.admin',
    )

    queued_emails: list[dict[str, object]] = []

    def _capture_enqueue_email_job(*args, **kwargs):
        queued_emails.append({'args': args, 'kwargs': kwargs})
        return f'email-job-{len(queued_emails)}'

    monkeypatch.setattr(analysis_alerts_module, 'enqueue_email_job', _capture_enqueue_email_job)

    await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )
    result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )

    assert result.action == 'completed'
    assert result.run_id is not None
    assert result.status_after == 'completed'

    counts = await _count_analysis_result_rows(db_session)
    assert counts == {
        'batches': 1,
        'quantitative_accumulators': 3,
        'subject_quantitative_accumulators': 3,
        'quantitative_criterion_accumulators': 3,
        'qualitative_responses': 1,
        'keyphrases': 0,
        'faculty_quantitative_results': 1,
        'faculty_qualitative_results': 1,
        'faculty_composite_results': 1,
        'subject_results': 1,
        'department_results': 0,
        'university_results': 1,
    }

    notification_count = int(
        await db_session.scalar(
            select(func.count(Notification.id)).where(
                Notification.recipient_id == admin_context.user.id
            )
        )
        or 0
    )
    assert notification_count == 4
    notification_action_types = set(
        (
            await db_session.execute(
                select(Notification.action_type).where(
                    Notification.recipient_id == admin_context.user.id
                )
            )
        )
        .scalars()
        .all()
    )
    assert notification_action_types == {
        analysis_alerts_module.ANALYSIS_RUN_QUEUED_NOTIFICATION,
        analysis_alerts_module.ANALYSIS_RUN_STARTED_NOTIFICATION,
        analysis_alerts_module.ANALYSIS_RUN_COMPLETED_NOTIFICATION,
        analysis_alerts_module.ANALYSIS_RESULTS_AVAILABLE_NOTIFICATION,
    }
    assert len(queued_emails) == 1
    assert queued_emails[0]['kwargs']['recipient'] == admin_context.user.email
    assert (
        queued_emails[0]['kwargs']['flow']
        == 'evaluation.analysis.alert.evaluation_analysis_results_available'
    )


@pytest.mark.asyncio
async def test_rollout_failure_path_records_failed_alert_side_effects(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    roles: dict[RoleName, Role],
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings(
        analysis_pipeline_model_release_name='missing-release-for-rollout',
    )
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)
    patch_noop_keyphrase_service(monkeypatch)

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=True,
    )
    university = await db_session.get(University, period.university_id)
    assert university is not None
    admin_context = await _create_analysis_admin(
        db_session,
        university=university,
        roles=roles,
        username='rollout.failure.admin',
    )

    queued_emails: list[dict[str, object]] = []

    def _capture_enqueue_email_job(*args, **kwargs):
        queued_emails.append({'args': args, 'kwargs': kwargs})
        return f'email-job-{len(queued_emails)}'

    monkeypatch.setattr(analysis_alerts_module, 'enqueue_email_job', _capture_enqueue_email_job)

    await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )
    result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )

    assert result.action == 'failed'
    assert result.status_after == 'failed'
    assert result.run_id is not None

    run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.id == result.run_id)
    )
    assert run is not None
    assert run.status is AnalysisRunStatus.FAILED
    assert run.batch_count == 0
    assert run.error_summary == [
        {
            'stage': 'preflight',
            'code': 'analysis_model_release_missing',
            'message': 'The staged sentiment model release is missing.',
            'meta': {
                'release_path': str(
                    BACKEND_ROOT
                    / 'models'
                    / 'sentiment'
                    / 'releases'
                    / 'missing-release-for-rollout'
                )
            },
        }
    ]
    assert all(value == 0 for value in (await _count_analysis_result_rows(db_session)).values())

    notification_rows = (
        (
            await db_session.execute(
                select(Notification).where(Notification.recipient_id == admin_context.user.id)
            )
        )
        .scalars()
        .all()
    )
    assert len(notification_rows) == 3
    assert {row.action_type for row in notification_rows} == {
        analysis_alerts_module.ANALYSIS_RUN_QUEUED_NOTIFICATION,
        analysis_alerts_module.ANALYSIS_RUN_STARTED_NOTIFICATION,
        analysis_alerts_module.ANALYSIS_RUN_FAILED_NOTIFICATION,
    }
    assert len(queued_emails) == 1


@pytest.mark.asyncio
async def test_rollout_reconciliation_path_requeues_stranded_run_without_duplicate(
    db_session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    cutover_at = datetime(2026, 4, 5, 8, 0, tzinfo=UTC)
    patched_settings = _reconciliation_settings(cutover_at=cutover_at)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    monkeypatch.setattr(main_module, 'settings', patched_settings)
    monkeypatch.setattr(main_module, 'async_session_factory', session_factory)

    queued_period_ids: list[int] = []

    def _capture_queue(*, period_id: int, request_id: str | None = None) -> str:
        _ = request_id
        queued_period_ids.append(period_id)
        return f'reconciliation-job-{period_id}'

    monkeypatch.setattr(analysis_jobs, 'queue_period_analysis_job', _capture_queue)

    stranded_period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=False,
    )
    await _mark_period_ended(
        db_session,
        period=stranded_period,
        end_at=cutover_at + timedelta(minutes=5),
    )
    stranded_run = await _create_analysis_run(
        db_session,
        period_id=stranded_period.id,
        status=analysis_jobs.AnalysisRunStatus.IN_PROGRESS,
        started_at=timezone_now() - timedelta(minutes=10),
    )
    pre_cutover_period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=False,
    )
    await _mark_period_ended(
        db_session,
        period=pre_cutover_period,
        end_at=cutover_at - timedelta(minutes=5),
    )

    async with main_module.app.router.lifespan_context(main_module.app):
        pass

    assert queued_period_ids == [stranded_period.id]
    assert await _count_runs_for_period(db_session, period_id=stranded_period.id) == 1
    assert await _count_runs_for_period(db_session, period_id=pre_cutover_period.id) == 0

    await db_session.refresh(stranded_run)
    assert stranded_run.status is AnalysisRunStatus.IN_PROGRESS
