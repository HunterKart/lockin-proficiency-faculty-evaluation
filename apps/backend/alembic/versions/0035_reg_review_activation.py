"""Align registration review states with activation-first approval flow.

Revision ID: 0035_reg_review_activation
Revises: 0034_subject_offering_cutover
Create Date: 2026-04-03 00:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0035_reg_review_activation"
down_revision = "0034_subject_offering_cutover"
branch_labels = None
depends_on = None

NEW_STATUS_VALUES = ("pending_review", "pending_contract", "approved", "rejected")
OLD_STATUS_VALUES = ("submitted", "in_review", "approved", "rejected")
MYSQL_ENUM_COLUMN_TYPE_TEMPLATE = "enum({values})"


def _column(
    bind: sa.Connection, table_name: str, column_name: str
) -> dict[str, object]:
    for column in sa.inspect(bind).get_columns(table_name):
        if column["name"] == column_name:
            return column
    raise KeyError(f"Column {table_name}.{column_name} was not found.")


def _column_is_nullable(bind: sa.Connection, table_name: str, column_name: str) -> bool:
    return bool(_column(bind, table_name, column_name).get("nullable", True))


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
                    "MODIFY status VARCHAR(32) NOT NULL DEFAULT 'submitted'"
                )
            )
            op.execute(
                sa.text(
                    "UPDATE university_registration_requests "
                    "SET status = 'pending_review' "
                    "WHERE status IN ('submitted', 'in_review')"
                )
            )
            _alter_mysql_registration_status(NEW_STATUS_VALUES, "pending_review")
    else:
        op.execute(
            sa.text(
                "UPDATE university_registration_requests "
                "SET status = 'pending_review' "
                "WHERE status IN ('submitted', 'in_review')"
            )
        )

    if not _column_is_nullable(bind, "verification_tokens", "user_id"):
        op.alter_column(
            "verification_tokens", "user_id", existing_type=sa.Integer(), nullable=True
        )
    if not _column_is_nullable(bind, "verification_tokens", "university_id"):
        op.alter_column(
            "verification_tokens",
            "university_id",
            existing_type=sa.Integer(),
            nullable=True,
        )


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    if _column_is_nullable(bind, "verification_tokens", "user_id"):
        op.alter_column(
            "verification_tokens", "user_id", existing_type=sa.Integer(), nullable=False
        )
    if _column_is_nullable(bind, "verification_tokens", "university_id"):
        op.alter_column(
            "verification_tokens",
            "university_id",
            existing_type=sa.Integer(),
            nullable=False,
        )

    if dialect == "mysql":
        if not _mysql_registration_status_matches(bind, OLD_STATUS_VALUES, "submitted"):
            op.execute(
                sa.text(
                    "ALTER TABLE university_registration_requests "
                    "MODIFY status VARCHAR(32) NOT NULL DEFAULT 'pending_review'"
                )
            )
            op.execute(
                sa.text(
                    "UPDATE university_registration_requests "
                    "SET status = 'submitted' "
                    "WHERE status IN ('pending_review', 'pending_contract')"
                )
            )
            _alter_mysql_registration_status(OLD_STATUS_VALUES, "submitted")
    else:
        op.execute(
            sa.text(
                "UPDATE university_registration_requests "
                "SET status = 'submitted' "
                "WHERE status IN ('pending_review', 'pending_contract')"
            )
        )
