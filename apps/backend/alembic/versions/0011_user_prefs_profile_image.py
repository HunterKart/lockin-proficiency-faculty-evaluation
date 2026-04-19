"""Create user_preferences table and add profile image column.

Revision ID: 0011_user_prefs_profile_image
Revises: 0010_bf_lock_meta
Create Date: 2025-10-28

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op


revision = "0011_user_prefs_profile_image"
down_revision = "0010_bf_lock_meta"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    theme_mode_enum = sa.Enum("light", "dark", "system", name="theme_mode")

    if dialect != "mysql":
        theme_mode_enum.create(bind, checkfirst=True)

    op.add_column(
        "users",
        sa.Column("profile_image_path", sa.String(length=255), nullable=True),
    )

    op.create_table(
        "user_preferences",
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column(
            "theme_mode", theme_mode_enum, nullable=False, server_default="system"
        ),
        sa.Column(
            "panel_collapsed",
            sa.Boolean(),
            nullable=False,
            server_default=sa.sql.expression.false(),
        ),
        sa.Column("admin_group_state", sa.JSON(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
            onupdate=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id"),
    )


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    op.drop_table("user_preferences")

    if dialect != "mysql":
        sa.Enum("light", "dark", "system", name="theme_mode").drop(
            bind, checkfirst=True
        )

    op.drop_column("users", "profile_image_path")
