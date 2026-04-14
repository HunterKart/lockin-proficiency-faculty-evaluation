from __future__ import annotations

from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.academic import SchoolTerm, SchoolYear, TermSemester
from app.models.university import University

STANDARD_SCHOOL_YEAR_TERMS: tuple[TermSemester, ...] = tuple(TermSemester)
ROLLOVER_ELIGIBLE_UNIVERSITY_STATUSES: tuple[str, ...] = ('active', 'inactive')


async def ensure_school_year_exists(
    *,
    session: AsyncSession,
    university_id: int,
    year_start: int,
) -> bool:
    year_end = year_start + 1
    school_year_id = await session.scalar(
        select(SchoolYear.id).where(
            SchoolYear.university_id == university_id,
            SchoolYear.year_start == year_start,
            SchoolYear.year_end == year_end,
        )
    )
    created = False
    if school_year_id is None:
        school_year = SchoolYear(
            university_id=university_id,
            year_start=year_start,
            year_end=year_end,
            is_active=True,
            version=1,
        )
        session.add(school_year)
        try:
            await session.flush()
        except IntegrityError:
            await session.rollback()
            school_year_id = await session.scalar(
                select(SchoolYear.id).where(
                    SchoolYear.university_id == university_id,
                    SchoolYear.year_start == year_start,
                    SchoolYear.year_end == year_end,
                )
            )
            if school_year_id is None:
                raise
        else:
            school_year_id = school_year.id
            created = True

    assert school_year_id is not None
    existing_terms = set(
        (
            await session.execute(
                select(SchoolTerm.semester).where(SchoolTerm.school_year_id == school_year_id)
            )
        )
        .scalars()
        .all()
    )

    added_terms = False
    for semester in STANDARD_SCHOOL_YEAR_TERMS:
        if semester in existing_terms:
            continue
        session.add(
            SchoolTerm(
                school_year_id=school_year_id,
                university_id=university_id,
                semester=semester,
            )
        )
        added_terms = True

    if added_terms:
        await session.flush()

    return created or added_terms


async def ensure_current_school_year_exists(
    *,
    session: AsyncSession,
    university_id: int | None,
    current_year: int,
) -> bool:
    if university_id is None:
        return False
    return await ensure_school_year_exists(
        session=session,
        university_id=university_id,
        year_start=current_year,
    )


async def list_rollover_university_ids(*, session: AsyncSession) -> Sequence[int]:
    result = await session.execute(
        select(University.id)
        .where(University.status.in_(ROLLOVER_ELIGIBLE_UNIVERSITY_STATUSES))
        .order_by(University.id.asc())
    )
    return tuple(result.scalars().all())
