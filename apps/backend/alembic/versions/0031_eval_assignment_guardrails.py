"""0031_eval_assignment_guardrails"""

from __future__ import annotations

from collections import defaultdict
from datetime import date

import sqlalchemy as sa
from alembic import op

revision = "0031_eval_assignment_guardrails"
down_revision = "0030_eval_assignment_module"
branch_labels = None
depends_on = None

ALLOWED_ASSESSMENT_PERIODS = ("midterm", "final")
ASSESSMENT_LABELS = {
    "midterm": "Midterm",
    "final": "Final",
}
ASSESSMENT_PERIOD_CONSTRAINT = "ck_evaluation_periods_assessment_period"


def _table(name: str, *columns: sa.Column) -> sa.Table:
    metadata = sa.MetaData()
    return sa.Table(name, metadata, *columns)


def _normalize_assessment_period(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    normalized = value.strip().lower()
    if normalized not in ALLOWED_ASSESSMENT_PERIODS:
        return None
    return normalized


def _rewrite_legacy_assessment_periods(
    bind: sa.Connection,
    *,
    periods_table: sa.Table,
) -> None:
    rows = bind.execute(
        sa.select(periods_table.c.id, periods_table.c.assessment_period).order_by(
            periods_table.c.id
        )
    ).all()
    for row in rows:
        normalized = _normalize_assessment_period(row.assessment_period)
        if normalized is None:
            raise RuntimeError(
                "Unsupported legacy assessment_period value "
                f"{row.assessment_period!r} found on evaluation_periods.id={row.id}."
            )
        if normalized != row.assessment_period:
            bind.execute(
                periods_table.update()
                .where(periods_table.c.id == row.id)
                .values(assessment_period=normalized)
            )


def _fix_seeded_school_year_states(
    bind: sa.Connection,
    *,
    school_years_table: sa.Table,
) -> None:
    current_year = date.today().year
    bind.execute(
        school_years_table.update()
        .where(
            school_years_table.c.university_id.is_not(None),
            school_years_table.c.is_active.is_(True),
            school_years_table.c.year_end < current_year,
        )
        .values(is_active=False)
    )


def _template_snapshot(row: sa.Row) -> dict[str, object]:
    return {
        "template_id": int(row.template_id),
        "template_name": row.template_name,
        "intended_evaluator": row.intended_evaluator,
        "template_version_id": int(row.template_version_id),
        "template_version_number": int(row.template_version_number),
        "legacy_backfill_used": True,
    }


def _build_template_setup(
    *,
    template_mode: str,
    bindings: list[sa.Row],
) -> dict[str, object] | None:
    if not bindings:
        return None

    by_role = {str(row.evaluator_role): row for row in bindings}
    if template_mode == "shared":
        shared_row = by_role.get("student") or bindings[0]
        return {
            "mode": "shared",
            "shared_template": _template_snapshot(shared_row),
        }

    if template_mode == "separate":
        student_row = by_role.get("student")
        department_head_row = by_role.get("department_head")
        if student_row is None or department_head_row is None:
            return None
        return {
            "mode": "separate",
            "student_template": _template_snapshot(student_row),
            "department_head_template": _template_snapshot(department_head_row),
        }

    return None


def _enrich_legacy_summary_snapshots(
    bind: sa.Connection,
    *,
    periods_table: sa.Table,
    period_templates_table: sa.Table,
    templates_table: sa.Table,
    template_versions_table: sa.Table,
) -> None:
    period_rows = bind.execute(
        sa.select(
            periods_table.c.id,
            periods_table.c.template_mode,
            periods_table.c.assessment_period,
            periods_table.c.summary_snapshot,
        ).order_by(periods_table.c.id)
    ).all()
    if not period_rows:
        return

    period_ids = [int(row.id) for row in period_rows]
    binding_rows = bind.execute(
        sa.select(
            period_templates_table.c.period_id,
            period_templates_table.c.evaluator_role,
            period_templates_table.c.template_id,
            period_templates_table.c.template_version_id,
            templates_table.c.name.label("template_name"),
            templates_table.c.intended_evaluator,
            template_versions_table.c.version_number.label("template_version_number"),
        )
        .select_from(
            period_templates_table.join(
                templates_table,
                period_templates_table.c.template_id == templates_table.c.id,
            ).join(
                template_versions_table,
                period_templates_table.c.template_version_id
                == template_versions_table.c.id,
            )
        )
        .where(period_templates_table.c.period_id.in_(period_ids))
        .order_by(
            period_templates_table.c.period_id, period_templates_table.c.evaluator_role
        )
    ).all()

    bindings_by_period: dict[int, list[sa.Row]] = defaultdict(list)
    for row in binding_rows:
        bindings_by_period[int(row.period_id)].append(row)

    for row in period_rows:
        normalized_assessment_period = _normalize_assessment_period(
            row.assessment_period
        )
        if normalized_assessment_period is None:
            raise RuntimeError(
                "Unsupported legacy assessment_period value "
                f"{row.assessment_period!r} found on evaluation_periods.id={row.id}."
            )

        snapshot = (
            dict(row.summary_snapshot) if isinstance(row.summary_snapshot, dict) else {}
        )
        template_mode = (
            str(row.template_mode) if row.template_mode is not None else "separate"
        )
        snapshot["assessment_period"] = normalized_assessment_period
        snapshot["assessment_period_label"] = ASSESSMENT_LABELS[
            normalized_assessment_period
        ]
        snapshot["template_mode"] = template_mode

        template_setup = _build_template_setup(
            template_mode=template_mode,
            bindings=bindings_by_period.get(int(row.id), []),
        )
        if template_setup is not None:
            snapshot["template_setup"] = template_setup

        bind.execute(
            periods_table.update()
            .where(periods_table.c.id == row.id)
            .values(summary_snapshot=snapshot)
        )


def _add_assessment_period_constraint(bind: sa.Connection) -> None:
    constraint_sql = "assessment_period IN ('midterm', 'final')"
    if bind.dialect.name == "sqlite":
        with op.batch_alter_table("evaluation_periods") as batch_op:
            batch_op.create_check_constraint(
                ASSESSMENT_PERIOD_CONSTRAINT, constraint_sql
            )
        return
    op.create_check_constraint(
        ASSESSMENT_PERIOD_CONSTRAINT,
        "evaluation_periods",
        constraint_sql,
    )


def _drop_assessment_period_constraint(bind: sa.Connection) -> None:
    if bind.dialect.name == "sqlite":
        with op.batch_alter_table("evaluation_periods") as batch_op:
            batch_op.drop_constraint(ASSESSMENT_PERIOD_CONSTRAINT, type_="check")
        return
    op.drop_constraint(
        ASSESSMENT_PERIOD_CONSTRAINT,
        "evaluation_periods",
        type_="check",
    )


def upgrade() -> None:
    bind = op.get_bind()

    periods_table = _table(
        "evaluation_periods",
        sa.Column("id", sa.BigInteger()),
        sa.Column("assessment_period", sa.String(length=32)),
        sa.Column("template_mode", sa.String(length=32)),
        sa.Column("summary_snapshot", sa.JSON()),
    )
    period_templates_table = _table(
        "evaluation_period_templates",
        sa.Column("period_id", sa.BigInteger()),
        sa.Column("template_id", sa.BigInteger()),
        sa.Column("template_version_id", sa.BigInteger()),
        sa.Column("evaluator_role", sa.String(length=32)),
    )
    templates_table = _table(
        "evaluation_templates",
        sa.Column("id", sa.BigInteger()),
        sa.Column("name", sa.String(length=255)),
        sa.Column("intended_evaluator", sa.String(length=32)),
    )
    template_versions_table = _table(
        "evaluation_template_versions",
        sa.Column("id", sa.BigInteger()),
        sa.Column("version_number", sa.Integer()),
    )
    school_years_table = _table(
        "school_years",
        sa.Column("id", sa.BigInteger()),
        sa.Column("university_id", sa.Integer()),
        sa.Column("year_start", sa.SmallInteger()),
        sa.Column("year_end", sa.SmallInteger()),
        sa.Column("is_active", sa.Boolean()),
    )

    _rewrite_legacy_assessment_periods(bind, periods_table=periods_table)
    _fix_seeded_school_year_states(bind, school_years_table=school_years_table)
    _enrich_legacy_summary_snapshots(
        bind,
        periods_table=periods_table,
        period_templates_table=period_templates_table,
        templates_table=templates_table,
        template_versions_table=template_versions_table,
    )
    _add_assessment_period_constraint(bind)


def downgrade() -> None:
    bind = op.get_bind()
    _drop_assessment_period_constraint(bind)
    # Data normalization and snapshot enrichment are intentionally left in place on downgrade.
