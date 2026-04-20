"""0030_eval_assignment_module"""

from __future__ import annotations

from collections import defaultdict

import sqlalchemy as sa
from alembic import op

revision = "0030_eval_assignment_module"
down_revision = "0029_merge_template_regcode"
branch_labels = None
depends_on = None

TEMPLATE_MODE_VALUES = ("shared", "separate")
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


def _add_column_if_missing(
    bind: sa.Connection,
    table_name: str,
    column: sa.Column,
) -> None:
    if _has_column(bind, table_name, column.name):
        return
    op.add_column(table_name, column)


def _create_index_if_missing(
    bind: sa.Connection,
    index_name: str,
    table_name: str,
    columns: list[str],
) -> None:
    if _has_index(bind, table_name, index_name):
        return
    op.create_index(index_name, table_name, columns)


def _create_foreign_key_if_missing(
    bind: sa.Connection,
    fk_name: str,
    source_table: str,
    referent_table: str,
    local_cols: list[str],
    remote_cols: list[str],
    *,
    ondelete: str | None = None,
) -> None:
    if _has_foreign_key(bind, source_table, fk_name):
        return
    op.create_foreign_key(
        fk_name,
        source_table,
        referent_table,
        local_cols,
        remote_cols,
        ondelete=ondelete,
    )


def _lookup_id(
    bind: sa.Connection,
    *,
    table: sa.Table,
    filters: dict[str, object],
) -> int:
    predicates = [
        table.c[column_name] == value for column_name, value in filters.items()
    ]
    return int(
        bind.execute(sa.select(table.c.id).where(sa.and_(*predicates))).scalar_one()
    )


def _build_template_payload(
    template_row: sa.Row,
    *,
    criteria_rows: list[sa.Row],
    question_rows: list[sa.Row],
) -> dict[str, object]:
    return {
        "name": template_row.name,
        "intended_evaluator": template_row.intended_evaluator,
        "likert_scale": template_row.likert_scale,
        "criteria": [
            {
                "id": row.id,
                "order_index": row.order_index,
                "title": row.title,
                "description": row.description,
                "weight_pct": float(row.weight_pct),
            }
            for row in criteria_rows
        ],
        "questions": [
            {
                "id": row.id,
                "criterion_id": row.criterion_id,
                "type": row.type,
                "prompt": row.prompt,
                "placeholder": row.placeholder,
                "is_required": bool(row.is_required),
                "order_index": row.order_index,
            }
            for row in question_rows
        ],
    }


def _backfill_template_modes(
    bind: sa.Connection,
    *,
    periods_table: sa.Table,
    period_templates_table: sa.Table,
) -> None:
    bindings = bind.execute(
        sa.select(
            period_templates_table.c.period_id,
            period_templates_table.c.template_id,
            period_templates_table.c.evaluator_role,
        ).order_by(period_templates_table.c.period_id)
    ).all()

    grouped: dict[int, list[sa.Row]] = defaultdict(list)
    for binding in bindings:
        grouped[int(binding.period_id)].append(binding)

    for period_id, rows in grouped.items():
        roles = {str(row.evaluator_role) for row in rows}
        template_ids = {
            int(row.template_id) for row in rows if row.template_id is not None
        }
        is_shared = "shared" in roles or (len(rows) > 1 and len(template_ids) <= 1)
        bind.execute(
            periods_table.update()
            .where(periods_table.c.id == period_id)
            .values(template_mode="shared" if is_shared else "separate")
        )

    bind.execute(
        periods_table.update()
        .where(periods_table.c.template_mode.is_(None))
        .values(template_mode="separate")
    )


def _shared_binding_values(row: sa.Row) -> dict[str, object]:
    return {
        "template_id": int(row.template_id),
        "template_version_id": row.template_version_id,
        "assigned_state": str(row.assigned_state),
        "assigned_at": row.assigned_at,
        "released_at": row.released_at,
        "assigned_by": int(row.assigned_by),
    }


def _normalize_shared_template_bindings(
    bind: sa.Connection,
    *,
    periods_table: sa.Table,
    period_templates_table: sa.Table,
) -> None:
    shared_period_ids = [
        int(period_id)
        for period_id in bind.execute(
            sa.select(periods_table.c.id)
            .where(periods_table.c.template_mode == "shared")
            .order_by(periods_table.c.id)
        ).scalars()
    ]
    if not shared_period_ids:
        return

    binding_rows = bind.execute(
        sa.select(
            period_templates_table.c.period_id,
            period_templates_table.c.template_id,
            period_templates_table.c.template_version_id,
            period_templates_table.c.evaluator_role,
            period_templates_table.c.assigned_state,
            period_templates_table.c.assigned_at,
            period_templates_table.c.released_at,
            period_templates_table.c.assigned_by,
        )
        .where(period_templates_table.c.period_id.in_(shared_period_ids))
        .order_by(
            period_templates_table.c.period_id, period_templates_table.c.evaluator_role
        )
    ).all()

    bindings_by_period: dict[int, list[sa.Row]] = defaultdict(list)
    for row in binding_rows:
        bindings_by_period[int(row.period_id)].append(row)

    for period_id, rows in bindings_by_period.items():
        by_role = {str(row.evaluator_role): row for row in rows}
        shared_row = by_role.get("shared")
        student_row = by_role.get("student")
        department_head_row = by_role.get("department_head")
        source_row = shared_row or student_row or department_head_row
        if source_row is None:
            continue

        shared_values = _shared_binding_values(source_row)

        if student_row is None and shared_row is not None:
            bind.execute(
                period_templates_table.update()
                .where(
                    sa.and_(
                        period_templates_table.c.period_id == period_id,
                        period_templates_table.c.evaluator_role == "shared",
                    )
                )
                .values(evaluator_role="student", **shared_values)
            )
        elif student_row is None:
            bind.execute(
                period_templates_table.insert().values(
                    period_id=period_id,
                    evaluator_role="student",
                    **shared_values,
                )
            )
        else:
            bind.execute(
                period_templates_table.update()
                .where(
                    sa.and_(
                        period_templates_table.c.period_id == period_id,
                        period_templates_table.c.evaluator_role == "student",
                    )
                )
                .values(**shared_values)
            )

        if department_head_row is None:
            bind.execute(
                period_templates_table.insert().values(
                    period_id=period_id,
                    evaluator_role="department_head",
                    **shared_values,
                )
            )
        else:
            bind.execute(
                period_templates_table.update()
                .where(
                    sa.and_(
                        period_templates_table.c.period_id == period_id,
                        period_templates_table.c.evaluator_role == "department_head",
                    )
                )
                .values(**shared_values)
            )

        if shared_row is not None and student_row is not None:
            bind.execute(
                period_templates_table.delete().where(
                    sa.and_(
                        period_templates_table.c.period_id == period_id,
                        period_templates_table.c.evaluator_role == "shared",
                    )
                )
            )


def _ensure_current_template_versions(
    bind: sa.Connection,
    *,
    evaluation_templates_table: sa.Table,
    template_criteria_table: sa.Table,
    template_questions_table: sa.Table,
    template_versions_table: sa.Table,
    period_templates_table: sa.Table,
) -> dict[int, int]:
    template_ids = [
        int(template_id)
        for template_id in bind.execute(
            sa.select(sa.distinct(period_templates_table.c.template_id)).where(
                period_templates_table.c.template_id.is_not(None)
            )
        ).scalars()
    ]
    if not template_ids:
        return {}

    template_rows = bind.execute(
        sa.select(
            evaluation_templates_table.c.id,
            evaluation_templates_table.c.name,
            evaluation_templates_table.c.intended_evaluator,
            evaluation_templates_table.c.likert_scale,
            evaluation_templates_table.c.version,
        ).where(evaluation_templates_table.c.id.in_(template_ids))
    ).all()

    existing_versions = {
        (int(row.template_id), int(row.version_number)): int(row.id)
        for row in bind.execute(
            sa.select(
                template_versions_table.c.id,
                template_versions_table.c.template_id,
                template_versions_table.c.version_number,
            ).where(template_versions_table.c.template_id.in_(template_ids))
        ).all()
    }

    criteria_rows = bind.execute(
        sa.select(
            template_criteria_table.c.id,
            template_criteria_table.c.template_id,
            template_criteria_table.c.order_index,
            template_criteria_table.c.title,
            template_criteria_table.c.description,
            template_criteria_table.c.weight_pct,
        )
        .where(template_criteria_table.c.template_id.in_(template_ids))
        .order_by(
            template_criteria_table.c.template_id,
            template_criteria_table.c.order_index,
            template_criteria_table.c.id,
        )
    ).all()
    questions_rows = bind.execute(
        sa.select(
            template_questions_table.c.id,
            template_questions_table.c.template_id,
            template_questions_table.c.criterion_id,
            template_questions_table.c.type,
            template_questions_table.c.prompt,
            template_questions_table.c.placeholder,
            template_questions_table.c.is_required,
            template_questions_table.c.order_index,
        )
        .where(template_questions_table.c.template_id.in_(template_ids))
        .order_by(
            template_questions_table.c.template_id,
            template_questions_table.c.order_index,
            template_questions_table.c.id,
        )
    ).all()

    criteria_by_template: dict[int, list[sa.Row]] = defaultdict(list)
    for row in criteria_rows:
        criteria_by_template[int(row.template_id)].append(row)

    questions_by_template: dict[int, list[sa.Row]] = defaultdict(list)
    for row in questions_rows:
        questions_by_template[int(row.template_id)].append(row)

    version_ids_by_template: dict[int, int] = {}
    for template_row in template_rows:
        key = (int(template_row.id), int(template_row.version))
        existing_version_id = existing_versions.get(key)
        if existing_version_id is not None:
            version_ids_by_template[int(template_row.id)] = existing_version_id
            continue

        payload = _build_template_payload(
            template_row,
            criteria_rows=criteria_by_template.get(int(template_row.id), []),
            question_rows=questions_by_template.get(int(template_row.id), []),
        )
        bind.execute(
            template_versions_table.insert().values(
                template_id=int(template_row.id),
                version_number=int(template_row.version),
                payload=payload,
            )
        )
        version_ids_by_template[int(template_row.id)] = _lookup_id(
            bind,
            table=template_versions_table,
            filters={
                "template_id": int(template_row.id),
                "version_number": int(template_row.version),
            },
        )

    return version_ids_by_template


def _backfill_template_version_ids(
    bind: sa.Connection,
    *,
    period_templates_table: sa.Table,
    template_version_ids_by_template: dict[int, int],
) -> None:
    if not template_version_ids_by_template:
        return

    binding_rows = bind.execute(
        sa.select(
            period_templates_table.c.period_id,
            period_templates_table.c.evaluator_role,
            period_templates_table.c.template_id,
        ).where(period_templates_table.c.template_id.is_not(None))
    ).all()

    for row in binding_rows:
        template_version_id = template_version_ids_by_template.get(int(row.template_id))
        if template_version_id is None:
            continue
        bind.execute(
            period_templates_table.update()
            .where(
                sa.and_(
                    period_templates_table.c.period_id == row.period_id,
                    period_templates_table.c.evaluator_role == row.evaluator_role,
                )
            )
            .values(template_version_id=template_version_id)
        )


def _seed_tenant_school_years(
    bind: sa.Connection,
    *,
    school_years_table: sa.Table,
    school_terms_table: sa.Table,
    universities_table: sa.Table,
) -> None:
    system_years = bind.execute(
        sa.select(
            school_years_table.c.id,
            school_years_table.c.year_start,
            school_years_table.c.year_end,
            school_years_table.c.is_active,
        )
        .where(school_years_table.c.university_id.is_(None))
        .order_by(school_years_table.c.year_start, school_years_table.c.id)
    ).all()
    if not system_years:
        return

    terms_by_system_year: dict[int, list[sa.Row]] = defaultdict(list)
    system_terms = bind.execute(
        sa.select(
            school_terms_table.c.id,
            school_terms_table.c.school_year_id,
            school_terms_table.c.semester,
        )
        .where(
            school_terms_table.c.school_year_id.in_(
                [int(row.id) for row in system_years]
            )
        )
        .order_by(school_terms_table.c.school_year_id, school_terms_table.c.id)
    ).all()
    for term_row in system_terms:
        terms_by_system_year[int(term_row.school_year_id)].append(term_row)

    universities = [
        int(university_id)
        for university_id in bind.execute(
            sa.select(universities_table.c.id).order_by(universities_table.c.id)
        ).scalars()
    ]
    if not universities:
        return

    tenant_year_rows = bind.execute(
        sa.select(
            school_years_table.c.id,
            school_years_table.c.university_id,
            school_years_table.c.year_start,
            school_years_table.c.year_end,
        ).where(school_years_table.c.university_id.is_not(None))
    ).all()
    tenant_year_ids_by_key = {
        (int(row.university_id), int(row.year_start), int(row.year_end)): int(row.id)
        for row in tenant_year_rows
    }

    existing_terms = {
        (int(row.school_year_id), str(row.semester))
        for row in bind.execute(
            sa.select(
                school_terms_table.c.school_year_id, school_terms_table.c.semester
            )
        ).all()
    }

    for university_id in universities:
        for system_year in system_years:
            key = (
                university_id,
                int(system_year.year_start),
                int(system_year.year_end),
            )
            tenant_year_id = tenant_year_ids_by_key.get(key)
            if tenant_year_id is None:
                bind.execute(
                    school_years_table.insert().values(
                        university_id=university_id,
                        year_start=int(system_year.year_start),
                        year_end=int(system_year.year_end),
                        is_active=bool(system_year.is_active),
                        version=1,
                    )
                )
                tenant_year_id = _lookup_id(
                    bind,
                    table=school_years_table,
                    filters={
                        "university_id": university_id,
                        "year_start": int(system_year.year_start),
                        "year_end": int(system_year.year_end),
                    },
                )
                tenant_year_ids_by_key[key] = tenant_year_id

            for system_term in terms_by_system_year.get(int(system_year.id), []):
                term_key = (tenant_year_id, str(system_term.semester))
                if term_key in existing_terms:
                    continue
                bind.execute(
                    school_terms_table.insert().values(
                        school_year_id=tenant_year_id,
                        university_id=university_id,
                        semester=str(system_term.semester),
                    )
                )
                existing_terms.add(term_key)


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    template_mode_enum = sa.Enum(*TEMPLATE_MODE_VALUES, name="evaluation_template_mode")
    subject_type_enum = sa.Enum(*SUBJECT_TYPE_VALUES, name="subject_type")

    if dialect != "mysql":
        template_mode_enum.create(bind, checkfirst=True)
        subject_type_enum.create(bind, checkfirst=True)

    evaluation_periods_table = _table(
        "evaluation_periods",
        sa.Column("id", sa.BigInteger()),
        sa.Column("university_id", sa.Integer()),
        sa.Column("term_id", sa.BigInteger()),
        sa.Column("modality_id", sa.BigInteger()),
        sa.Column("assessment_period", sa.String(length=32)),
        sa.Column("state", sa.String(length=32)),
        sa.Column("start_at", sa.DateTime(timezone=True)),
        sa.Column("end_at", sa.DateTime(timezone=True)),
        sa.Column("template_mode", template_mode_enum),
    )
    evaluation_period_templates_table = _table(
        "evaluation_period_templates",
        sa.Column("period_id", sa.BigInteger()),
        sa.Column("template_id", sa.BigInteger()),
        sa.Column("evaluator_role", sa.String(length=32)),
        sa.Column("assigned_state", sa.String(length=32)),
        sa.Column("assigned_at", sa.DateTime(timezone=True)),
        sa.Column("released_at", sa.DateTime(timezone=True)),
        sa.Column("assigned_by", sa.Integer()),
        sa.Column("template_version_id", sa.BigInteger()),
    )
    evaluation_templates_table = _table(
        "evaluation_templates",
        sa.Column("id", sa.BigInteger()),
        sa.Column("name", sa.String(length=255)),
        sa.Column("intended_evaluator", sa.String(length=32)),
        sa.Column("likert_scale", sa.String(length=32)),
        sa.Column("version", sa.Integer()),
    )
    evaluation_template_versions_table = _table(
        "evaluation_template_versions",
        sa.Column("id", sa.BigInteger()),
        sa.Column("template_id", sa.BigInteger()),
        sa.Column("version_number", sa.Integer()),
        sa.Column("payload", sa.JSON()),
    )
    template_criteria_table = _table(
        "template_criteria",
        sa.Column("id", sa.BigInteger()),
        sa.Column("template_id", sa.BigInteger()),
        sa.Column("order_index", sa.Integer()),
        sa.Column("title", sa.String(length=255)),
        sa.Column("description", sa.Text()),
        sa.Column("weight_pct", sa.Numeric(5, 2)),
    )
    template_questions_table = _table(
        "template_questions",
        sa.Column("id", sa.BigInteger()),
        sa.Column("template_id", sa.BigInteger()),
        sa.Column("criterion_id", sa.BigInteger()),
        sa.Column("type", sa.String(length=32)),
        sa.Column("prompt", sa.Text()),
        sa.Column("placeholder", sa.String(length=255)),
        sa.Column("is_required", sa.Boolean()),
        sa.Column("order_index", sa.Integer()),
    )
    school_years_table = _table(
        "school_years",
        sa.Column("id", sa.BigInteger()),
        sa.Column("university_id", sa.Integer()),
        sa.Column("year_start", sa.SmallInteger()),
        sa.Column("year_end", sa.SmallInteger()),
        sa.Column("is_active", sa.Boolean()),
        sa.Column("version", sa.Integer()),
    )
    school_terms_table = _table(
        "school_terms",
        sa.Column("id", sa.BigInteger()),
        sa.Column("school_year_id", sa.BigInteger()),
        sa.Column("university_id", sa.Integer()),
        sa.Column("semester", sa.String(length=32)),
    )
    universities_table = _table(
        "universities",
        sa.Column("id", sa.Integer()),
    )

    _add_column_if_missing(
        bind,
        "evaluation_periods",
        sa.Column("template_mode", template_mode_enum, nullable=True),
    )
    _add_column_if_missing(
        bind,
        "evaluation_periods",
        sa.Column(
            "notification_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.sql.expression.true(),
        ),
    )
    _add_column_if_missing(
        bind,
        "evaluation_periods",
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
    )
    _backfill_template_modes(
        bind,
        periods_table=evaluation_periods_table,
        period_templates_table=evaluation_period_templates_table,
    )
    op.alter_column(
        "evaluation_periods",
        "template_mode",
        existing_type=template_mode_enum,
        nullable=False,
        server_default="separate",
    )
    _create_index_if_missing(
        bind,
        "ix_evaluation_periods_slice_state_window",
        "evaluation_periods",
        [
            "university_id",
            "term_id",
            "modality_id",
            "assessment_period",
            "state",
            "start_at",
            "end_at",
        ],
    )

    _add_column_if_missing(
        bind,
        "evaluation_period_templates",
        sa.Column("template_version_id", sa.BigInteger(), nullable=True),
    )
    _normalize_shared_template_bindings(
        bind,
        periods_table=evaluation_periods_table,
        period_templates_table=evaluation_period_templates_table,
    )
    template_version_ids_by_template = _ensure_current_template_versions(
        bind,
        evaluation_templates_table=evaluation_templates_table,
        template_criteria_table=template_criteria_table,
        template_questions_table=template_questions_table,
        template_versions_table=evaluation_template_versions_table,
        period_templates_table=evaluation_period_templates_table,
    )
    _backfill_template_version_ids(
        bind,
        period_templates_table=evaluation_period_templates_table,
        template_version_ids_by_template=template_version_ids_by_template,
    )
    op.alter_column(
        "evaluation_period_templates",
        "template_version_id",
        existing_type=sa.BigInteger(),
        nullable=False,
    )
    _create_index_if_missing(
        bind,
        "ix_evaluation_period_templates_template_id",
        "evaluation_period_templates",
        ["template_id"],
    )
    _create_index_if_missing(
        bind,
        "ix_evaluation_period_templates_template_version_id",
        "evaluation_period_templates",
        ["template_version_id"],
    )
    _create_foreign_key_if_missing(
        bind,
        "fk_evaluation_period_templates_template_version_id",
        "evaluation_period_templates",
        "evaluation_template_versions",
        ["template_version_id"],
        ["id"],
        ondelete="RESTRICT",
    )

    _add_column_if_missing(
        bind,
        "school_years",
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
    )
    _create_index_if_missing(
        bind,
        "ix_school_years_university_active_years",
        "school_years",
        ["university_id", "is_active", "year_start", "year_end"],
    )
    _seed_tenant_school_years(
        bind,
        school_years_table=school_years_table,
        school_terms_table=school_terms_table,
        universities_table=universities_table,
    )

    if not _has_table(bind, "subjects"):
        op.create_table(
            "subjects",
            sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
            sa.Column("university_id", sa.Integer(), nullable=False),
            sa.Column("department_id", sa.Integer(), nullable=False),
            sa.Column("edp_code", sa.String(length=50), nullable=False),
            sa.Column("subject_name_abbreviated", sa.String(length=50), nullable=False),
            sa.Column("subject_full_name", sa.String(length=255), nullable=True),
            sa.Column("subject_type", subject_type_enum, nullable=False),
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
            sa.ForeignKeyConstraint(
                ["department_id"], ["departments.id"], ondelete="CASCADE"
            ),
            sa.UniqueConstraint(
                "university_id",
                "edp_code",
                name="uq_subjects_university_edp_code",
            ),
        )

    if not _has_table(bind, "subject_offerings"):
        op.create_table(
            "subject_offerings",
            sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
            sa.Column("university_id", sa.Integer(), nullable=False),
            sa.Column("subject_id", sa.BigInteger(), nullable=False),
            sa.Column("faculty_id", sa.Integer(), nullable=False),
            sa.Column("school_term_id", sa.BigInteger(), nullable=False),
            sa.Column("modality_id", sa.BigInteger(), nullable=True),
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
            sa.ForeignKeyConstraint(
                ["subject_id"], ["subjects.id"], ondelete="CASCADE"
            ),
            sa.ForeignKeyConstraint(["faculty_id"], ["users.id"], ondelete="CASCADE"),
            sa.ForeignKeyConstraint(
                ["school_term_id"], ["school_terms.id"], ondelete="CASCADE"
            ),
            sa.ForeignKeyConstraint(
                ["modality_id"], ["modalities.id"], ondelete="SET NULL"
            ),
        )

    if not _has_table(bind, "enrollments"):
        op.create_table(
            "enrollments",
            sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
            sa.Column("university_id", sa.Integer(), nullable=False),
            sa.Column("student_id", sa.Integer(), nullable=False),
            sa.Column("subject_offering_id", sa.BigInteger(), nullable=False),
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
            sa.ForeignKeyConstraint(["student_id"], ["users.id"], ondelete="CASCADE"),
            sa.ForeignKeyConstraint(
                ["subject_offering_id"],
                ["subject_offerings.id"],
                ondelete="CASCADE",
            ),
            sa.UniqueConstraint(
                "student_id",
                "subject_offering_id",
                name="uq_enrollments_student_offering",
            ),
        )

    _create_index_if_missing(
        bind,
        "ix_subject_offerings_assignment_lookup",
        "subject_offerings",
        ["university_id", "school_term_id", "modality_id"],
    )
    _create_index_if_missing(
        bind,
        "ix_subject_offerings_faculty_term",
        "subject_offerings",
        ["faculty_id", "school_term_id"],
    )
    _create_index_if_missing(
        bind,
        "ix_enrollments_university_student",
        "enrollments",
        ["university_id", "student_id"],
    )
    _create_index_if_missing(
        bind,
        "ix_enrollments_subject_offering_id",
        "enrollments",
        ["subject_offering_id"],
    )


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    op.drop_index("ix_enrollments_subject_offering_id", table_name="enrollments")
    op.drop_index("ix_enrollments_university_student", table_name="enrollments")
    op.drop_table("enrollments")

    op.drop_index("ix_subject_offerings_faculty_term", table_name="subject_offerings")
    op.drop_index(
        "ix_subject_offerings_assignment_lookup", table_name="subject_offerings"
    )
    op.drop_table("subject_offerings")
    op.drop_table("subjects")

    op.drop_index("ix_school_years_university_active_years", table_name="school_years")
    op.drop_column("school_years", "version")

    op.drop_constraint(
        "fk_evaluation_period_templates_template_version_id",
        "evaluation_period_templates",
        type_="foreignkey",
    )
    op.drop_index(
        "ix_evaluation_period_templates_template_version_id",
        table_name="evaluation_period_templates",
    )
    op.drop_index(
        "ix_evaluation_period_templates_template_id",
        table_name="evaluation_period_templates",
    )
    op.drop_column("evaluation_period_templates", "template_version_id")

    op.drop_index(
        "ix_evaluation_periods_slice_state_window",
        table_name="evaluation_periods",
    )
    op.drop_column("evaluation_periods", "version")
    op.drop_column("evaluation_periods", "notification_enabled")
    op.drop_column("evaluation_periods", "template_mode")

    if dialect != "mysql":
        sa.Enum(name="subject_type").drop(bind, checkfirst=True)
        sa.Enum(name="evaluation_template_mode").drop(bind, checkfirst=True)
