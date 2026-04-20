"""persist staged row counts for university setup imports

Revision ID: 0051_univ_setup_staged_rows
Revises: 0050_analysis_batch_recovery
Create Date: 2026-04-14 22:45:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = '0051_univ_setup_staged_rows'
down_revision = '0050_analysis_batch_recovery'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        'university_setup_import_sessions',
        sa.Column('staged_row_count', sa.Integer(), nullable=False, server_default='0'),
    )
    op.execute(
        """
        UPDATE university_setup_import_sessions
        SET staged_row_count = (
            SELECT COUNT(*)
            FROM university_setup_import_rows
            WHERE university_setup_import_rows.session_id = university_setup_import_sessions.id
        )
        """
    )


def downgrade() -> None:
    op.drop_column('university_setup_import_sessions', 'staged_row_count')
