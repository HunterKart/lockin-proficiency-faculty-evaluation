"""create notifications table

Revision ID: 0015_notifications
Revises: 0014_registration_foundation
Create Date: 2025-11-03 00:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "0015_notifications"
down_revision = "0014_registration_foundation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    # Create ENUM for status when not MySQL (MySQL will inline ENUM on column)
    if dialect != "mysql":
        notification_status_enum = sa.Enum(
            "unread",
            "read",
            "archived",
            name="notification_status",
        )
        notification_status_enum.create(bind, checkfirst=True)

    op.create_table(
        "notifications",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "university_id",
            sa.Integer(),
            sa.ForeignKey("universities.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("recipient_id", sa.Integer(), nullable=False),
        sa.Column("recipient_type", sa.String(length=50), nullable=False),
        sa.Column("actor_id", sa.Integer(), nullable=True),
        sa.Column("actor_type", sa.String(length=50), nullable=True),
        sa.Column("action_type", sa.String(length=100), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("delivery_methods", sa.JSON(), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "unread",
                "read",
                "archived",
                name="notification_status",
            ),
            nullable=False,
            server_default=sa.text("'unread'"),
        ),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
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
        ),
    )

    # Indexes
    op.create_index("ix_notifications_recipient_id", "notifications", ["recipient_id"])
    op.create_index("ix_notifications_created_at", "notifications", ["created_at"])


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    op.drop_index("ix_notifications_created_at", table_name="notifications")
    op.drop_index("ix_notifications_recipient_id", table_name="notifications")
    op.drop_table("notifications")

    if dialect != "mysql":
        # Drop the ENUM type if created separately
        sa.Enum(name="notification_status").drop(bind, checkfirst=True)
