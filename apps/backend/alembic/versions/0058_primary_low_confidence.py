"""allow primary analysis rows to persist low confidence

Revision ID: 0058_primary_low_confidence
Revises: 0057_merge_basic_ed_majors
Create Date: 2026-04-19 20:40:00.000000
"""

from __future__ import annotations

from alembic import op

revision = '0058_primary_low_confidence'
down_revision = '0057_merge_basic_ed_majors'
branch_labels = None
depends_on = None

_OLD_CHECK_SQL = (
    "(analysis_source = 'primary_fallback' AND low_confidence = 1) "
    "OR (analysis_source IN ('primary', 'gemini') AND low_confidence = 0)"
)
_NEW_CHECK_SQL = (
    "(analysis_source = 'primary_fallback' AND low_confidence = 1) "
    "OR (analysis_source = 'gemini' AND low_confidence = 0) "
    "OR (analysis_source = 'primary' AND low_confidence IN (0, 1))"
)


def upgrade() -> None:
    op.drop_constraint(
        'ck_eval_analysis_responses_low_confidence',
        'evaluation_analysis_responses',
        type_='check',
    )
    op.create_check_constraint(
        'ck_eval_analysis_responses_low_confidence',
        'evaluation_analysis_responses',
        _NEW_CHECK_SQL,
    )


def downgrade() -> None:
    op.drop_constraint(
        'ck_eval_analysis_responses_low_confidence',
        'evaluation_analysis_responses',
        type_='check',
    )
    op.create_check_constraint(
        'ck_eval_analysis_responses_low_confidence',
        'evaluation_analysis_responses',
        _OLD_CHECK_SQL,
    )
