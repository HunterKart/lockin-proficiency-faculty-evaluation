from __future__ import annotations

import logging
from functools import lru_cache
from uuid import uuid4

import redis
from rq import Queue, Retry
from rq.job import Job

from app.core.config import settings
from app.core.telemetry import stable_hash

logger = logging.getLogger(__name__)


class EmailEnqueueError(RuntimeError):
    """Raised when an email job cannot be queued."""


@lru_cache(1)
def get_rq_redis_connection() -> redis.Redis:
    """Create a cached Redis client for RQ workers and enqueue operations."""

    redis_url = settings.redis_url or settings.redis_dsn
    return redis.from_url(redis_url, decode_responses=True)


@lru_cache(maxsize=8)
def get_queue(name: str) -> Queue:
    """Return an RQ queue bound to the shared Redis connection."""

    return Queue(name, connection=get_rq_redis_connection())


def _is_memory_queue_mode() -> bool:
    redis_url = (settings.redis_url or '').strip().lower()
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


__all__ = ['EmailEnqueueError', 'enqueue_email_job', 'get_queue', 'get_rq_redis_connection']
