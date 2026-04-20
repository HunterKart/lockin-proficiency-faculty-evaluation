"""add major department education level

Revision ID: 0055_major_dept_tier
Revises: 0054_hist_taxonomy_resolution
Create Date: 2026-04-17 00:30:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op


revision = "0055_major_dept_tier"
down_revision = "0054_hist_taxonomy_resolution"
branch_labels = None
depends_on = None


def _has_column(bind, table_name: str, column_name: str) -> bool:
    inspector = sa.inspect(bind)
    return any(
        column["name"] == column_name for column in inspector.get_columns(table_name)
    )


def _enum() -> sa.Enum:
    return sa.Enum(
        "basic_ed",
        "senior_high",
        "college",
        name="major_department_education_level",
    )


def upgrade() -> None:
    bind = op.get_bind()
    education_level_enum = _enum()
    education_level_enum.create(bind, checkfirst=True)

    if not _has_column(bind, "major_departments", "education_level"):
        op.add_column(
            "major_departments",
            sa.Column("education_level", education_level_enum, nullable=True),
        )

    op.execute(
        sa.text(
            """
            UPDATE major_departments
            SET education_level = CASE
                WHEN education_level IS NOT NULL THEN education_level
                WHEN LOWER(TRIM(name)) IN (
                    'basic education',
                    'basic education department',
                    'junior high school',
                    'junior high school department'
                ) THEN 'basic_ed'
                WHEN UPPER(TRIM(code)) IN ('BE', 'BED', 'BAS', 'JH', 'JHS') THEN 'basic_ed'
                WHEN LOWER(TRIM(name)) IN (
                    'senior high',
                    'senior high school',
                    'senior high school department'
                ) THEN 'senior_high'
                WHEN UPPER(TRIM(code)) IN ('SH', 'SHS') THEN 'senior_high'
                WHEN LOWER(TRIM(name)) = 'college' THEN 'college'
                WHEN UPPER(TRIM(code)) IN ('CL', 'COL') THEN 'college'
                ELSE education_level
            END
            """
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    education_level_enum = _enum()

    if _has_column(bind, "major_departments", "education_level"):
        with op.batch_alter_table("major_departments") as batch_op:
            batch_op.drop_column("education_level")

    education_level_enum.drop(bind, checkfirst=True)
