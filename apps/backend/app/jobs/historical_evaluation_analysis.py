from __future__ import annotations

import asyncio

from app.core.config import settings
from app.core.timezone import ensure_timezone, now
from app.db.session import async_session_factory
from app.services.evaluations.historical_analysis import HistoricalEvaluationAnalysisService
from app.services.queue.core import enqueue_delayed_job, get_rq_redis_connection

HISTORICAL_ANALYSIS_JOB_TIMEOUT_SECONDS = 10 * 60
HISTORICAL_ANALYSIS_RESULT_TTL_SECONDS = 60 * 60
HISTORICAL_ANALYSIS_FAILURE_TTL_SECONDS = 7 * 24 * 60 * 60
HISTORICAL_ANALYSIS_MARKER_TTL_SECONDS = 5 * 60
_MEMORY_ARCHIVE_ANALYSIS_MARKERS: set[str] = set()
_MEMORY_UNIVERSITY_RECONCILE_MARKERS: set[str] = set()


def historical_archive_analysis_job_id(archive_id: int) -> str:
    return f'historical-evaluation-archive-{archive_id}-analysis'


def historical_university_reconcile_job_id(university_id: int) -> str:
    return f'historical-evaluation-university-{university_id}-reconcile'


def _is_memory_queue_mode() -> bool:
    redis_url = (settings.redis_url or '').strip().lower()
    return redis_url.startswith('memory://')


def _archive_marker_key(archive_id: int) -> str:
    return f'historical-evaluation-analysis:{archive_id}:queued'


def _reconcile_marker_key(university_id: int) -> str:
    return f'historical-evaluation-reconcile:{university_id}:queued'


def _claim_archive_marker(*, archive_id: int) -> bool:
    marker_key = _archive_marker_key(archive_id)
    if _is_memory_queue_mode():
        if marker_key in _MEMORY_ARCHIVE_ANALYSIS_MARKERS:
            return False
        _MEMORY_ARCHIVE_ANALYSIS_MARKERS.add(marker_key)
        return True
    return bool(
        get_rq_redis_connection().set(
            marker_key,
            '1',
            ex=HISTORICAL_ANALYSIS_MARKER_TTL_SECONDS,
            nx=True,
        )
    )


def _clear_archive_marker(*, archive_id: int) -> None:
    marker_key = _archive_marker_key(archive_id)
    if _is_memory_queue_mode():
        _MEMORY_ARCHIVE_ANALYSIS_MARKERS.discard(marker_key)
        return
    get_rq_redis_connection().delete(marker_key)


def _claim_reconcile_marker(*, university_id: int) -> bool:
    marker_key = _reconcile_marker_key(university_id)
    if _is_memory_queue_mode():
        if marker_key in _MEMORY_UNIVERSITY_RECONCILE_MARKERS:
            return False
        _MEMORY_UNIVERSITY_RECONCILE_MARKERS.add(marker_key)
        return True
    return bool(
        get_rq_redis_connection().set(
            marker_key,
            '1',
            ex=HISTORICAL_ANALYSIS_MARKER_TTL_SECONDS,
            nx=True,
        )
    )


def _clear_reconcile_marker(*, university_id: int) -> None:
    marker_key = _reconcile_marker_key(university_id)
    if _is_memory_queue_mode():
        _MEMORY_UNIVERSITY_RECONCILE_MARKERS.discard(marker_key)
        return
    get_rq_redis_connection().delete(marker_key)


def queue_historical_archive_analysis_job(
    *,
    archive_id: int,
    request_id: str | None = None,
) -> str:
    if not _claim_archive_marker(archive_id=archive_id):
        return historical_archive_analysis_job_id(archive_id)
    try:
        return enqueue_delayed_job(
            historical_archive_analysis_job,
            queue_name=settings.analysis_pipeline_queue_name,
            when=ensure_timezone(now()),
            kwargs={'archive_id': archive_id},
            flow='historical_evaluation.analysis',
            request_id=request_id,
            job_id=historical_archive_analysis_job_id(archive_id),
            description=f'historical_evaluation.analysis:{archive_id}',
            job_timeout_seconds=HISTORICAL_ANALYSIS_JOB_TIMEOUT_SECONDS,
            result_ttl_seconds=HISTORICAL_ANALYSIS_RESULT_TTL_SECONDS,
            failure_ttl_seconds=HISTORICAL_ANALYSIS_FAILURE_TTL_SECONDS,
        )
    except Exception:
        _clear_archive_marker(archive_id=archive_id)
        raise


def queue_historical_university_reconcile_job(
    *,
    university_id: int,
    request_id: str | None = None,
) -> str:
    if not _claim_reconcile_marker(university_id=university_id):
        return historical_university_reconcile_job_id(university_id)
    try:
        return enqueue_delayed_job(
            historical_university_reconcile_job,
            queue_name=settings.analysis_pipeline_queue_name,
            when=ensure_timezone(now()),
            kwargs={'university_id': university_id},
            flow='historical_evaluation.reconcile',
            request_id=request_id,
            job_id=historical_university_reconcile_job_id(university_id),
            description=f'historical_evaluation.reconcile:{university_id}',
            job_timeout_seconds=HISTORICAL_ANALYSIS_JOB_TIMEOUT_SECONDS,
            result_ttl_seconds=HISTORICAL_ANALYSIS_RESULT_TTL_SECONDS,
            failure_ttl_seconds=HISTORICAL_ANALYSIS_FAILURE_TTL_SECONDS,
        )
    except Exception:
        _clear_reconcile_marker(university_id=university_id)
        raise


async def _run_archive_analysis(*, archive_id: int) -> None:
    async with async_session_factory() as session:
        service = HistoricalEvaluationAnalysisService(session=session, settings=settings)
        await service.analyze_archive(archive_id=archive_id)


async def _run_university_reconcile(*, university_id: int) -> None:
    async with async_session_factory() as session:
        service = HistoricalEvaluationAnalysisService(session=session, settings=settings)
        await service.reconcile_university_archives(university_id=university_id)


def historical_archive_analysis_job(*, archive_id: int) -> None:
    try:
        asyncio.run(_run_archive_analysis(archive_id=archive_id))
    finally:
        _clear_archive_marker(archive_id=archive_id)


def historical_university_reconcile_job(*, university_id: int) -> None:
    try:
        asyncio.run(_run_university_reconcile(university_id=university_id))
    finally:
        _clear_reconcile_marker(university_id=university_id)


__all__ = [
    'historical_archive_analysis_job',
    'historical_archive_analysis_job_id',
    'historical_university_reconcile_job',
    'historical_university_reconcile_job_id',
    'queue_historical_archive_analysis_job',
    'queue_historical_university_reconcile_job',
]
