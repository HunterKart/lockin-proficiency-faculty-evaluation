"""add subject offering historical edp alias

Revision ID: 0049_subject_offering_hist_edp
Revises: 0048_uclm_school_year_seed
Create Date: 2026-04-13 00:00:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision = '0049_subject_offering_hist_edp'
down_revision = '0048_uclm_school_year_seed'
branch_labels = None
depends_on = None


def _has_column(bind, table_name: str, column_name: str) -> bool:
    inspector = sa.inspect(bind)
    return any(column['name'] == column_name for column in inspector.get_columns(table_name))


def _has_index(bind, table_name: str, index_name: str) -> bool:
    inspector = sa.inspect(bind)
    return any(index['name'] == index_name for index in inspector.get_indexes(table_name))


def _has_unique_constraint(bind, table_name: str, constraint_name: str) -> bool:
    inspector = sa.inspect(bind)
    return any(
        constraint['name'] == constraint_name
        for constraint in inspector.get_unique_constraints(table_name)
    )


def upgrade() -> None:
    bind = op.get_bind()

    if not _has_column(bind, 'subject_offerings', 'historical_edp_code'):
        op.add_column(
            'subject_offerings',
            sa.Column('historical_edp_code', sa.String(length=50), nullable=True),
        )

    if not _has_index(
        bind,
        'subject_offerings',
        'ix_subject_offerings_university_term_hist_edp',
    ):
        op.create_index(
            'ix_subject_offerings_university_term_hist_edp',
            'subject_offerings',
            ['university_id', 'school_term_id', 'historical_edp_code'],
        )

    if not _has_unique_constraint(
        bind,
        'subject_offerings',
        'uq_subject_offerings_university_term_hist_edp',
    ):
        op.create_unique_constraint(
            'uq_subject_offerings_university_term_hist_edp',
            'subject_offerings',
            ['university_id', 'school_term_id', 'historical_edp_code'],
        )


def downgrade() -> None:
    bind = op.get_bind()

    with op.batch_alter_table('subject_offerings') as batch_op:
        if _has_unique_constraint(
            bind,
            'subject_offerings',
            'uq_subject_offerings_university_term_hist_edp',
        ):
            batch_op.drop_constraint(
                'uq_subject_offerings_university_term_hist_edp',
                type_='unique',
            )

    if _has_index(
        bind,
        'subject_offerings',
        'ix_subject_offerings_university_term_hist_edp',
    ):
        op.drop_index(
            'ix_subject_offerings_university_term_hist_edp',
            table_name='subject_offerings',
        )

    with op.batch_alter_table('subject_offerings') as batch_op:
        if _has_column(bind, 'subject_offerings', 'historical_edp_code'):
            batch_op.drop_column('historical_edp_code')
