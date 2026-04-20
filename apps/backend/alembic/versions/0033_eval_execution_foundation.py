"""0033_eval_execution_foundation"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0033_eval_exec_foundation"
down_revision = "0032_eval_recurring_plans"
branch_labels = None
depends_on = None

TASK_UNIQUE_CONSTRAINT = "uq_evaluation_tasks_assignment"
TASK_IDENTITY_UNIQUE_CONSTRAINT = "uq_evaluation_tasks_identity"
TASK_ROLE_OFFERING_CONSTRAINT = "ck_evaluation_tasks_role_offering"
SUBMISSION_ROLE_OFFERING_CONSTRAINT = "ck_evaluation_submissions_role_offering"
DRAFT_ROLE_OFFERING_CONSTRAINT = "ck_evaluation_task_drafts_role_offering"
DRAFT_PROGRESS_CONSTRAINT = "ck_evaluation_task_drafts_progress"

TASK_PENDING_INDEX = "ix_evaluation_tasks_evaluator_status_due"
SUBMISSION_HISTORY_INDEX = "ix_evaluation_submissions_evaluator_submitted"
DRAFT_LOOKUP_INDEX = "ix_evaluation_task_drafts_evaluator_saved"
TASK_SUBJECT_OFFERING_INDEX = "ix_evaluation_tasks_subject_offering_id"
SUBMISSION_SUBJECT_OFFERING_INDEX = "ix_evaluation_submissions_subject_offering_id"
DRAFT_SUBJECT_OFFERING_INDEX = "ix_evaluation_task_drafts_subject_offering_id"
SUBJECT_TYPE_VALUES = ("Standard", "Elective", "Lab", "Other")


def _table(name: str, *columns: sa.Column) -> sa.Table:
    metadata = sa.MetaData()
    return sa.Table(name, metadata, *columns)


def _has_table(bind: sa.Connection, table_name: str) -> bool:
    return sa.inspect(bind).has_table(table_name)


def _has_column(bind: sa.Connection, table_name: str, column_name: str) -> bool:
    return column_name in {
        column["name"] for column in sa.inspect(bind).get_columns(table_name)
    }


def _column_is_nullable(bind: sa.Connection, table_name: str, column_name: str) -> bool:
    for column in sa.inspect(bind).get_columns(table_name):
        if column["name"] == column_name:
            return bool(column.get("nullable", True))
    raise KeyError(f"Column {table_name}.{column_name} was not found.")


def _has_index(bind: sa.Connection, table_name: str, index_name: str) -> bool:
    return index_name in {
        index["name"] for index in sa.inspect(bind).get_indexes(table_name)
    }


def _has_foreign_key(bind: sa.Connection, table_name: str, fk_name: str) -> bool:
    return fk_name in {
        foreign_key["name"]
        for foreign_key in sa.inspect(bind).get_foreign_keys(table_name)
        if foreign_key.get("name")
    }


def _has_unique_constraint(
    bind: sa.Connection, table_name: str, constraint_name: str
) -> bool:
    return constraint_name in {
        constraint["name"]
        for constraint in sa.inspect(bind).get_unique_constraints(table_name)
        if constraint.get("name")
    }


def _has_check_constraint(
    bind: sa.Connection, table_name: str, constraint_name: str
) -> bool:
    return constraint_name in {
        constraint["name"]
        for constraint in sa.inspect(bind).get_check_constraints(table_name)
        if constraint.get("name")
    }


def _backfill_subject_offering_fields(bind: sa.Connection) -> None:
    offerings_table = _table(
        "subject_offerings",
        sa.Column("id", sa.BigInteger()),
        sa.Column("subject_id", sa.BigInteger()),
        sa.Column("edp_code", sa.String(length=50)),
        sa.Column("subject_type", sa.String(length=32)),
    )
    subjects_table = _table(
        "subjects",
        sa.Column("id", sa.BigInteger()),
        sa.Column("edp_code", sa.String(length=50)),
        sa.Column("subject_type", sa.String(length=32)),
    )

    subject_offering_counts = {
        int(subject_id): int(offering_count)
        for subject_id, offering_count in bind.execute(
            sa.select(
                offerings_table.c.subject_id,
                sa.func.count(offerings_table.c.id),
            )
            .group_by(offerings_table.c.subject_id)
            .order_by(offerings_table.c.subject_id)
        ).all()
    }

    offering_rows = bind.execute(
        sa.select(
            offerings_table.c.id,
            offerings_table.c.subject_id,
            subjects_table.c.edp_code,
            subjects_table.c.subject_type,
        )
        .select_from(
            offerings_table.join(
                subjects_table, subjects_table.c.id == offerings_table.c.subject_id
            )
        )
        .order_by(offerings_table.c.id)
    ).all()

    for row in offering_rows:
        offering_id = int(row.id)
        subject_id = int(row.subject_id)
        values: dict[str, object] = {"subject_type": row.subject_type}
        if subject_offering_counts.get(subject_id) == 1:
            values["edp_code"] = row.edp_code
        bind.execute(
            offerings_table.update()
            .where(offerings_table.c.id == offering_id)
            .values(**values)
        )


def _backfill_task_identity(bind: sa.Connection) -> None:
    tasks_table = _table(
        "evaluation_tasks",
        sa.Column("id", sa.BigInteger()),
        sa.Column("period_id", sa.BigInteger()),
        sa.Column("evaluator_id", sa.Integer()),
        sa.Column("evaluator_role", sa.String(length=32)),
        sa.Column("faculty_id", sa.BigInteger()),
        sa.Column("subject_id", sa.BigInteger()),
        sa.Column("subject_offering_id", sa.BigInteger()),
        sa.Column("identity_key", sa.String(length=128)),
    )
    periods_table = _table(
        "evaluation_periods",
        sa.Column("id", sa.BigInteger()),
        sa.Column("university_id", sa.Integer()),
        sa.Column("term_id", sa.BigInteger()),
        sa.Column("modality_id", sa.BigInteger()),
    )
    offerings_table = _table(
        "subject_offerings",
        sa.Column("id", sa.BigInteger()),
        sa.Column("university_id", sa.Integer()),
        sa.Column("subject_id", sa.BigInteger()),
        sa.Column("faculty_id", sa.BigInteger()),
        sa.Column("school_term_id", sa.BigInteger()),
        sa.Column("modality_id", sa.BigInteger()),
    )
    enrollments_table = _table(
        "enrollments",
        sa.Column("student_id", sa.Integer()),
        sa.Column("subject_offering_id", sa.BigInteger()),
    )

    duplicate_department_head_rows = bind.execute(
        sa.select(
            tasks_table.c.period_id,
            tasks_table.c.evaluator_id,
            tasks_table.c.faculty_id,
            sa.func.count(tasks_table.c.id).label("task_count"),
        )
        .where(tasks_table.c.evaluator_role == "department_head")
        .group_by(
            tasks_table.c.period_id,
            tasks_table.c.evaluator_id,
            tasks_table.c.faculty_id,
        )
        .having(sa.func.count(tasks_table.c.id) > 1)
        .order_by(
            tasks_table.c.period_id,
            tasks_table.c.evaluator_id,
            tasks_table.c.faculty_id,
        )
    ).all()
    if duplicate_department_head_rows:
        duplicate_keys = [
            (
                int(row.period_id),
                int(row.evaluator_id),
                int(row.faculty_id),
                int(row.task_count),
            )
            for row in duplicate_department_head_rows
        ]
        raise RuntimeError(
            "Existing department-head evaluation tasks are duplicated for the same "
            "period/evaluator/faculty identity; manual repair is required before upgrading "
            f"evaluation execution: {duplicate_keys}."
        )

    department_head_rows = bind.execute(
        sa.select(tasks_table.c.id, tasks_table.c.faculty_id)
        .where(tasks_table.c.evaluator_role == "department_head")
        .order_by(tasks_table.c.id)
    ).all()
    for row in department_head_rows:
        bind.execute(
            tasks_table.update()
            .where(tasks_table.c.id == int(row.id))
            .values(identity_key=f"faculty:{int(row.faculty_id)}")
        )

    student_task_ids = [
        int(task_id)
        for task_id in bind.execute(
            sa.select(tasks_table.c.id)
            .where(tasks_table.c.evaluator_role == "student")
            .order_by(tasks_table.c.id)
        ).scalars()
    ]
    if not student_task_ids:
        return

    candidate_rows = bind.execute(
        sa.select(
            tasks_table.c.id.label("task_id"),
            sa.func.count(sa.distinct(offerings_table.c.id)).label("candidate_count"),
            sa.func.min(offerings_table.c.id).label("subject_offering_id"),
        )
        .select_from(
            tasks_table.join(
                periods_table, periods_table.c.id == tasks_table.c.period_id
            )
            .join(
                enrollments_table,
                enrollments_table.c.student_id == tasks_table.c.evaluator_id,
            )
            .join(
                offerings_table,
                offerings_table.c.id == enrollments_table.c.subject_offering_id,
            )
        )
        .where(
            tasks_table.c.evaluator_role == "student",
            offerings_table.c.university_id == periods_table.c.university_id,
            offerings_table.c.school_term_id == periods_table.c.term_id,
            offerings_table.c.modality_id == periods_table.c.modality_id,
            offerings_table.c.faculty_id == tasks_table.c.faculty_id,
            offerings_table.c.subject_id == tasks_table.c.subject_id,
        )
        .group_by(tasks_table.c.id)
        .order_by(tasks_table.c.id)
    ).all()

    candidates_by_task = {int(row.task_id): row for row in candidate_rows}
    missing_task_ids = [
        task_id for task_id in student_task_ids if task_id not in candidates_by_task
    ]
    if missing_task_ids:
        raise RuntimeError(
            "Unable to infer subject_offering_id for existing student evaluation tasks: "
            f"{missing_task_ids}."
        )

    ambiguous_rows = [
        row for row in candidate_rows if int(row.candidate_count or 0) != 1
    ]
    if ambiguous_rows:
        raise RuntimeError(
            "Existing student evaluation tasks map to zero or multiple subject offerings; "
            "manual repair is required before upgrading evaluation execution."
        )

    for row in candidate_rows:
        subject_offering_id = int(row.subject_offering_id)
        bind.execute(
            tasks_table.update()
            .where(tasks_table.c.id == int(row.task_id))
            .values(
                subject_offering_id=subject_offering_id,
                identity_key=f"subject_offering:{subject_offering_id}",
            )
        )


def _backfill_submission_offerings(bind: sa.Connection) -> None:
    tasks_table = _table(
        "evaluation_tasks",
        sa.Column("id", sa.BigInteger()),
        sa.Column("subject_offering_id", sa.BigInteger()),
    )
    submissions_table = _table(
        "evaluation_submissions",
        sa.Column("id", sa.BigInteger()),
        sa.Column("task_id", sa.BigInteger()),
        sa.Column("subject_offering_id", sa.BigInteger()),
    )

    rows = bind.execute(
        sa.select(
            submissions_table.c.id,
            tasks_table.c.subject_offering_id,
        )
        .select_from(
            submissions_table.join(
                tasks_table, tasks_table.c.id == submissions_table.c.task_id
            )
        )
        .order_by(submissions_table.c.id)
    ).all()

    for row in rows:
        bind.execute(
            submissions_table.update()
            .where(submissions_table.c.id == int(row.id))
            .values(subject_offering_id=row.subject_offering_id)
        )


def _backfill_offering_subject_metadata(bind: sa.Connection) -> None:
    subjects_table = _table(
        "subjects",
        sa.Column("id", sa.BigInteger()),
        sa.Column("edp_code", sa.String(length=50)),
        sa.Column("subject_type", sa.String(length=32)),
    )
    offerings_table = _table(
        "subject_offerings",
        sa.Column("id", sa.BigInteger()),
        sa.Column("subject_id", sa.BigInteger()),
        sa.Column("edp_code", sa.String(length=50)),
        sa.Column("subject_type", sa.String(length=32)),
    )

    subject_rows = bind.execute(
        sa.select(
            subjects_table.c.id,
            subjects_table.c.edp_code,
            subjects_table.c.subject_type,
        ).order_by(subjects_table.c.id)
    ).all()
    for row in subject_rows:
        offering_ids = list(
            bind.execute(
                sa.select(offerings_table.c.id)
                .where(offerings_table.c.subject_id == row.id)
                .order_by(offerings_table.c.id)
            ).scalars()
        )
        if not offering_ids:
            continue

        bind.execute(
            offerings_table.update()
            .where(
                offerings_table.c.subject_id == row.id,
                offerings_table.c.subject_type.is_(None),
            )
            .values(subject_type=row.subject_type)
        )
        if len(offering_ids) == 1:
            bind.execute(
                offerings_table.update()
                .where(
                    offerings_table.c.id == int(offering_ids[0]),
                    offerings_table.c.edp_code.is_(None),
                )
                .values(edp_code=row.edp_code)
            )


def upgrade() -> None:
    bind = op.get_bind()
    subject_type_enum = sa.Enum(*SUBJECT_TYPE_VALUES, name="subject_type")

    with op.batch_alter_table("subject_offerings") as batch_op:
        if not _has_column(bind, "subject_offerings", "edp_code"):
            batch_op.add_column(
                sa.Column("edp_code", sa.String(length=50), nullable=True)
            )
        if not _has_column(bind, "subject_offerings", "subject_type"):
            batch_op.add_column(
                sa.Column("subject_type", subject_type_enum, nullable=True)
            )
        if not _has_column(bind, "subject_offerings", "start_time"):
            batch_op.add_column(sa.Column("start_time", sa.Time(), nullable=True))
        if not _has_column(bind, "subject_offerings", "end_time"):
            batch_op.add_column(sa.Column("end_time", sa.Time(), nullable=True))
        if not _has_column(bind, "subject_offerings", "days"):
            batch_op.add_column(sa.Column("days", sa.String(length=32), nullable=True))
        if not _has_column(bind, "subject_offerings", "room"):
            batch_op.add_column(sa.Column("room", sa.String(length=120), nullable=True))

    _backfill_offering_subject_metadata(bind)

    with op.batch_alter_table("evaluation_tasks") as batch_op:
        if not _has_column(bind, "evaluation_tasks", "subject_offering_id"):
            batch_op.add_column(
                sa.Column(
                    "subject_offering_id",
                    sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
                    nullable=True,
                )
            )
        if not _has_column(bind, "evaluation_tasks", "identity_key"):
            batch_op.add_column(
                sa.Column("identity_key", sa.String(length=128), nullable=True)
            )
        if not _has_foreign_key(
            bind,
            "evaluation_tasks",
            "fk_evaluation_tasks_subject_offering_id",
        ):
            batch_op.create_foreign_key(
                "fk_evaluation_tasks_subject_offering_id",
                "subject_offerings",
                ["subject_offering_id"],
                ["id"],
                ondelete="RESTRICT",
            )
        if not _has_index(bind, "evaluation_tasks", TASK_SUBJECT_OFFERING_INDEX):
            batch_op.create_index(
                TASK_SUBJECT_OFFERING_INDEX,
                ["subject_offering_id"],
                unique=False,
            )

    with op.batch_alter_table("evaluation_submissions") as batch_op:
        if not _has_column(bind, "evaluation_submissions", "subject_offering_id"):
            batch_op.add_column(
                sa.Column(
                    "subject_offering_id",
                    sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
                    nullable=True,
                )
            )
        if not _has_foreign_key(
            bind,
            "evaluation_submissions",
            "fk_evaluation_submissions_subject_offering_id",
        ):
            batch_op.create_foreign_key(
                "fk_evaluation_submissions_subject_offering_id",
                "subject_offerings",
                ["subject_offering_id"],
                ["id"],
                ondelete="RESTRICT",
            )
        if not _has_index(
            bind, "evaluation_submissions", SUBMISSION_SUBJECT_OFFERING_INDEX
        ):
            batch_op.create_index(
                SUBMISSION_SUBJECT_OFFERING_INDEX,
                ["subject_offering_id"],
                unique=False,
            )

    if not _has_table(bind, "evaluation_task_drafts"):
        op.create_table(
            "evaluation_task_drafts",
            sa.Column(
                "id",
                sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
                primary_key=True,
                autoincrement=True,
            ),
            sa.Column(
                "task_id",
                sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
                sa.ForeignKey("evaluation_tasks.id", ondelete="RESTRICT"),
                nullable=False,
            ),
            sa.Column(
                "evaluator_id",
                sa.Integer(),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("evaluator_role", sa.String(length=32), nullable=False),
            sa.Column("faculty_id", sa.BigInteger(), nullable=False),
            sa.Column("subject_id", sa.BigInteger(), nullable=True),
            sa.Column(
                "subject_offering_id",
                sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
                sa.ForeignKey("subject_offerings.id", ondelete="RESTRICT"),
                nullable=True,
            ),
            sa.Column("draft_payload", sa.JSON(), nullable=False),
            sa.Column("progress_pct", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_saved_at", sa.DateTime(timezone=True), nullable=False),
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
            sa.UniqueConstraint("task_id", name="uq_evaluation_task_drafts_task"),
            sa.CheckConstraint(
                "progress_pct >= 0 AND progress_pct <= 100", DRAFT_PROGRESS_CONSTRAINT
            ),
            sa.CheckConstraint(
                "(evaluator_role = 'student' AND subject_id IS NOT NULL AND subject_offering_id IS NOT NULL) "
                "OR (evaluator_role = 'department_head' AND subject_id IS NULL AND subject_offering_id IS NULL)",
                DRAFT_ROLE_OFFERING_CONSTRAINT,
            ),
        )

    _backfill_subject_offering_fields(bind)
    _backfill_task_identity(bind)
    _backfill_submission_offerings(bind)

    with op.batch_alter_table("evaluation_tasks") as batch_op:
        if _has_column(
            bind, "evaluation_tasks", "identity_key"
        ) and _column_is_nullable(bind, "evaluation_tasks", "identity_key"):
            batch_op.alter_column(
                "identity_key", existing_type=sa.String(length=128), nullable=False
            )
        if _has_unique_constraint(bind, "evaluation_tasks", TASK_UNIQUE_CONSTRAINT):
            batch_op.drop_constraint(TASK_UNIQUE_CONSTRAINT, type_="unique")
        if not _has_unique_constraint(
            bind, "evaluation_tasks", TASK_IDENTITY_UNIQUE_CONSTRAINT
        ):
            batch_op.create_unique_constraint(
                TASK_IDENTITY_UNIQUE_CONSTRAINT,
                ["period_id", "evaluator_role", "evaluator_id", "identity_key"],
            )
        if not _has_check_constraint(
            bind, "evaluation_tasks", TASK_ROLE_OFFERING_CONSTRAINT
        ):
            batch_op.create_check_constraint(
                TASK_ROLE_OFFERING_CONSTRAINT,
                "(evaluator_role = 'student' AND subject_id IS NOT NULL AND subject_offering_id IS NOT NULL) "
                "OR (evaluator_role = 'department_head' AND subject_id IS NULL AND subject_offering_id IS NULL)",
            )
        if not _has_index(bind, "evaluation_tasks", TASK_PENDING_INDEX):
            batch_op.create_index(
                TASK_PENDING_INDEX,
                ["evaluator_role", "evaluator_id", "status", "due_at"],
                unique=False,
            )

    with op.batch_alter_table("evaluation_submissions") as batch_op:
        if not _has_check_constraint(
            bind, "evaluation_submissions", SUBMISSION_ROLE_OFFERING_CONSTRAINT
        ):
            batch_op.create_check_constraint(
                SUBMISSION_ROLE_OFFERING_CONSTRAINT,
                "(evaluator_role = 'student' AND subject_id IS NOT NULL AND subject_offering_id IS NOT NULL) "
                "OR (evaluator_role = 'department_head' AND subject_id IS NULL AND subject_offering_id IS NULL)",
            )
        if not _has_index(bind, "evaluation_submissions", SUBMISSION_HISTORY_INDEX):
            batch_op.create_index(
                SUBMISSION_HISTORY_INDEX,
                ["evaluator_role", "evaluator_id", "submitted_at"],
                unique=False,
            )

    if not _has_index(bind, "evaluation_task_drafts", DRAFT_LOOKUP_INDEX):
        op.create_index(
            DRAFT_LOOKUP_INDEX,
            "evaluation_task_drafts",
            ["evaluator_role", "evaluator_id", "last_saved_at"],
            unique=False,
        )
    if not _has_index(bind, "evaluation_task_drafts", DRAFT_SUBJECT_OFFERING_INDEX):
        op.create_index(
            DRAFT_SUBJECT_OFFERING_INDEX,
            "evaluation_task_drafts",
            ["subject_offering_id"],
            unique=False,
        )


def downgrade() -> None:
    op.drop_index(DRAFT_SUBJECT_OFFERING_INDEX, table_name="evaluation_task_drafts")
    op.drop_index(DRAFT_LOOKUP_INDEX, table_name="evaluation_task_drafts")
    op.drop_table("evaluation_task_drafts")

    with op.batch_alter_table("evaluation_submissions") as batch_op:
        batch_op.drop_index(SUBMISSION_SUBJECT_OFFERING_INDEX)
        batch_op.drop_index(SUBMISSION_HISTORY_INDEX)
        batch_op.drop_constraint(SUBMISSION_ROLE_OFFERING_CONSTRAINT, type_="check")
        batch_op.drop_constraint(
            "fk_evaluation_submissions_subject_offering_id",
            type_="foreignkey",
        )
        batch_op.drop_column("subject_offering_id")

    with op.batch_alter_table("evaluation_tasks") as batch_op:
        batch_op.drop_index(TASK_SUBJECT_OFFERING_INDEX)
        batch_op.drop_index(TASK_PENDING_INDEX)
        batch_op.drop_constraint(TASK_ROLE_OFFERING_CONSTRAINT, type_="check")
        batch_op.drop_constraint(TASK_IDENTITY_UNIQUE_CONSTRAINT, type_="unique")
        batch_op.create_unique_constraint(
            TASK_UNIQUE_CONSTRAINT,
            ["period_id", "evaluator_id", "faculty_id", "subject_id", "evaluator_role"],
        )
        batch_op.drop_constraint(
            "fk_evaluation_tasks_subject_offering_id",
            type_="foreignkey",
        )
        batch_op.drop_column("identity_key")
        batch_op.drop_column("subject_offering_id")

    with op.batch_alter_table("subject_offerings") as batch_op:
        batch_op.drop_column("room")
        batch_op.drop_column("days")
        batch_op.drop_column("end_time")
        batch_op.drop_column("start_time")
        batch_op.drop_column("subject_type")
        batch_op.drop_column("edp_code")
