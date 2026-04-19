"""expand university setup import types

Revision ID: 0044_expand_setup_import_types
Revises: 0043_univ_setup_imports
Create Date: 2026-04-12 20:00:00.000000

"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision = "0044_expand_setup_import_types"
down_revision = "0043_univ_setup_imports"
branch_labels = None
depends_on = None

OLD_VALUES: Sequence[str] = ("users", "historical_evaluations")
NEW_VALUES: Sequence[str] = (
    "departments_programs",
    "subjects",
    "subject_offerings",
    "enrollments",
    "users",
    "historical_evaluations",
)


def _mysql_matches(bind: sa.Connection, values: Sequence[str]) -> bool:
    row = (
        bind.execute(
            sa.text(
                """
            SELECT COLUMN_TYPE
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'university_setup_import_sessions'
              AND COLUMN_NAME = 'import_type'
            """
            )
        )
        .mappings()
        .one()
    )
    expected = f"enum({', '.join(repr(value) for value in values)})".replace(
        " ", ""
    ).lower()
    actual = str(row["COLUMN_TYPE"]).replace(" ", "").lower()
    return actual == expected


def _alter_mysql(values: Sequence[str]) -> None:
    formatted = ", ".join(repr(value) for value in values)
    op.execute(
        sa.text(
            f"ALTER TABLE university_setup_import_sessions "
            f"MODIFY import_type ENUM({formatted}) NOT NULL"
        )
    )


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    if dialect == "postgresql":
        for value in NEW_VALUES:
            op.execute(
                sa.text(
                    f"ALTER TYPE university_setup_import_type ADD VALUE IF NOT EXISTS '{value}'"
                )
            )
    elif dialect == "mysql":
        if not _mysql_matches(bind, NEW_VALUES):
            _alter_mysql(NEW_VALUES)
    else:
        import_type_enum = sa.Enum(*NEW_VALUES, name="university_setup_import_type")
        import_type_enum.create(bind, checkfirst=True)
        op.execute(
            sa.text(
                "ALTER TABLE university_setup_import_sessions "
                "ALTER COLUMN import_type TYPE university_setup_import_type"
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    if dialect == "postgresql":
        op.execute(
            "ALTER TYPE university_setup_import_type RENAME TO university_setup_import_type_old"
        )
        formatted = ",".join(f"'{value}'" for value in OLD_VALUES)
        op.execute(f"CREATE TYPE university_setup_import_type AS ENUM ({formatted})")
        op.execute(
            "ALTER TABLE university_setup_import_sessions ALTER COLUMN import_type "
            "TYPE university_setup_import_type USING import_type::text::university_setup_import_type"
        )
        op.execute("DROP TYPE university_setup_import_type_old")
    elif dialect == "mysql":
        if not _mysql_matches(bind, OLD_VALUES):
            _alter_mysql(OLD_VALUES)
    else:
        op.execute(
            sa.text(
                "ALTER TABLE university_setup_import_sessions ALTER COLUMN import_type TYPE VARCHAR(64)"
            )
        )
