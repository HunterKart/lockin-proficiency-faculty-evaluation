from __future__ import annotations

import logging
from datetime import datetime
from functools import lru_cache
from uuid import uuid4

import redis
from rq import Queue, Retry
from rq.exceptions import NoSuchJobError
from rq.job import Job

from app.core.config import settings
from app.core.telemetry import stable_hash
from app.core.timezone import now

logger = logging.getLogger(__name__)
_MEMORY_DELAYED_JOB_IDS: set[str] = set()


class EmailEnqueueError(RuntimeError):
    """Raised when an email job cannot be queued."""


class QueueJobError(RuntimeError):
    """Raised when a non-email RQ job cannot be queued."""


@lru_cache(1)
def get_rq_redis_connection() -> redis.Redis:
    """Create a cached Redis client for RQ workers and enqueue operations."""

    redis_url = settings.rq_worker_redis_dsn
    return redis.from_url(redis_url)


@lru_cache(maxsize=8)
def get_queue(name: str) -> Queue:
    """Return an RQ queue bound to the shared Redis connection."""

    return Queue(name, connection=get_rq_redis_connection())


def _is_memory_queue_mode() -> bool:
    redis_url = settings.rq_worker_redis_dsn.strip().lower()
    return redis_url.startswith('memory://')


def _recipient_hash(recipient: str | None) -> str | None:
    if not recipient:
        return None
    normalized = recipient.strip().lower()
    if not normalized:
        return None
    return stable_hash(normalized, secret=settings.secret_key, context='email-recipient')


def _build_retry() -> Retry | None:
    retry_max = settings.email_queue_retry_max
    if retry_max <= 0:
        return None

    intervals = settings.email_queue_retry_intervals_seconds
    if not intervals:
        return Retry(max=retry_max)
    if len(intervals) == 1:
        return Retry(max=retry_max, interval=intervals[0])
    return Retry(max=retry_max, interval=intervals)


def enqueue_delayed_job(
    job_func,
    *,
    queue_name: str,
    when: datetime,
    kwargs: dict[str, object],
    flow: str,
    request_id: str | None,
    job_id: str,
    description: str,
    job_timeout_seconds: int,
    result_ttl_seconds: int,
    failure_ttl_seconds: int,
    retry: Retry | None = None,
) -> str:
    """Enqueue an RQ job immediately or at a future time with a deterministic job id."""

    metadata: dict[str, object] = {'flow': flow, 'job_id': job_id}
    if request_id:
        metadata['request_id'] = request_id

    if _is_memory_queue_mode():
        _MEMORY_DELAYED_JOB_IDS.add(job_id)
        logger.debug(
            'rq_queue.synthetic_enqueue',
            extra={
                'job_id': job_id,
                'flow': flow,
                'request_id': request_id,
                'scheduled_for': when.isoformat(),
            },
        )
        return job_id

    try:
        queue = get_queue(queue_name)
        current_time = now()
        if when <= current_time:
            job: Job = queue.enqueue(
                job_func,
                kwargs=kwargs,
                job_id=job_id,
                job_timeout=job_timeout_seconds,
                result_ttl=result_ttl_seconds,
                failure_ttl=failure_ttl_seconds,
                retry=retry,
                meta=metadata,
                description=description,
            )
            return job.id

        job = queue.enqueue_at(
            when,
            job_func,
            kwargs=kwargs,
            job_id=job_id,
            job_timeout=job_timeout_seconds,
            result_ttl=result_ttl_seconds,
            failure_ttl=failure_ttl_seconds,
            retry=retry,
            meta=metadata,
            description=description,
        )
        return job.id
    except Exception as exc:  # pragma: no cover - exercised through endpoint monkeypatches
        logger.warning(
            'rq_queue.enqueue_failed',
            extra={
                'flow': flow,
                'request_id': request_id,
                'job_id': job_id,
                'reason': str(exc),
            },
        )
        raise QueueJobError('Unable to queue background work.') from exc


def cancel_queued_job(*, job_id: str) -> bool:
    """Delete a pending or scheduled RQ job if it still exists."""

    if _is_memory_queue_mode():
        if job_id not in _MEMORY_DELAYED_JOB_IDS:
            return False
        _MEMORY_DELAYED_JOB_IDS.remove(job_id)
        return True

    try:
        job = Job.fetch(job_id, connection=get_rq_redis_connection())
    except NoSuchJobError:
        return False

    job.delete()
    return True


def enqueue_email_job(
    job_func,
    *,
    queue_name: str,
    kwargs: dict[str, object],
    flow: str,
    request_id: str | None,
    recipient: str | None = None,
    dedupe_key: str | None = None,
) -> str:
    """Enqueue an email job and return its job id.

    Raises:
        EmailEnqueueError: if queue submission fails.
    """

    metadata: dict[str, object] = {'flow': flow}
    if request_id:
        metadata['request_id'] = request_id
    recipient_hash = _recipient_hash(recipient)
    if recipient_hash:
        metadata['recipient_hash'] = recipient_hash
    if dedupe_key:
        metadata['dedupe_key'] = dedupe_key

    if _is_memory_queue_mode():
        # Tests run with REDIS_URL=memory://; emulate accepted queueing without external Redis.
        synthetic_id = f'memory-email-{uuid4()}'
        logger.debug(
            'email_queue.synthetic_enqueue',
            extra={'job_id': synthetic_id, 'flow': flow, 'request_id': request_id},
        )
        return synthetic_id

    try:
        queue = get_queue(queue_name)
        job: Job = queue.enqueue(
            job_func,
            kwargs=kwargs,
            job_timeout=settings.email_queue_job_timeout_seconds,
            result_ttl=settings.email_queue_result_ttl_seconds,
            failure_ttl=settings.email_queue_failure_ttl_seconds,
            retry=_build_retry(),
            meta=metadata,
            description=f'email:{flow}',
        )
        return job.id
    except Exception as exc:  # pragma: no cover - exercised in integration via monkeypatch
        logger.warning(
            'email_queue.enqueue_failed',
            extra={'flow': flow, 'request_id': request_id, 'reason': str(exc)},
        )
        raise EmailEnqueueError('Unable to queue email delivery job.') from exc


__all__ = [
    'EmailEnqueueError',
    'QueueJobError',
    'cancel_queued_job',
    'enqueue_delayed_job',
    'enqueue_email_job',
    'get_queue',
    'get_rq_redis_connection',
]
