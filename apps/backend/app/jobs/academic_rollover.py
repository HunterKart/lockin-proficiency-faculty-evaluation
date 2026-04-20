from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime

from redis.exceptions import RedisError
from rq.exceptions import NoSuchJobError
from rq.job import Job
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import timezone
from app.core.config import settings
from app.db.session import async_session_factory
from app.services.academic_school_years import (
    ensure_current_school_year_exists,
    list_rollover_university_ids,
)
from app.services.queue.core import enqueue_delayed_job, get_rq_redis_connection

ACADEMIC_ROLLOVER_QUEUE_NAME = 'default'
ACADEMIC_ROLLOVER_JOB_TIMEOUT_SECONDS = 10 * 60
ACADEMIC_ROLLOVER_RESULT_TTL_SECONDS = 24 * 60 * 60
ACADEMIC_ROLLOVER_FAILURE_TTL_SECONDS = 7 * 24 * 60 * 60
_MEMORY_SCHEDULED_JOB_IDS: set[str] = set()

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class SchoolYearRolloverResult:
    year_start: int
    changed_university_ids: tuple[int, ...]

    def to_dict(self) -> dict[str, object]:
        return {
            'year_start': self.year_start,
            'changed_university_ids': list(self.changed_university_ids),
        }


def is_missing_academic_rollover_schema_error(exc: Exception) -> bool:
    if not isinstance(exc, (ProgrammingError, OperationalError)):
        return False

    detail = str(getattr(exc, 'orig', exc)).lower()
    if "doesn't exist" not in detail and 'does not exist' not in detail:
        return False
    return any(
        table_name in detail for table_name in ('school_years', 'school_terms', 'universities')
    )


def academic_rollover_job_id(*, year_start: int) -> str:
    return f'academic-school-year-rollover-{year_start}'


def _next_rollover_at(*, reference_time: datetime | None = None) -> tuple[int, datetime]:
    current = timezone.ensure_timezone(reference_time or timezone.now())
    next_year = current.year + 1
    return next_year, datetime(next_year, 1, 1, 0, 5, tzinfo=timezone.PREFERRED_TIMEZONE)


def _job_already_scheduled(*, job_id: str) -> bool:
    if (settings.redis_url or '').strip().lower().startswith('memory://'):
        return job_id in _MEMORY_SCHEDULED_JOB_IDS

    try:
        Job.fetch(job_id, connection=get_rq_redis_connection())
    except NoSuchJobError:
        return False
    except RedisError:
        logger.warning('academic_rollover.schedule_probe_failed', extra={'job_id': job_id})
        return False
    return True


def ensure_next_school_year_rollover_job_scheduled(
    *,
    reference_time: datetime | None = None,
) -> str:
    year_start, scheduled_for = _next_rollover_at(reference_time=reference_time)
    job_id = academic_rollover_job_id(year_start=year_start)
    if _job_already_scheduled(job_id=job_id):
        return job_id

    if (settings.redis_url or '').strip().lower().startswith('memory://'):
        _MEMORY_SCHEDULED_JOB_IDS.add(job_id)

    return enqueue_delayed_job(
        school_year_rollover_job,
        queue_name=ACADEMIC_ROLLOVER_QUEUE_NAME,
        when=scheduled_for,
        kwargs={'year_start': year_start},
        flow='academic.school_year.rollover',
        request_id=None,
        job_id=job_id,
        description=f'academic.school_year.rollover:{year_start}',
        job_timeout_seconds=ACADEMIC_ROLLOVER_JOB_TIMEOUT_SECONDS,
        result_ttl_seconds=ACADEMIC_ROLLOVER_RESULT_TTL_SECONDS,
        failure_ttl_seconds=ACADEMIC_ROLLOVER_FAILURE_TTL_SECONDS,
    )


def school_year_rollover_job(*, year_start: int) -> dict[str, object]:
    return asyncio.run(
        _run_school_year_rollover_job_in_new_session(
            year_start=year_start,
            session_factory=async_session_factory,
        )
    )


async def reconcile_current_school_years_on_startup(
    *,
    session_factory: async_sessionmaker[AsyncSession],
    current_year: int | None = None,
) -> SchoolYearRolloverResult:
    resolved_year = current_year or timezone.now().year
    changed_university_ids: list[int] = []

    async with session_factory() as session:
        for university_id in await list_rollover_university_ids(session=session):
            changed = await ensure_current_school_year_exists(
                session=session,
                university_id=university_id,
                current_year=resolved_year,
            )
            if not changed:
                continue
            await session.commit()
            changed_university_ids.append(university_id)

    return SchoolYearRolloverResult(
        year_start=resolved_year,
        changed_university_ids=tuple(changed_university_ids),
    )


async def _run_school_year_rollover_job_in_new_session(
    *,
    year_start: int,
    session_factory: async_sessionmaker[AsyncSession],
) -> dict[str, object]:
    result = await reconcile_current_school_years_on_startup(
        session_factory=session_factory,
        current_year=year_start,
    )
    next_job_id = ensure_next_school_year_rollover_job_scheduled(
        reference_time=datetime(year_start, 1, 1, 0, 5, tzinfo=timezone.PREFERRED_TIMEZONE)
    )
    payload = result.to_dict()
    payload['next_job_id'] = next_job_id
    return payload


__all__ = [
    'academic_rollover_job_id',
    'ensure_next_school_year_rollover_job_scheduled',
    'is_missing_academic_rollover_schema_error',
    'reconcile_current_school_years_on_startup',
    'school_year_rollover_job',
]
