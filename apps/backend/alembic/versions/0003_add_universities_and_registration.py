"""add university registration request and university tables

Revision ID: 0003_add_universities
Revises: 0002_create_contact_inquiry
Create Date: 2025-10-24 00:00:00.000000

"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "0003_add_universities"
down_revision = "0002_create_contact_inquiry"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    registration_status_enum = sa.Enum(
        "submitted",
        "in_review",
        "approved",
        "rejected",
        name="registration_request_status",
    )
    university_status_enum = sa.Enum(
        "pending",
        "active",
        "inactive",
        name="university_status",
    )

    if dialect != "mysql":
        registration_status_enum.create(bind, checkfirst=True)
        university_status_enum.create(bind, checkfirst=True)

    op.create_table(
        "university_registration_requests",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("university_name", sa.String(length=255), nullable=False),
        sa.Column("acronym", sa.String(length=30), nullable=False),
        sa.Column("contact_person_name", sa.String(length=255), nullable=False),
        sa.Column(
            "contact_person_email", sa.String(length=255), nullable=False, unique=True
        ),
        sa.Column("street", sa.String(length=255), nullable=True),
        sa.Column("city", sa.String(length=100), nullable=True),
        sa.Column("country", sa.String(length=100), nullable=True),
        sa.Column("postal_code", sa.String(length=20), nullable=True),
        sa.Column(
            "status",
            registration_status_enum,
            nullable=False,
            server_default="submitted",
        ),
        sa.Column("rejection_reason", sa.Text(), nullable=True),
        sa.Column("details", sa.JSON(), nullable=True),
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
    )
    op.create_index(
        "ix_university_registration_requests_status",
        "university_registration_requests",
        ["status"],
    )

    op.create_table(
        "universities",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("university_registration_requests_id", sa.Integer(), nullable=True),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("acronym", sa.String(length=30), nullable=False),
        sa.Column("street", sa.String(length=255), nullable=True),
        sa.Column("city", sa.String(length=100), nullable=True),
        sa.Column("country", sa.String(length=100), nullable=True),
        sa.Column("postal_code", sa.String(length=20), nullable=True),
        sa.Column("logo_path", sa.String(length=255), nullable=True),
        sa.Column(
            "status", university_status_enum, nullable=False, server_default="pending"
        ),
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
            ["university_registration_requests_id"],
            ["university_registration_requests.id"],
            ondelete="SET NULL",
        ),
    )
    op.create_index("ix_universities_name", "universities", ["name"])
    op.create_index("ix_universities_status", "universities", ["status"])


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    op.drop_index("ix_universities_status", table_name="universities")
    op.drop_index("ix_universities_name", table_name="universities")
    op.drop_table("universities")

    op.drop_index(
        "ix_university_registration_requests_status",
        table_name="university_registration_requests",
    )
    op.drop_table("university_registration_requests")

    if dialect != "mysql":
        sa.Enum("pending", "active", "inactive", name="university_status").drop(
            bind, checkfirst=True
        )
        sa.Enum(
            "submitted",
            "in_review",
            "approved",
            "rejected",
            name="registration_request_status",
        ).drop(
            bind,
            checkfirst=True,
        )
