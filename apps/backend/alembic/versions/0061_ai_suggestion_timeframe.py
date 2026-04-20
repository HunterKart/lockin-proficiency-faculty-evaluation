"""Allow AI suggestions to target historical timeframes.

Revision ID: 0061_ai_suggestion_timeframe
Revises: 0060_enrollment_term_summary
Create Date: 2026-04-20 00:00:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = '0061_ai_suggestion_timeframe'
down_revision = '0060_enrollment_term_summary'
branch_labels = None
depends_on = None


def _has_column(bind: sa.Connection, table_name: str, column_name: str) -> bool:
    return any(column['name'] == column_name for column in sa.inspect(bind).get_columns(table_name))


def _column_is_nullable(bind: sa.Connection, table_name: str, column_name: str) -> bool | None:
    for column in sa.inspect(bind).get_columns(table_name):
        if column['name'] == column_name:
            return bool(column.get('nullable'))
    return None


def upgrade() -> None:
    bind = op.get_bind()

    if not _has_column(bind, 'evaluation_ai_suggestion_runs', 'timeframe_id'):
        op.add_column(
            'evaluation_ai_suggestion_runs',
            sa.Column('timeframe_id', sa.BigInteger(), nullable=True),
        )

    if _column_is_nullable(bind, 'evaluation_ai_suggestion_runs', 'period_id') is False:
        op.alter_column(
            'evaluation_ai_suggestion_runs',
            'period_id',
            existing_type=sa.BigInteger(),
            nullable=True,
        )


def downgrade() -> None:
    bind = op.get_bind()

    if _column_is_nullable(bind, 'evaluation_ai_suggestion_runs', 'period_id') is True:
        op.alter_column(
            'evaluation_ai_suggestion_runs',
            'period_id',
            existing_type=sa.BigInteger(),
            nullable=False,
        )

    if _has_column(bind, 'evaluation_ai_suggestion_runs', 'timeframe_id'):
        op.drop_column('evaluation_ai_suggestion_runs', 'timeframe_id')
