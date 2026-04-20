"""0037_analysis_subject_quantitative_intermediates"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0037_analysis_subject_quant"
down_revision = "0036_analysis_quant_ingest"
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


def _has_index(bind: sa.Connection, table_name: str, index_name: str) -> bool:
    return any(
        index["name"] == index_name
        for index in sa.inspect(bind).get_indexes(table_name)
    )


ROLE = _enum("evaluation_analysis_subject_evaluator_role", "student", "department_head")


def upgrade() -> None:
    bind = op.get_bind()

    if not _has_table(bind, "evaluation_analysis_subject_quantitative_accumulators"):
        op.create_table(
            "evaluation_analysis_subject_quantitative_accumulators",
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
            sa.Column("question_average", sa.Numeric(10, 4), nullable=False),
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
                "subject_id",
                "template_question_id",
                name="uq_eval_analysis_subject_accums_scope",
            ),
            _enum_check(
                "ck_eval_analysis_subject_accums_role",
                "evaluator_role",
                ("student", "department_head"),
            ),
        )

    if _has_table(
        bind, "evaluation_analysis_subject_quantitative_accumulators"
    ) and not _has_index(
        bind,
        "evaluation_analysis_subject_quantitative_accumulators",
        "ix_eval_analysis_subject_accums_period_faculty_subject",
    ):
        op.create_index(
            "ix_eval_analysis_subject_accums_period_faculty_subject",
            "evaluation_analysis_subject_quantitative_accumulators",
            ["period_id", "faculty_id", "subject_id"],
            unique=False,
        )


def downgrade() -> None:
    bind = op.get_bind()

    if _has_table(bind, "evaluation_analysis_subject_quantitative_accumulators"):
        if _has_index(
            bind,
            "evaluation_analysis_subject_quantitative_accumulators",
            "ix_eval_analysis_subject_accums_period_faculty_subject",
        ):
            op.drop_index(
                "ix_eval_analysis_subject_accums_period_faculty_subject",
                table_name="evaluation_analysis_subject_quantitative_accumulators",
            )
        op.drop_table("evaluation_analysis_subject_quantitative_accumulators")
