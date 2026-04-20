"""backfill UCLM school years

Revision ID: 0048_uclm_school_year_seed
Revises: 0047_setup_archives_hist_modes
Create Date: 2026-04-13 00:00:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op


revision = "0048_uclm_school_year_seed"
down_revision = "0047_setup_archives_hist_modes"
branch_labels = None
depends_on = None

UCLM_ACRONYM = "UCLM"
SEEDED_YEAR_STARTS = tuple(range(2020, 2027))
SEEDED_SEMESTERS = ("1st Semester", "2nd Semester", "Summer")
CURRENT_YEAR = 2026


def upgrade() -> None:
    bind = op.get_bind()
    metadata = sa.MetaData()
    universities = sa.Table("universities", metadata, autoload_with=bind)
    school_years = sa.Table("school_years", metadata, autoload_with=bind)
    school_terms = sa.Table("school_terms", metadata, autoload_with=bind)

    university_id = bind.execute(
        sa.select(universities.c.id)
        .where(universities.c.acronym == UCLM_ACRONYM)
        .limit(1)
    ).scalar_one_or_none()
    if university_id is None:
        return

    existing_years = {
        (int(row.year_start), int(row.year_end)): int(row.id)
        for row in bind.execute(
            sa.select(
                school_years.c.id,
                school_years.c.year_start,
                school_years.c.year_end,
            ).where(school_years.c.university_id == university_id)
        )
    }
    existing_terms = {
        (int(row.school_year_id), str(row.semester))
        for row in bind.execute(
            sa.select(
                school_terms.c.school_year_id,
                school_terms.c.semester,
            ).where(school_terms.c.university_id == university_id)
        )
    }

    for year_start in SEEDED_YEAR_STARTS:
        year_end = year_start + 1
        school_year_id = existing_years.get((year_start, year_end))
        if school_year_id is None:
            result = bind.execute(
                school_years.insert().values(
                    university_id=university_id,
                    year_start=year_start,
                    year_end=year_end,
                    is_active=year_end >= CURRENT_YEAR,
                    version=1,
                )
            )
            school_year_id = int(result.inserted_primary_key[0])
            existing_years[(year_start, year_end)] = school_year_id

        for semester in SEEDED_SEMESTERS:
            term_key = (school_year_id, semester)
            if term_key in existing_terms:
                continue
            bind.execute(
                school_terms.insert().values(
                    school_year_id=school_year_id,
                    university_id=university_id,
                    semester=semester,
                )
            )
            existing_terms.add(term_key)


def downgrade() -> None:
    # Backfilled academic seed data may already be referenced and is not safely reversible.
    pass
