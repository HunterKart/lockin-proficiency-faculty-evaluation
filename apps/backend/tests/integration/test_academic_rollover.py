from __future__ import annotations

from datetime import datetime

import pytest
from app import main as main_module
from app.api.v1.endpoints import academic as academic_module
from app.jobs import academic_rollover
from app.models.academic import SchoolTerm, SchoolYear, TermSemester
from sqlalchemy import select
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


async def _load_school_year(
    db_session: AsyncSession,
    *,
    university_id: int,
    year_start: int,
) -> SchoolYear | None:
    return await db_session.scalar(
        select(SchoolYear).where(
            SchoolYear.university_id == university_id,
            SchoolYear.year_start == year_start,
            SchoolYear.year_end == year_start + 1,
        )
    )


async def _load_term_labels(
    db_session: AsyncSession,
    *,
    school_year_id: int,
) -> list[str]:
    result = await db_session.execute(
        select(SchoolTerm.semester).where(SchoolTerm.school_year_id == school_year_id)
    )
    return [
        semester.value if hasattr(semester, 'value') else str(semester)
        for semester in result.scalars()
    ]


@pytest.mark.asyncio
async def test_rollover_reconciliation_creates_current_year_for_live_universities(
    db_session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    university_factory,
) -> None:
    active_university = await university_factory(
        name='Active University', acronym='AU', status='active'
    )
    inactive_university = await university_factory(
        name='Inactive University',
        acronym='IU',
        status='inactive',
    )
    pending_university = await university_factory(
        name='Pending University',
        acronym='PU',
        status='pending',
    )
    await db_session.commit()

    result = await academic_rollover.reconcile_current_school_years_on_startup(
        session_factory=session_factory,
        current_year=2027,
    )

    assert result.year_start == 2027
    assert result.changed_university_ids == (
        active_university.id,
        inactive_university.id,
    )

    active_year = await _load_school_year(
        db_session,
        university_id=active_university.id,
        year_start=2027,
    )
    assert active_year is not None
    assert active_year.is_active is True
    assert await _load_term_labels(db_session, school_year_id=active_year.id) == [
        semester.value for semester in TermSemester
    ]

    inactive_year = await _load_school_year(
        db_session,
        university_id=inactive_university.id,
        year_start=2027,
    )
    assert inactive_year is not None

    pending_year = await _load_school_year(
        db_session,
        university_id=pending_university.id,
        year_start=2027,
    )
    assert pending_year is None


@pytest.mark.asyncio
async def test_rollover_scheduler_queues_next_january_job(monkeypatch) -> None:
    captured: dict[str, object] = {}

    def _fake_job_exists(*, job_id: str) -> bool:
        captured['existing_job_id'] = job_id
        return False

    def _fake_enqueue_delayed_job(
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
        retry=None,
    ) -> str:
        _ = job_func, retry
        captured.update(
            {
                'queue_name': queue_name,
                'when': when,
                'kwargs': kwargs,
                'flow': flow,
                'request_id': request_id,
                'job_id': job_id,
                'description': description,
                'job_timeout_seconds': job_timeout_seconds,
                'result_ttl_seconds': result_ttl_seconds,
                'failure_ttl_seconds': failure_ttl_seconds,
            }
        )
        return job_id

    monkeypatch.setattr(academic_rollover, '_job_already_scheduled', _fake_job_exists)
    monkeypatch.setattr(academic_rollover, 'enqueue_delayed_job', _fake_enqueue_delayed_job)

    job_id = academic_rollover.ensure_next_school_year_rollover_job_scheduled(
        reference_time=datetime(
            2026, 4, 13, 9, 0, tzinfo=academic_module.timezone.PREFERRED_TIMEZONE
        )
    )

    assert job_id == 'academic-school-year-rollover-2027'
    assert captured['existing_job_id'] == job_id
    assert captured['queue_name'] == 'default'
    assert captured['flow'] == 'academic.school_year.rollover'
    assert captured['job_id'] == job_id
    assert captured['description'] == 'academic.school_year.rollover:2027'
    assert captured['kwargs'] == {'year_start': 2027}
    assert captured['when'] == datetime(
        2027,
        1,
        1,
        0,
        5,
        tzinfo=academic_module.timezone.PREFERRED_TIMEZONE,
    )


@pytest.mark.asyncio
async def test_startup_lifespan_reconciles_school_years_and_schedules_rollover(
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch,
) -> None:
    recorded: list[str] = []

    async def _fake_reconcile(*, session_factory: async_sessionmaker[AsyncSession]) -> object:
        assert session_factory is not None
        recorded.append('reconcile')
        return academic_rollover.SchoolYearRolloverResult(
            year_start=2026, changed_university_ids=()
        )

    def _fake_schedule() -> str:
        recorded.append('schedule')
        return 'academic-school-year-rollover-2027'

    monkeypatch.setattr(main_module, 'async_session_factory', session_factory)
    monkeypatch.setattr(main_module, 'reconcile_current_school_years_on_startup', _fake_reconcile)
    monkeypatch.setattr(
        main_module, 'ensure_next_school_year_rollover_job_scheduled', _fake_schedule
    )

    async with main_module.app.router.lifespan_context(main_module.app):
        pass

    assert recorded[-2:] == ['reconcile', 'schedule']


@pytest.mark.asyncio
async def test_startup_lifespan_skips_rollover_when_academic_schema_is_missing(
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch,
) -> None:
    recorded: list[str] = []

    async def _raise_missing_schema(
        *,
        session_factory: async_sessionmaker[AsyncSession],
    ) -> object:
        assert session_factory is not None
        raise OperationalError(
            'SELECT school_years.id FROM school_years',
            {},
            Exception("Table 'proficiency_database.school_years' doesn't exist"),
        )

    def _fake_schedule() -> str:
        recorded.append('schedule')
        return 'academic-school-year-rollover-2027'

    monkeypatch.setattr(main_module, 'async_session_factory', session_factory)
    monkeypatch.setattr(
        main_module, 'reconcile_current_school_years_on_startup', _raise_missing_schema
    )
    monkeypatch.setattr(
        main_module, 'ensure_next_school_year_rollover_job_scheduled', _fake_schedule
    )

    async with main_module.app.router.lifespan_context(main_module.app):
        pass

    assert recorded == ['schedule']
