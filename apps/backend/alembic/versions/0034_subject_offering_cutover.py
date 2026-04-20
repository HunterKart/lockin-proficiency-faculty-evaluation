"""0034_subject_offering_cutover"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0034_subject_offering_cutover"
down_revision = "0033_eval_exec_foundation"
branch_labels = None
depends_on = None

SUBJECT_OFFERINGS_UNIQUE_CONSTRAINT = "uq_subject_offerings_university_edp_code"
SUBJECTS_UNIQUE_CONSTRAINT = "uq_subjects_university_edp_code"
SUBJECTS_UNIVERSITY_INDEX = "ix_subjects_university_id"
SUBJECT_TYPE_ENUM = sa.Enum("Standard", "Elective", "Lab", "Other", name="subject_type")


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


def _has_unique_constraint(
    bind: sa.Connection, table_name: str, constraint_name: str
) -> bool:
    return constraint_name in {
        constraint["name"]
        for constraint in sa.inspect(bind).get_unique_constraints(table_name)
        if constraint.get("name")
    }


def _find_foreign_key_name(
    bind: sa.Connection,
    table_name: str,
    constrained_columns: tuple[str, ...],
) -> str | None:
    target_columns = list(constrained_columns)
    for foreign_key in sa.inspect(bind).get_foreign_keys(table_name):
        if foreign_key.get("constrained_columns") == target_columns:
            return foreign_key.get("name")
    return None


def _ensure_subject_offering_cutover_ready(bind: sa.Connection) -> None:
    unresolved_rows = (
        bind.execute(
            sa.text(
                """
            SELECT id
            FROM subject_offerings
            WHERE edp_code IS NULL
               OR TRIM(edp_code) = ''
               OR subject_type IS NULL
            ORDER BY id
            LIMIT 20
            """
            )
        )
        .scalars()
        .all()
    )
    if unresolved_rows:
        raise RuntimeError(
            "Migration 0034 requires offering-owned edp_code and subject_type to be populated "
            f"before cutover. Unresolved subject_offerings.id values: {list(unresolved_rows)}."
        )

    duplicate_rows = (
        bind.execute(
            sa.text(
                """
            SELECT university_id, edp_code, COUNT(*) AS duplicate_count
            FROM subject_offerings
            GROUP BY university_id, edp_code
            HAVING COUNT(*) > 1
            ORDER BY university_id, edp_code
            LIMIT 20
            """
            )
        )
        .mappings()
        .all()
    )
    if duplicate_rows:
        duplicates = [
            {
                "university_id": int(row["university_id"]),
                "edp_code": row["edp_code"],
                "duplicate_count": int(row["duplicate_count"]),
            }
            for row in duplicate_rows
        ]
        raise RuntimeError(
            "Migration 0034 requires unique offering-owned edp_code values per university "
            f"before cutover. Duplicate rows: {duplicates}."
        )


def upgrade() -> None:
    bind = op.get_bind()
    _ensure_subject_offering_cutover_ready(bind)

    with op.batch_alter_table("subject_offerings") as batch_op:
        if _column_is_nullable(bind, "subject_offerings", "edp_code"):
            batch_op.alter_column(
                "edp_code",
                existing_type=sa.String(length=50),
                nullable=False,
            )
        if _column_is_nullable(bind, "subject_offerings", "subject_type"):
            batch_op.alter_column(
                "subject_type",
                existing_type=SUBJECT_TYPE_ENUM,
                nullable=False,
            )
        if not _has_unique_constraint(
            bind, "subject_offerings", SUBJECT_OFFERINGS_UNIQUE_CONSTRAINT
        ):
            batch_op.create_unique_constraint(
                SUBJECT_OFFERINGS_UNIQUE_CONSTRAINT,
                ["university_id", "edp_code"],
            )

    has_department_id = _has_column(bind, "subjects", "department_id")
    has_edp_code = _has_column(bind, "subjects", "edp_code")
    has_subject_type = _has_column(bind, "subjects", "subject_type")

    if not (has_department_id or has_edp_code or has_subject_type):
        return

    department_fk_name = (
        _find_foreign_key_name(bind, "subjects", ("department_id",))
        if has_department_id
        else None
    )
    if not _has_index(bind, "subjects", SUBJECTS_UNIVERSITY_INDEX):
        op.create_index(SUBJECTS_UNIVERSITY_INDEX, "subjects", ["university_id"])

    with op.batch_alter_table("subjects") as batch_op:
        if has_edp_code and _has_unique_constraint(
            bind, "subjects", SUBJECTS_UNIQUE_CONSTRAINT
        ):
            batch_op.drop_constraint(SUBJECTS_UNIQUE_CONSTRAINT, type_="unique")
        if department_fk_name:
            batch_op.drop_constraint(department_fk_name, type_="foreignkey")
        if has_department_id and _has_index(bind, "subjects", "department_id"):
            batch_op.drop_index("department_id")
        if has_department_id:
            batch_op.drop_column("department_id")
        if has_edp_code:
            batch_op.drop_column("edp_code")
        if has_subject_type:
            batch_op.drop_column("subject_type")


def downgrade() -> None:
    raise RuntimeError(
        "Migration 0034 is irreversible because subject-owned department_id, edp_code, "
        "and subject_type values are removed during the cutover."
    )
