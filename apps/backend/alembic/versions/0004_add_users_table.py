"""add users table

Revision ID: 0004_add_users_table
Revises: 0003_add_universities
Create Date: 2025-10-24 00:00:00.000000

"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "0004_add_users_table"
down_revision = "0003_add_universities"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    user_status_enum = sa.Enum(
        "active",
        "inactive",
        "unverified",
        "locked",
        name="user_status",
    )

    if dialect != "mysql":
        user_status_enum.create(bind, checkfirst=True)

    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("university_id", sa.Integer(), nullable=False),
        sa.Column("school_id", sa.String(length=100), nullable=False),
        sa.Column("first_name", sa.String(length=100), nullable=False),
        sa.Column("last_name", sa.String(length=100), nullable=False),
        sa.Column("middle_name", sa.String(length=100), nullable=True),
        sa.Column("username", sa.String(length=50), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False, unique=True),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.sql.expression.true(),
        ),
        sa.Column(
            "is_superuser",
            sa.Boolean(),
            nullable=False,
            server_default=sa.sql.expression.false(),
        ),
        sa.Column(
            "is_verified",
            sa.Boolean(),
            nullable=False,
            server_default=sa.sql.expression.false(),
        ),
        sa.Column("pin_hash", sa.String(length=255), nullable=True),
        sa.Column(
            "status", user_status_enum, nullable=False, server_default="unverified"
        ),
        sa.Column("program_id", sa.Integer(), nullable=True),
        sa.Column("registration_code_id", sa.Integer(), nullable=True),
        sa.Column("token_version", sa.Integer(), nullable=False, server_default="1"),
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
        sa.ForeignKeyConstraint(
            ["university_id"], ["universities.id"], ondelete="CASCADE"
        ),
        sa.UniqueConstraint(
            "university_id", "school_id", name="uq_users_university_school_id"
        ),
        sa.UniqueConstraint(
            "university_id", "username", name="uq_users_university_username"
        ),
    )
    op.create_index("ix_users_status", "users", ["status"])
    op.create_index("ix_users_university_id", "users", ["university_id"])


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    op.drop_index("ix_users_university_id", table_name="users")
    op.drop_index("ix_users_status", table_name="users")
    op.drop_table("users")

    if dialect != "mysql":
        sa.Enum("active", "inactive", "unverified", "locked", name="user_status").drop(
            bind, checkfirst=True
        )
