"""remove major department tier fields

Revision ID: 0056_remove_hist_tier
Revises: 0055_major_dept_tier
Create Date: 2026-04-18 11:30:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0056_remove_hist_tier"
down_revision = "0055_major_dept_tier"
branch_labels = None
depends_on = None


def _has_column(bind, table_name: str, column_name: str) -> bool:
    inspector = sa.inspect(bind)
    return any(
        column["name"] == column_name for column in inspector.get_columns(table_name)
    )


def _has_index(bind, table_name: str, index_name: str) -> bool:
    inspector = sa.inspect(bind)
    return any(
        index["name"] == index_name for index in inspector.get_indexes(table_name)
    )


def _has_foreign_key(bind, table_name: str, foreign_key_name: str) -> bool:
    inspector = sa.inspect(bind)
    return any(
        fk["name"] == foreign_key_name for fk in inspector.get_foreign_keys(table_name)
    )


def _major_department_enum() -> sa.Enum:
    return sa.Enum(
        "basic_ed",
        "senior_high",
        "college",
        name="major_department_education_level",
    )


def _historical_archive_enum() -> sa.Enum:
    return sa.Enum(
        "basic_ed",
        "senior_high",
        "college",
        name="historical_evaluation_education_level",
    )


def upgrade() -> None:
    bind = op.get_bind()

    if not _has_column(bind, "historical_evaluation_archives", "major_department_id"):
        op.add_column(
            "historical_evaluation_archives",
            sa.Column("major_department_id", sa.Integer(), nullable=True),
        )
    if not _has_column(
        bind, "historical_evaluation_archives", "major_department_label"
    ):
        op.add_column(
            "historical_evaluation_archives",
            sa.Column("major_department_label", sa.String(length=255), nullable=True),
        )

    with op.batch_alter_table("historical_evaluation_archives") as batch_op:
        if not _has_foreign_key(
            bind,
            "historical_evaluation_archives",
            "fk_hist_eval_archives_major_department_id",
        ):
            batch_op.create_foreign_key(
                "fk_hist_eval_archives_major_department_id",
                "major_departments",
                ["major_department_id"],
                ["id"],
                ondelete="SET NULL",
            )
        if not _has_index(
            bind,
            "historical_evaluation_archives",
            "ix_hist_eval_archives_major_department_id",
        ):
            batch_op.create_index(
                "ix_hist_eval_archives_major_department_id",
                ["major_department_id"],
            )

    if _has_column(bind, "historical_evaluation_archives", "education_level"):
        op.execute(
            sa.text(
                """
                UPDATE historical_evaluation_archives AS archive
                LEFT JOIN (
                    SELECT
                        record.archive_id,
                        CASE
                            WHEN COUNT(DISTINCT record.major_department_id) = 1
                            THEN MAX(record.major_department_id)
                            ELSE NULL
                        END AS major_department_id,
                        CASE
                            WHEN COUNT(
                                DISTINCT NULLIF(
                                    COALESCE(
                                        NULLIF(TRIM(record.resolved_major_department_label), ''),
                                        NULLIF(TRIM(record.major_department_label), '')
                                    ),
                                    ''
                                )
                            ) = 1
                            THEN MAX(
                                NULLIF(
                                    COALESCE(
                                        NULLIF(TRIM(record.resolved_major_department_label), ''),
                                        NULLIF(TRIM(record.major_department_label), '')
                                    ),
                                    ''
                                )
                            )
                            ELSE NULL
                        END AS major_department_label
                    FROM historical_evaluation_records AS record
                    GROUP BY record.archive_id
                ) AS resolved
                    ON resolved.archive_id = archive.id
                LEFT JOIN major_departments AS major_department
                    ON major_department.id = resolved.major_department_id
                SET archive.major_department_id = COALESCE(
                        archive.major_department_id,
                        resolved.major_department_id
                    ),
                    archive.major_department_label = COALESCE(
                        archive.major_department_label,
                        major_department.name,
                        resolved.major_department_label,
                        CASE archive.education_level
                            WHEN 'basic_ed' THEN 'Basic Education'
                            WHEN 'senior_high' THEN 'Senior High School'
                            WHEN 'college' THEN 'College'
                            ELSE NULL
                        END
                    )
                """
            )
        )

    if _has_column(bind, "major_departments", "education_level"):
        with op.batch_alter_table("major_departments") as batch_op:
            batch_op.drop_column("education_level")

    if _has_column(bind, "historical_evaluation_archives", "education_level"):
        with op.batch_alter_table("historical_evaluation_archives") as batch_op:
            batch_op.drop_column("education_level")

    _major_department_enum().drop(bind, checkfirst=True)
    _historical_archive_enum().drop(bind, checkfirst=True)


def downgrade() -> None:
    bind = op.get_bind()
    major_department_enum = _major_department_enum()
    historical_archive_enum = _historical_archive_enum()
    major_department_enum.create(bind, checkfirst=True)
    historical_archive_enum.create(bind, checkfirst=True)

    if not _has_column(bind, "major_departments", "education_level"):
        op.add_column(
            "major_departments",
            sa.Column("education_level", major_department_enum, nullable=True),
        )
    if not _has_column(bind, "historical_evaluation_archives", "education_level"):
        op.add_column(
            "historical_evaluation_archives",
            sa.Column("education_level", historical_archive_enum, nullable=True),
        )

    op.execute(
        sa.text(
            """
            UPDATE major_departments
            SET education_level = CASE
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
                ELSE 'college'
            END
            """
        )
    )
    op.execute(
        sa.text(
            """
            UPDATE historical_evaluation_archives
            SET education_level = CASE
                WHEN LOWER(TRIM(COALESCE(major_department_label, ''))) IN (
                    'basic education',
                    'basic education department',
                    'junior high school',
                    'junior high school department'
                ) THEN 'basic_ed'
                WHEN LOWER(TRIM(COALESCE(major_department_label, ''))) IN (
                    'senior high',
                    'senior high school',
                    'senior high school department'
                ) THEN 'senior_high'
                ELSE 'college'
            END
            """
        )
    )

    with op.batch_alter_table("historical_evaluation_archives") as batch_op:
        if _has_index(
            bind,
            "historical_evaluation_archives",
            "ix_hist_eval_archives_major_department_id",
        ):
            batch_op.drop_index("ix_hist_eval_archives_major_department_id")
        if _has_foreign_key(
            bind,
            "historical_evaluation_archives",
            "fk_hist_eval_archives_major_department_id",
        ):
            batch_op.drop_constraint(
                "fk_hist_eval_archives_major_department_id",
                type_="foreignkey",
            )
        if _has_column(
            bind, "historical_evaluation_archives", "major_department_label"
        ):
            batch_op.drop_column("major_department_label")
        if _has_column(bind, "historical_evaluation_archives", "major_department_id"):
            batch_op.drop_column("major_department_id")
