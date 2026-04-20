"""analysis batch scope and recovery

Revision ID: 0050_analysis_batch_recovery
Revises: 0049_subject_offering_hist_edp
Create Date: 2026-04-14 11:30:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = '0050_analysis_batch_recovery'
down_revision = '0049_subject_offering_hist_edp'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        'evaluation_analysis_batches',
        'response_id_start',
        existing_type=sa.BigInteger(),
        nullable=True,
    )
    op.alter_column(
        'evaluation_analysis_batches',
        'response_id_end',
        existing_type=sa.BigInteger(),
        nullable=True,
    )
    op.add_column(
        'evaluation_analysis_batches',
        sa.Column('historical_record_id_start', sa.BigInteger(), nullable=True),
    )
    op.add_column(
        'evaluation_analysis_batches',
        sa.Column('historical_record_id_end', sa.BigInteger(), nullable=True),
    )


def downgrade() -> None:
    op.execute(
        """
        UPDATE evaluation_analysis_batches
        SET response_id_start = COALESCE(response_id_start, historical_record_id_start),
            response_id_end = COALESCE(response_id_end, historical_record_id_end)
        """
    )
    op.drop_column('evaluation_analysis_batches', 'historical_record_id_end')
    op.drop_column('evaluation_analysis_batches', 'historical_record_id_start')
    op.alter_column(
        'evaluation_analysis_batches',
        'response_id_end',
        existing_type=sa.BigInteger(),
        nullable=False,
    )
    op.alter_column(
        'evaluation_analysis_batches',
        'response_id_start',
        existing_type=sa.BigInteger(),
        nullable=False,
    )
