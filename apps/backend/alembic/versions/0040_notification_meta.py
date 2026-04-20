"""Add metadata to notifications.

Revision ID: 0040_notification_meta
Revises: 0039_merge_eval_reg_hist_heads
Create Date: 2026-04-10 10:30:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0040_notification_meta"
down_revision = "0039_merge_eval_reg_hist_heads"
branch_labels = None
depends_on = None


def _has_column(bind: sa.Connection, table_name: str, column_name: str) -> bool:
    return any(
        column["name"] == column_name
        for column in sa.inspect(bind).get_columns(table_name)
    )


def upgrade() -> None:
    bind = op.get_bind()
    if not _has_column(bind, "notifications", "metadata"):
        op.add_column("notifications", sa.Column("metadata", sa.JSON(), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    if _has_column(bind, "notifications", "metadata"):
        op.drop_column("notifications", "metadata")
