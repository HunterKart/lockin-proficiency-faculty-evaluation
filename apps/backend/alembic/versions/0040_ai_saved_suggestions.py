"""Add saved AI suggestion runs.

Revision ID: 0040_ai_saved_suggestions
Revises: 0039_merge_eval_reg_hist_heads
Create Date: 2026-04-10 00:00:00.000000
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "0040_ai_saved_suggestions"
down_revision = "0039_merge_eval_reg_hist_heads"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_ai_suggestion_runs",
        sa.Column(
            "id", sa.BigInteger(), primary_key=True, autoincrement=True, nullable=False
        ),
        sa.Column("university_id", sa.BigInteger(), nullable=False),
        sa.Column("generated_by_user_id", sa.BigInteger(), nullable=False),
        sa.Column("generated_for_user_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "actor_role",
            sa.Enum(
                "faculty",
                "department_head",
                name="ai_suggestion_actor_role",
            ),
            nullable=False,
        ),
        sa.Column(
            "scope_mode",
            sa.Enum(
                "self",
                "faculty",
                name="ai_suggestion_scope_mode",
            ),
            nullable=False,
        ),
        sa.Column("period_id", sa.BigInteger(), nullable=False),
        sa.Column("analysis_run_id", sa.BigInteger(), nullable=False),
        sa.Column("subject_id", sa.BigInteger(), nullable=True),
        sa.Column("evaluator_source", sa.String(length=32), nullable=False),
        sa.Column("filter_fingerprint", sa.String(length=64), nullable=False),
        sa.Column("filter_context_label", sa.String(length=255), nullable=False),
        sa.Column("respondent_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("model_name", sa.String(length=128), nullable=False),
        sa.Column("snapshot_payload", sa.JSON(), nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("archived_by_user_id", sa.BigInteger(), nullable=True),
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
    )
    op.create_index(
        "ix_ai_suggestion_runs_owner",
        "evaluation_ai_suggestion_runs",
        ["generated_by_user_id", "actor_role", "created_at"],
    )
    op.create_index(
        "ix_ai_suggestion_runs_fingerprint",
        "evaluation_ai_suggestion_runs",
        ["generated_by_user_id", "actor_role", "filter_fingerprint", "created_at"],
    )
    op.create_index(
        "ix_ai_suggestion_runs_status",
        "evaluation_ai_suggestion_runs",
        ["generated_by_user_id", "actor_role", "archived_at", "created_at"],
    )
    op.create_index(
        "ix_ai_suggestion_runs_target",
        "evaluation_ai_suggestion_runs",
        ["generated_for_user_id", "scope_mode", "created_at"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_ai_suggestion_runs_target", table_name="evaluation_ai_suggestion_runs"
    )
    op.drop_index(
        "ix_ai_suggestion_runs_status", table_name="evaluation_ai_suggestion_runs"
    )
    op.drop_index(
        "ix_ai_suggestion_runs_fingerprint", table_name="evaluation_ai_suggestion_runs"
    )
    op.drop_index(
        "ix_ai_suggestion_runs_owner", table_name="evaluation_ai_suggestion_runs"
    )
    op.drop_table("evaluation_ai_suggestion_runs")
