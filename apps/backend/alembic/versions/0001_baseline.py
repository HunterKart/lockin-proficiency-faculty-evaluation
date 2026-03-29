"""baseline

Revision ID: 0001_baseline
Revises: 
Create Date: 2025-02-22 00:00:00.000000

"""
from __future__ import annotations

from alembic import op  # noqa: F401
import sqlalchemy as sa  # noqa: F401

revision = '0001_baseline'
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Initial empty migration."""
    pass


def downgrade() -> None:
    """Rollback for the initial empty migration."""
    pass
