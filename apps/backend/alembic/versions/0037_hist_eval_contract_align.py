"""align historical evaluations import contract

Revision ID: 0037_hist_eval_contract_align
Revises: 0036_historical_evaluations
Create Date: 2026-04-05 00:30:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = '0037_hist_eval_contract_align'
down_revision = '0036_historical_evaluations'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('historical_evaluation_records') as batch_op:
        batch_op.alter_column(
            'section_label',
            existing_type=sa.String(length=120),
            new_column_name='class_section_label',
        )

    with op.batch_alter_table('historical_evaluation_sections') as batch_op:
        batch_op.alter_column(
            'answers_text',
            existing_type=sa.Text(),
            new_column_name='rating_values_csv',
        )

    op.create_table(
        'historical_evaluation_open_responses',
        sa.Column('id', sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column('record_id', sa.BigInteger(), nullable=False),
        sa.Column('response_order', sa.Integer(), nullable=False),
        sa.Column('response_text', sa.Text(), nullable=False),
        sa.Column('question_prompt_snapshot', sa.Text(), nullable=True),
        sa.Column('template_question_id', sa.BigInteger(), nullable=True),
        sa.ForeignKeyConstraint(
            ['record_id'],
            ['historical_evaluation_records.id'],
            ondelete='CASCADE',
        ),
        sa.ForeignKeyConstraint(
            ['template_question_id'],
            ['template_questions.id'],
            ondelete='SET NULL',
        ),
        sa.UniqueConstraint(
            'record_id',
            'response_order',
            name='uq_hist_eval_open_responses_record_order',
        ),
    )
    op.create_index(
        'ix_hist_eval_open_responses_record_id',
        'historical_evaluation_open_responses',
        ['record_id'],
    )
    op.create_index(
        'ix_hist_eval_open_responses_template_question_id',
        'historical_evaluation_open_responses',
        ['template_question_id'],
    )

    op.execute(
        sa.text(
            """
            INSERT INTO historical_evaluation_open_responses (
                record_id,
                response_order,
                response_text,
                question_prompt_snapshot,
                template_question_id
            )
            SELECT
                id,
                1,
                eval_comments,
                NULL,
                NULL
            FROM historical_evaluation_records
            WHERE eval_comments IS NOT NULL
              AND TRIM(eval_comments) <> ''
            """
        )
    )

    with op.batch_alter_table('historical_evaluation_records') as batch_op:
        batch_op.drop_column('eval_comments')


def downgrade() -> None:
    with op.batch_alter_table('historical_evaluation_records') as batch_op:
        batch_op.add_column(sa.Column('eval_comments', sa.Text(), nullable=True))

    op.execute(
        sa.text(
            """
            UPDATE historical_evaluation_records
            SET eval_comments = (
                SELECT historical_evaluation_open_responses.response_text
                FROM historical_evaluation_open_responses
                WHERE historical_evaluation_open_responses.record_id =
                    historical_evaluation_records.id
                  AND historical_evaluation_open_responses.response_order = 1
                ORDER BY historical_evaluation_open_responses.id ASC
                LIMIT 1
            )
            WHERE EXISTS (
                SELECT 1
                FROM historical_evaluation_open_responses
                WHERE historical_evaluation_open_responses.record_id =
                    historical_evaluation_records.id
                  AND historical_evaluation_open_responses.response_order = 1
            )
            """
        )
    )

    op.drop_index(
        'ix_hist_eval_open_responses_template_question_id',
        table_name='historical_evaluation_open_responses',
    )
    op.drop_index(
        'ix_hist_eval_open_responses_record_id',
        table_name='historical_evaluation_open_responses',
    )
    op.drop_table('historical_evaluation_open_responses')

    with op.batch_alter_table('historical_evaluation_sections') as batch_op:
        batch_op.alter_column(
            'rating_values_csv',
            existing_type=sa.Text(),
            new_column_name='answers_text',
        )

    with op.batch_alter_table('historical_evaluation_records') as batch_op:
        batch_op.alter_column(
            'class_section_label',
            existing_type=sa.String(length=120),
            new_column_name='section_label',
        )
