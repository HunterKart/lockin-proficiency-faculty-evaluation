"""add university setup import sessions

Revision ID: 0043_univ_setup_imports
Revises: 0042_analysis_timeframe
Create Date: 2026-04-11 12:00:00.000000

"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision = "0043_univ_setup_imports"
down_revision = "0042_analysis_timeframe"
branch_labels = None
depends_on = None

IMPORT_TYPE_VALUES: Sequence[str] = ("users", "historical_evaluations")
IMPORT_STATUS_VALUES: Sequence[str] = (
    "analysis_queued",
    "analyzing",
    "ready_for_apply",
    "analysis_failed",
    "apply_queued",
    "applying",
    "apply_failed",
    "completed",
    "expired",
)
IMPORT_ROW_STATUS_VALUES: Sequence[str] = ("valid", "warning", "error")


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    import_type_enum = sa.Enum(*IMPORT_TYPE_VALUES, name="university_setup_import_type")
    import_status_enum = sa.Enum(
        *IMPORT_STATUS_VALUES, name="university_setup_import_status"
    )
    import_row_status_enum = sa.Enum(
        *IMPORT_ROW_STATUS_VALUES,
        name="university_setup_import_row_status",
    )

    if dialect != "mysql":
        import_type_enum.create(bind, checkfirst=True)
        import_status_enum.create(bind, checkfirst=True)
        import_row_status_enum.create(bind, checkfirst=True)

    op.create_table(
        "university_setup_import_sessions",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("university_id", sa.Integer(), nullable=False),
        sa.Column("created_by_user_id", sa.Integer(), nullable=True),
        sa.Column("import_type", import_type_enum, nullable=False),
        sa.Column("status", import_status_enum, nullable=False),
        sa.Column("source_filename", sa.String(length=255), nullable=False),
        sa.Column("source_content_type", sa.String(length=255), nullable=True),
        sa.Column("source_file_hash", sa.String(length=64), nullable=True),
        sa.Column(
            "source_file_size_bytes",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column("source_file_path", sa.Text(), nullable=True),
        sa.Column("metadata_json", sa.JSON(), nullable=True),
        sa.Column("duplicate_summary_json", sa.JSON(), nullable=True),
        sa.Column("result_summary_json", sa.JSON(), nullable=True),
        sa.Column("global_errors_json", sa.JSON(), nullable=True),
        sa.Column(
            "rows_detected", sa.Integer(), nullable=False, server_default=sa.text("0")
        ),
        sa.Column(
            "valid_rows", sa.Integer(), nullable=False, server_default=sa.text("0")
        ),
        sa.Column(
            "warning_count", sa.Integer(), nullable=False, server_default=sa.text("0")
        ),
        sa.Column(
            "error_count", sa.Integer(), nullable=False, server_default=sa.text("0")
        ),
        sa.Column("analyze_job_id", sa.String(length=255), nullable=True),
        sa.Column("apply_job_id", sa.String(length=255), nullable=True),
        sa.Column("cleanup_job_id", sa.String(length=255), nullable=True),
        sa.Column("last_error_code", sa.String(length=64), nullable=True),
        sa.Column("last_error_message", sa.Text(), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["university_id"], ["universities.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"], ["users.id"], ondelete="SET NULL"
        ),
    )
    op.create_index(
        "ix_univ_setup_import_sessions_university_type_created",
        "university_setup_import_sessions",
        ["university_id", "import_type", "created_at"],
    )
    op.create_index(
        "ix_univ_setup_import_sessions_university_status",
        "university_setup_import_sessions",
        ["university_id", "status"],
    )
    op.create_index(
        "ix_univ_setup_import_sessions_expires_at",
        "university_setup_import_sessions",
        ["expires_at"],
    )

    op.create_table(
        "university_setup_import_rows",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("session_id", sa.BigInteger(), nullable=False),
        sa.Column("row_number", sa.Integer(), nullable=False),
        sa.Column("row_status", import_row_status_enum, nullable=False),
        sa.Column("messages_json", sa.JSON(), nullable=False),
        sa.Column("payload_json", sa.JSON(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["session_id"],
            ["university_setup_import_sessions.id"],
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "session_id",
            "row_number",
            name="uq_univ_setup_import_rows_session_row",
        ),
    )
    op.create_index(
        "ix_univ_setup_import_rows_session_status_rownum",
        "university_setup_import_rows",
        ["session_id", "row_status", "row_number"],
    )


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    op.drop_index(
        "ix_univ_setup_import_rows_session_status_rownum",
        table_name="university_setup_import_rows",
    )
    op.drop_table("university_setup_import_rows")

    op.drop_index(
        "ix_univ_setup_import_sessions_expires_at",
        table_name="university_setup_import_sessions",
    )
    op.drop_index(
        "ix_univ_setup_import_sessions_university_status",
        table_name="university_setup_import_sessions",
    )
    op.drop_index(
        "ix_univ_setup_import_sessions_university_type_created",
        table_name="university_setup_import_sessions",
    )
    op.drop_table("university_setup_import_sessions")

    if dialect != "mysql":
        sa.Enum(name="university_setup_import_row_status").drop(bind, checkfirst=True)
        sa.Enum(name="university_setup_import_status").drop(bind, checkfirst=True)
        sa.Enum(name="university_setup_import_type").drop(bind, checkfirst=True)
