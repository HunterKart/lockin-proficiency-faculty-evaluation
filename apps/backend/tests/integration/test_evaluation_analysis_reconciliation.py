from __future__ import annotations

from datetime import UTC, datetime, timedelta

import app.jobs.evaluation_analysis as analysis_jobs
import app.main as main_module
import pytest
from app.core.config import settings
from app.core.timezone import PREFERRED_TIMEZONE, ensure_timezone
from app.core.timezone import now as timezone_now
from app.models.academic import SchoolTerm, SchoolYear
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationSubmission,
    PeriodState,
)
from app.models.evaluations_analysis import (
    AnalysisBatchStatus,
    AnalysisRunStatus,
    AnalysisTimeframeSourceKind,
    EvaluationAnalysisBatch,
    EvaluationAnalysisRun,
    EvaluationAnalysisTimeframe,
)
from app.models.historical_evaluations import (
    HistoricalEvaluationArchive,
    HistoricalEvaluationEducationLevel,
    HistoricalEvaluationSourceKind,
)
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from tests.integration.test_evaluation_analysis_runs import _seed_analysis_period

pytestmark = pytest.mark.asyncio


@pytest.fixture(autouse=True)
def _reset_analysis_enqueue_markers() -> None:
    analysis_jobs._MEMORY_ANALYSIS_ENQUEUE_MARKERS.clear()
    analysis_jobs._MEMORY_ANALYSIS_RUN_ENQUEUE_MARKERS.clear()
    analysis_jobs._MEMORY_ANALYSIS_WATCHDOG_JOB_IDS.clear()
    yield
    analysis_jobs._MEMORY_ANALYSIS_ENQUEUE_MARKERS.clear()
    analysis_jobs._MEMORY_ANALYSIS_RUN_ENQUEUE_MARKERS.clear()
    analysis_jobs._MEMORY_ANALYSIS_WATCHDOG_JOB_IDS.clear()


def _reconciliation_settings(*, cutover_at: datetime):
    return settings.model_copy(
        update={
            'analysis_pipeline_enabled': True,
            'analysis_pipeline_batch_size': 1,
            'analysis_pipeline_job_timeout_seconds': 120,
            'analysis_pipeline_reconciliation_enabled': True,
            'analysis_pipeline_reconciliation_cutover_at': cutover_at,
        }
    )


async def _mark_period_ended(
    db_session: AsyncSession,
    *,
    period,
    end_at: datetime,
) -> None:
    period.state = PeriodState.ENDED
    period.end_at = end_at
    db_session.add(period)
    await db_session.commit()
    await db_session.refresh(period)


async def _create_analysis_run(
    db_session: AsyncSession,
    *,
    period_id: int,
    status: AnalysisRunStatus,
    started_at: datetime | None = None,
    normalize_started_at: bool = True,
) -> EvaluationAnalysisRun:
    normalized_started_at = None
    if started_at is not None:
        if normalize_started_at:
            normalized_started_at = ensure_timezone(started_at, target=PREFERRED_TIMEZONE).replace(
                tzinfo=None
            )
        else:
            normalized_started_at = started_at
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
    run = EvaluationAnalysisRun(
        period_id=period_id,
        timeframe_id=timeframe.id,
        timeframe=timeframe,
        status=status,
        batch_size=1,
        started_at=(normalized_started_at if status is AnalysisRunStatus.IN_PROGRESS else None),
    )
    db_session.add(run)
    await db_session.commit()
    await db_session.refresh(run)
    return run


async def _create_historical_analysis_run(
    db_session: AsyncSession,
    *,
    period: EvaluationPeriod,
    status: AnalysisRunStatus,
    triggered_at: datetime,
    started_at: datetime | None = None,
) -> EvaluationAnalysisRun:
    template_binding = await db_session.scalar(
        select(EvaluationPeriodTemplate)
        .where(EvaluationPeriodTemplate.period_id == period.id)
        .limit(1)
    )
    assert template_binding is not None
    archive = HistoricalEvaluationArchive(
        university_id=period.university_id,
        source_kind=HistoricalEvaluationSourceKind.IMPORTED_FILE,
        source_label='historical.csv',
        education_level=HistoricalEvaluationEducationLevel.COLLEGE,
        academic_year_label='2024-2025',
        semester_label='1st Semester',
        archive_fingerprint=f'reconciliation-{period.id}',
        template_id=template_binding.template_id,
        template_version_id=template_binding.template_version_id,
        template_version_number=1,
        template_name_snapshot='Historical Template',
        source_period_id=None,
        created_by_user_id=None,
        row_count=0,
        warning_count=0,
        error_count=0,
    )
    db_session.add(archive)
    await db_session.flush()
    timeframe = EvaluationAnalysisTimeframe(
        university_id=period.university_id,
        source_kind=AnalysisTimeframeSourceKind.HISTORICAL_ARCHIVE,
        source_period_id=None,
        source_archive_id=archive.id,
        academic_year_label=archive.academic_year_label,
        term_label=archive.semester_label,
        assessment_period=period.assessment_period,
    )
    db_session.add(timeframe)
    await db_session.flush()
    run = EvaluationAnalysisRun(
        period_id=None,
        timeframe_id=timeframe.id,
        timeframe=timeframe,
        status=status,
        batch_size=1,
        triggered_at=triggered_at,
        started_at=(
            ensure_timezone(started_at, target=PREFERRED_TIMEZONE).replace(tzinfo=None)
            if started_at is not None
            else None
        ),
    )
    db_session.add(run)
    await db_session.commit()
    await db_session.refresh(run)
    return run


async def _create_analysis_batch(
    db_session: AsyncSession,
    *,
    run_id: int,
    period_id: int,
    status: AnalysisBatchStatus,
    batch_index: int = 0,
    started_at: datetime | None = None,
    normalize_started_at: bool = True,
) -> EvaluationAnalysisBatch:
    normalized_started_at = None
    if started_at is not None:
        if normalize_started_at:
            normalized_started_at = ensure_timezone(started_at, target=PREFERRED_TIMEZONE).replace(
                tzinfo=None
            )
        else:
            normalized_started_at = started_at

    submission_id = await db_session.scalar(
        select(EvaluationSubmission.id)
        .where(EvaluationSubmission.period_id == period_id)
        .order_by(EvaluationSubmission.id)
        .limit(1)
    )
    response_id = int(submission_id or 1)
    batch = EvaluationAnalysisBatch(
        run_id=run_id,
        batch_index=batch_index,
        status=status,
        response_id_start=response_id,
        response_id_end=response_id,
        started_at=(normalized_started_at if status is AnalysisBatchStatus.IN_PROGRESS else None),
    )
    db_session.add(batch)
    await db_session.commit()
    await db_session.refresh(batch)
    return batch


async def _count_runs_for_period(db_session: AsyncSession, *, period_id: int) -> int:
    return int(
        await db_session.scalar(
            select(func.count(EvaluationAnalysisRun.id)).where(
                EvaluationAnalysisRun.period_id == period_id
            )
        )
        or 0
    )


@pytest.mark.asyncio
async def test_startup_lifespan_reconciliation_reenqueues_only_post_cutover_candidates(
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

    eligible_missing_period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=False,
    )
    await _mark_period_ended(
        db_session,
        period=eligible_missing_period,
        end_at=cutover_at + timedelta(minutes=5),
    )

    stranded_period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=False,
    )
    await _mark_period_ended(
        db_session,
        period=stranded_period,
        end_at=cutover_at + timedelta(minutes=10),
    )
    stranded_run = await _create_analysis_run(
        db_session,
        period_id=stranded_period.id,
        status=AnalysisRunStatus.IN_PROGRESS,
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

    failed_period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=False,
    )
    await _mark_period_ended(
        db_session,
        period=failed_period,
        end_at=cutover_at + timedelta(minutes=15),
    )
    failed_run = await _create_analysis_run(
        db_session,
        period_id=failed_period.id,
        status=AnalysisRunStatus.FAILED,
    )

    async with main_module.app.router.lifespan_context(main_module.app):
        pass

    assert queued_period_ids == [eligible_missing_period.id, stranded_period.id]
    assert await _count_runs_for_period(db_session, period_id=eligible_missing_period.id) == 1
    assert await _count_runs_for_period(db_session, period_id=stranded_period.id) == 1
    assert await _count_runs_for_period(db_session, period_id=pre_cutover_period.id) == 0
    assert await _count_runs_for_period(db_session, period_id=failed_period.id) == 1

    missing_run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(
            EvaluationAnalysisRun.period_id == eligible_missing_period.id
        )
    )
    assert missing_run is not None
    assert missing_run.status is AnalysisRunStatus.PENDING

    await db_session.refresh(stranded_run)
    assert stranded_run.status is AnalysisRunStatus.IN_PROGRESS

    await db_session.refresh(failed_run)
    assert failed_run.status is AnalysisRunStatus.FAILED


@pytest.mark.asyncio
async def test_startup_reconciliation_is_an_exact_noop_for_pre_cutover_periods(
    db_session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    cutover_at = datetime(2026, 4, 5, 8, 0, tzinfo=UTC)
    patched_settings = _reconciliation_settings(cutover_at=cutover_at)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)

    queued_period_ids: list[int] = []

    def _capture_queue(*, period_id: int, request_id: str | None = None) -> str:
        _ = request_id
        queued_period_ids.append(period_id)
        return f'reconciliation-job-{period_id}'

    monkeypatch.setattr(analysis_jobs, 'queue_period_analysis_job', _capture_queue)

    missing_period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=False,
    )
    await _mark_period_ended(
        db_session,
        period=missing_period,
        end_at=cutover_at - timedelta(minutes=10),
    )

    stranded_period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=False,
    )
    await _mark_period_ended(
        db_session,
        period=stranded_period,
        end_at=cutover_at - timedelta(minutes=5),
    )
    stranded_run = await _create_analysis_run(
        db_session,
        period_id=stranded_period.id,
        status=AnalysisRunStatus.IN_PROGRESS,
        started_at=timezone_now() - timedelta(minutes=10),
    )

    result = await analysis_jobs.reconcile_analysis_runs_on_startup(session_factory=session_factory)

    assert result.action == 'noop'
    assert result.queued_period_ids == ()
    assert result.failed_enqueue_period_ids == ()
    assert queued_period_ids == []
    assert await _count_runs_for_period(db_session, period_id=missing_period.id) == 0
    assert await _count_runs_for_period(db_session, period_id=stranded_period.id) == 1

    await db_session.refresh(stranded_run)
    assert stranded_run.status is AnalysisRunStatus.IN_PROGRESS


@pytest.mark.asyncio
async def test_startup_reconciliation_requeues_a_stranded_run_without_creating_a_duplicate(
    db_session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    cutover_at = datetime(2026, 4, 5, 8, 0, tzinfo=UTC)
    patched_settings = _reconciliation_settings(cutover_at=cutover_at)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)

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
        status=AnalysisRunStatus.IN_PROGRESS,
        started_at=timezone_now() - timedelta(minutes=10),
    )

    result = await analysis_jobs.reconcile_analysis_runs_on_startup(session_factory=session_factory)

    assert result.action == 'queued'
    assert result.queued_period_ids == (stranded_period.id,)
    assert result.stranded_run_period_ids == (stranded_period.id,)
    assert result.failed_enqueue_period_ids == ()
    assert queued_period_ids == [stranded_period.id]

    analysis_result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=stranded_period.id,
        reference_time=timezone_now() + timedelta(minutes=10),
    )

    assert analysis_result.action == 'completed'
    assert analysis_result.run_id == stranded_run.id
    assert analysis_result.status_after == AnalysisRunStatus.COMPLETED.value
    assert analysis_result.no_responses is True
    assert await _count_runs_for_period(db_session, period_id=stranded_period.id) == 1

    await db_session.refresh(stranded_run)
    assert stranded_run.status is AnalysisRunStatus.COMPLETED


@pytest.mark.asyncio
async def test_startup_reconciliation_dedupes_repeated_queue_submission_before_worker_starts(
    db_session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    cutover_at = datetime(2026, 4, 5, 8, 0, tzinfo=UTC)
    patched_settings = _reconciliation_settings(cutover_at=cutover_at)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)

    enqueued_period_ids: list[int] = []

    def _capture_enqueue(*args, **kwargs) -> str:
        _ = args
        enqueued_period_ids.append(int(kwargs['kwargs']['period_id']))
        return str(kwargs['job_id'])

    monkeypatch.setattr(analysis_jobs, 'enqueue_delayed_job', _capture_enqueue)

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
    await _create_analysis_run(
        db_session,
        period_id=stranded_period.id,
        status=AnalysisRunStatus.PENDING,
    )

    first_result = await analysis_jobs.reconcile_analysis_runs_on_startup(
        session_factory=session_factory
    )
    second_result = await analysis_jobs.reconcile_analysis_runs_on_startup(
        session_factory=session_factory
    )

    assert first_result.queued_period_ids == (stranded_period.id,)
    assert second_result.queued_period_ids == (stranded_period.id,)
    assert enqueued_period_ids == [stranded_period.id]


@pytest.mark.asyncio
async def test_startup_reconciliation_treats_naive_local_started_at_as_stale(
    db_session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    cutover_at = datetime(2026, 4, 5, 21, 45, tzinfo=PREFERRED_TIMEZONE)
    patched_settings = _reconciliation_settings(cutover_at=cutover_at)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    monkeypatch.setattr(
        analysis_jobs,
        'now',
        lambda: datetime(2026, 4, 5, 21, 50, 18, tzinfo=PREFERRED_TIMEZONE),
    )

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
        status=AnalysisRunStatus.IN_PROGRESS,
        started_at=datetime(2026, 4, 5, 21, 36, 49),
        normalize_started_at=False,
    )

    result = await analysis_jobs.reconcile_analysis_runs_on_startup(session_factory=session_factory)

    assert result.action == 'queued'
    assert result.queued_period_ids == (stranded_period.id,)
    assert result.stranded_run_period_ids == (stranded_period.id,)
    assert queued_period_ids == [stranded_period.id]

    await db_session.refresh(stranded_run)
    assert stranded_run.status is AnalysisRunStatus.IN_PROGRESS


@pytest.mark.asyncio
async def test_startup_reconciliation_skips_recent_in_progress_runs(
    db_session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    cutover_at = datetime(2026, 4, 5, 8, 0, tzinfo=UTC)
    patched_settings = _reconciliation_settings(cutover_at=cutover_at)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)

    queued_period_ids: list[int] = []

    def _capture_queue(*, period_id: int, request_id: str | None = None) -> str:
        _ = request_id
        queued_period_ids.append(period_id)
        return f'reconciliation-job-{period_id}'

    monkeypatch.setattr(analysis_jobs, 'queue_period_analysis_job', _capture_queue)

    active_period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=False,
    )
    await _mark_period_ended(
        db_session,
        period=active_period,
        end_at=cutover_at + timedelta(minutes=5),
    )
    active_run = await _create_analysis_run(
        db_session,
        period_id=active_period.id,
        status=AnalysisRunStatus.IN_PROGRESS,
        started_at=timezone_now(),
    )

    result = await analysis_jobs.reconcile_analysis_runs_on_startup(session_factory=session_factory)

    assert result.action == 'noop'
    assert result.queued_period_ids == ()
    assert queued_period_ids == []
    assert await _count_runs_for_period(db_session, period_id=active_period.id) == 1

    await db_session.refresh(active_run)
    assert active_run.status is AnalysisRunStatus.IN_PROGRESS


@pytest.mark.asyncio
async def test_analysis_job_noops_for_recent_in_progress_runs(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    cutover_at = datetime(2026, 4, 5, 8, 0, tzinfo=UTC)
    patched_settings = _reconciliation_settings(cutover_at=cutover_at)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)

    active_period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=False,
    )
    await _mark_period_ended(
        db_session,
        period=active_period,
        end_at=cutover_at + timedelta(minutes=5),
    )
    active_run = await _create_analysis_run(
        db_session,
        period_id=active_period.id,
        status=AnalysisRunStatus.IN_PROGRESS,
        started_at=timezone_now(),
    )
    active_run_id = active_run.id

    result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=active_period.id,
        reference_time=timezone_now(),
    )

    assert result.action == 'noop'
    assert result.run_id == active_run_id
    assert result.status_before == AnalysisRunStatus.IN_PROGRESS.value
    assert result.status_after == AnalysisRunStatus.IN_PROGRESS.value

    await db_session.refresh(active_run)
    assert active_run.status is AnalysisRunStatus.IN_PROGRESS


@pytest.mark.asyncio
async def test_startup_reconciliation_reenqueues_runs_with_pending_batches(
    db_session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    cutover_at = datetime(2026, 4, 5, 8, 0, tzinfo=UTC)
    patched_settings = _reconciliation_settings(cutover_at=cutover_at)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)

    queued_period_ids: list[int] = []

    def _capture_queue(*, period_id: int, request_id: str | None = None) -> str:
        _ = request_id
        queued_period_ids.append(period_id)
        return f'reconciliation-job-{period_id}'

    monkeypatch.setattr(analysis_jobs, 'queue_period_analysis_job', _capture_queue)

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=True,
    )
    await _mark_period_ended(
        db_session,
        period=period,
        end_at=cutover_at + timedelta(minutes=5),
    )
    run = await _create_analysis_run(
        db_session,
        period_id=period.id,
        status=AnalysisRunStatus.IN_PROGRESS,
        started_at=timezone_now(),
    )
    await _create_analysis_batch(
        db_session,
        run_id=run.id,
        period_id=period.id,
        status=AnalysisBatchStatus.PENDING,
    )

    result = await analysis_jobs.reconcile_analysis_runs_on_startup(session_factory=session_factory)

    assert result.action == 'queued'
    assert result.queued_period_ids == (period.id,)
    assert result.stranded_run_period_ids == (period.id,)
    assert queued_period_ids == [period.id]


@pytest.mark.asyncio
async def test_startup_reconciliation_reenqueues_runs_with_stale_in_progress_batches(
    db_session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    cutover_at = datetime(2026, 4, 5, 8, 0, tzinfo=UTC)
    patched_settings = _reconciliation_settings(cutover_at=cutover_at)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)

    queued_period_ids: list[int] = []

    def _capture_queue(*, period_id: int, request_id: str | None = None) -> str:
        _ = request_id
        queued_period_ids.append(period_id)
        return f'reconciliation-job-{period_id}'

    monkeypatch.setattr(analysis_jobs, 'queue_period_analysis_job', _capture_queue)

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=True,
    )
    await _mark_period_ended(
        db_session,
        period=period,
        end_at=cutover_at + timedelta(minutes=5),
    )
    run = await _create_analysis_run(
        db_session,
        period_id=period.id,
        status=AnalysisRunStatus.IN_PROGRESS,
        started_at=timezone_now(),
    )
    await _create_analysis_batch(
        db_session,
        run_id=run.id,
        period_id=period.id,
        status=AnalysisBatchStatus.IN_PROGRESS,
        started_at=timezone_now() - timedelta(minutes=20),
    )

    result = await analysis_jobs.reconcile_analysis_runs_on_startup(session_factory=session_factory)

    assert result.action == 'queued'
    assert result.queued_period_ids == (period.id,)
    assert result.stranded_run_period_ids == (period.id,)
    assert queued_period_ids == [period.id]


@pytest.mark.asyncio
async def test_startup_reconciliation_skips_runs_with_fresh_in_progress_batches(
    db_session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    cutover_at = datetime(2026, 4, 5, 8, 0, tzinfo=UTC)
    patched_settings = _reconciliation_settings(cutover_at=cutover_at)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)

    queued_period_ids: list[int] = []

    def _capture_queue(*, period_id: int, request_id: str | None = None) -> str:
        _ = request_id
        queued_period_ids.append(period_id)
        return f'reconciliation-job-{period_id}'

    monkeypatch.setattr(analysis_jobs, 'queue_period_analysis_job', _capture_queue)

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=True,
    )
    await _mark_period_ended(
        db_session,
        period=period,
        end_at=cutover_at + timedelta(minutes=5),
    )
    run = await _create_analysis_run(
        db_session,
        period_id=period.id,
        status=AnalysisRunStatus.IN_PROGRESS,
        started_at=timezone_now(),
    )
    await _create_analysis_batch(
        db_session,
        run_id=run.id,
        period_id=period.id,
        status=AnalysisBatchStatus.IN_PROGRESS,
        started_at=timezone_now(),
    )

    result = await analysis_jobs.reconcile_analysis_runs_on_startup(session_factory=session_factory)

    assert result.action == 'noop'
    assert result.queued_period_ids == ()
    assert result.stranded_run_period_ids == ()
    assert queued_period_ids == []


@pytest.mark.asyncio
async def test_startup_reconciliation_requeues_pending_historical_runs_by_run_id(
    db_session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    cutover_at = datetime(2026, 4, 5, 8, 0, tzinfo=UTC)
    patched_settings = _reconciliation_settings(cutover_at=cutover_at)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)

    queued_run_ids: list[int] = []

    def _capture_queue(*, run_id: int, request_id: str | None = None) -> str:
        _ = request_id
        queued_run_ids.append(run_id)
        return f'reconciliation-run-{run_id}'

    monkeypatch.setattr(analysis_jobs, 'queue_analysis_run_job', _capture_queue)

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=False,
    )
    historical_run = await _create_historical_analysis_run(
        db_session,
        period=period,
        status=AnalysisRunStatus.PENDING,
        triggered_at=cutover_at + timedelta(minutes=5),
    )

    result = await analysis_jobs.reconcile_analysis_runs_on_startup(session_factory=session_factory)

    assert result.action == 'queued'
    assert result.queued_run_ids == (historical_run.id,)
    assert result.stranded_run_ids == (historical_run.id,)
    assert result.failed_enqueue_run_ids == ()
    assert queued_run_ids == [historical_run.id]


@pytest.mark.asyncio
async def test_watchdog_requeues_stale_runs_without_waiting_for_restart(
    db_session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = settings.model_copy(
        update={
            'analysis_pipeline_enabled': True,
            'analysis_pipeline_batch_size': 1,
            'analysis_pipeline_job_timeout_seconds': 120,
            'analysis_pipeline_ml_job_timeout_seconds': 120,
        }
    )
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    monkeypatch.setattr(
        analysis_jobs,
        'ensure_analysis_watchdog_job_scheduled',
        lambda reference_time=None: 'analysis-watchdog',
    )

    queued_run_ids: list[int] = []

    def _capture_queue(*, run_id: int, request_id: str | None = None) -> str:
        _ = request_id
        queued_run_ids.append(run_id)
        return f'watchdog-run-{run_id}'

    monkeypatch.setattr(analysis_jobs, 'queue_analysis_run_job', _capture_queue)

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=True,
    )
    await _mark_period_ended(
        db_session,
        period=period,
        end_at=timezone_now() - timedelta(minutes=10),
    )
    run = await _create_analysis_run(
        db_session,
        period_id=period.id,
        status=AnalysisRunStatus.IN_PROGRESS,
        started_at=timezone_now() - timedelta(minutes=10),
    )
    await _create_analysis_batch(
        db_session,
        run_id=run.id,
        period_id=period.id,
        status=AnalysisBatchStatus.IN_PROGRESS,
        started_at=timezone_now() - timedelta(minutes=10),
    )

    result = await analysis_jobs.reconcile_analysis_runs_with_watchdog(
        session_factory=session_factory
    )

    assert result.action == 'queued'
    assert result.queued_run_ids == (run.id,)
    assert result.next_job_id == 'analysis-watchdog'
    assert queued_run_ids == [run.id]


@pytest.mark.asyncio
async def test_analysis_job_replays_stale_run_with_naive_local_started_at(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    cutover_at = datetime(2026, 4, 5, 21, 45, tzinfo=PREFERRED_TIMEZONE)
    patched_settings = _reconciliation_settings(cutover_at=cutover_at)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)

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
        status=AnalysisRunStatus.IN_PROGRESS,
        started_at=datetime(2026, 4, 5, 21, 36, 49),
        normalize_started_at=False,
    )

    result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=stranded_period.id,
        reference_time=datetime(2026, 4, 5, 21, 50, 18, tzinfo=PREFERRED_TIMEZONE),
    )

    assert result.action == 'completed'
    assert result.run_id == stranded_run.id
    assert result.status_before == AnalysisRunStatus.IN_PROGRESS.value
    assert result.status_after == AnalysisRunStatus.COMPLETED.value

    await db_session.refresh(stranded_run)
    assert stranded_run.status is AnalysisRunStatus.COMPLETED
