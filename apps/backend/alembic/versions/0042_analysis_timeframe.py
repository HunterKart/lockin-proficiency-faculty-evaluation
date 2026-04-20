"""add analysis timeframe bridge and historical analysis fields

Revision ID: 0042_analysis_timeframe
Revises: 0041_merge_ai_notification_heads
Create Date: 2026-04-10 12:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0042_analysis_timeframe"
down_revision = "0041_merge_ai_notification_heads"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_analysis_timeframes",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("university_id", sa.Integer(), nullable=False),
        sa.Column(
            "source_kind",
            sa.Enum(
                "live_period",
                "historical_archive",
                name="evaluation_analysis_timeframe_source_kind",
            ),
            nullable=False,
        ),
        sa.Column("source_period_id", sa.BigInteger(), nullable=True),
        sa.Column("source_archive_id", sa.BigInteger(), nullable=True),
        sa.Column("academic_year_label", sa.String(length=32), nullable=False),
        sa.Column("term_label", sa.String(length=32), nullable=True),
        sa.Column("assessment_period", sa.String(length=32), nullable=True),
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
        sa.ForeignKeyConstraint(
            ["university_id"], ["universities.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["source_period_id"], ["evaluation_periods.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["source_archive_id"],
            ["historical_evaluation_archives.id"],
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "source_period_id", name="uq_eval_analysis_timeframes_period_id"
        ),
        sa.UniqueConstraint(
            "source_archive_id", name="uq_eval_analysis_timeframes_archive_id"
        ),
    )
    op.create_index(
        "ix_eval_analysis_timeframes_university_term",
        "evaluation_analysis_timeframes",
        ["university_id", "academic_year_label", "term_label", "assessment_period"],
    )

    op.add_column(
        "evaluation_analysis_runs",
        sa.Column("timeframe_id", sa.BigInteger(), nullable=True),
    )
    op.create_foreign_key(
        "fk_eval_analysis_runs_timeframe_id",
        "evaluation_analysis_runs",
        "evaluation_analysis_timeframes",
        ["timeframe_id"],
        ["id"],
        ondelete="CASCADE",
    )

    op.add_column(
        "historical_evaluation_archives",
        sa.Column("archive_fingerprint", sa.String(length=64), nullable=True),
    )
    op.create_unique_constraint(
        "uq_hist_eval_archives_university_fingerprint",
        "historical_evaluation_archives",
        ["university_id", "archive_fingerprint"],
    )

    op.execute(
        sa.text(
            """
            INSERT INTO evaluation_analysis_timeframes (
                university_id,
                source_kind,
                source_period_id,
                source_archive_id,
                academic_year_label,
                term_label,
                assessment_period
            )
            SELECT
                ep.university_id,
                'live_period',
                ep.id,
                NULL,
                CONCAT(sy.year_start, '-', sy.year_end),
                CAST(st.semester AS CHAR(32)),
                ep.assessment_period
            FROM evaluation_periods ep
            JOIN school_terms st ON st.id = ep.term_id
            JOIN school_years sy ON sy.id = st.school_year_id
            LEFT JOIN evaluation_analysis_timeframes eat ON eat.source_period_id = ep.id
            WHERE eat.id IS NULL
            """
        )
    )
    op.execute(
        sa.text(
            """
            INSERT INTO evaluation_analysis_timeframes (
                university_id,
                source_kind,
                source_period_id,
                source_archive_id,
                academic_year_label,
                term_label,
                assessment_period
            )
            SELECT
                hea.university_id,
                'historical_archive',
                NULL,
                hea.id,
                hea.academic_year_label,
                hea.semester_label,
                NULL
            FROM historical_evaluation_archives hea
            LEFT JOIN evaluation_analysis_timeframes eat ON eat.source_archive_id = hea.id
            WHERE eat.id IS NULL
            """
        )
    )
    op.execute(
        sa.text(
            """
            UPDATE evaluation_analysis_runs run
            SET timeframe_id = (
                SELECT eat.id
                FROM evaluation_analysis_timeframes eat
                WHERE eat.source_period_id = run.period_id
                LIMIT 1
            )
            WHERE run.period_id IS NOT NULL
            """
        )
    )

    op.alter_column(
        "evaluation_analysis_runs",
        "timeframe_id",
        existing_type=sa.BigInteger(),
        nullable=False,
    )
    op.create_unique_constraint(
        "uq_eval_analysis_runs_timeframe_id",
        "evaluation_analysis_runs",
        ["timeframe_id"],
    )
    op.alter_column(
        "evaluation_analysis_runs",
        "period_id",
        existing_type=sa.BigInteger(),
        nullable=True,
    )

    for table_name in (
        "evaluation_analysis_quantitative_accumulators",
        "evaluation_analysis_subject_quantitative_accumulators",
        "evaluation_analysis_quantitative_criterion_accumulators",
        "evaluation_analysis_responses",
        "evaluation_analysis_faculty_quantitative_results",
        "evaluation_analysis_faculty_qualitative_results",
        "evaluation_analysis_faculty_composite_results",
        "evaluation_analysis_subject_results",
        "evaluation_analysis_department_results",
        "evaluation_analysis_university_results",
    ):
        op.alter_column(
            table_name,
            "period_id",
            existing_type=sa.BigInteger(),
            nullable=True,
        )

    op.alter_column(
        "evaluation_analysis_responses",
        "response_id",
        existing_type=sa.BigInteger(),
        nullable=True,
    )
    op.alter_column(
        "evaluation_analysis_responses",
        "submission_item_id",
        existing_type=sa.BigInteger(),
        nullable=True,
    )
    op.add_column(
        "evaluation_analysis_responses",
        sa.Column("historical_record_id", sa.BigInteger(), nullable=True),
    )
    op.add_column(
        "evaluation_analysis_responses",
        sa.Column("question_prompt_snapshot", sa.Text(), nullable=True),
    )
    op.add_column(
        "evaluation_analysis_responses",
        sa.Column("response_text_snapshot", sa.Text(), nullable=True),
    )
    op.create_foreign_key(
        "fk_eval_analysis_responses_historical_record",
        "evaluation_analysis_responses",
        "historical_evaluation_records",
        ["historical_record_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_unique_constraint(
        "uq_eval_analysis_responses_run_hist_question",
        "evaluation_analysis_responses",
        ["run_id", "historical_record_id", "template_question_id"],
    )


def downgrade() -> None:
    op.drop_constraint(
        "uq_eval_analysis_responses_run_hist_question",
        "evaluation_analysis_responses",
        type_="unique",
    )
    op.drop_constraint(
        "fk_eval_analysis_responses_historical_record",
        "evaluation_analysis_responses",
        type_="foreignkey",
    )
    op.drop_column("evaluation_analysis_responses", "response_text_snapshot")
    op.drop_column("evaluation_analysis_responses", "question_prompt_snapshot")
    op.drop_column("evaluation_analysis_responses", "historical_record_id")
    op.alter_column(
        "evaluation_analysis_responses",
        "submission_item_id",
        existing_type=sa.BigInteger(),
        nullable=False,
    )
    op.alter_column(
        "evaluation_analysis_responses",
        "response_id",
        existing_type=sa.BigInteger(),
        nullable=False,
    )

    for table_name in (
        "evaluation_analysis_university_results",
        "evaluation_analysis_department_results",
        "evaluation_analysis_subject_results",
        "evaluation_analysis_faculty_composite_results",
        "evaluation_analysis_faculty_qualitative_results",
        "evaluation_analysis_faculty_quantitative_results",
        "evaluation_analysis_responses",
        "evaluation_analysis_quantitative_criterion_accumulators",
        "evaluation_analysis_subject_quantitative_accumulators",
        "evaluation_analysis_quantitative_accumulators",
    ):
        op.alter_column(
            table_name,
            "period_id",
            existing_type=sa.BigInteger(),
            nullable=False,
        )

    op.alter_column(
        "evaluation_analysis_runs",
        "period_id",
        existing_type=sa.BigInteger(),
        nullable=False,
    )
    op.drop_constraint(
        "uq_eval_analysis_runs_timeframe_id",
        "evaluation_analysis_runs",
        type_="unique",
    )
    op.drop_constraint(
        "fk_eval_analysis_runs_timeframe_id",
        "evaluation_analysis_runs",
        type_="foreignkey",
    )
    op.drop_column("evaluation_analysis_runs", "timeframe_id")

    op.drop_constraint(
        "uq_hist_eval_archives_university_fingerprint",
        "historical_evaluation_archives",
        type_="unique",
    )
    op.drop_column("historical_evaluation_archives", "archive_fingerprint")

    op.drop_index(
        "ix_eval_analysis_timeframes_university_term",
        table_name="evaluation_analysis_timeframes",
    )
    op.drop_table("evaluation_analysis_timeframes")
