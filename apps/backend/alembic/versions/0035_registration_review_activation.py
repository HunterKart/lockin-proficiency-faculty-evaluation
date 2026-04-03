"""Align registration review states with activation-first approval flow.

Revision ID: 0035_registration_review_activation
Revises: 0034_subject_offering_cutover
Create Date: 2026-04-03 00:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op


revision = '0035_registration_review_activation'
down_revision = '0034_subject_offering_cutover'
branch_labels = None
depends_on = None

NEW_STATUS_VALUES = ('pending_review', 'pending_contract', 'approved', 'rejected')
OLD_STATUS_VALUES = ('submitted', 'in_review', 'approved', 'rejected')


def _alter_mysql_registration_status(values: tuple[str, ...], default: str) -> None:
    formatted_values = ', '.join(f"'{value}'" for value in values)
    op.execute(
        sa.text(
            "ALTER TABLE university_registration_requests "
            f"MODIFY status ENUM({formatted_values}) NOT NULL DEFAULT '{default}'"
        )
    )


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    op.execute(
        sa.text(
            "UPDATE university_registration_requests "
            "SET status = 'approved' WHERE status = 'approved'"
        )
    )

    if dialect == 'mysql':
        op.execute(
            sa.text(
                "ALTER TABLE university_registration_requests "
                "MODIFY status VARCHAR(32) NOT NULL DEFAULT 'submitted'"
            )
        )
        op.execute(
            sa.text(
                "UPDATE university_registration_requests "
                "SET status = 'pending_review' "
                "WHERE status IN ('submitted', 'in_review')"
            )
        )
        _alter_mysql_registration_status(NEW_STATUS_VALUES, 'pending_review')
    else:
        op.execute(
            sa.text(
                "UPDATE university_registration_requests "
                "SET status = 'pending_review' "
                "WHERE status IN ('submitted', 'in_review')"
            )
        )

    op.alter_column('verification_tokens', 'user_id', existing_type=sa.Integer(), nullable=True)
    op.alter_column(
        'verification_tokens',
        'university_id',
        existing_type=sa.Integer(),
        nullable=True,
    )


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    op.alter_column('verification_tokens', 'user_id', existing_type=sa.Integer(), nullable=False)
    op.alter_column(
        'verification_tokens',
        'university_id',
        existing_type=sa.Integer(),
        nullable=False,
    )

    if dialect == 'mysql':
        op.execute(
            sa.text(
                "ALTER TABLE university_registration_requests "
                "MODIFY status VARCHAR(32) NOT NULL DEFAULT 'pending_review'"
            )
        )
        op.execute(
            sa.text(
                "UPDATE university_registration_requests "
                "SET status = 'submitted' "
                "WHERE status IN ('pending_review', 'pending_contract')"
            )
        )
        _alter_mysql_registration_status(OLD_STATUS_VALUES, 'submitted')
    else:
        op.execute(
            sa.text(
                "UPDATE university_registration_requests "
                "SET status = 'submitted' "
                "WHERE status IN ('pending_review', 'pending_contract')"
            )
        )
