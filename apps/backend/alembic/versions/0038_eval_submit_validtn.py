"""0038_eval_submit_validtn"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0038_eval_submit_validtn"
down_revision = "0037_analysis_subject_quant"
branch_labels = None
depends_on = None


def _has_column(bind: sa.Connection, table_name: str, column_name: str) -> bool:
    return any(
        column["name"] == column_name
        for column in sa.inspect(bind).get_columns(table_name)
    )


def upgrade() -> None:
    bind = op.get_bind()

    if not _has_column(bind, "evaluation_submissions", "validation_summary"):
        op.add_column(
            "evaluation_submissions",
            sa.Column("validation_summary", sa.JSON(), nullable=True),
        )

    if not _has_column(bind, "evaluation_submission_items", "validation_metadata"):
        op.add_column(
            "evaluation_submission_items",
            sa.Column("validation_metadata", sa.JSON(), nullable=True),
        )


def downgrade() -> None:
    bind = op.get_bind()

    if _has_column(bind, "evaluation_submission_items", "validation_metadata"):
        op.drop_column("evaluation_submission_items", "validation_metadata")

    if _has_column(bind, "evaluation_submissions", "validation_summary"):
        op.drop_column("evaluation_submissions", "validation_summary")
