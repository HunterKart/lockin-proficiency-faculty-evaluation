"""rename super admin role to platform admin

Revision ID: 0045_platform_admin_role
Revises: 0044_expand_setup_import_types
Create Date: 2026-04-12 22:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0045_platform_admin_role"
down_revision = "0044_expand_setup_import_types"
branch_labels = None
depends_on = None


def upgrade() -> None:
    roles = sa.table(
        "roles",
        sa.column("name", sa.String(length=50)),
    )
    op.execute(
        roles.update()
        .where(roles.c.name == "super_admin")
        .values(name="platform_admin")
    )


def downgrade() -> None:
    roles = sa.table(
        "roles",
        sa.column("name", sa.String(length=50)),
    )
    op.execute(
        roles.update()
        .where(roles.c.name == "platform_admin")
        .values(name="super_admin")
    )
