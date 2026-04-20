"""Add university-admin invitation verification intent.

Revision ID: 0036_univ_admin_invite_intent
Revises: 0035_reg_review_activation
Create Date: 2026-04-05 00:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0036_univ_admin_invite_intent"
down_revision = "0035_reg_review_activation"
branch_labels = None
depends_on = None

NEW_VALUES = (
    "RESET_PASSWORD",
    "VERIFY_EMAIL",
    "HIGH_RISK_APPROVAL",
    "UNIVERSITY_ACTIVATION",
    "UNIVERSITY_ADMIN_INVITATION",
)
OLD_VALUES = (
    "RESET_PASSWORD",
    "VERIFY_EMAIL",
    "HIGH_RISK_APPROVAL",
    "UNIVERSITY_ACTIVATION",
)


def _mysql_matches(bind: sa.Connection, values: tuple[str, ...]) -> bool:
    row = (
        bind.execute(
            sa.text(
                """
            SELECT COLUMN_TYPE
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'verification_tokens'
              AND COLUMN_NAME = 'intent'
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


def _alter_mysql(values: tuple[str, ...]) -> None:
    formatted = ", ".join(repr(value) for value in values)
    op.execute(
        sa.text(
            f"ALTER TABLE verification_tokens MODIFY intent ENUM({formatted}) NOT NULL"
        )
    )


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    if dialect == "postgresql":
        op.execute(
            "ALTER TYPE verification_intent ADD VALUE IF NOT EXISTS 'UNIVERSITY_ADMIN_INVITATION'"
        )
    elif dialect == "mysql":
        if not _mysql_matches(bind, NEW_VALUES):
            _alter_mysql(NEW_VALUES)
    else:
        verification_intent_enum = sa.Enum(*NEW_VALUES, name="verification_intent")
        verification_intent_enum.create(bind, checkfirst=True)
        op.execute(
            sa.text(
                "ALTER TABLE verification_tokens ALTER COLUMN intent TYPE verification_intent"
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    if dialect == "postgresql":
        op.execute("ALTER TYPE verification_intent RENAME TO verification_intent_old")
        op.execute(
            "CREATE TYPE verification_intent AS ENUM "
            "('RESET_PASSWORD','VERIFY_EMAIL','HIGH_RISK_APPROVAL','UNIVERSITY_ACTIVATION')"
        )
        op.execute(
            "ALTER TABLE verification_tokens ALTER COLUMN intent "
            "TYPE verification_intent USING intent::text::verification_intent"
        )
        op.execute("DROP TYPE verification_intent_old")
    elif dialect == "mysql":
        if not _mysql_matches(bind, OLD_VALUES):
            _alter_mysql(OLD_VALUES)
    else:
        op.execute(
            sa.text(
                "ALTER TABLE verification_tokens ALTER COLUMN intent TYPE VARCHAR(32)"
            )
        )
