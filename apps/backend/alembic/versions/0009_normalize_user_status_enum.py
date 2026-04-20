"""Normalize user status enum casing.

Revision ID: 0009_normalize_user_status_enum
Revises: 0008_seed_uclm_and_users
Create Date: 2025-10-24 00:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op


revision = "0009_normalize_user_status_enum"
down_revision = "0008_seed_uclm_and_users"
branch_labels = None
depends_on = None

LOWERCASE_VALUES = ("active", "inactive", "unverified", "locked")
UPPERCASE_VALUES = tuple(value.upper() for value in LOWERCASE_VALUES)


def _alter_mysql_enum(values: tuple[str, ...], default: str) -> None:
    formatted_values = ", ".join(f"'{value}'" for value in values)
    op.execute(
        sa.text(
            f"ALTER TABLE users "
            f"MODIFY status ENUM({formatted_values}) "
            f"NOT NULL DEFAULT '{default}'"
        )
    )


def _get_mysql_enum_values(bind: sa.engine.Connection) -> tuple[str, ...]:
    result = bind.execute(sa.text("SHOW COLUMNS FROM users LIKE 'status'"))
    row = result.mappings().first()
    if not row:
        return ()
    type_definition = row.get("Type") or row.get("type")
    if not type_definition or not type_definition.startswith("enum("):
        return ()
    inner = type_definition[5:-1]
    if not inner:
        return ()
    values = tuple(part.strip().strip("'") for part in inner.split(","))
    return values


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "mysql":
        return

    current_values = _get_mysql_enum_values(bind)
    if not current_values:
        return

    if all(value == value.lower() for value in current_values):
        _alter_mysql_enum(LOWERCASE_VALUES, "unverified")
        return

    # Drop the ENUM constraint temporarily to avoid duplicate value conflicts.
    op.execute(
        sa.text(
            "ALTER TABLE users MODIFY status VARCHAR(20) NOT NULL DEFAULT 'UNVERIFIED'"
        )
    )
    op.execute(
        sa.text("UPDATE users SET status = LOWER(status) WHERE status IS NOT NULL")
    )
    _alter_mysql_enum(LOWERCASE_VALUES, "unverified")


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "mysql":
        return

    current_values = _get_mysql_enum_values(bind)
    if not current_values:
        return

    if all(value == value.upper() for value in current_values):
        _alter_mysql_enum(UPPERCASE_VALUES, "UNVERIFIED")
        return

    op.execute(
        sa.text(
            "ALTER TABLE users MODIFY status VARCHAR(20) NOT NULL DEFAULT 'unverified'"
        )
    )
    op.execute(
        sa.text("UPDATE users SET status = UPPER(status) WHERE status IS NOT NULL")
    )
    _alter_mysql_enum(UPPERCASE_VALUES, "UNVERIFIED")
