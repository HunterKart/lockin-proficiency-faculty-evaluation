"""add verification tokens table

Revision ID: 0007_add_verification_tokens
Revises: 0006_add_audit_logs
Create Date: 2025-10-24 00:00:00.000000

"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "0007_add_verification_tokens"
down_revision = "0006_add_audit_logs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    inspector = sa.inspect(bind)
    existing_tables = {name.lower() for name in inspector.get_table_names()}
    if "verification_tokens" in existing_tables:
        return

    verification_intent = sa.Enum(
        "RESET_PASSWORD",
        "VERIFY_EMAIL",
        "HIGH_RISK_APPROVAL",
        name="verification_intent",
    )
    if dialect != "mysql":
        verification_intent.create(bind, checkfirst=True)
    op.create_table(
        "verification_tokens",
        sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("university_id", sa.Integer(), nullable=False),
        sa.Column("intent", verification_intent, nullable=False),
        sa.Column("jti", sa.String(length=36), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("metadata", sa.JSON(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["university_id"], ["universities.id"], ondelete="CASCADE"
        ),
    )
    op.create_index(
        "ix_verification_tokens_user_id",
        "verification_tokens",
        ["user_id"],
    )
    op.create_index(
        "ix_verification_tokens_university_id",
        "verification_tokens",
        ["university_id"],
    )
    op.create_index(
        "ix_verification_tokens_user_intent",
        "verification_tokens",
        ["user_id", "intent"],
    )


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    op.drop_index(
        "ix_verification_tokens_university_id", table_name="verification_tokens"
    )
    op.drop_index("ix_verification_tokens_user_id", table_name="verification_tokens")
    op.drop_index(
        "ix_verification_tokens_user_intent", table_name="verification_tokens"
    )
    op.drop_table("verification_tokens")

    if dialect != "mysql":
        sa.Enum(
            "RESET_PASSWORD",
            "VERIFY_EMAIL",
            "HIGH_RISK_APPROVAL",
            name="verification_intent",
        ).drop(bind, checkfirst=True)
