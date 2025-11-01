"""Make users.email nullable to support pending email-change flows."""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = '0012_make_users_email_nullable'
down_revision = '0011_user_prefs_profile_image'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        'users',
        'email',
        existing_type=sa.String(length=255),
        nullable=True,
        existing_nullable=False,
    )


def downgrade() -> None:
    op.alter_column(
        'users',
        'email',
        existing_type=sa.String(length=255),
        nullable=False,
        existing_nullable=True,
    )
