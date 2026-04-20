from __future__ import annotations

import asyncio
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.core.timezone import ensure_timezone, now
from app.db.session import async_session_factory
from app.models.university_setup_import import (
    UniversitySetupImportSession,
    UniversitySetupImportStatus,
    UniversitySetupImportType,
)
from app.services.queue.core import enqueue_delayed_job

IMPORT_JOB_RESULT_TTL_SECONDS = settings.university_setup_import_result_ttl_seconds
IMPORT_JOB_FAILURE_TTL_SECONDS = settings.university_setup_import_failure_ttl_seconds


def import_analysis_job_id(*, session_id: int) -> str:
    return f'university-setup-import-analysis-{session_id}'


def import_apply_job_id(*, session_id: int) -> str:
    return f'university-setup-import-apply-{session_id}'


def import_cleanup_job_id(*, session_id: int) -> str:
    return f'university-setup-import-cleanup-{session_id}'


def queue_import_analysis_job(*, session_id: int, request_id: str | None = None) -> str:
    return enqueue_delayed_job(
        university_setup_import_analyze_job,
        queue_name=settings.university_setup_import_queue_name,
        when=ensure_timezone(now()),
        kwargs={'session_id': session_id, 'request_id': request_id},
        flow='university_setup.import.analyze',
        request_id=request_id,
        job_id=import_analysis_job_id(session_id=session_id),
        description=f'university_setup.import.analyze:{session_id}',
        job_timeout_seconds=settings.university_setup_import_job_timeout_seconds,
        result_ttl_seconds=IMPORT_JOB_RESULT_TTL_SECONDS,
        failure_ttl_seconds=IMPORT_JOB_FAILURE_TTL_SECONDS,
    )


def queue_import_apply_job(*, session_id: int, request_id: str | None = None) -> str:
    return enqueue_delayed_job(
        university_setup_import_apply_job,
        queue_name=settings.university_setup_import_queue_name,
        when=ensure_timezone(now()),
        kwargs={'session_id': session_id, 'request_id': request_id},
        flow='university_setup.import.apply',
        request_id=request_id,
        job_id=import_apply_job_id(session_id=session_id),
        description=f'university_setup.import.apply:{session_id}',
        job_timeout_seconds=settings.university_setup_import_job_timeout_seconds,
        result_ttl_seconds=IMPORT_JOB_RESULT_TTL_SECONDS,
        failure_ttl_seconds=IMPORT_JOB_FAILURE_TTL_SECONDS,
    )


def queue_import_cleanup_job(
    *,
    session_id: int,
    when: datetime,
    request_id: str | None = None,
) -> str:
    return enqueue_delayed_job(
        university_setup_import_cleanup_job,
        queue_name=settings.university_setup_import_queue_name,
        when=when,
        kwargs={'session_id': session_id},
        flow='university_setup.import.cleanup',
        request_id=request_id,
        job_id=import_cleanup_job_id(session_id=session_id),
        description=f'university_setup.import.cleanup:{session_id}',
        job_timeout_seconds=5 * 60,
        result_ttl_seconds=IMPORT_JOB_RESULT_TTL_SECONDS,
        failure_ttl_seconds=IMPORT_JOB_FAILURE_TTL_SECONDS,
    )


def university_setup_import_analyze_job(
    *,
    session_id: int,
    request_id: str | None = None,
) -> dict[str, object]:
    return asyncio.run(
        _run_import_analyze_job_in_new_session(
            session_id=session_id,
            request_id=request_id,
            session_factory=async_session_factory,
        )
    )


def university_setup_import_apply_job(
    *,
    session_id: int,
    request_id: str | None = None,
) -> dict[str, object]:
    return asyncio.run(
        _run_import_apply_job_in_new_session(
            session_id=session_id,
            request_id=request_id,
            session_factory=async_session_factory,
        )
    )


def university_setup_import_cleanup_job(*, session_id: int) -> dict[str, object]:
    return asyncio.run(
        _run_import_cleanup_job_in_new_session(
            session_id=session_id,
            session_factory=async_session_factory,
        )
    )


async def _run_import_analyze_job_in_new_session(
    *,
    session_id: int,
    request_id: str | None,
    session_factory: async_sessionmaker[AsyncSession],
) -> dict[str, object]:
    async with session_factory() as session:
        import_session = await session.get(UniversitySetupImportSession, session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type == UniversitySetupImportType.USERS:
            from app.services.university_setup_users import UniversitySetupUsersService

            return await UniversitySetupUsersService(session).run_users_import_analysis_session(
                session_id=session_id,
                request_id=request_id,
            )
        from app.services.university_setup import UniversitySetupService

        service = UniversitySetupService(session)
        if import_session.import_type == UniversitySetupImportType.DEPARTMENTS_PROGRAMS:
            return await service.run_departments_programs_import_analysis_session(
                session_id=session_id,
                request_id=request_id,
            )
        if import_session.import_type == UniversitySetupImportType.SUBJECTS:
            return await service.run_subjects_import_analysis_session(
                session_id=session_id,
                request_id=request_id,
            )
        if import_session.import_type == UniversitySetupImportType.SUBJECT_OFFERINGS:
            return await service.run_subject_offerings_import_analysis_session(
                session_id=session_id,
                request_id=request_id,
            )
        if import_session.import_type == UniversitySetupImportType.ENROLLMENTS:
            return await service.run_enrollment_import_analysis_session(
                session_id=session_id,
                request_id=request_id,
            )
        return await service.run_historical_import_analysis_session(
            session_id=session_id,
            request_id=request_id,
        )


async def _run_import_apply_job_in_new_session(
    *,
    session_id: int,
    request_id: str | None,
    session_factory: async_sessionmaker[AsyncSession],
) -> dict[str, object]:
    async with session_factory() as session:
        import_session = await session.get(UniversitySetupImportSession, session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type == UniversitySetupImportType.USERS:
            from app.services.university_setup_users import UniversitySetupUsersService

            return await UniversitySetupUsersService(session).run_users_import_apply_session(
                session_id=session_id,
                request_id=request_id,
            )
        from app.services.university_setup import UniversitySetupService

        service = UniversitySetupService(session)
        if import_session.import_type == UniversitySetupImportType.DEPARTMENTS_PROGRAMS:
            return await service.run_departments_programs_import_apply_session(
                session_id=session_id,
                request_id=request_id,
            )
        if import_session.import_type == UniversitySetupImportType.SUBJECTS:
            return await service.run_subjects_import_apply_session(
                session_id=session_id,
                request_id=request_id,
            )
        if import_session.import_type == UniversitySetupImportType.SUBJECT_OFFERINGS:
            return await service.run_subject_offerings_import_apply_session(
                session_id=session_id,
                request_id=request_id,
            )
        if import_session.import_type == UniversitySetupImportType.ENROLLMENTS:
            return await service.run_enrollment_import_apply_session(
                session_id=session_id,
                request_id=request_id,
            )
        return await service.run_historical_import_apply_session(
            session_id=session_id,
            request_id=request_id,
        )


async def _run_import_cleanup_job_in_new_session(
    *,
    session_id: int,
    session_factory: async_sessionmaker[AsyncSession],
) -> dict[str, object]:
    from app.services.university_setup_imports import (
        HISTORY_RETAINED_IMPORT_STATUSES,
        UniversitySetupImportSessionService,
    )

    async with session_factory() as session:
        service = UniversitySetupImportSessionService(session)
        import_session = await service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            return {'session_id': session_id, 'action': 'already_expired'}
        if import_session.status in HISTORY_RETAINED_IMPORT_STATUSES:
            await service.clear_terminal_artifacts(session=import_session)
            await session.commit()
            return {'session_id': session_id, 'action': 'trimmed'}
        await service.mark_expired(session=import_session)
        await session.commit()
        return {'session_id': session_id, 'action': 'expired'}


__all__ = [
    'import_analysis_job_id',
    'import_apply_job_id',
    'import_cleanup_job_id',
    'queue_import_analysis_job',
    'queue_import_apply_job',
    'queue_import_cleanup_job',
    'university_setup_import_analyze_job',
    'university_setup_import_apply_job',
    'university_setup_import_cleanup_job',
]
