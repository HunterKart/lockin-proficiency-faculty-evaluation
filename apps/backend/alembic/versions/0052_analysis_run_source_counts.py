"""persist analysis run source record counts

Revision ID: 0052_analysis_run_source_counts
Revises: 0051_univ_setup_staged_rows
Create Date: 2026-04-15 15:40:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "0052_analysis_run_source_counts"
down_revision = "0051_univ_setup_staged_rows"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "evaluation_analysis_runs",
        sa.Column(
            "source_record_count", sa.Integer(), nullable=False, server_default="0"
        ),
    )
    op.execute(
        """
        UPDATE evaluation_analysis_runs AS runs
        SET source_record_count = (
            SELECT COUNT(*)
            FROM evaluation_submissions AS submissions
            WHERE submissions.period_id = runs.period_id
        )
        WHERE runs.period_id IS NOT NULL
        """
    )
    op.execute(
        """
        UPDATE evaluation_analysis_runs AS runs
        JOIN evaluation_analysis_timeframes AS timeframes
            ON timeframes.id = runs.timeframe_id
        SET runs.source_record_count = (
            SELECT COUNT(*)
            FROM historical_evaluation_records AS records
            WHERE records.archive_id = timeframes.source_archive_id
              AND records.faculty_user_id IS NOT NULL
        )
        WHERE timeframes.source_archive_id IS NOT NULL
        """
    )


def downgrade() -> None:
    op.drop_column("evaluation_analysis_runs", "source_record_count")
