from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta

from redis.exceptions import RedisError
from rq import Retry
from rq.exceptions import NoSuchJobError
from rq.job import Job
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.core.timezone import ensure_timezone, now
from app.db.session import async_session_factory
from app.models.evaluations_analysis import (
    AnalysisBatchStatus,
    AnalysisRunStatus,
    AnalysisTimeframeSourceKind,
)
from app.services.evaluations.analysis_aggregation import (
    EvaluationAnalysisAggregationService,
)
from app.services.evaluations.analysis_alerts import EvaluationAnalysisAlertService
from app.services.evaluations.analysis_ingestion import (
    EvaluationAnalysisIngestionService,
)
from app.services.evaluations.analysis_preflight import (
    AnalysisPreflightError,
    EvaluationAnalysisPreflightService,
)
from app.services.evaluations.analysis_results import (
    EvaluationAnalysisResultsService,
)
from app.services.evaluations.analysis_runs import (
    AnalysisPermanentBatchError,
    EvaluationAnalysisRunService,
    normalize_analysis_run_record_datetime,
)
from app.services.evaluations.historical_analysis_support import (
    derive_historical_run_configuration,
    load_historical_template_structure,
)
from app.services.queue.core import (
    QueueJobError,
    enqueue_delayed_job,
    get_rq_redis_connection,
)

ANALYSIS_RESULT_TTL_SECONDS = 60 * 60
ANALYSIS_FAILURE_TTL_SECONDS = 7 * 24 * 60 * 60
ANALYSIS_ENQUEUE_MARKER_TTL_SECONDS = 5 * 60
ANALYSIS_BATCH_ENQUEUE_MARKER_TTL_SECONDS = 5 * 60
_MEMORY_ANALYSIS_ENQUEUE_MARKERS: set[str] = set()
_MEMORY_ANALYSIS_RUN_ENQUEUE_MARKERS: set[str] = set()
_MEMORY_ANALYSIS_BATCH_ENQUEUE_MARKERS: set[str] = set()
_MEMORY_ANALYSIS_WATCHDOG_JOB_IDS: set[str] = set()

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class EvaluationAnalysisJobResult:
    period_id: int | None
    run_id: int | None
    action: str
    status_before: str | None
    status_after: str | None
    no_responses: bool = False
    has_incomplete_results_warning: bool = False
    queued_batch_id: int | None = None
    queued_batch_index: int | None = None

    def to_dict(self) -> dict[str, bool | int | str | None]:
        return {
            'period_id': self.period_id,
            'run_id': self.run_id,
            'action': self.action,
            'status_before': self.status_before,
            'status_after': self.status_after,
            'no_responses': self.no_responses,
            'has_incomplete_results_warning': self.has_incomplete_results_warning,
            'queued_batch_id': self.queued_batch_id,
            'queued_batch_index': self.queued_batch_index,
        }


@dataclass(frozen=True, slots=True)
class EvaluationAnalysisBatchJobResult:
    period_id: int | None
    run_id: int | None
    batch_id: int | None
    action: str
    status_before: str | None
    status_after: str | None
    retry_count: int = 0

    def to_dict(self) -> dict[str, int | str | None]:
        return {
            'period_id': self.period_id,
            'run_id': self.run_id,
            'batch_id': self.batch_id,
            'action': self.action,
            'status_before': self.status_before,
            'status_after': self.status_after,
            'retry_count': self.retry_count,
        }


@dataclass(frozen=True, slots=True)
class AnalysisStartupReconciliationResult:
    action: str
    cutover_at: str | None
    queued_period_ids: tuple[int, ...] = ()
    queued_run_ids: tuple[int, ...] = ()
    missing_run_period_ids: tuple[int, ...] = ()
    stranded_run_period_ids: tuple[int, ...] = ()
    stranded_run_ids: tuple[int, ...] = ()
    failed_enqueue_period_ids: tuple[int, ...] = ()
    failed_enqueue_run_ids: tuple[int, ...] = ()


@dataclass(frozen=True, slots=True)
class AnalysisWatchdogResult:
    action: str
    queued_run_ids: tuple[int, ...] = ()
    next_job_id: str | None = None

    def to_dict(self) -> dict[str, object]:
        return {
            'action': self.action,
            'queued_run_ids': list(self.queued_run_ids),
            'next_job_id': self.next_job_id,
        }


def analysis_job_id_for_period(period_id: int) -> str:
    return f'evaluation-period-{period_id}-analysis'


def analysis_job_id_for_run(run_id: int) -> str:
    return f'evaluation-analysis-run-{run_id}'


def analysis_batch_job_id(*, run_id: int, batch_id: int) -> str:
    return f'evaluation-analysis-run-{run_id}-batch-{batch_id}'


def analysis_watchdog_job_id() -> str:
    return 'evaluation-analysis-watchdog'


def _analysis_job_timeout_seconds() -> int:
    return settings.analysis_pipeline_job_timeout_seconds


def _analysis_watchdog_interval_seconds() -> int:
    return max(
        30,
        min(
            180,
            max(
                30,
                min(
                    _analysis_job_timeout_seconds(),
                    settings.analysis_pipeline_ml_job_timeout_seconds,
                )
                // 5,
            ),
        ),
    )


def _analysis_enqueue_marker_key(period_id: int) -> str:
    return f'evaluation-analysis:{period_id}:queued'


def _analysis_run_enqueue_marker_key(run_id: int) -> str:
    return f'evaluation-analysis:run:{run_id}:queued'


def _analysis_batch_enqueue_marker_key(batch_id: int) -> str:
    return f'evaluation-analysis-batch:{batch_id}:queued'


def _is_memory_queue_mode() -> bool:
    redis_url = (settings.redis_url or '').strip().lower()
    return redis_url.startswith('memory://')


def _claim_analysis_enqueue_marker(*, period_id: int) -> bool:
    marker_key = _analysis_enqueue_marker_key(period_id)
    if _is_memory_queue_mode():
        if marker_key in _MEMORY_ANALYSIS_ENQUEUE_MARKERS:
            return False
        _MEMORY_ANALYSIS_ENQUEUE_MARKERS.add(marker_key)
        return True

    return bool(
        get_rq_redis_connection().set(
            marker_key,
            '1',
            ex=ANALYSIS_ENQUEUE_MARKER_TTL_SECONDS,
            nx=True,
        )
    )


def _clear_analysis_enqueue_marker(*, period_id: int) -> None:
    marker_key = _analysis_enqueue_marker_key(period_id)
    if _is_memory_queue_mode():
        _MEMORY_ANALYSIS_ENQUEUE_MARKERS.discard(marker_key)
        return
    get_rq_redis_connection().delete(marker_key)


def _claim_analysis_run_enqueue_marker(*, run_id: int) -> bool:
    marker_key = _analysis_run_enqueue_marker_key(run_id)
    if _is_memory_queue_mode():
        if marker_key in _MEMORY_ANALYSIS_RUN_ENQUEUE_MARKERS:
            return False
        _MEMORY_ANALYSIS_RUN_ENQUEUE_MARKERS.add(marker_key)
        return True

    return bool(
        get_rq_redis_connection().set(
            marker_key,
            '1',
            ex=ANALYSIS_ENQUEUE_MARKER_TTL_SECONDS,
            nx=True,
        )
    )


def _clear_analysis_run_enqueue_marker(*, run_id: int) -> None:
    marker_key = _analysis_run_enqueue_marker_key(run_id)
    if _is_memory_queue_mode():
        _MEMORY_ANALYSIS_RUN_ENQUEUE_MARKERS.discard(marker_key)
        return
    get_rq_redis_connection().delete(marker_key)


def _claim_analysis_batch_enqueue_marker(*, batch_id: int) -> bool:
    marker_key = _analysis_batch_enqueue_marker_key(batch_id)
    if _is_memory_queue_mode():
        if marker_key in _MEMORY_ANALYSIS_BATCH_ENQUEUE_MARKERS:
            return False
        _MEMORY_ANALYSIS_BATCH_ENQUEUE_MARKERS.add(marker_key)
        return True

    return bool(
        get_rq_redis_connection().set(
            marker_key,
            '1',
            ex=ANALYSIS_BATCH_ENQUEUE_MARKER_TTL_SECONDS,
            nx=True,
        )
    )


def _clear_analysis_batch_enqueue_marker(*, batch_id: int) -> None:
    marker_key = _analysis_batch_enqueue_marker_key(batch_id)
    if _is_memory_queue_mode():
        _MEMORY_ANALYSIS_BATCH_ENQUEUE_MARKERS.discard(marker_key)
        return
    get_rq_redis_connection().delete(marker_key)


def _analysis_watchdog_job_already_scheduled(*, job_id: str) -> bool:
    if _is_memory_queue_mode():
        return job_id in _MEMORY_ANALYSIS_WATCHDOG_JOB_IDS
    try:
        Job.fetch(job_id, connection=get_rq_redis_connection())
    except NoSuchJobError:
        return False
    except RedisError:
        logger.warning('evaluation_analysis.watchdog_probe_failed', extra={'job_id': job_id})
        return False
    return True


def ensure_analysis_watchdog_job_scheduled(
    *,
    reference_time: datetime | None = None,
) -> str | None:
    if not settings.analysis_pipeline_enabled:
        return None

    scheduled_for = ensure_timezone(reference_time or now()) + timedelta(
        seconds=_analysis_watchdog_interval_seconds()
    )
    job_id = analysis_watchdog_job_id()
    if _analysis_watchdog_job_already_scheduled(job_id=job_id):
        return job_id

    if _is_memory_queue_mode():
        _MEMORY_ANALYSIS_WATCHDOG_JOB_IDS.add(job_id)

    return enqueue_delayed_job(
        analysis_watchdog_job,
        queue_name=settings.analysis_pipeline_queue_name,
        when=scheduled_for,
        kwargs={},
        flow='evaluation.analysis.watchdog',
        request_id=None,
        job_id=job_id,
        description='evaluation.analysis.watchdog',
        job_timeout_seconds=max(60, _analysis_watchdog_interval_seconds()),
        result_ttl_seconds=ANALYSIS_RESULT_TTL_SECONDS,
        failure_ttl_seconds=ANALYSIS_FAILURE_TTL_SECONDS,
    )


def analysis_retry_intervals(*, retry_limit: int) -> list[int]:
    if retry_limit <= 0:
        return []
    return [2**attempt for attempt in range(1, retry_limit + 1)]


def _build_retry() -> Retry | None:
    intervals = analysis_retry_intervals(retry_limit=settings.analysis_pipeline_retry_limit)
    if not intervals:
        return None
    return Retry(max=settings.analysis_pipeline_retry_limit, interval=intervals)


def _batch_retry_delay_seconds(*, retry_count: int) -> int | None:
    retry_steps = analysis_retry_intervals(retry_limit=settings.analysis_pipeline_retry_limit)
    if retry_count <= 0 or retry_count > len(retry_steps):
        return None
    return retry_steps[retry_count - 1]


def queue_period_analysis_job(
    *,
    period_id: int,
    request_id: str | None = None,
) -> str:
    if not _claim_analysis_enqueue_marker(period_id=period_id):
        return analysis_job_id_for_period(period_id)

    try:
        return enqueue_delayed_job(
            evaluation_analysis_job,
            queue_name=settings.analysis_pipeline_queue_name,
            when=ensure_timezone(now()),
            kwargs={'period_id': period_id},
            flow='evaluation.analysis.run',
            request_id=request_id,
            job_id=analysis_job_id_for_period(period_id),
            description=f'evaluation.analysis.run:{period_id}',
            job_timeout_seconds=_analysis_job_timeout_seconds(),
            result_ttl_seconds=ANALYSIS_RESULT_TTL_SECONDS,
            failure_ttl_seconds=ANALYSIS_FAILURE_TTL_SECONDS,
            retry=_build_retry(),
        )
    except Exception:
        _clear_analysis_enqueue_marker(period_id=period_id)
        raise


def queue_analysis_run_job(
    *,
    run_id: int,
    request_id: str | None = None,
) -> str:
    if not _claim_analysis_run_enqueue_marker(run_id=run_id):
        return analysis_job_id_for_run(run_id)

    try:
        return enqueue_delayed_job(
            evaluation_analysis_job,
            queue_name=settings.analysis_pipeline_queue_name,
            when=ensure_timezone(now()),
            kwargs={'run_id': run_id},
            flow='evaluation.analysis.run',
            request_id=request_id,
            job_id=analysis_job_id_for_run(run_id),
            description=f'evaluation.analysis.run:{run_id}',
            job_timeout_seconds=_analysis_job_timeout_seconds(),
            result_ttl_seconds=ANALYSIS_RESULT_TTL_SECONDS,
            failure_ttl_seconds=ANALYSIS_FAILURE_TTL_SECONDS,
            retry=_build_retry(),
        )
    except Exception:
        _clear_analysis_run_enqueue_marker(run_id=run_id)
        raise


def queue_analysis_batch_job(
    *,
    run_id: int,
    batch_id: int,
    batch_index: int,
    request_id: str | None = None,
    delay_seconds: int | None = None,
) -> str:
    if not _claim_analysis_batch_enqueue_marker(batch_id=batch_id):
        return analysis_batch_job_id(run_id=run_id, batch_id=batch_id)

    when = ensure_timezone(now())
    if delay_seconds:
        when = when + timedelta(seconds=delay_seconds)

    try:
        return enqueue_delayed_job(
            evaluation_analysis_batch_job,
            queue_name=settings.analysis_pipeline_ml_queue_name,
            when=when,
            kwargs={'run_id': run_id, 'batch_id': batch_id},
            flow='evaluation.analysis.batch',
            request_id=request_id,
            job_id=analysis_batch_job_id(run_id=run_id, batch_id=batch_id),
            description=f'evaluation.analysis.batch:{run_id}:{batch_index}',
            job_timeout_seconds=settings.analysis_pipeline_ml_job_timeout_seconds,
            result_ttl_seconds=ANALYSIS_RESULT_TTL_SECONDS,
            failure_ttl_seconds=ANALYSIS_FAILURE_TTL_SECONDS,
        )
    except Exception:
        _clear_analysis_batch_enqueue_marker(batch_id=batch_id)
        raise


def evaluation_analysis_job(
    *,
    period_id: int | None = None,
    run_id: int | None = None,
    request_id: str | None = None,
    reference_time_iso: str | None = None,
) -> dict[str, bool | int | str | None]:
    if period_id is not None:
        _clear_analysis_enqueue_marker(period_id=period_id)
    if run_id is not None:
        _clear_analysis_run_enqueue_marker(run_id=run_id)
    result = asyncio.run(
        _run_evaluation_analysis_coordinator_job_in_new_session(
            period_id=period_id,
            run_id=run_id,
            request_id=request_id,
            reference_time_iso=reference_time_iso,
            session_factory=async_session_factory,
        )
    )
    return result.to_dict()


def evaluation_analysis_batch_job(
    *,
    run_id: int,
    batch_id: int,
    request_id: str | None = None,
    reference_time_iso: str | None = None,
) -> dict[str, int | str | None]:
    _clear_analysis_batch_enqueue_marker(batch_id=batch_id)
    result = asyncio.run(
        _run_evaluation_analysis_batch_job_in_new_session(
            run_id=run_id,
            batch_id=batch_id,
            request_id=request_id,
            reference_time_iso=reference_time_iso,
            session_factory=async_session_factory,
        )
    )
    return result.to_dict()


def analysis_watchdog_job() -> dict[str, object]:
    if _is_memory_queue_mode():
        _MEMORY_ANALYSIS_WATCHDOG_JOB_IDS.discard(analysis_watchdog_job_id())
    result = asyncio.run(
        _run_analysis_watchdog_job_in_new_session(session_factory=async_session_factory)
    )
    return result.to_dict()


async def reconcile_analysis_runs_on_startup(
    *,
    session_factory: async_sessionmaker[AsyncSession] = async_session_factory,
) -> AnalysisStartupReconciliationResult:
    if not settings.analysis_pipeline_enabled:
        return AnalysisStartupReconciliationResult(
            action='analysis_pipeline_disabled',
            cutover_at=None,
        )
    if not settings.analysis_pipeline_reconciliation_enabled:
        return AnalysisStartupReconciliationResult(
            action='reconciliation_disabled',
            cutover_at=None,
        )

    cutover_at = settings.analysis_pipeline_reconciliation_cutover_at
    if cutover_at is None:
        logger.warning(
            'evaluation_analysis.startup_reconciliation_missing_cutover',
            extra={'analysis_pipeline_reconciliation_enabled': True},
        )
        return AnalysisStartupReconciliationResult(
            action='missing_cutover',
            cutover_at=None,
        )

    try:
        async with session_factory() as session:
            run_service = EvaluationAnalysisRunService(session=session, settings=settings)
            reconciliation_started_at = now()
            candidates = await run_service.list_startup_reconciliation_candidates(
                cutover_at=cutover_at,
                stale_in_progress_before=(
                    reconciliation_started_at - timedelta(seconds=_analysis_job_timeout_seconds())
                ),
                stale_batch_in_progress_before=(
                    reconciliation_started_at
                    - timedelta(seconds=settings.analysis_pipeline_ml_job_timeout_seconds)
                ),
            )

            queued_period_ids: list[int] = []
            queued_run_ids: list[int] = []
            missing_run_period_ids: list[int] = []
            stranded_run_period_ids: list[int] = []
            stranded_run_ids: list[int] = []
            failed_enqueue_period_ids: list[int] = []
            failed_enqueue_run_ids: list[int] = []
            for candidate in candidates:
                if candidate.is_missing_run:
                    creation = await run_service.ensure_run_for_period(
                        period_id=int(candidate.period_id)
                    )
                    if creation.action not in {'created', 'duplicate'}:
                        continue
                    if creation.action == 'created':
                        missing_run_period_ids.append(int(candidate.period_id))
                    elif creation.status not in {
                        AnalysisRunStatus.PENDING,
                        AnalysisRunStatus.IN_PROGRESS,
                    }:
                        continue
                elif candidate.should_queue_by_run_id:
                    stranded_run_ids.append(candidate.run_id)
                else:
                    stranded_run_period_ids.append(int(candidate.period_id))

                try:
                    if candidate.should_queue_by_run_id:
                        queue_analysis_run_job(run_id=candidate.run_id, request_id=None)
                        queued_run_ids.append(candidate.run_id)
                    else:
                        queue_period_analysis_job(
                            period_id=int(candidate.period_id), request_id=None
                        )
                        queued_period_ids.append(int(candidate.period_id))
                except Exception as exc:
                    if candidate.should_queue_by_run_id:
                        failed_enqueue_run_ids.append(candidate.run_id)
                    else:
                        failed_enqueue_period_ids.append(int(candidate.period_id))
                    await mark_analysis_run_enqueue_failure(
                        period_id=None
                        if candidate.should_queue_by_run_id
                        else int(candidate.period_id),
                        run_id=candidate.run_id if candidate.should_queue_by_run_id else None,
                        error=exc,
                        session=session,
                    )
    except Exception:
        logger.exception('evaluation_analysis.startup_reconciliation_failed')
        return AnalysisStartupReconciliationResult(
            action='failed',
            cutover_at=cutover_at.isoformat(),
        )

    if failed_enqueue_period_ids or failed_enqueue_run_ids:
        action = 'partial_failure'
    elif queued_period_ids or queued_run_ids:
        action = 'queued'
    else:
        action = 'noop'

    return AnalysisStartupReconciliationResult(
        action=action,
        cutover_at=cutover_at.isoformat(),
        queued_period_ids=tuple(queued_period_ids),
        queued_run_ids=tuple(queued_run_ids),
        missing_run_period_ids=tuple(missing_run_period_ids),
        stranded_run_period_ids=tuple(stranded_run_period_ids),
        stranded_run_ids=tuple(stranded_run_ids),
        failed_enqueue_period_ids=tuple(failed_enqueue_period_ids),
        failed_enqueue_run_ids=tuple(failed_enqueue_run_ids),
    )


async def reconcile_analysis_runs_with_watchdog(
    *,
    session_factory: async_sessionmaker[AsyncSession] = async_session_factory,
) -> AnalysisWatchdogResult:
    if not settings.analysis_pipeline_enabled:
        return AnalysisWatchdogResult(action='analysis_pipeline_disabled')

    queued_run_ids: list[int] = []
    try:
        async with session_factory() as session:
            run_service = EvaluationAnalysisRunService(session=session, settings=settings)
            candidate_run_ids = await run_service.list_watchdog_run_ids()
            reference_time = ensure_timezone(now())
            for run_id in candidate_run_ids:
                run = await run_service.get_run_by_id(run_id=run_id, for_update=True)
                if run is None:
                    continue
                if run.status is AnalysisRunStatus.PENDING:
                    queue_analysis_run_job(run_id=run.id, request_id=None)
                    queued_run_ids.append(run.id)
                    continue
                if run.status is not AnalysisRunStatus.IN_PROGRESS:
                    continue
                if not run.batches:
                    if _run_is_stale_in_progress(
                        status=run.status,
                        started_at=run.started_at,
                        reference_time=reference_time,
                    ):
                        queue_analysis_run_job(run_id=run.id, request_id=None)
                        queued_run_ids.append(run.id)
                    continue
                if _find_dispatchable_batch(run=run, reference_time=reference_time) is not None:
                    queue_analysis_run_job(run_id=run.id, request_id=None)
                    queued_run_ids.append(run.id)
                    continue
                if not _run_has_non_terminal_batches(run=run):
                    queue_analysis_run_job(run_id=run.id, request_id=None)
                    queued_run_ids.append(run.id)
    except Exception:
        logger.exception('evaluation_analysis.watchdog_failed')
        next_job_id = ensure_analysis_watchdog_job_scheduled()
        return AnalysisWatchdogResult(action='failed', next_job_id=next_job_id)

    next_job_id = ensure_analysis_watchdog_job_scheduled()
    return AnalysisWatchdogResult(
        action='queued' if queued_run_ids else 'noop',
        queued_run_ids=tuple(queued_run_ids),
        next_job_id=next_job_id,
    )


def _record_is_stale(
    *,
    started_at: datetime | None,
    reference_time: datetime,
    timeout_seconds: int,
) -> bool:
    if started_at is None:
        return True
    return normalize_analysis_run_record_datetime(started_at) <= (
        reference_time - timedelta(seconds=timeout_seconds)
    )


def _run_is_stale_in_progress(
    *,
    status: AnalysisRunStatus,
    started_at: datetime | None,
    reference_time: datetime,
) -> bool:
    return status is AnalysisRunStatus.IN_PROGRESS and _record_is_stale(
        started_at=started_at,
        reference_time=reference_time,
        timeout_seconds=_analysis_job_timeout_seconds(),
    )


def _batch_is_stale_in_progress(
    *,
    batch_status: AnalysisBatchStatus,
    started_at: datetime | None,
    reference_time: datetime,
) -> bool:
    return batch_status is AnalysisBatchStatus.IN_PROGRESS and _record_is_stale(
        started_at=started_at,
        reference_time=reference_time,
        timeout_seconds=settings.analysis_pipeline_ml_job_timeout_seconds,
    )


def _run_has_non_terminal_batches(
    *,
    run,
) -> bool:
    return any(
        batch.status in {AnalysisBatchStatus.PENDING, AnalysisBatchStatus.IN_PROGRESS}
        for batch in run.batches
    )


def _find_dispatchable_batch(
    *,
    run,
    reference_time: datetime,
):
    ordered_batches = sorted(run.batches, key=lambda batch: batch.batch_index)
    if any(
        batch.status is AnalysisBatchStatus.IN_PROGRESS
        and not _batch_is_stale_in_progress(
            batch_status=batch.status,
            started_at=batch.started_at,
            reference_time=reference_time,
        )
        for batch in ordered_batches
    ):
        return None

    for batch in ordered_batches:
        if batch.status is AnalysisBatchStatus.IN_PROGRESS and _batch_is_stale_in_progress(
            batch_status=batch.status,
            started_at=batch.started_at,
            reference_time=reference_time,
        ):
            return batch

    for batch in ordered_batches:
        if batch.status is AnalysisBatchStatus.PENDING:
            return batch

    return None


def _build_result_from_run(
    *,
    action: str,
    period_id: int | None,
    run,
    status_before: str | None,
    queued_batch_id: int | None = None,
    queued_batch_index: int | None = None,
) -> EvaluationAnalysisJobResult:
    detail = EvaluationAnalysisRunService.build_run_detail(run=run)
    return EvaluationAnalysisJobResult(
        period_id=period_id,
        run_id=run.id,
        action=action,
        status_before=status_before,
        status_after=run.status.value,
        no_responses=detail.no_responses,
        has_incomplete_results_warning=detail.has_incomplete_results_warning,
        queued_batch_id=queued_batch_id,
        queued_batch_index=queued_batch_index,
    )


def _analysis_status_from_value(value: str | None) -> AnalysisRunStatus | None:
    if value is None:
        return None
    try:
        return AnalysisRunStatus(value)
    except ValueError:
        return None


async def _dispatch_run_alerts_if_needed(
    *,
    session: AsyncSession,
    run,
    request_id: str | None,
    previous_status: AnalysisRunStatus | None = None,
) -> None:
    if run.status not in {
        AnalysisRunStatus.PENDING,
        AnalysisRunStatus.IN_PROGRESS,
        AnalysisRunStatus.COMPLETED,
        AnalysisRunStatus.COMPLETED_PARTIAL,
        AnalysisRunStatus.FAILED,
    }:
        return
    alert_service = EvaluationAnalysisAlertService(session=session, settings=settings)
    await alert_service.dispatch_run_alert(
        run=run,
        request_id=request_id,
        previous_status=previous_status,
    )
    if run.status is AnalysisRunStatus.COMPLETED:
        await alert_service.dispatch_results_available_alert(run=run, request_id=request_id)


async def _initialize_analysis_run(
    *,
    session: AsyncSession,
    period_id: int,
    request_id: str | None,
    reference_time: datetime,
    run_service: EvaluationAnalysisRunService,
    preflight_service: EvaluationAnalysisPreflightService,
    ingestion_service: EvaluationAnalysisIngestionService,
    result_service: EvaluationAnalysisResultsService,
    run,
    status_before: str | None,
    queue_follow_up: bool,
) -> EvaluationAnalysisJobResult:
    if status_before == AnalysisRunStatus.PENDING.value:
        await _dispatch_run_alerts_if_needed(
            session=session,
            run=run,
            request_id=request_id,
            previous_status=None,
        )
    await run_service.begin_run(run=run)
    await _dispatch_run_alerts_if_needed(
        session=session,
        run=run,
        request_id=request_id,
        previous_status=_analysis_status_from_value(status_before),
    )
    preflight = await preflight_service.run_for_period(period_id=period_id)
    run_service.apply_preflight_result(run=run, preflight=preflight)
    await result_service.reset_materialized_results(run_id=run.id)
    await ingestion_service.reset_quantitative_intermediates(run_id=run.id)
    await run_service.clear_batches(run=run)

    if preflight.no_responses:
        run.faculty_with_no_results = []
        run_service.mark_no_response_success(run)
        await _dispatch_run_alerts_if_needed(
            session=session,
            run=run,
            request_id=request_id,
            previous_status=_analysis_status_from_value(status_before),
        )
        await session.commit()
        return _build_result_from_run(
            action='completed',
            period_id=period_id,
            run=run,
            status_before=status_before,
        )

    batches = await run_service.ensure_stub_batches(
        run=run,
        submission_ids=preflight.submission_ids,
    )
    await session.flush()
    dispatch_batch = min(batches, key=lambda batch: batch.batch_index, default=None)
    if dispatch_batch is None:
        raise RuntimeError(
            f'Analysis run {run.id} created {len(batches)} stub batches but none were dispatchable.'
        )

    if queue_follow_up:
        queue_analysis_batch_job(
            run_id=run.id,
            batch_id=dispatch_batch.id,
            batch_index=dispatch_batch.batch_index,
            request_id=request_id,
        )

    await session.commit()
    return _build_result_from_run(
        action='queued',
        period_id=period_id,
        run=run,
        status_before=status_before,
        queued_batch_id=dispatch_batch.id,
        queued_batch_index=dispatch_batch.batch_index,
    )


async def _initialize_historical_analysis_run(
    *,
    session: AsyncSession,
    request_id: str | None,
    run_service: EvaluationAnalysisRunService,
    ingestion_service: EvaluationAnalysisIngestionService,
    result_service: EvaluationAnalysisResultsService,
    run,
    status_before: str | None,
    queue_follow_up: bool,
) -> EvaluationAnalysisJobResult:
    archive = run.timeframe.source_archive
    if archive is None:
        raise AnalysisPermanentBatchError(
            f'Historical archive {run.timeframe.source_archive_id} is missing.'
        )
    if archive.template is None or archive.template_version is None:
        await session.refresh(archive, attribute_names=['template', 'template_version'])
    structure = load_historical_template_structure(archive)
    config = derive_historical_run_configuration(archive, structure)

    if status_before == AnalysisRunStatus.PENDING.value:
        await _dispatch_run_alerts_if_needed(
            session=session,
            run=run,
            request_id=request_id,
            previous_status=None,
        )
    await run_service.begin_run(run=run)
    await _dispatch_run_alerts_if_needed(
        session=session,
        run=run,
        request_id=request_id,
        previous_status=_analysis_status_from_value(status_before),
    )
    run.form_config_type = config.form_config_type
    run.score_composition = config.score_composition
    run.batch_size = settings.analysis_pipeline_batch_size
    run.batch_count = 0
    run.batches_completed = 0
    run.batches_skipped = 0
    run.no_responses = False
    run.weight_normalization_applied = config.weight_normalization_applied
    run.original_weights = config.original_weights
    run.normalized_weights = config.normalized_weights

    await result_service.reset_materialized_results(run_id=run.id)
    await ingestion_service.reset_quantitative_intermediates(run_id=run.id)
    await run_service.clear_batches(run=run)

    run.source_record_count = await run_service.count_historical_records(archive_id=archive.id)
    record_ranges = await run_service.list_historical_record_ranges(archive_id=archive.id)
    if not record_ranges:
        run.faculty_with_no_results = []
        run_service.mark_no_response_success(run)
        await _dispatch_run_alerts_if_needed(
            session=session,
            run=run,
            request_id=request_id,
            previous_status=_analysis_status_from_value(status_before),
        )
        await session.commit()
        return _build_result_from_run(
            action='completed',
            period_id=run.period_id,
            run=run,
            status_before=status_before,
        )

    batches = await run_service.ensure_historical_stub_batches(run=run, record_ranges=record_ranges)
    await session.flush()
    dispatch_batch = min(batches, key=lambda batch: batch.batch_index, default=None)
    if dispatch_batch is None:
        raise RuntimeError(
            'Historical analysis run '
            f'{run.id} created {len(batches)} stub batches but none were dispatchable.'
        )

    if queue_follow_up:
        queue_analysis_batch_job(
            run_id=run.id,
            batch_id=dispatch_batch.id,
            batch_index=dispatch_batch.batch_index,
            request_id=request_id,
        )

    await session.commit()
    return _build_result_from_run(
        action='queued',
        period_id=run.period_id,
        run=run,
        status_before=status_before,
        queued_batch_id=dispatch_batch.id,
        queued_batch_index=dispatch_batch.batch_index,
    )


async def _recover_or_split_stale_batch(
    *,
    run_service: EvaluationAnalysisRunService,
    run,
    batch,
) -> list:
    scope_ids = await run_service.load_scope_ids_for_batch(run=run, batch=batch)
    if len(scope_ids) >= 2:
        return await run_service.split_batch(run=run, batch=batch, scope_ids=scope_ids)
    run_service.reset_batch_for_recovery(batch=batch)
    await run_service.session.flush()
    return [batch]


async def _run_historical_analysis_coordinator_job(
    *,
    session: AsyncSession,
    run,
    request_id: str | None,
    reference_time: datetime,
    queue_follow_up: bool,
    aggregation_service: EvaluationAnalysisAggregationService,
    ingestion_service: EvaluationAnalysisIngestionService,
    result_service: EvaluationAnalysisResultsService,
    run_service: EvaluationAnalysisRunService,
) -> EvaluationAnalysisJobResult:
    status_before = run.status.value
    if run.status in {AnalysisRunStatus.COMPLETED, AnalysisRunStatus.COMPLETED_PARTIAL}:
        await session.commit()
        return _build_result_from_run(
            action='noop',
            period_id=run.period_id,
            run=run,
            status_before=status_before,
        )

    try:
        if run.status in {AnalysisRunStatus.PENDING, AnalysisRunStatus.FAILED} or (
            run.status is AnalysisRunStatus.IN_PROGRESS
            and not run.batches
            and _run_is_stale_in_progress(
                status=run.status,
                started_at=run.started_at,
                reference_time=reference_time,
            )
        ):
            return await _initialize_historical_analysis_run(
                session=session,
                request_id=request_id,
                run_service=run_service,
                ingestion_service=ingestion_service,
                result_service=result_service,
                run=run,
                status_before=status_before,
                queue_follow_up=queue_follow_up,
            )

        if run.status is AnalysisRunStatus.IN_PROGRESS and not run.batches:
            await session.commit()
            return _build_result_from_run(
                action='noop',
                period_id=run.period_id,
                run=run,
                status_before=status_before,
            )

        run_service.sync_batch_progress(run=run)
        dispatch_batch = _find_dispatchable_batch(run=run, reference_time=reference_time)
        if dispatch_batch is not None:
            if dispatch_batch.status is AnalysisBatchStatus.IN_PROGRESS:
                replacements = await _recover_or_split_stale_batch(
                    run_service=run_service,
                    run=run,
                    batch=dispatch_batch,
                )
                dispatch_batch = min(replacements, key=lambda batch: batch.batch_index)
            if queue_follow_up:
                queue_analysis_batch_job(
                    run_id=run.id,
                    batch_id=dispatch_batch.id,
                    batch_index=dispatch_batch.batch_index,
                    request_id=request_id,
                )
            await session.commit()
            return _build_result_from_run(
                action='queued',
                period_id=run.period_id,
                run=run,
                status_before=status_before,
                queued_batch_id=dispatch_batch.id,
                queued_batch_index=dispatch_batch.batch_index,
            )

        if _run_has_non_terminal_batches(run=run):
            await session.commit()
            return _build_result_from_run(
                action='noop',
                period_id=run.period_id,
                run=run,
                status_before=status_before,
            )

        aggregation = await aggregation_service.aggregate_run(run=run)
        await result_service.materialize_results(
            run_id=run.id,
            period_id=run.period_id,
            aggregation=aggregation,
        )
        run_service.finalize_run(run=run)
        await _dispatch_run_alerts_if_needed(
            session=session,
            run=run,
            request_id=request_id,
            previous_status=_analysis_status_from_value(status_before),
        )
        await session.commit()
        return _build_result_from_run(
            action='completed',
            period_id=run.period_id,
            run=run,
            status_before=status_before,
        )
    except Exception as exc:
        await run_service.mark_run_failed(run=run, exc=exc)
        raise


async def run_evaluation_analysis_coordinator_job(
    *,
    session: AsyncSession,
    period_id: int | None = None,
    run_id: int | None = None,
    request_id: str | None = None,
    reference_time: datetime | None = None,
    queue_follow_up: bool = True,
) -> EvaluationAnalysisJobResult:
    current_time = ensure_timezone(reference_time or now())

    run_service = EvaluationAnalysisRunService(session=session, settings=settings)
    aggregation_service = EvaluationAnalysisAggregationService(session=session, settings=settings)
    ingestion_service = EvaluationAnalysisIngestionService(session=session, settings=settings)
    preflight_service = EvaluationAnalysisPreflightService(session=session, settings=settings)
    result_service = EvaluationAnalysisResultsService(
        session=session,
        settings=settings,
    )
    if run_id is not None:
        run = await run_service.get_run_by_id(run_id=run_id, for_update=True)
        period_id = run.period_id if run is not None else None
    else:
        run = await run_service.get_run_for_period(period_id=period_id, for_update=True)
    if run is None:
        await session.commit()
        return EvaluationAnalysisJobResult(
            period_id=period_id,
            run_id=None,
            action='missing',
            status_before=None,
            status_after=None,
        )

    if run.timeframe.source_kind is AnalysisTimeframeSourceKind.HISTORICAL_ARCHIVE:
        return await _run_historical_analysis_coordinator_job(
            session=session,
            run=run,
            request_id=request_id,
            reference_time=current_time,
            queue_follow_up=queue_follow_up,
            aggregation_service=aggregation_service,
            ingestion_service=ingestion_service,
            result_service=result_service,
            run_service=run_service,
        )

    status_before = run.status.value
    if run.status in {AnalysisRunStatus.COMPLETED, AnalysisRunStatus.COMPLETED_PARTIAL}:
        await session.commit()
        return _build_result_from_run(
            action='noop',
            period_id=period_id,
            run=run,
            status_before=status_before,
        )

    try:
        if run.status in {AnalysisRunStatus.PENDING, AnalysisRunStatus.FAILED} or (
            run.status is AnalysisRunStatus.IN_PROGRESS
            and not run.batches
            and _run_is_stale_in_progress(
                status=run.status,
                started_at=run.started_at,
                reference_time=current_time,
            )
        ):
            return await _initialize_analysis_run(
                session=session,
                period_id=period_id,
                request_id=request_id,
                reference_time=current_time,
                run_service=run_service,
                preflight_service=preflight_service,
                ingestion_service=ingestion_service,
                result_service=result_service,
                run=run,
                status_before=status_before,
                queue_follow_up=queue_follow_up,
            )

        if run.status is AnalysisRunStatus.IN_PROGRESS and not run.batches:
            await session.commit()
            return _build_result_from_run(
                action='noop',
                period_id=period_id,
                run=run,
                status_before=status_before,
            )

        run_service.sync_batch_progress(run=run)
        dispatch_batch = _find_dispatchable_batch(run=run, reference_time=current_time)
        if dispatch_batch is not None:
            if dispatch_batch.status is AnalysisBatchStatus.IN_PROGRESS:
                replacements = await _recover_or_split_stale_batch(
                    run_service=run_service,
                    run=run,
                    batch=dispatch_batch,
                )
                dispatch_batch = min(replacements, key=lambda batch: batch.batch_index)
            if queue_follow_up:
                queue_analysis_batch_job(
                    run_id=run.id,
                    batch_id=dispatch_batch.id,
                    batch_index=dispatch_batch.batch_index,
                    request_id=request_id,
                )
            await session.commit()
            return _build_result_from_run(
                action='queued',
                period_id=period_id,
                run=run,
                status_before=status_before,
                queued_batch_id=dispatch_batch.id,
                queued_batch_index=dispatch_batch.batch_index,
            )

        if _run_has_non_terminal_batches(run=run):
            await session.commit()
            return _build_result_from_run(
                action='noop',
                period_id=period_id,
                run=run,
                status_before=status_before,
            )

        aggregates = await aggregation_service.aggregate_run(run=run)
        await result_service.materialize_results(
            run_id=run.id,
            period_id=run.period_id,
            aggregation=aggregates,
        )
        run_service.finalize_run(run=run)
        await _dispatch_run_alerts_if_needed(
            session=session,
            run=run,
            request_id=request_id,
            previous_status=_analysis_status_from_value(status_before),
        )
        await session.commit()
        return _build_result_from_run(
            action='completed',
            period_id=period_id,
            run=run,
            status_before=status_before,
        )
    except AnalysisPreflightError as exc:
        await session.rollback()
        run = await run_service.get_run_for_period(period_id=period_id, for_update=True)
        if run is None:
            return EvaluationAnalysisJobResult(
                period_id=period_id,
                run_id=None,
                action='failed',
                status_before=status_before,
                status_after=None,
                no_responses=False,
                has_incomplete_results_warning=False,
            )
        await run_service.clear_batches(run=run)
        run_service.mark_failed(run, errors=[exc.to_error_summary()])
        await _dispatch_run_alerts_if_needed(
            session=session,
            run=run,
            request_id=request_id,
            previous_status=_analysis_status_from_value(status_before),
        )
        await session.commit()
        return _build_result_from_run(
            action='failed',
            period_id=period_id,
            run=run,
            status_before=status_before,
        )
    except Exception as exc:
        await session.rollback()
        run = await run_service.get_run_for_period(period_id=period_id, for_update=True)
        if run is None:
            return EvaluationAnalysisJobResult(
                period_id=period_id,
                run_id=None,
                action='failed',
                status_before=status_before,
                status_after=None,
                no_responses=False,
                has_incomplete_results_warning=False,
            )
        run_service.mark_failed(
            run,
            errors=[
                {
                    'stage': 'orchestration',
                    'code': 'analysis_orchestration_failed',
                    'message': str(exc),
                    'exception_type': type(exc).__name__,
                }
            ],
        )
        await _dispatch_run_alerts_if_needed(
            session=session,
            run=run,
            request_id=request_id,
            previous_status=_analysis_status_from_value(status_before),
        )
        await session.commit()
        return _build_result_from_run(
            action='failed',
            period_id=period_id,
            run=run,
            status_before=status_before,
        )


async def run_evaluation_analysis_batch_job(
    *,
    session: AsyncSession,
    run_id: int,
    batch_id: int,
    request_id: str | None = None,
    reference_time: datetime | None = None,
    queue_follow_up: bool = True,
) -> EvaluationAnalysisBatchJobResult:
    current_time = ensure_timezone(reference_time or now())

    run_service = EvaluationAnalysisRunService(session=session, settings=settings)
    ingestion_service = EvaluationAnalysisIngestionService(session=session, settings=settings)

    run = await run_service.get_run_by_id(run_id=run_id)
    if run is None:
        await session.commit()
        return EvaluationAnalysisBatchJobResult(
            period_id=None,
            run_id=None,
            batch_id=None,
            action='missing',
            status_before=None,
            status_after=None,
        )

    batch = run_service.find_batch(run=run, batch_id=batch_id)
    if batch is None:
        await session.commit()
        return EvaluationAnalysisBatchJobResult(
            period_id=run.period_id,
            run_id=run.id,
            batch_id=batch_id,
            action='missing',
            status_before=None,
            status_after=None,
        )

    status_before = batch.status.value
    if batch.status in {AnalysisBatchStatus.COMPLETED, AnalysisBatchStatus.SKIPPED}:
        await session.commit()
        return EvaluationAnalysisBatchJobResult(
            period_id=run.period_id,
            run_id=run.id,
            batch_id=batch.id,
            action='noop',
            status_before=status_before,
            status_after=status_before,
            retry_count=batch.retry_count,
        )
    if batch.status is AnalysisBatchStatus.IN_PROGRESS and not _batch_is_stale_in_progress(
        batch_status=batch.status,
        started_at=batch.started_at,
        reference_time=current_time,
    ):
        await session.commit()
        return EvaluationAnalysisBatchJobResult(
            period_id=run.period_id,
            run_id=run.id,
            batch_id=batch.id,
            action='noop',
            status_before=status_before,
            status_after=status_before,
            retry_count=batch.retry_count,
        )

    await run_service.mark_batch_in_progress(batch=batch)
    try:
        run = await run_service.get_run_by_id(run_id=run_id)
        if run is None:
            return EvaluationAnalysisBatchJobResult(
                period_id=None,
                run_id=None,
                batch_id=batch_id,
                action='missing',
                status_before=status_before,
                status_after=None,
            )
        batch = run_service.find_batch(run=run, batch_id=batch_id)
        if batch is None:
            return EvaluationAnalysisBatchJobResult(
                period_id=run.period_id,
                run_id=run.id,
                batch_id=batch_id,
                action='missing',
                status_before=status_before,
                status_after=None,
            )

        scope_ids = await run_service.load_scope_ids_for_batch(run=run, batch=batch)
        if not scope_ids:
            if batch.has_historical_scope:
                raise AnalysisPermanentBatchError(
                    'Analysis batch '
                    f'{batch.id} does not resolve any historical records for archive '
                    f'{run.timeframe.source_archive_id}.'
                )
            raise AnalysisPermanentBatchError(
                'Analysis batch '
                f'{batch.id} does not resolve any submissions for period {run.period_id}.'
            )

        if batch.has_historical_scope:
            await ingestion_service.ingest_historical_batch(
                run=run,
                historical_record_ids=scope_ids,
            )
        else:
            await ingestion_service.ingest_quantitative_batch(
                run=run,
                batch=batch,
                submission_ids=scope_ids,
            )
        run_service.mark_batch_completed(run=run, batch=batch)
        await session.commit()

        if queue_follow_up:
            try:
                if run.period_id is not None:
                    queue_period_analysis_job(period_id=run.period_id, request_id=request_id)
                else:
                    queue_analysis_run_job(run_id=run.id, request_id=request_id)
            except Exception as exc:
                await mark_analysis_run_enqueue_failure(
                    period_id=run.period_id,
                    run_id=None if run.period_id is not None else run.id,
                    error=exc,
                    session=session,
                )

        return EvaluationAnalysisBatchJobResult(
            period_id=run.period_id,
            run_id=run.id,
            batch_id=batch.id,
            action='completed',
            status_before=status_before,
            status_after=batch.status.value,
            retry_count=batch.retry_count,
        )
    except Exception as exc:
        await session.rollback()
        run = await run_service.get_run_by_id(run_id=run_id, for_update=True)
        if run is None:
            return EvaluationAnalysisBatchJobResult(
                period_id=None,
                run_id=None,
                batch_id=batch_id,
                action='failed',
                status_before=status_before,
                status_after=None,
            )
        batch = run_service.find_batch(run=run, batch_id=batch_id)
        if batch is None:
            return EvaluationAnalysisBatchJobResult(
                period_id=run.period_id,
                run_id=run.id,
                batch_id=batch_id,
                action='failed',
                status_before=status_before,
                status_after=None,
            )

        try:
            classification = run_service.classify_batch_exception(exc)
        except Exception:
            batch.status = AnalysisBatchStatus.FAILED
            batch.completed_at = now()
            batch.error_tier = 'unexpected'
            batch.error_summary = {
                'stage': 'batch',
                'code': 'analysis_batch_failed',
                'batch_index': batch.batch_index,
                'exception_type': type(exc).__name__,
                'message': str(exc),
            }
            run_service.mark_failed(
                run,
                errors=[
                    {
                        'stage': 'batch',
                        'code': 'analysis_batch_failed',
                        'message': str(exc),
                        'exception_type': type(exc).__name__,
                        'batch_id': batch.id,
                        'batch_index': batch.batch_index,
                    }
                ],
            )
            await _dispatch_run_alerts_if_needed(
                session=session,
                run=run,
                request_id=request_id,
                previous_status=_analysis_status_from_value(status_before),
            )
            await session.commit()
            return EvaluationAnalysisBatchJobResult(
                period_id=run.period_id,
                run_id=run.id,
                batch_id=batch.id,
                action='failed',
                status_before=status_before,
                status_after=batch.status.value,
                retry_count=batch.retry_count,
            )

        if classification.tier.value == 'transient' and (
            batch.retry_count < settings.analysis_pipeline_retry_limit
        ):
            await run_service.increment_retry_count(batch=batch)
            if queue_follow_up:
                try:
                    queue_analysis_batch_job(
                        run_id=run.id,
                        batch_id=batch.id,
                        batch_index=batch.batch_index,
                        request_id=request_id,
                        delay_seconds=_batch_retry_delay_seconds(retry_count=batch.retry_count),
                    )
                except Exception as enqueue_exc:
                    await mark_analysis_run_enqueue_failure(
                        period_id=run.period_id,
                        error=enqueue_exc,
                        session=session,
                    )
            return EvaluationAnalysisBatchJobResult(
                period_id=run.period_id,
                run_id=run.id,
                batch_id=batch.id,
                action='retried',
                status_before=status_before,
                status_after=batch.status.value,
                retry_count=batch.retry_count,
            )

        scope_ids = await run_service.load_scope_ids_for_batch(run=run, batch=batch)
        if classification.tier.value == 'transient' and len(scope_ids) >= 2:
            replacement_batches = await run_service.split_batch(
                run=run,
                batch=batch,
                scope_ids=scope_ids,
            )
            await session.commit()
            if queue_follow_up:
                try:
                    if run.period_id is not None:
                        queue_period_analysis_job(period_id=run.period_id, request_id=request_id)
                    else:
                        queue_analysis_run_job(run_id=run.id, request_id=request_id)
                except Exception as enqueue_exc:
                    await mark_analysis_run_enqueue_failure(
                        period_id=run.period_id,
                        run_id=None if run.period_id is not None else run.id,
                        error=enqueue_exc,
                        session=session,
                    )
            next_batch = min(replacement_batches, key=lambda item: item.batch_index)
            return EvaluationAnalysisBatchJobResult(
                period_id=run.period_id,
                run_id=run.id,
                batch_id=next_batch.id,
                action='split',
                status_before=status_before,
                status_after=next_batch.status.value,
                retry_count=next_batch.retry_count,
            )

        await run_service.skip_batch(
            run=run,
            batch=batch,
            classification=classification,
            exc=exc,
        )
        if queue_follow_up:
            try:
                if run.period_id is not None:
                    queue_period_analysis_job(period_id=run.period_id, request_id=request_id)
                else:
                    queue_analysis_run_job(run_id=run.id, request_id=request_id)
            except Exception as enqueue_exc:
                await mark_analysis_run_enqueue_failure(
                    period_id=run.period_id,
                    run_id=None if run.period_id is not None else run.id,
                    error=enqueue_exc,
                    session=session,
                )
        return EvaluationAnalysisBatchJobResult(
            period_id=run.period_id,
            run_id=run.id,
            batch_id=batch.id,
            action='skipped',
            status_before=status_before,
            status_after=batch.status.value,
            retry_count=batch.retry_count,
        )


async def run_evaluation_analysis_job(
    *,
    session: AsyncSession,
    period_id: int,
    request_id: str | None = None,
    reference_time: datetime | None = None,
) -> EvaluationAnalysisJobResult:
    current_time = ensure_timezone(reference_time or now())
    result = await run_evaluation_analysis_coordinator_job(
        session=session,
        period_id=period_id,
        request_id=request_id,
        reference_time=current_time,
        queue_follow_up=False,
    )
    if result.action != 'queued' or result.run_id is None:
        return result

    iteration_limit = max(8, (settings.analysis_pipeline_retry_limit + 2) * 8)
    for _ in range(iteration_limit):
        if result.queued_batch_id is None:
            return result

        await run_evaluation_analysis_batch_job(
            session=session,
            run_id=result.run_id,
            batch_id=result.queued_batch_id,
            request_id=request_id,
            reference_time=current_time,
            queue_follow_up=False,
        )
        result = await run_evaluation_analysis_coordinator_job(
            session=session,
            period_id=period_id,
            request_id=request_id,
            reference_time=current_time,
            queue_follow_up=False,
        )
        if result.action != 'queued':
            return result

    raise RuntimeError(
        f'Analysis driver exceeded the iteration limit while processing period {period_id}.'
    )


async def mark_analysis_run_enqueue_failure(
    *,
    period_id: int | None = None,
    run_id: int | None = None,
    error: QueueJobError | Exception,
    session: AsyncSession | None = None,
    session_factory: async_sessionmaker[AsyncSession] = async_session_factory,
) -> None:
    async def _mark_failure(active_session: AsyncSession) -> None:
        run_service = EvaluationAnalysisRunService(session=active_session, settings=settings)
        if run_id is not None:
            run = await run_service.get_run_by_id(run_id=run_id, for_update=True)
        else:
            run = await run_service.get_run_for_period(period_id=period_id, for_update=True)
        if run is None or run.status not in {
            AnalysisRunStatus.PENDING,
            AnalysisRunStatus.IN_PROGRESS,
        }:
            await active_session.rollback()
            return
        run_service.mark_failed(
            run,
            errors=[
                {
                    'stage': 'enqueue',
                    'code': 'analysis_enqueue_failed',
                    'message': str(error),
                    'exception_type': type(error).__name__,
                }
            ],
        )
        alert_service = EvaluationAnalysisAlertService(session=active_session, settings=settings)
        await alert_service.dispatch_run_alert(run=run, request_id=None)

    if session is not None:
        await _mark_failure(session)
        return

    async with session_factory() as active_session:
        await _mark_failure(active_session)


async def _run_evaluation_analysis_coordinator_job_in_new_session(
    *,
    period_id: int | None,
    run_id: int | None,
    request_id: str | None,
    reference_time_iso: str | None,
    session_factory: async_sessionmaker[AsyncSession],
) -> EvaluationAnalysisJobResult:
    reference_time = (
        ensure_timezone(datetime.fromisoformat(reference_time_iso)) if reference_time_iso else None
    )
    async with session_factory() as session:
        return await run_evaluation_analysis_coordinator_job(
            session=session,
            period_id=period_id,
            run_id=run_id,
            request_id=request_id,
            reference_time=reference_time,
            queue_follow_up=True,
        )


async def _run_analysis_watchdog_job_in_new_session(
    *,
    session_factory: async_sessionmaker[AsyncSession],
) -> AnalysisWatchdogResult:
    return await reconcile_analysis_runs_with_watchdog(session_factory=session_factory)


async def _run_evaluation_analysis_batch_job_in_new_session(
    *,
    run_id: int,
    batch_id: int,
    request_id: str | None,
    reference_time_iso: str | None,
    session_factory: async_sessionmaker[AsyncSession],
) -> EvaluationAnalysisBatchJobResult:
    reference_time = (
        ensure_timezone(datetime.fromisoformat(reference_time_iso)) if reference_time_iso else None
    )
    async with session_factory() as session:
        return await run_evaluation_analysis_batch_job(
            session=session,
            run_id=run_id,
            batch_id=batch_id,
            request_id=request_id,
            reference_time=reference_time,
            queue_follow_up=True,
        )


__all__ = [
    'AnalysisStartupReconciliationResult',
    'AnalysisWatchdogResult',
    'ANALYSIS_BATCH_ENQUEUE_MARKER_TTL_SECONDS',
    'ANALYSIS_ENQUEUE_MARKER_TTL_SECONDS',
    'EvaluationAnalysisBatchJobResult',
    'EvaluationAnalysisJobResult',
    'analysis_watchdog_job',
    'analysis_watchdog_job_id',
    'analysis_batch_job_id',
    'analysis_job_id_for_period',
    'analysis_retry_intervals',
    'ensure_analysis_watchdog_job_scheduled',
    'evaluation_analysis_batch_job',
    'evaluation_analysis_job',
    'mark_analysis_run_enqueue_failure',
    'queue_analysis_batch_job',
    'queue_period_analysis_job',
    'reconcile_analysis_runs_with_watchdog',
    'reconcile_analysis_runs_on_startup',
    'run_evaluation_analysis_batch_job',
    'run_evaluation_analysis_coordinator_job',
    'run_evaluation_analysis_job',
]
