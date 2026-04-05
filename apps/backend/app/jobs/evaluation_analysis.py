from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime

from rq import Retry
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.core.timezone import ensure_timezone, now
from app.db.session import async_session_factory
from app.models.evaluations_analysis import AnalysisRunStatus
from app.services.evaluations.analysis_aggregation import (
    EvaluationAnalysisAggregationService,
)
from app.services.evaluations.analysis_ingestion import EvaluationAnalysisIngestionService
from app.services.evaluations.analysis_preflight import (
    AnalysisPreflightError,
    EvaluationAnalysisPreflightService,
)
from app.services.evaluations.analysis_results import (
    EvaluationAnalysisResultsService,
)
from app.services.evaluations.analysis_runs import EvaluationAnalysisRunService
from app.services.queue.core import QueueJobError, enqueue_delayed_job

ANALYSIS_JOB_TIMEOUT_SECONDS = 120
ANALYSIS_RESULT_TTL_SECONDS = 60 * 60
ANALYSIS_FAILURE_TTL_SECONDS = 7 * 24 * 60 * 60


@dataclass(frozen=True, slots=True)
class EvaluationAnalysisJobResult:
    period_id: int
    run_id: int | None
    action: str
    status_before: str | None
    status_after: str | None
    no_responses: bool = False
    has_incomplete_results_warning: bool = False

    def to_dict(self) -> dict[str, bool | int | str | None]:
        return {
            'period_id': self.period_id,
            'run_id': self.run_id,
            'action': self.action,
            'status_before': self.status_before,
            'status_after': self.status_after,
            'no_responses': self.no_responses,
            'has_incomplete_results_warning': self.has_incomplete_results_warning,
        }


def analysis_job_id_for_period(period_id: int) -> str:
    return f'evaluation-period-{period_id}-analysis'


def analysis_retry_intervals(*, retry_limit: int) -> list[int]:
    if retry_limit <= 0:
        return []
    return [2**attempt for attempt in range(1, retry_limit + 1)]


def _build_retry() -> Retry | None:
    intervals = analysis_retry_intervals(retry_limit=settings.analysis_pipeline_retry_limit)
    if not intervals:
        return None
    return Retry(max=settings.analysis_pipeline_retry_limit, interval=intervals)


def queue_period_analysis_job(
    *,
    period_id: int,
    request_id: str | None = None,
) -> str:
    return enqueue_delayed_job(
        evaluation_analysis_job,
        queue_name=settings.analysis_pipeline_queue_name,
        when=ensure_timezone(now()),
        kwargs={'period_id': period_id},
        flow='evaluation.analysis.run',
        request_id=request_id,
        job_id=analysis_job_id_for_period(period_id),
        description=f'evaluation.analysis.run:{period_id}',
        job_timeout_seconds=ANALYSIS_JOB_TIMEOUT_SECONDS,
        result_ttl_seconds=ANALYSIS_RESULT_TTL_SECONDS,
        failure_ttl_seconds=ANALYSIS_FAILURE_TTL_SECONDS,
        retry=_build_retry(),
    )


def evaluation_analysis_job(
    *,
    period_id: int,
    request_id: str | None = None,
    reference_time_iso: str | None = None,
) -> dict[str, bool | int | str | None]:
    result = asyncio.run(
        _run_evaluation_analysis_job_in_new_session(
            period_id=period_id,
            request_id=request_id,
            reference_time_iso=reference_time_iso,
            session_factory=async_session_factory,
        )
    )
    return result.to_dict()


def _partition_submission_ids(
    *,
    submission_ids: tuple[int, ...],
    batch_size: int,
) -> tuple[tuple[int, ...], ...]:
    return tuple(
        submission_ids[start : start + batch_size]
        for start in range(0, len(submission_ids), batch_size)
    )


async def run_evaluation_analysis_job(
    *,
    session: AsyncSession,
    period_id: int,
    request_id: str | None = None,
    reference_time: datetime | None = None,
) -> EvaluationAnalysisJobResult:
    _ = request_id
    _ = reference_time

    run_service = EvaluationAnalysisRunService(session=session, settings=settings)
    aggregation_service = EvaluationAnalysisAggregationService(session=session, settings=settings)
    ingestion_service = EvaluationAnalysisIngestionService(session=session, settings=settings)
    preflight_service = EvaluationAnalysisPreflightService(session=session, settings=settings)
    result_service = EvaluationAnalysisResultsService(
        session=session,
        settings=settings,
    )
    run = await run_service.get_run_for_period(period_id=period_id, for_update=True)
    if run is None:
        await session.rollback()
        return EvaluationAnalysisJobResult(
            period_id=period_id,
            run_id=None,
            action='missing',
            status_before=None,
            status_after=None,
        )

    status_before = run.status.value
    if run.status in {AnalysisRunStatus.COMPLETED, AnalysisRunStatus.COMPLETED_PARTIAL}:
        run_id = run.id
        detail = run_service.build_run_detail(run=run)
        await session.rollback()
        return EvaluationAnalysisJobResult(
            period_id=period_id,
            run_id=run_id,
            action='noop',
            status_before=status_before,
            status_after=status_before,
            no_responses=detail.no_responses,
            has_incomplete_results_warning=detail.has_incomplete_results_warning,
        )

    run_service.mark_in_progress(run)
    try:
        preflight = await preflight_service.run_for_period(period_id=period_id)
        run_service.apply_preflight_result(run=run, preflight=preflight)
        await result_service.reset_materialized_results(run_id=run.id)
        await ingestion_service.reset_quantitative_intermediates(run_id=run.id)
        if preflight.no_responses:
            run.faculty_with_no_results = []
            run_service.mark_no_response_success(run)
        else:
            batches = await run_service.ensure_stub_batches(
                run=run, submission_ids=preflight.submission_ids
            )
            batch_submission_ids = _partition_submission_ids(
                submission_ids=preflight.submission_ids,
                batch_size=settings.analysis_pipeline_batch_size,
            )
            for batch, submission_ids in zip(batches, batch_submission_ids, strict=True):
                await run_service.mark_batch_in_progress(batch=batch)
                await ingestion_service.ingest_quantitative_batch(
                    run=run,
                    batch=batch,
                    submission_ids=submission_ids,
                )
                run_service.mark_batch_completed(run=run, batch=batch)
            aggregates = await aggregation_service.aggregate_run(run=run)
            await result_service.materialize_results(
                run_id=run.id,
                period_id=run.period_id,
                aggregation=aggregates,
            )
            run_service.finalize_run(run=run)

        await session.commit()
        detail = run_service.build_run_detail(run=run)
        return EvaluationAnalysisJobResult(
            period_id=period_id,
            run_id=run.id,
            action='completed',
            status_before=status_before,
            status_after=run.status.value,
            no_responses=detail.no_responses,
            has_incomplete_results_warning=detail.has_incomplete_results_warning,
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
        run_service.mark_failed(run, errors=[exc.to_error_summary()])
        await session.commit()
        return EvaluationAnalysisJobResult(
            period_id=period_id,
            run_id=run.id,
            action='failed',
            status_before=status_before,
            status_after=run.status.value,
            no_responses=run.no_responses,
            has_incomplete_results_warning=False,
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
        await session.commit()
        return EvaluationAnalysisJobResult(
            period_id=period_id,
            run_id=run.id,
            action='failed',
            status_before=status_before,
            status_after=run.status.value,
            no_responses=run.no_responses,
            has_incomplete_results_warning=False,
        )


async def mark_analysis_run_enqueue_failure(
    *,
    period_id: int,
    error: QueueJobError | Exception,
    session_factory: async_sessionmaker[AsyncSession] = async_session_factory,
) -> None:
    async with session_factory() as session:
        run_service = EvaluationAnalysisRunService(session=session, settings=settings)
        run = await run_service.get_run_for_period(period_id=period_id, for_update=True)
        if run is None or run.status is not AnalysisRunStatus.PENDING:
            await session.rollback()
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
        await session.commit()


async def _run_evaluation_analysis_job_in_new_session(
    *,
    period_id: int,
    request_id: str | None,
    reference_time_iso: str | None,
    session_factory: async_sessionmaker[AsyncSession],
) -> EvaluationAnalysisJobResult:
    reference_time = (
        ensure_timezone(datetime.fromisoformat(reference_time_iso)) if reference_time_iso else None
    )
    async with session_factory() as session:
        return await run_evaluation_analysis_job(
            session=session,
            period_id=period_id,
            request_id=request_id,
            reference_time=reference_time,
        )


__all__ = [
    'EvaluationAnalysisJobResult',
    'analysis_job_id_for_period',
    'analysis_retry_intervals',
    'evaluation_analysis_job',
    'mark_analysis_run_enqueue_failure',
    'queue_period_analysis_job',
    'run_evaluation_analysis_job',
]
