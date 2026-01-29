"""add unique constraint for template names per university

Revision ID: 0028_template_name_unique
Revises: 0027_manual_signup_seed
Create Date: 2026-01-29 00:00:00.000000

"""

from __future__ import annotations

from alembic import op

revision = '0028_template_name_unique'
down_revision = '0027_manual_signup_seed'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_unique_constraint(
        'uq_evaluation_templates_university_name',
        'evaluation_templates',
        ['university_id', 'name'],
    )


def downgrade() -> None:
    op.drop_constraint(
        'uq_evaluation_templates_university_name',
        'evaluation_templates',
        type_='unique',
    )
