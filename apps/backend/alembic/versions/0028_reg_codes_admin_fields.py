"""registration code admin lifecycle metadata

Revision ID: 0028_reg_codes_admin_fields
Revises: 0027_manual_signup_seed
Create Date: 2026-02-21 00:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = '0028_reg_codes_admin_fields'
down_revision = '0027_manual_signup_seed'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        'registration_codes',
        sa.Column('created_by_user_id', sa.Integer(), nullable=True),
    )
    op.add_column(
        'registration_codes',
        sa.Column('updated_by_user_id', sa.Integer(), nullable=True),
    )
    op.add_column(
        'registration_codes',
        sa.Column(
            'updated_at',
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.add_column(
        'registration_codes',
        sa.Column('version', sa.Integer(), nullable=False, server_default='1'),
    )
    op.add_column(
        'registration_codes',
        sa.Column('archived_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        'registration_codes',
        sa.Column('archived_by_user_id', sa.Integer(), nullable=True),
    )
    op.add_column(
        'registration_codes',
        sa.Column('soft_delete_expires_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        'registration_codes',
        sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True),
    )

    op.create_foreign_key(
        'fk_registration_codes_created_by_user_id',
        'registration_codes',
        'users',
        ['created_by_user_id'],
        ['id'],
        ondelete='SET NULL',
    )
    op.create_foreign_key(
        'fk_registration_codes_updated_by_user_id',
        'registration_codes',
        'users',
        ['updated_by_user_id'],
        ['id'],
        ondelete='SET NULL',
    )
    op.create_foreign_key(
        'fk_registration_codes_archived_by_user_id',
        'registration_codes',
        'users',
        ['archived_by_user_id'],
        ['id'],
        ondelete='SET NULL',
    )

    op.create_index(
        'ix_reg_codes_uni_archived_deleted',
        'registration_codes',
        ['university_id', 'archived_at', 'deleted_at'],
    )
    op.create_index(
        'ix_reg_codes_uni_status',
        'registration_codes',
        ['university_id', 'status'],
    )
    op.create_index(
        'ix_reg_codes_uni_expires_at',
        'registration_codes',
        ['university_id', 'expires_at'],
    )


def downgrade() -> None:
    op.drop_index('ix_reg_codes_uni_expires_at', table_name='registration_codes')
    op.drop_index('ix_reg_codes_uni_status', table_name='registration_codes')
    op.drop_index('ix_reg_codes_uni_archived_deleted', table_name='registration_codes')

    op.drop_constraint(
        'fk_registration_codes_archived_by_user_id',
        'registration_codes',
        type_='foreignkey',
    )
    op.drop_constraint(
        'fk_registration_codes_updated_by_user_id',
        'registration_codes',
        type_='foreignkey',
    )
    op.drop_constraint(
        'fk_registration_codes_created_by_user_id',
        'registration_codes',
        type_='foreignkey',
    )

    op.drop_column('registration_codes', 'deleted_at')
    op.drop_column('registration_codes', 'soft_delete_expires_at')
    op.drop_column('registration_codes', 'archived_by_user_id')
    op.drop_column('registration_codes', 'archived_at')
    op.drop_column('registration_codes', 'version')
    op.drop_column('registration_codes', 'updated_at')
    op.drop_column('registration_codes', 'updated_by_user_id')
    op.drop_column('registration_codes', 'created_by_user_id')
