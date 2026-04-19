"""0035_analysis_pipeline_foundation"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0035_analysis_pipeline_found"
down_revision = "0034_subject_offering_cutover"
branch_labels = None
depends_on = None

SQL_BIGINT = sa.BigInteger().with_variant(sa.Integer(), "sqlite")


def _enum(name: str, *values: str) -> sa.Enum:
    return sa.Enum(*values, name=name, native_enum=False, create_constraint=False)


def _enum_check(
    name: str,
    column_name: str,
    values: tuple[str, ...],
    *,
    nullable: bool = False,
) -> sa.CheckConstraint:
    allowed_values = ", ".join(f"'{value}'" for value in values)
    if nullable:
        sql = f"{column_name} IS NULL OR {column_name} IN ({allowed_values})"
    else:
        sql = f"{column_name} IN ({allowed_values})"
    return sa.CheckConstraint(sql, name=name)


def _has_table(bind: sa.Connection, table_name: str) -> bool:
    return sa.inspect(bind).has_table(table_name)


RUN_STATUS = _enum(
    "evaluation_analysis_run_status",
    "pending",
    "in_progress",
    "completed",
    "completed_partial",
    "failed",
)
BATCH_STATUS = _enum(
    "evaluation_analysis_batch_status",
    "pending",
    "in_progress",
    "completed",
    "skipped",
    "failed",
)
FORM_CONFIG = _enum("evaluation_analysis_form_config_type", "shared", "separate")
ROLE = _enum("evaluation_analysis_evaluator_role", "student", "department_head")
SCORE_COMPOSITION = _enum(
    "evaluation_analysis_score_composition",
    "composite",
    "quantitative_only",
    "qualitative_only",
    "single_source_student",
    "single_source_department_head",
)
SOURCE = _enum("evaluation_analysis_source", "primary", "gemini", "primary_fallback")
SENTIMENT = _enum(
    "evaluation_analysis_sentiment_label", "negative", "neutral", "positive"
)
SKIP_REASON = _enum(
    "evaluation_analysis_skip_reason", "empty_response", "below_minimum_length"
)
KEYPHRASE_SOURCE = _enum(
    "evaluation_analysis_keyphrase_sentiment_source", "inherited", "analyzed"
)
SUBJECT_COMPOSITION = _enum(
    "evaluation_analysis_subject_result_score_composition", "quantitative_only"
)


def _has_table(bind: sa.Connection, table_name: str) -> bool:
    return sa.inspect(bind).has_table(table_name)


def upgrade() -> None:
    bind = op.get_bind()

    if not _has_table(bind, "evaluation_analysis_runs"):
        op.create_table(
            "evaluation_analysis_runs",
            sa.Column("id", SQL_BIGINT, primary_key=True, autoincrement=True),
            sa.Column(
                "period_id",
                SQL_BIGINT,
                sa.ForeignKey("evaluation_periods.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("status", RUN_STATUS, nullable=False, server_default="pending"),
            sa.Column("form_config_type", FORM_CONFIG, nullable=True),
            sa.Column("score_composition", SCORE_COMPOSITION, nullable=True),
            sa.Column("batch_size", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("batch_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column(
                "batches_completed", sa.Integer(), nullable=False, server_default="0"
            ),
            sa.Column(
                "batches_skipped", sa.Integer(), nullable=False, server_default="0"
            ),
            sa.Column("no_responses", sa.Boolean(), nullable=False, server_default="0"),
            sa.Column(
                "weight_normalization_applied",
                sa.Boolean(),
                nullable=False,
                server_default="0",
            ),
            sa.Column("original_weights", sa.JSON(), nullable=True),
            sa.Column("normalized_weights", sa.JSON(), nullable=True),
            sa.Column("faculty_with_no_results", sa.JSON(), nullable=True),
            sa.Column("error_summary", sa.JSON(), nullable=True),
            sa.Column(
                "triggered_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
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
            sa.UniqueConstraint("period_id", name="uq_eval_analysis_runs_period_id"),
            _enum_check(
                "ck_eval_analysis_runs_status",
                "status",
                ("pending", "in_progress", "completed", "completed_partial", "failed"),
            ),
            _enum_check(
                "ck_eval_analysis_runs_form_cfg",
                "form_config_type",
                ("shared", "separate"),
                nullable=True,
            ),
            _enum_check(
                "ck_eval_analysis_runs_score_comp",
                "score_composition",
                (
                    "composite",
                    "quantitative_only",
                    "qualitative_only",
                    "single_source_student",
                    "single_source_department_head",
                ),
                nullable=True,
            ),
        )

    if not _has_table(bind, "evaluation_analysis_batches"):
        op.create_table(
            "evaluation_analysis_batches",
            sa.Column("id", SQL_BIGINT, primary_key=True, autoincrement=True),
            sa.Column(
                "run_id",
                SQL_BIGINT,
                sa.ForeignKey("evaluation_analysis_runs.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("batch_index", sa.Integer(), nullable=False),
            sa.Column("status", BATCH_STATUS, nullable=False, server_default="pending"),
            sa.Column("response_id_start", SQL_BIGINT, nullable=False),
            sa.Column("response_id_end", SQL_BIGINT, nullable=False),
            sa.Column("retry_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("error_tier", sa.String(length=16), nullable=True),
            sa.Column("error_summary", sa.JSON(), nullable=True),
            sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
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
            sa.UniqueConstraint(
                "run_id", "batch_index", name="uq_eval_analysis_batches_run_idx"
            ),
            _enum_check(
                "ck_eval_analysis_batches_status",
                "status",
                ("pending", "in_progress", "completed", "skipped", "failed"),
            ),
        )

    if not _has_table(bind, "evaluation_analysis_quantitative_accumulators"):
        op.create_table(
            "evaluation_analysis_quantitative_accumulators",
            sa.Column("id", SQL_BIGINT, primary_key=True, autoincrement=True),
            sa.Column(
                "run_id",
                SQL_BIGINT,
                sa.ForeignKey("evaluation_analysis_runs.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "period_id",
                SQL_BIGINT,
                sa.ForeignKey("evaluation_periods.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("faculty_id", SQL_BIGINT, nullable=False),
            sa.Column(
                "template_question_id",
                SQL_BIGINT,
                sa.ForeignKey("template_questions.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("criterion_id", SQL_BIGINT, nullable=True),
            sa.Column("evaluator_role", ROLE, nullable=False),
            sa.Column("quantitative_sum", sa.Numeric(10, 4), nullable=False),
            sa.Column(
                "response_count", sa.Integer(), nullable=False, server_default="0"
            ),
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
            sa.UniqueConstraint(
                "run_id",
                "faculty_id",
                "template_question_id",
                "evaluator_role",
                name="uq_eval_analysis_accums_scope",
            ),
            _enum_check(
                "ck_eval_analysis_accums_role",
                "evaluator_role",
                ("student", "department_head"),
            ),
        )

    if not _has_table(bind, "evaluation_analysis_responses"):
        op.create_table(
            "evaluation_analysis_responses",
            sa.Column("id", SQL_BIGINT, primary_key=True, autoincrement=True),
            sa.Column(
                "run_id",
                SQL_BIGINT,
                sa.ForeignKey("evaluation_analysis_runs.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "response_id",
                SQL_BIGINT,
                sa.ForeignKey("evaluation_submissions.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "submission_item_id",
                SQL_BIGINT,
                sa.ForeignKey("evaluation_submission_items.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "period_id",
                SQL_BIGINT,
                sa.ForeignKey("evaluation_periods.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("faculty_id", SQL_BIGINT, nullable=False),
            sa.Column("subject_id", SQL_BIGINT, nullable=True),
            sa.Column("subject_offering_id", SQL_BIGINT, nullable=True),
            sa.Column("evaluator_role", ROLE, nullable=False),
            sa.Column(
                "template_question_id",
                SQL_BIGINT,
                sa.ForeignKey("template_questions.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("raw_text", sa.Text(), nullable=False),
            sa.Column("skipped", sa.Boolean(), nullable=False, server_default="0"),
            sa.Column("skip_reason", SKIP_REASON, nullable=True),
            sa.Column("truncated", sa.Boolean(), nullable=False, server_default="0"),
            sa.Column("primary_sentiment_label", SENTIMENT, nullable=True),
            sa.Column("primary_sentiment_distribution", sa.JSON(), nullable=True),
            sa.Column("primary_confidence_score", sa.Numeric(6, 4), nullable=True),
            sa.Column("sentiment_label", SENTIMENT, nullable=True),
            sa.Column("sentiment_distribution", sa.JSON(), nullable=True),
            sa.Column("confidence_score", sa.Numeric(6, 4), nullable=True),
            sa.Column(
                "analysis_source", SOURCE, nullable=False, server_default="primary"
            ),
            sa.Column(
                "low_confidence", sa.Boolean(), nullable=False, server_default="0"
            ),
            sa.Column("qualitative_score", sa.Numeric(6, 4), nullable=True),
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
            sa.UniqueConstraint(
                "run_id",
                "submission_item_id",
                name="uq_eval_analysis_responses_run_item",
            ),
            _enum_check(
                "ck_eval_analysis_responses_role",
                "evaluator_role",
                ("student", "department_head"),
            ),
            _enum_check(
                "ck_eval_analysis_responses_skip_reason",
                "skip_reason",
                ("empty_response", "below_minimum_length"),
                nullable=True,
            ),
            _enum_check(
                "ck_eval_analysis_responses_pri_lbl",
                "primary_sentiment_label",
                ("negative", "neutral", "positive"),
                nullable=True,
            ),
            _enum_check(
                "ck_eval_analysis_responses_lbl",
                "sentiment_label",
                ("negative", "neutral", "positive"),
                nullable=True,
            ),
            _enum_check(
                "ck_eval_analysis_responses_source",
                "analysis_source",
                ("primary", "gemini", "primary_fallback"),
            ),
            sa.CheckConstraint(
                "(analysis_source = 'primary_fallback' AND low_confidence = 1) "
                "OR (analysis_source IN ('primary', 'gemini') AND low_confidence = 0)",
                name="ck_eval_analysis_responses_low_confidence",
            ),
        )

    if not _has_table(bind, "evaluation_analysis_keyphrases"):
        op.create_table(
            "evaluation_analysis_keyphrases",
            sa.Column("id", SQL_BIGINT, primary_key=True, autoincrement=True),
            sa.Column(
                "analysis_response_id",
                SQL_BIGINT,
                sa.ForeignKey("evaluation_analysis_responses.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("keyphrase_index", sa.Integer(), nullable=False),
            sa.Column("keyphrase_text", sa.String(length=255), nullable=False),
            sa.Column("normalized_keyphrase", sa.String(length=255), nullable=True),
            sa.Column("sentiment_source", KEYPHRASE_SOURCE, nullable=False),
            sa.Column("sentiment_label", SENTIMENT, nullable=True),
            sa.Column("analysis_source", SOURCE, nullable=True),
            sa.Column("confidence_score", sa.Numeric(6, 4), nullable=True),
            sa.Column(
                "low_confidence", sa.Boolean(), nullable=False, server_default="0"
            ),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.UniqueConstraint(
                "analysis_response_id",
                "keyphrase_index",
                name="uq_eval_analysis_keyphrases_resp_idx",
            ),
            _enum_check(
                "ck_eval_analysis_keyphrases_kind",
                "sentiment_source",
                ("inherited", "analyzed"),
            ),
            _enum_check(
                "ck_eval_analysis_keyphrases_lbl",
                "sentiment_label",
                ("negative", "neutral", "positive"),
                nullable=True,
            ),
            _enum_check(
                "ck_eval_analysis_keyphrases_source",
                "analysis_source",
                ("primary", "gemini", "primary_fallback"),
                nullable=True,
            ),
            sa.CheckConstraint(
                "(sentiment_source = 'inherited' AND analysis_source IS NULL AND confidence_score IS NULL) "
                "OR (sentiment_source = 'analyzed' AND analysis_source IS NOT NULL)",
                name="ck_eval_analysis_keyphrases_source_contract",
            ),
        )

    for table_name, score_column in [
        ("evaluation_analysis_faculty_quantitative_results", SCORE_COMPOSITION),
        ("evaluation_analysis_faculty_qualitative_results", None),
        ("evaluation_analysis_faculty_composite_results", SCORE_COMPOSITION),
        ("evaluation_analysis_department_results", SCORE_COMPOSITION),
        ("evaluation_analysis_university_results", SCORE_COMPOSITION),
    ]:
        columns = [
            sa.Column("id", SQL_BIGINT, primary_key=True, autoincrement=True),
            sa.Column(
                "run_id",
                SQL_BIGINT,
                sa.ForeignKey("evaluation_analysis_runs.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "period_id",
                SQL_BIGINT,
                sa.ForeignKey("evaluation_periods.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("faculty_id", SQL_BIGINT, nullable=False),
        ]
        if table_name == "evaluation_analysis_department_results":
            columns[3] = sa.Column("department_id", SQL_BIGINT, nullable=False)
        if table_name == "evaluation_analysis_university_results":
            columns = columns[:3]
        if table_name == "evaluation_analysis_faculty_quantitative_results":
            columns += [
                sa.Column("question_averages", sa.JSON(), nullable=False),
                sa.Column("criterion_averages", sa.JSON(), nullable=False),
                sa.Column("quantitative_score", sa.Numeric(10, 4), nullable=True),
                sa.Column(
                    "quantitative_score_normalized", sa.Numeric(10, 4), nullable=True
                ),
                sa.Column("completion_rate", sa.Numeric(10, 4), nullable=True),
                sa.Column(
                    "submitted_count", sa.Integer(), nullable=False, server_default="0"
                ),
                sa.Column(
                    "expected_count", sa.Integer(), nullable=False, server_default="0"
                ),
                sa.Column("score_composition", score_column, nullable=False),
                sa.Column(
                    "partial_fallback", sa.Boolean(), nullable=False, server_default="0"
                ),
            ]
        elif table_name == "evaluation_analysis_faculty_qualitative_results":
            columns += [
                sa.Column("qualitative_score", sa.Numeric(10, 4), nullable=True),
                sa.Column("dominant_sentiment", SENTIMENT, nullable=True),
                sa.Column("sentiment_distribution_summary", sa.JSON(), nullable=False),
                sa.Column("top_keywords", sa.JSON(), nullable=False),
                sa.Column(
                    "low_confidence_response_count",
                    sa.Integer(),
                    nullable=False,
                    server_default="0",
                ),
            ]
        elif table_name == "evaluation_analysis_faculty_composite_results":
            columns += [
                sa.Column("overall_score", sa.Numeric(10, 4), nullable=True),
                sa.Column("score_composition", score_column, nullable=False),
                sa.Column(
                    "partial_fallback", sa.Boolean(), nullable=False, server_default="0"
                ),
            ]
        elif table_name == "evaluation_analysis_department_results":
            columns += [
                sa.Column("dept_overall_score", sa.Numeric(10, 4), nullable=True),
                sa.Column("criterion_averages", sa.JSON(), nullable=False),
                sa.Column("dominant_sentiment", SENTIMENT, nullable=True),
                sa.Column(
                    "faculty_evaluated_count",
                    sa.Integer(),
                    nullable=False,
                    server_default="0",
                ),
                sa.Column(
                    "faculty_total_count",
                    sa.Integer(),
                    nullable=False,
                    server_default="0",
                ),
                sa.Column("score_composition", score_column, nullable=True),
            ]
        else:
            columns += [
                sa.Column("university_overall_score", sa.Numeric(10, 4), nullable=True),
                sa.Column("department_score_breakdown", sa.JSON(), nullable=False),
                sa.Column("criterion_averages", sa.JSON(), nullable=False),
                sa.Column("dominant_sentiment", SENTIMENT, nullable=True),
                sa.Column(
                    "departments_evaluated_count",
                    sa.Integer(),
                    nullable=False,
                    server_default="0",
                ),
                sa.Column(
                    "departments_total_count",
                    sa.Integer(),
                    nullable=False,
                    server_default="0",
                ),
                sa.Column(
                    "total_faculty_evaluated",
                    sa.Integer(),
                    nullable=False,
                    server_default="0",
                ),
                sa.Column("score_composition", score_column, nullable=True),
            ]
        columns += [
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
        ]
        if table_name == "evaluation_analysis_faculty_quantitative_results":
            columns.append(
                _enum_check(
                    "ck_eval_analysis_fq_results_comp",
                    "score_composition",
                    (
                        "composite",
                        "quantitative_only",
                        "qualitative_only",
                        "single_source_student",
                        "single_source_department_head",
                    ),
                )
            )
        elif table_name == "evaluation_analysis_faculty_qualitative_results":
            columns.append(
                _enum_check(
                    "ck_eval_analysis_fql_results_lbl",
                    "dominant_sentiment",
                    ("negative", "neutral", "positive"),
                    nullable=True,
                )
            )
        elif table_name == "evaluation_analysis_faculty_composite_results":
            columns.append(
                _enum_check(
                    "ck_eval_analysis_fc_results_comp",
                    "score_composition",
                    (
                        "composite",
                        "quantitative_only",
                        "qualitative_only",
                        "single_source_student",
                        "single_source_department_head",
                    ),
                )
            )
        elif table_name == "evaluation_analysis_department_results":
            columns.extend(
                [
                    _enum_check(
                        "ck_eval_analysis_dept_results_lbl",
                        "dominant_sentiment",
                        ("negative", "neutral", "positive"),
                        nullable=True,
                    ),
                    _enum_check(
                        "ck_eval_analysis_dept_results_comp",
                        "score_composition",
                        (
                            "composite",
                            "quantitative_only",
                            "qualitative_only",
                            "single_source_student",
                            "single_source_department_head",
                        ),
                        nullable=True,
                    ),
                ]
            )
        elif table_name == "evaluation_analysis_university_results":
            columns.extend(
                [
                    _enum_check(
                        "ck_eval_analysis_uni_results_lbl",
                        "dominant_sentiment",
                        ("negative", "neutral", "positive"),
                        nullable=True,
                    ),
                    _enum_check(
                        "ck_eval_analysis_uni_results_comp",
                        "score_composition",
                        (
                            "composite",
                            "quantitative_only",
                            "qualitative_only",
                            "single_source_student",
                            "single_source_department_head",
                        ),
                        nullable=True,
                    ),
                ]
            )

        if not _has_table(bind, table_name):
            op.create_table(table_name, *columns)

    if not _has_table(bind, "evaluation_analysis_subject_results"):
        op.create_table(
            "evaluation_analysis_subject_results",
            sa.Column("id", SQL_BIGINT, primary_key=True, autoincrement=True),
            sa.Column(
                "run_id",
                SQL_BIGINT,
                sa.ForeignKey("evaluation_analysis_runs.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "period_id",
                SQL_BIGINT,
                sa.ForeignKey("evaluation_periods.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("faculty_id", SQL_BIGINT, nullable=False),
            sa.Column("subject_id", SQL_BIGINT, nullable=False),
            sa.Column(
                "quantitative_score_normalized", sa.Numeric(10, 4), nullable=True
            ),
            sa.Column("overall_score", sa.Numeric(10, 4), nullable=True),
            sa.Column("score_composition", SUBJECT_COMPOSITION, nullable=False),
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
            _enum_check(
                "ck_eval_analysis_subject_results_comp",
                "score_composition",
                ("quantitative_only",),
            ),
        )


def downgrade() -> None:
    bind = op.get_bind()
    for table_name in (
        "evaluation_analysis_subject_results",
        "evaluation_analysis_university_results",
        "evaluation_analysis_department_results",
        "evaluation_analysis_faculty_composite_results",
        "evaluation_analysis_faculty_qualitative_results",
        "evaluation_analysis_faculty_quantitative_results",
        "evaluation_analysis_keyphrases",
        "evaluation_analysis_responses",
        "evaluation_analysis_quantitative_accumulators",
        "evaluation_analysis_batches",
        "evaluation_analysis_runs",
    ):
        if _has_table(bind, table_name):
            op.drop_table(table_name)
