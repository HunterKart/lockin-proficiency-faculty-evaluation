"""merge junior high major departments into basic education

Revision ID: 0057_merge_basic_ed_majors
Revises: 0056_remove_hist_tier
Create Date: 2026-04-19 14:30:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = '0057_merge_basic_ed_majors'
down_revision = '0056_remove_hist_tier'
branch_labels = None
depends_on = None


_BASIC_ED_NAME_SQL = """
LOWER(TRIM(name)) IN (
    'basic education',
    'basic education department'
)
OR UPPER(TRIM(code)) IN ('BE', 'BED', 'BAS')
"""

_JUNIOR_HIGH_SQL = """
LOWER(TRIM(name)) IN (
    'junior high',
    'junior high school',
    'junior high school department'
)
OR UPPER(TRIM(code)) IN ('JH', 'JHS')
"""

_BASIC_ED_LABEL_SQL = """
LOWER(TRIM(COALESCE(value, ''))) IN (
    'basic education',
    'basic education department',
    'junior high',
    'junior high school',
    'junior high school department'
)
OR UPPER(TRIM(COALESCE(value, ''))) IN ('BE', 'BED', 'BAS', 'JH', 'JHS')
"""

_TARGET_BASIC_ED_SQL = _BASIC_ED_NAME_SQL.replace('name', 'target_major.name').replace(
    'code', 'target_major.code'
)
_INSERT_BASIC_ED_SQL = _BASIC_ED_NAME_SQL.replace('name', 'basic_ed.name').replace(
    'code', 'basic_ed.code'
)
_SOURCE_JUNIOR_HIGH_SQL = _JUNIOR_HIGH_SQL.replace('name', 'source_major.name').replace(
    'code', 'source_major.code'
)
_INSERT_JUNIOR_HIGH_SQL = _JUNIOR_HIGH_SQL.replace('name', 'junior_high.name').replace(
    'code', 'junior_high.code'
)
_BASIC_ED_MATCH_SQL = _BASIC_ED_NAME_SQL.replace('name', 'basic_ed.name').replace(
    'code', 'basic_ed.code'
)
_JUNIOR_HIGH_MATCH_SQL = _JUNIOR_HIGH_SQL.replace('name', 'junior_high.name').replace(
    'code', 'junior_high.code'
)


def upgrade() -> None:
    op.execute(
        sa.text(
            f"""
            INSERT INTO major_departments (
                university_id,
                name,
                code,
                created_at,
                updated_at,
                archived_at,
                archived_by_user_id
            )
            SELECT
                junior_high.university_id,
                'Basic Education',
                'BE',
                COALESCE(junior_high.created_at, CURRENT_TIMESTAMP),
                CURRENT_TIMESTAMP,
                NULL,
                NULL
            FROM major_departments AS junior_high
            LEFT JOIN major_departments AS basic_ed
                ON basic_ed.university_id = junior_high.university_id
               AND basic_ed.archived_at IS NULL
               AND ({_INSERT_BASIC_ED_SQL})
            WHERE junior_high.archived_at IS NULL
              AND ({_INSERT_JUNIOR_HIGH_SQL})
              AND basic_ed.id IS NULL
            """
        )
    )

    op.execute(
        sa.text(
            f"""
            UPDATE departments AS department
            JOIN major_departments AS source_major
                ON source_major.id = department.major_department_id
            JOIN major_departments AS target_major
                ON target_major.university_id = source_major.university_id
               AND target_major.archived_at IS NULL
               AND ({_TARGET_BASIC_ED_SQL})
            SET department.major_department_id = target_major.id
            WHERE source_major.archived_at IS NULL
              AND source_major.id <> target_major.id
              AND ({_SOURCE_JUNIOR_HIGH_SQL})
            """
        )
    )

    op.execute(
        sa.text(
            f"""
            UPDATE historical_evaluation_archives AS archive
            JOIN major_departments AS source_major
                ON source_major.id = archive.major_department_id
            JOIN major_departments AS target_major
                ON target_major.university_id = source_major.university_id
               AND target_major.archived_at IS NULL
               AND ({_TARGET_BASIC_ED_SQL})
            SET archive.major_department_id = target_major.id,
                archive.major_department_label = 'Basic Education'
            WHERE source_major.id <> target_major.id
              AND ({_SOURCE_JUNIOR_HIGH_SQL})
            """
        )
    )

    op.execute(
        sa.text(
            f"""
            UPDATE historical_evaluation_records AS record
            JOIN major_departments AS source_major
                ON source_major.id = record.major_department_id
            JOIN major_departments AS target_major
                ON target_major.university_id = source_major.university_id
               AND target_major.archived_at IS NULL
               AND ({_TARGET_BASIC_ED_SQL})
            SET record.major_department_id = target_major.id,
                record.resolved_major_department_label = 'Basic Education'
            WHERE source_major.id <> target_major.id
              AND ({_SOURCE_JUNIOR_HIGH_SQL})
            """
        )
    )

    op.execute(
        sa.text(
            f"""
            UPDATE historical_evaluation_archives
            SET major_department_label = 'Basic Education'
            WHERE {_BASIC_ED_LABEL_SQL.replace('value', 'major_department_label')}
            """
        )
    )

    op.execute(
        sa.text(
            f"""
            UPDATE historical_evaluation_records
            SET resolved_major_department_label = 'Basic Education'
            WHERE {_BASIC_ED_LABEL_SQL.replace('value', 'resolved_major_department_label')}
            """
        )
    )

    op.execute(
        sa.text(
            f"""
            UPDATE major_departments AS junior_high
            JOIN major_departments AS basic_ed
                ON basic_ed.university_id = junior_high.university_id
               AND basic_ed.archived_at IS NULL
               AND ({_BASIC_ED_MATCH_SQL})
            SET junior_high.archived_at = COALESCE(junior_high.archived_at, CURRENT_TIMESTAMP),
                junior_high.updated_at = CURRENT_TIMESTAMP
            WHERE junior_high.archived_at IS NULL
              AND junior_high.id <> basic_ed.id
              AND ({_JUNIOR_HIGH_MATCH_SQL})
            """
        )
    )


def downgrade() -> None:
    # Irreversible data cleanup migration.
    pass
