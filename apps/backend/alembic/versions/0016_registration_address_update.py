"""registration address update

Revision ID: 0016_registration_address_update
Revises: 0015_notifications
Create Date: 2025-11-09 00:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op


revision = "0016_registration_address_update"
down_revision = "0015_notifications"
branch_labels = None
depends_on = None


REQUEST_TABLE = "university_registration_requests"
UNIVERSITY_TABLE = "universities"


NEW_COLUMNS = {
    REQUEST_TABLE: [
        sa.Column("official_website", sa.String(length=255), nullable=True),
        sa.Column("province", sa.String(length=100), nullable=True),
    ],
    UNIVERSITY_TABLE: [
        sa.Column("official_website", sa.String(length=255), nullable=True),
        sa.Column("province", sa.String(length=100), nullable=True),
    ],
}


REQUIRED_COLUMNS = {
    REQUEST_TABLE: [
        ("street", sa.String(length=255)),
        ("city", sa.String(length=100)),
        ("country", sa.String(length=100)),
        ("postal_code", sa.String(length=20)),
        ("province", sa.String(length=100)),
    ],
    UNIVERSITY_TABLE: [
        ("street", sa.String(length=255)),
        ("city", sa.String(length=100)),
        ("country", sa.String(length=100)),
        ("postal_code", sa.String(length=20)),
        ("province", sa.String(length=100)),
    ],
}


def _add_columns() -> None:
    for table, columns in NEW_COLUMNS.items():
        for column in columns:
            op.add_column(table, column.copy())


def _backfill_and_enforce_not_null() -> None:
    connection = op.get_bind()
    for table, columns in REQUIRED_COLUMNS.items():
        for column_name, _ in columns:
            connection.execute(
                sa.text(
                    f"""
                    UPDATE {table}
                    SET {column_name} = ''
                    WHERE {column_name} IS NULL
                    """
                )
            )
        for column_name, column_type in columns:
            op.alter_column(
                table,
                column_name,
                existing_type=column_type,
                nullable=False,
            )


def upgrade() -> None:
    _add_columns()
    _backfill_and_enforce_not_null()


def downgrade() -> None:
    for table, columns in REQUIRED_COLUMNS.items():
        for column_name, column_type in columns:
            op.alter_column(
                table,
                column_name,
                existing_type=column_type,
                nullable=True,
            )

    for table, columns in NEW_COLUMNS.items():
        for column in reversed(columns):
            op.drop_column(table, column.name)
