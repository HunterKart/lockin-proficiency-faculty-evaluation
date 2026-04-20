"""remove analysis fallback legacy sources

Revision ID: 0059_remove_analysis_fallback
Revises: 0058_primary_low_confidence
Create Date: 2026-04-19 23:40:00.000000
"""

from __future__ import annotations

from alembic import op

revision = '0059_remove_analysis_fallback'
down_revision = '0058_primary_low_confidence'
branch_labels = None
depends_on = None

_PRIMARY_ONLY_CHECK_SQL = "(analysis_source = 'primary' AND low_confidence IN (0, 1))"
_PREVIOUS_CHECK_SQL = (
    "(analysis_source = 'primary_fallback' AND low_confidence = 1) "
    "OR (analysis_source = 'gemini' AND low_confidence = 0) "
    "OR (analysis_source = 'primary' AND low_confidence IN (0, 1))"
)


def upgrade() -> None:
    op.execute(
        """
        UPDATE evaluation_analysis_responses
        SET
            sentiment_label = COALESCE(primary_sentiment_label, sentiment_label),
            sentiment_distribution = COALESCE(
                primary_sentiment_distribution,
                sentiment_distribution
            ),
            confidence_score = COALESCE(primary_confidence_score, confidence_score),
            analysis_source = 'primary'
        WHERE analysis_source IN ('gemini', 'primary_fallback')
        """
    )
    op.execute(
        """
        UPDATE evaluation_analysis_keyphrases
        SET analysis_source = 'primary'
        WHERE analysis_source IS NOT NULL
        """
    )

    op.drop_constraint(
        'ck_eval_analysis_responses_low_confidence',
        'evaluation_analysis_responses',
        type_='check',
    )
    op.create_check_constraint(
        'ck_eval_analysis_responses_low_confidence',
        'evaluation_analysis_responses',
        _PRIMARY_ONLY_CHECK_SQL,
    )

    op.execute(
        """
        ALTER TABLE evaluation_analysis_responses
        MODIFY analysis_source ENUM('primary') NOT NULL DEFAULT 'primary'
        """
    )
    op.execute(
        """
        ALTER TABLE evaluation_analysis_keyphrases
        MODIFY analysis_source ENUM('primary') NULL
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE evaluation_analysis_responses
        MODIFY analysis_source ENUM('primary','gemini','primary_fallback')
        NOT NULL DEFAULT 'primary'
        """
    )
    op.execute(
        """
        ALTER TABLE evaluation_analysis_keyphrases
        MODIFY analysis_source ENUM('primary','gemini','primary_fallback') NULL
        """
    )

    op.drop_constraint(
        'ck_eval_analysis_responses_low_confidence',
        'evaluation_analysis_responses',
        type_='check',
    )
    op.create_check_constraint(
        'ck_eval_analysis_responses_low_confidence',
        'evaluation_analysis_responses',
        _PREVIOUS_CHECK_SQL,
    )
