"""Add brute-force lock expiration metadata to users.

Revision ID: 0010_bf_lock_meta
Revises: 0009_normalize_user_status_enum
Create Date: 2025-03-09 00:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op


revision = "0010_bf_lock_meta"
down_revision = "0009_normalize_user_status_enum"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("bruteforce_locked_until", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "bruteforce_locked_until")
