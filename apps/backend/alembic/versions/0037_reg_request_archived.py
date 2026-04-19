"""Add archived registration-review status.

Revision ID: 0037_reg_request_archived
Revises: 0036_univ_admin_invite_intent
Create Date: 2026-04-06 00:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0037_reg_request_archived"
down_revision = "0036_univ_admin_invite_intent"
branch_labels = None
depends_on = None

NEW_STATUS_VALUES = (
    "pending_review",
    "pending_contract",
    "approved",
    "rejected",
    "archived",
)
OLD_STATUS_VALUES = ("pending_review", "pending_contract", "approved", "rejected")
MYSQL_ENUM_COLUMN_TYPE_TEMPLATE = "enum({values})"


def _mysql_registration_status_matches(
    bind: sa.Connection,
    values: tuple[str, ...],
    default: str,
) -> bool:
    row = (
        bind.execute(
            sa.text(
                """
            SELECT COLUMN_TYPE, COLUMN_DEFAULT, IS_NULLABLE
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'university_registration_requests'
              AND COLUMN_NAME = 'status'
            """
            )
        )
        .mappings()
        .one()
    )

    expected_type = MYSQL_ENUM_COLUMN_TYPE_TEMPLATE.format(
        values=", ".join(f"'{value}'" for value in values)
    )
    column_type = str(row["COLUMN_TYPE"]).lower().replace(" ", "")
    column_default = row["COLUMN_DEFAULT"]
    is_nullable = str(row["IS_NULLABLE"]).upper()
    return (
        column_type == expected_type.replace(" ", "")
        and column_default == default
        and is_nullable == "NO"
    )


def _alter_mysql_registration_status(values: tuple[str, ...], default: str) -> None:
    formatted_values = ", ".join(f"'{value}'" for value in values)
    op.execute(
        sa.text(
            "ALTER TABLE university_registration_requests "
            f"MODIFY status ENUM({formatted_values}) NOT NULL DEFAULT '{default}'"
        )
    )


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    if dialect == "mysql":
        if not _mysql_registration_status_matches(
            bind, NEW_STATUS_VALUES, "pending_review"
        ):
            op.execute(
                sa.text(
                    "ALTER TABLE university_registration_requests "
                    "MODIFY status VARCHAR(32) NOT NULL DEFAULT 'pending_review'"
                )
            )
            _alter_mysql_registration_status(NEW_STATUS_VALUES, "pending_review")
    else:
        # Non-MySQL backends persist this enum as text in current test/dev setups.
        # Keeping upgrade as a no-op preserves compatibility.
        return


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    if dialect == "mysql":
        if not _mysql_registration_status_matches(
            bind, OLD_STATUS_VALUES, "pending_review"
        ):
            op.execute(
                sa.text(
                    "ALTER TABLE university_registration_requests "
                    "MODIFY status VARCHAR(32) NOT NULL DEFAULT 'pending_review'"
                )
            )
            op.execute(
                sa.text(
                    "UPDATE university_registration_requests "
                    "SET status = 'rejected' "
                    "WHERE status = 'archived'"
                )
            )
            _alter_mysql_registration_status(OLD_STATUS_VALUES, "pending_review")
    else:
        op.execute(
            sa.text(
                "UPDATE university_registration_requests "
                "SET status = 'rejected' "
                "WHERE status = 'archived'"
            )
        )
