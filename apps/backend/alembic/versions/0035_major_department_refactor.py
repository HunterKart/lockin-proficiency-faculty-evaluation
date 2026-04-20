"""add major departments and refactor departments

Revision ID: 0035_major_department_refactor
Revises: 0034_subject_offering_cutover
Create Date: 2026-04-04 00:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0035_major_department_refactor"
down_revision = "0034_subject_offering_cutover"
branch_labels = None
depends_on = None

MAJOR_DEPARTMENT_ROWS: tuple[tuple[str, str], ...] = (
    ("College", "COL"),
    ("Senior High School", "SHS"),
    ("Basic Education", "BAS"),
)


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


def _match_major_department_code(department_name: str) -> str | None:
    normalized = " ".join(department_name.strip().lower().split())
    if not normalized:
        return None
    if normalized.startswith("college") or " college " in f" {normalized} ":
        return "COL"
    if "senior high" in normalized:
        return "SHS"
    if "basic education" in normalized:
        return "BAS"
    return None


def upgrade() -> None:
    bind = op.get_bind()
    metadata = sa.MetaData()

    if not _has_table(bind, "major_departments"):
        op.create_table(
            "major_departments",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("university_id", sa.Integer(), nullable=False),
            sa.Column("name", sa.String(length=255), nullable=False),
            sa.Column("code", sa.String(length=50), nullable=False),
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
                ["university_id"],
                ["universities.id"],
                ondelete="CASCADE",
            ),
            sa.UniqueConstraint(
                "university_id",
                "name",
                name="uq_major_departments_university_name",
            ),
            sa.UniqueConstraint(
                "university_id",
                "code",
                name="uq_major_departments_university_code",
            ),
        )
    if not _has_index(bind, "major_departments", "ix_major_departments_university_id"):
        op.create_index(
            "ix_major_departments_university_id",
            "major_departments",
            ["university_id"],
        )

    departments = sa.Table("departments", metadata, autoload_with=bind)
    major_departments = sa.Table("major_departments", metadata, autoload_with=bind)
    parent_department_fk_name = _find_foreign_key_name(
        bind, "departments", ("parent_department_id",)
    )

    university_ids = [
        int(university_id)
        for university_id in bind.execute(
            sa.select(departments.c.university_id)
            .distinct()
            .order_by(departments.c.university_id)
        ).scalars()
        if university_id is not None
    ]

    existing_major_department_keys = {
        (int(university_id), str(code))
        for university_id, code in bind.execute(
            sa.select(major_departments.c.university_id, major_departments.c.code)
        )
    }
    missing_major_departments = [
        {
            "university_id": university_id,
            "name": name,
            "code": code,
        }
        for university_id in university_ids
        for name, code in MAJOR_DEPARTMENT_ROWS
        if (university_id, code) not in existing_major_department_keys
    ]
    if missing_major_departments:
        bind.execute(major_departments.insert(), missing_major_departments)

    if not _has_column(bind, "departments", "major_department_id"):
        op.add_column(
            "departments", sa.Column("major_department_id", sa.Integer(), nullable=True)
        )

    metadata = sa.MetaData()
    departments = sa.Table("departments", metadata, autoload_with=bind)
    major_departments = sa.Table("major_departments", metadata, autoload_with=bind)
    major_department_id_by_key = {
        (int(university_id), str(code)): int(major_department_id)
        for major_department_id, university_id, code in bind.execute(
            sa.select(
                major_departments.c.id,
                major_departments.c.university_id,
                major_departments.c.code,
            )
        )
    }

    department_rows = bind.execute(
        sa.select(
            departments.c.id,
            departments.c.university_id,
            departments.c.name,
        ).order_by(departments.c.id)
    ).mappings()

    updates: list[dict[str, int]] = []
    unmatched_names: list[str] = []
    for row in department_rows:
        code = _match_major_department_code(str(row["name"]))
        if code is None:
            unmatched_names.append(str(row["name"]))
            continue
        major_department_id = major_department_id_by_key.get(
            (int(row["university_id"]), code)
        )
        if major_department_id is None:
            unmatched_names.append(str(row["name"]))
            continue
        updates.append(
            {
                "department_id": int(row["id"]),
                "major_department_id": major_department_id,
            }
        )

    if unmatched_names:
        joined_names = ", ".join(sorted(set(unmatched_names)))
        raise RuntimeError(
            "Migration 0035 could not map the following departments to canonical major "
            f"departments: {joined_names}"
        )

    for values in updates:
        bind.execute(
            departments.update()
            .where(departments.c.id == values["department_id"])
            .values(major_department_id=values["major_department_id"])
        )

    with op.batch_alter_table("departments") as batch_op:
        if not _has_foreign_key(
            bind, "departments", "fk_departments_major_department_id"
        ):
            batch_op.create_foreign_key(
                "fk_departments_major_department_id",
                "major_departments",
                ["major_department_id"],
                ["id"],
                ondelete="RESTRICT",
            )
        if not _has_index(bind, "departments", "ix_departments_major_department_id"):
            batch_op.create_index(
                "ix_departments_major_department_id", ["major_department_id"]
            )
        if _column_is_nullable(bind, "departments", "major_department_id"):
            batch_op.alter_column(
                "major_department_id",
                existing_type=sa.Integer(),
                existing_nullable=True,
                nullable=False,
            )
        if _has_unique_constraint(
            bind, "departments", "uq_departments_university_name"
        ):
            batch_op.drop_constraint("uq_departments_university_name", type_="unique")
        if parent_department_fk_name:
            batch_op.drop_constraint(parent_department_fk_name, type_="foreignkey")
        if _has_column(bind, "departments", "parent_department_id"):
            batch_op.drop_column("parent_department_id")


def downgrade() -> None:
    bind = op.get_bind()
    metadata = sa.MetaData()

    departments = sa.Table("departments", metadata, autoload_with=bind)
    duplicate_rows = list(
        bind.execute(
            sa.select(
                departments.c.university_id,
                departments.c.name,
                sa.func.count().label("duplicate_count"),
            )
            .group_by(departments.c.university_id, departments.c.name)
            .having(sa.func.count() > 1)
        ).mappings()
    )
    if duplicate_rows:
        raise RuntimeError(
            "Migration 0035 cannot be downgraded while duplicate department names exist within "
            "a university."
        )

    with op.batch_alter_table("departments") as batch_op:
        batch_op.add_column(
            sa.Column("parent_department_id", sa.Integer(), nullable=True)
        )
        batch_op.create_foreign_key(
            "fk_departments_parent_department_id",
            "departments",
            ["parent_department_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_unique_constraint(
            "uq_departments_university_name",
            ["university_id", "name"],
        )
        if _has_index(bind, "departments", "ix_departments_major_department_id"):
            batch_op.drop_index("ix_departments_major_department_id")
        major_department_fk_name = _find_foreign_key_name(
            bind, "departments", ("major_department_id",)
        )
        if major_department_fk_name:
            batch_op.drop_constraint(major_department_fk_name, type_="foreignkey")
        batch_op.drop_column("major_department_id")

    op.drop_index("ix_major_departments_university_id", table_name="major_departments")
    op.drop_table("major_departments")
