"""add university setup archival and historical import grouping

Revision ID: 0047_setup_archives_hist_modes
Revises: 0046_cleanup_uclm_seed
Create Date: 2026-04-12 00:00:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


# revision identifiers, used by Alembic.
revision = "0047_setup_archives_hist_modes"
down_revision = "0046_cleanup_uclm_seed"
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


def _enum_values(name: str, values: Sequence[str]) -> sa.Enum:
    return sa.Enum(*values, name=name)


def upgrade() -> None:
    bind = op.get_bind()

    archived_targets = (
        ("major_departments", sa.Integer()),
        ("departments", sa.Integer()),
        ("programs", sa.Integer()),
        ("subjects", sa.BigInteger()),
        ("subject_offerings", sa.BigInteger()),
        ("enrollments", sa.BigInteger()),
    )

    for table_name, id_type in archived_targets:
        if not _has_column(bind, table_name, "archived_at"):
            op.add_column(
                table_name,
                sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
            )
        if not _has_column(bind, table_name, "archived_by_user_id"):
            op.add_column(
                table_name,
                sa.Column("archived_by_user_id", sa.Integer(), nullable=True),
            )
            op.create_foreign_key(
                f"fk_{table_name}_archived_by_user_id",
                table_name,
                "users",
                ["archived_by_user_id"],
                ["id"],
                ondelete="SET NULL",
            )
        if not _has_index(bind, table_name, f"ix_{table_name}_archived_at"):
            op.create_index(f"ix_{table_name}_archived_at", table_name, ["archived_at"])

    historical_import_mode = _enum_values(
        "historical_evaluation_import_mode",
        ("students_only", "separate", "shared"),
    )
    historical_evaluator_source = _enum_values(
        "historical_evaluation_evaluator_source",
        ("student", "department_head"),
    )

    historical_import_mode.create(bind, checkfirst=True)
    historical_evaluator_source.create(bind, checkfirst=True)

    if not _has_column(bind, "historical_evaluation_archives", "group_id"):
        op.add_column(
            "historical_evaluation_archives",
            sa.Column("group_id", sa.String(length=36), nullable=True),
        )
    if not _has_column(bind, "historical_evaluation_archives", "import_mode"):
        op.add_column(
            "historical_evaluation_archives",
            sa.Column(
                "import_mode",
                historical_import_mode,
                nullable=True,
            ),
        )
    if not _has_column(bind, "historical_evaluation_archives", "evaluator_source"):
        op.add_column(
            "historical_evaluation_archives",
            sa.Column(
                "evaluator_source",
                historical_evaluator_source,
                nullable=True,
            ),
        )
    if not _has_index(
        bind, "historical_evaluation_archives", "ix_hist_eval_archives_group_id"
    ):
        op.create_index(
            "ix_hist_eval_archives_group_id",
            "historical_evaluation_archives",
            ["group_id"],
        )

    if not _has_column(bind, "historical_evaluation_records", "major_department_id"):
        op.add_column(
            "historical_evaluation_records",
            sa.Column("major_department_id", sa.Integer(), nullable=True),
        )
        op.create_foreign_key(
            "fk_hist_eval_records_major_department_id",
            "historical_evaluation_records",
            "major_departments",
            ["major_department_id"],
            ["id"],
            ondelete="SET NULL",
        )
    if not _has_column(bind, "historical_evaluation_records", "department_id"):
        op.add_column(
            "historical_evaluation_records",
            sa.Column("department_id", sa.Integer(), nullable=True),
        )
        op.create_foreign_key(
            "fk_hist_eval_records_department_id",
            "historical_evaluation_records",
            "departments",
            ["department_id"],
            ["id"],
            ondelete="SET NULL",
        )
    if not _has_column(bind, "historical_evaluation_records", "program_id"):
        op.add_column(
            "historical_evaluation_records",
            sa.Column("program_id", sa.Integer(), nullable=True),
        )
        op.create_foreign_key(
            "fk_hist_eval_records_program_id",
            "historical_evaluation_records",
            "programs",
            ["program_id"],
            ["id"],
            ondelete="SET NULL",
        )

    if not _has_index(
        bind,
        "historical_evaluation_records",
        "ix_hist_eval_records_major_department_id",
    ):
        op.create_index(
            "ix_hist_eval_records_major_department_id",
            "historical_evaluation_records",
            ["major_department_id"],
        )
    if not _has_index(
        bind, "historical_evaluation_records", "ix_hist_eval_records_department_id"
    ):
        op.create_index(
            "ix_hist_eval_records_department_id",
            "historical_evaluation_records",
            ["department_id"],
        )
    if not _has_index(
        bind, "historical_evaluation_records", "ix_hist_eval_records_program_id"
    ):
        op.create_index(
            "ix_hist_eval_records_program_id",
            "historical_evaluation_records",
            ["program_id"],
        )


def downgrade() -> None:
    bind = op.get_bind()

    if _has_index(
        bind, "historical_evaluation_records", "ix_hist_eval_records_program_id"
    ):
        op.drop_index(
            "ix_hist_eval_records_program_id",
            table_name="historical_evaluation_records",
        )
    if _has_index(
        bind, "historical_evaluation_records", "ix_hist_eval_records_department_id"
    ):
        op.drop_index(
            "ix_hist_eval_records_department_id",
            table_name="historical_evaluation_records",
        )
    if _has_index(
        bind,
        "historical_evaluation_records",
        "ix_hist_eval_records_major_department_id",
    ):
        op.drop_index(
            "ix_hist_eval_records_major_department_id",
            table_name="historical_evaluation_records",
        )

    with op.batch_alter_table("historical_evaluation_records") as batch_op:
        if _has_column(bind, "historical_evaluation_records", "program_id"):
            batch_op.drop_column("program_id")
        if _has_column(bind, "historical_evaluation_records", "department_id"):
            batch_op.drop_column("department_id")
        if _has_column(bind, "historical_evaluation_records", "major_department_id"):
            batch_op.drop_column("major_department_id")

    if _has_index(
        bind, "historical_evaluation_archives", "ix_hist_eval_archives_group_id"
    ):
        op.drop_index(
            "ix_hist_eval_archives_group_id",
            table_name="historical_evaluation_archives",
        )

    with op.batch_alter_table("historical_evaluation_archives") as batch_op:
        if _has_column(bind, "historical_evaluation_archives", "evaluator_source"):
            batch_op.drop_column("evaluator_source")
        if _has_column(bind, "historical_evaluation_archives", "import_mode"):
            batch_op.drop_column("import_mode")
        if _has_column(bind, "historical_evaluation_archives", "group_id"):
            batch_op.drop_column("group_id")

    for table_name, _id_type in (
        ("enrollments", sa.BigInteger()),
        ("subject_offerings", sa.BigInteger()),
        ("subjects", sa.BigInteger()),
        ("programs", sa.Integer()),
        ("departments", sa.Integer()),
        ("major_departments", sa.Integer()),
    ):
        if _has_index(bind, table_name, f"ix_{table_name}_archived_at"):
            op.drop_index(f"ix_{table_name}_archived_at", table_name=table_name)
        with op.batch_alter_table(table_name) as batch_op:
            if _has_column(bind, table_name, "archived_by_user_id"):
                batch_op.drop_column("archived_by_user_id")
            if _has_column(bind, table_name, "archived_at"):
                batch_op.drop_column("archived_at")

    historical_evaluator_source = _enum_values(
        "historical_evaluation_evaluator_source",
        ("student", "department_head"),
    )
    historical_import_mode = _enum_values(
        "historical_evaluation_import_mode",
        ("students_only", "separate", "shared"),
    )
    historical_evaluator_source.drop(bind, checkfirst=True)
    historical_import_mode.drop(bind, checkfirst=True)
