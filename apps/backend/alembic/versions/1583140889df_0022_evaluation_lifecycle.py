"""0022_evaluation_lifecycle"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "1583140889df"
down_revision = "0021_mandaue_city_cleanup"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    evaluation_intended_evaluator = sa.Enum(
        "student",
        "department_head",
        "shared",
        name="evaluation_intended_evaluator",
    )
    evaluation_likert_scale = sa.Enum(
        "4_point",
        "5_point",
        "7_point",
        name="evaluation_likert_scale",
    )
    evaluation_template_status = sa.Enum(
        "draft",
        "active",
        "assigned",
        "archived",
        name="evaluation_template_status",
    )
    evaluation_question_type = sa.Enum(
        "likert",
        "open_ended",
        name="evaluation_question_type",
    )
    evaluation_period_state = sa.Enum(
        "scheduled",
        "active",
        "ended",
        "archived",
        name="evaluation_period_state",
    )
    evaluation_assignment_state = sa.Enum(
        "scheduled",
        "active",
        "released",
        name="evaluation_assignment_state",
    )
    evaluation_period_template_role = sa.Enum(
        "student",
        "department_head",
        "shared",
        name="evaluation_period_template_role",
    )
    evaluation_task_status = sa.Enum(
        "pending",
        "started",
        "submitted",
        "expired",
        name="evaluation_task_status",
    )
    evaluation_task_role = sa.Enum(
        "student",
        "department_head",
        "shared",
        name="evaluation_task_role",
    )
    evaluation_submission_role = sa.Enum(
        "student",
        "department_head",
        "shared",
        name="evaluation_submission_role",
    )
    evaluation_response_type = sa.Enum(
        "likert",
        "open_ended",
        name="evaluation_response_type",
    )
    evaluation_submission_flag_type = sa.Enum(
        "low_variance",
        "empty_open_ended",
        "recycled_content",
        "manual_review",
        name="evaluation_submission_flag_type",
    )
    evaluation_submission_flag_detector = sa.Enum(
        "client",
        "server",
        name="evaluation_submission_flag_detector",
    )

    enums = [
        evaluation_intended_evaluator,
        evaluation_likert_scale,
        evaluation_template_status,
        evaluation_question_type,
        evaluation_period_state,
        evaluation_assignment_state,
        evaluation_period_template_role,
        evaluation_task_status,
        evaluation_task_role,
        evaluation_submission_role,
        evaluation_response_type,
        evaluation_submission_flag_type,
        evaluation_submission_flag_detector,
    ]

    if dialect != "mysql":
        for enum in enums:
            enum.create(bind, checkfirst=True)

    op.create_table(
        "evaluation_templates",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("university_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("intended_evaluator", evaluation_intended_evaluator, nullable=False),
        sa.Column("likert_scale", evaluation_likert_scale, nullable=False),
        sa.Column(
            "status", evaluation_template_status, nullable=False, server_default="draft"
        ),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("soft_delete_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("locked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.Integer(), nullable=False),
        sa.Column("updated_by", sa.Integer(), nullable=True),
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
            onupdate=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["university_id"], ["universities.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["updated_by"], ["users.id"], ondelete="SET NULL"),
        sa.UniqueConstraint(
            "university_id",
            "code",
            name="uq_evaluation_templates_university_code",
        ),
    )
    op.create_index(
        "ix_evaluation_templates_university_id",
        "evaluation_templates",
        ["university_id"],
    )

    op.create_table(
        "evaluation_template_versions",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("template_id", sa.BigInteger(), nullable=False),
        sa.Column("version_number", sa.Integer(), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["template_id"],
            ["evaluation_templates.id"],
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "template_id",
            "version_number",
            name="uq_template_versions_template",
        ),
    )

    op.create_table(
        "template_criteria",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("template_id", sa.BigInteger(), nullable=False),
        sa.Column("order_index", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("weight_pct", sa.Numeric(5, 2), nullable=False),
        sa.ForeignKeyConstraint(
            ["template_id"],
            ["evaluation_templates.id"],
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "template_id", "order_index", name="uq_template_criteria_order"
        ),
    )
    op.create_index(
        "ix_template_criteria_template_id",
        "template_criteria",
        ["template_id"],
    )

    op.create_table(
        "template_questions",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("template_id", sa.BigInteger(), nullable=False),
        sa.Column("criterion_id", sa.BigInteger(), nullable=True),
        sa.Column("type", evaluation_question_type, nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("placeholder", sa.String(length=255), nullable=True),
        sa.Column(
            "is_required",
            sa.Boolean(),
            nullable=False,
            server_default=sa.sql.expression.true(),
        ),
        sa.Column("order_index", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["template_id"],
            ["evaluation_templates.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["criterion_id"],
            ["template_criteria.id"],
            ondelete="SET NULL",
        ),
        sa.UniqueConstraint(
            "template_id", "order_index", name="uq_template_questions_order"
        ),
    )
    op.create_index(
        "ix_template_questions_template_id",
        "template_questions",
        ["template_id"],
    )

    op.create_table(
        "evaluation_periods",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("university_id", sa.Integer(), nullable=False),
        sa.Column("term_id", sa.BigInteger(), nullable=False),
        sa.Column("assessment_period", sa.String(length=32), nullable=False),
        sa.Column(
            "state", evaluation_period_state, nullable=False, server_default="scheduled"
        ),
        sa.Column("start_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("end_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("summary_snapshot", sa.JSON(), nullable=True),
        sa.Column("created_by", sa.Integer(), nullable=False),
        sa.Column("updated_by", sa.Integer(), nullable=True),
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
            onupdate=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["university_id"], ["universities.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["updated_by"], ["users.id"], ondelete="SET NULL"),
    )
    op.create_index(
        "ix_evaluation_periods_university_id",
        "evaluation_periods",
        ["university_id"],
    )
    op.create_index("ix_evaluation_periods_term_id", "evaluation_periods", ["term_id"])

    op.create_table(
        "evaluation_period_templates",
        sa.Column("period_id", sa.BigInteger(), nullable=False),
        sa.Column("template_id", sa.BigInteger(), nullable=False),
        sa.Column("evaluator_role", evaluation_period_template_role, nullable=False),
        sa.Column(
            "assigned_state",
            evaluation_assignment_state,
            nullable=False,
            server_default="scheduled",
        ),
        sa.Column("assigned_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("released_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("assigned_by", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["period_id"],
            ["evaluation_periods.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["template_id"],
            ["evaluation_templates.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(["assigned_by"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint(
            "period_id",
            "evaluator_role",
            name="pk_evaluation_period_templates",
        ),
    )

    op.create_table(
        "evaluation_tasks",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("period_id", sa.BigInteger(), nullable=False),
        sa.Column("template_id", sa.BigInteger(), nullable=False),
        sa.Column("template_version_id", sa.BigInteger(), nullable=False),
        sa.Column("evaluator_id", sa.Integer(), nullable=False),
        sa.Column("evaluator_role", evaluation_task_role, nullable=False),
        sa.Column("faculty_id", sa.BigInteger(), nullable=False),
        sa.Column("subject_id", sa.BigInteger(), nullable=True),
        sa.Column(
            "status", evaluation_task_status, nullable=False, server_default="pending"
        ),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["period_id"],
            ["evaluation_periods.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["template_id"],
            ["evaluation_templates.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["template_version_id"],
            ["evaluation_template_versions.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(["evaluator_id"], ["users.id"], ondelete="CASCADE"),
        sa.UniqueConstraint(
            "period_id",
            "evaluator_id",
            "faculty_id",
            "subject_id",
            "evaluator_role",
            name="uq_evaluation_tasks_assignment",
        ),
    )
    op.create_index("ix_evaluation_tasks_period_id", "evaluation_tasks", ["period_id"])
    op.create_index(
        "ix_evaluation_tasks_evaluator_id", "evaluation_tasks", ["evaluator_id"]
    )

    op.create_table(
        "evaluation_submissions",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("task_id", sa.BigInteger(), nullable=False),
        sa.Column("template_version_id", sa.BigInteger(), nullable=False),
        sa.Column("period_id", sa.BigInteger(), nullable=False),
        sa.Column("evaluator_id", sa.Integer(), nullable=False),
        sa.Column("evaluator_role", evaluation_submission_role, nullable=False),
        sa.Column("faculty_id", sa.BigInteger(), nullable=False),
        sa.Column("subject_id", sa.BigInteger(), nullable=True),
        sa.Column("overall_score", sa.Numeric(5, 2), nullable=True),
        sa.Column("nudges_triggered", sa.JSON(), nullable=True),
        sa.Column(
            "low_confidence",
            sa.Boolean(),
            nullable=False,
            server_default=sa.sql.expression.false(),
        ),
        sa.Column(
            "recycled_content",
            sa.Boolean(),
            nullable=False,
            server_default=sa.sql.expression.false(),
        ),
        sa.Column("flag_summary", sa.JSON(), nullable=True),
        sa.Column(
            "submitted_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["evaluation_tasks.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["template_version_id"],
            ["evaluation_template_versions.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["period_id"],
            ["evaluation_periods.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(["evaluator_id"], ["users.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("task_id", name="uq_evaluation_submissions_task"),
    )

    op.create_table(
        "evaluation_submission_items",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("submission_id", sa.BigInteger(), nullable=False),
        sa.Column("template_question_id", sa.BigInteger(), nullable=True),
        sa.Column("question_prompt", sa.Text(), nullable=False),
        sa.Column("criterion_title", sa.String(length=255), nullable=True),
        sa.Column("response_type", evaluation_response_type, nullable=False),
        sa.Column("likert_value", sa.Integer(), nullable=True),
        sa.Column("text_value", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["submission_id"],
            ["evaluation_submissions.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["template_question_id"],
            ["template_questions.id"],
            ondelete="SET NULL",
        ),
    )
    op.create_index(
        "ix_evaluation_submission_items_submission_id",
        "evaluation_submission_items",
        ["submission_id"],
    )

    op.create_table(
        "evaluation_submission_flags",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("submission_id", sa.BigInteger(), nullable=False),
        sa.Column("flag_type", evaluation_submission_flag_type, nullable=False),
        sa.Column("confidence", sa.Numeric(5, 2), nullable=True),
        sa.Column("context", sa.JSON(), nullable=True),
        sa.Column("detected_by", evaluation_submission_flag_detector, nullable=False),
        sa.Column(
            "detected_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["submission_id"],
            ["evaluation_submissions.id"],
            ondelete="CASCADE",
        ),
    )
    op.create_index(
        "ix_evaluation_submission_flags_submission_id",
        "evaluation_submission_flags",
        ["submission_id"],
    )


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    op.drop_index(
        "ix_evaluation_submission_flags_submission_id",
        table_name="evaluation_submission_flags",
    )
    op.drop_table("evaluation_submission_flags")

    op.drop_index(
        "ix_evaluation_submission_items_submission_id",
        table_name="evaluation_submission_items",
    )
    op.drop_table("evaluation_submission_items")

    op.drop_table("evaluation_submissions")

    op.drop_index("ix_evaluation_tasks_evaluator_id", table_name="evaluation_tasks")
    op.drop_index("ix_evaluation_tasks_period_id", table_name="evaluation_tasks")
    op.drop_table("evaluation_tasks")

    op.drop_table("evaluation_period_templates")

    op.drop_index("ix_evaluation_periods_term_id", table_name="evaluation_periods")
    op.drop_index(
        "ix_evaluation_periods_university_id", table_name="evaluation_periods"
    )
    op.drop_table("evaluation_periods")

    op.drop_index("ix_template_questions_template_id", table_name="template_questions")
    op.drop_table("template_questions")

    op.drop_index("ix_template_criteria_template_id", table_name="template_criteria")
    op.drop_table("template_criteria")

    op.drop_table("evaluation_template_versions")

    op.drop_index(
        "ix_evaluation_templates_university_id",
        table_name="evaluation_templates",
    )
    op.drop_table("evaluation_templates")

    if dialect != "mysql":
        evaluation_submission_flag_detector = sa.Enum(
            "client",
            "server",
            name="evaluation_submission_flag_detector",
        )
        evaluation_submission_flag_type = sa.Enum(
            "low_variance",
            "empty_open_ended",
            "recycled_content",
            "manual_review",
            name="evaluation_submission_flag_type",
        )
        evaluation_response_type = sa.Enum(
            "likert",
            "open_ended",
            name="evaluation_response_type",
        )
        evaluation_submission_role = sa.Enum(
            "student",
            "department_head",
            "shared",
            name="evaluation_submission_role",
        )
        evaluation_task_role = sa.Enum(
            "student",
            "department_head",
            "shared",
            name="evaluation_task_role",
        )
        evaluation_task_status = sa.Enum(
            "pending",
            "started",
            "submitted",
            "expired",
            name="evaluation_task_status",
        )
        evaluation_period_template_role = sa.Enum(
            "student",
            "department_head",
            "shared",
            name="evaluation_period_template_role",
        )
        evaluation_assignment_state = sa.Enum(
            "scheduled",
            "active",
            "released",
            name="evaluation_assignment_state",
        )
        evaluation_period_state = sa.Enum(
            "scheduled",
            "active",
            "ended",
            "archived",
            name="evaluation_period_state",
        )
        evaluation_question_type = sa.Enum(
            "likert",
            "open_ended",
            name="evaluation_question_type",
        )
        evaluation_template_status = sa.Enum(
            "draft",
            "active",
            "assigned",
            "archived",
            name="evaluation_template_status",
        )
        evaluation_likert_scale = sa.Enum(
            "4_point",
            "5_point",
            "7_point",
            name="evaluation_likert_scale",
        )
        evaluation_intended_evaluator = sa.Enum(
            "student",
            "department_head",
            "shared",
            name="evaluation_intended_evaluator",
        )

        for enum in [
            evaluation_submission_flag_detector,
            evaluation_submission_flag_type,
            evaluation_response_type,
            evaluation_submission_role,
            evaluation_task_role,
            evaluation_task_status,
            evaluation_period_template_role,
            evaluation_assignment_state,
            evaluation_period_state,
            evaluation_question_type,
            evaluation_template_status,
            evaluation_likert_scale,
            evaluation_intended_evaluator,
        ]:
            enum.drop(bind, checkfirst=True)
