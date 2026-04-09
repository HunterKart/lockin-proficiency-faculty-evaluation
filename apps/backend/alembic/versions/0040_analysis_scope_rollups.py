"""add analysis scopes and historical rollup foundations

Revision ID: 0040_analysis_scope_rollups
Revises: 0039_merge_eval_reg_hist_heads
Create Date: 2026-04-10 12:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = '0040_analysis_scope_rollups'
down_revision = '0039_merge_eval_reg_hist_heads'
branch_labels = None
depends_on = None

SQL_BIGINT = sa.BigInteger().with_variant(sa.Integer(), 'sqlite')


def _enum(name: str, *values: str) -> sa.Enum:
    return sa.Enum(*values, name=name, native_enum=False, create_constraint=False)


def _enum_check(
    name: str,
    column_name: str,
    values: tuple[str, ...],
    *,
    nullable: bool = False,
) -> sa.CheckConstraint:
    allowed_values = ', '.join(f"'{value}'" for value in values)
    if nullable:
        return sa.CheckConstraint(
            f'{column_name} IS NULL OR {column_name} IN ({allowed_values})',
            name=name,
        )
    return sa.CheckConstraint(f'{column_name} IN ({allowed_values})', name=name)


SCOPE_LEVEL = _enum(
    'evaluation_analysis_scope_level',
    'period',
    'semester',
    'academic_year',
)
SCOPE_SOURCE_KIND = _enum(
    'evaluation_analysis_scope_source_kind',
    'live_period',
    'historical_archive',
)
HIST_ARCHIVE_SCOPE_LEVEL = _enum(
    'historical_evaluation_scope_level',
    'period',
    'semester',
    'academic_year',
)
HIST_ANALYSIS_STATUS = _enum(
    'historical_evaluation_analysis_status',
    'stored',
    'analyzing',
    'analyzed',
    'failed',
)
HIST_LINKAGE_STATUS = _enum(
    'historical_evaluation_linkage_status',
    'unlinked',
    'partially_linked',
    'fully_linked',
)
ANALYSIS_ROLE = _enum(
    'historical_evaluation_analysis_response_role',
    'student',
    'department_head',
)
ANALYSIS_SKIP_REASON = _enum(
    'historical_evaluation_analysis_skip_reason',
    'empty_response',
    'below_minimum_length',
)
ANALYSIS_SENTIMENT = _enum(
    'historical_evaluation_analysis_sentiment_label',
    'negative',
    'neutral',
    'positive',
)
ANALYSIS_SOURCE = _enum(
    'historical_evaluation_analysis_source',
    'primary',
    'gemini',
    'primary_fallback',
)
KEYPHRASE_SOURCE = _enum(
    'historical_evaluation_analysis_keyphrase_sentiment_source',
    'inherited',
    'analyzed',
)


def _ensure_scope_id(
    *,
    bind: sa.Connection,
    scope_cache: dict[tuple[int, str, str, str, str], int],
    scope_table: sa.Table,
    university_id: int,
    scope_level: str,
    academic_year_label: str,
    semester_label: str,
    assessment_period: str,
) -> int:
    key = (university_id, scope_level, academic_year_label, semester_label, assessment_period)
    cached = scope_cache.get(key)
    if cached is not None:
        return cached

    existing = bind.execute(
        sa.select(scope_table.c.id).where(
            scope_table.c.university_id == university_id,
            scope_table.c.scope_level == scope_level,
            scope_table.c.academic_year_label == academic_year_label,
            scope_table.c.semester_label == semester_label,
            scope_table.c.assessment_period == assessment_period,
        )
    ).scalar_one_or_none()
    if existing is not None:
        scope_cache[key] = int(existing)
        return int(existing)

    insert_result = bind.execute(
        scope_table.insert().values(
            university_id=university_id,
            scope_level=scope_level,
            academic_year_label=academic_year_label,
            semester_label=semester_label,
            assessment_period=assessment_period,
        )
    )
    scope_id = int(insert_result.inserted_primary_key[0])
    scope_cache[key] = scope_id
    return scope_id


def _backfill_analysis_scopes() -> None:
    bind = op.get_bind()
    metadata = sa.MetaData()
    scope_table = sa.Table('evaluation_analysis_scopes', metadata, autoload_with=bind)
    scope_source_table = sa.Table('evaluation_analysis_scope_sources', metadata, autoload_with=bind)
    periods = sa.Table('evaluation_periods', metadata, autoload_with=bind)
    terms = sa.Table('school_terms', metadata, autoload_with=bind)
    school_years = sa.Table('school_years', metadata, autoload_with=bind)
    archives = sa.Table('historical_evaluation_archives', metadata, autoload_with=bind)
    records = sa.Table('historical_evaluation_records', metadata, autoload_with=bind)

    scope_cache: dict[tuple[int, str, str, str, str], int] = {}

    live_rows = bind.execute(
        sa.select(
            periods.c.id.label('period_id'),
            periods.c.university_id,
            periods.c.assessment_period,
            terms.c.semester,
            school_years.c.year_start,
            school_years.c.year_end,
        ).select_from(
            periods.join(terms, terms.c.id == periods.c.term_id).join(
                school_years, school_years.c.id == terms.c.school_year_id
            )
        )
    ).mappings()
    for row in live_rows:
        university_id = int(row['university_id'])
        academic_year_label = f'{int(row["year_start"])}-{int(row["year_end"])}'
        semester_label = str(row['semester'] or '')
        assessment_period = str(row['assessment_period'] or '')
        period_scope_id = _ensure_scope_id(
            bind=bind,
            scope_cache=scope_cache,
            scope_table=scope_table,
            university_id=university_id,
            scope_level='period',
            academic_year_label=academic_year_label,
            semester_label=semester_label,
            assessment_period=assessment_period,
        )
        semester_scope_id = _ensure_scope_id(
            bind=bind,
            scope_cache=scope_cache,
            scope_table=scope_table,
            university_id=university_id,
            scope_level='semester',
            academic_year_label=academic_year_label,
            semester_label=semester_label,
            assessment_period='',
        )
        year_scope_id = _ensure_scope_id(
            bind=bind,
            scope_cache=scope_cache,
            scope_table=scope_table,
            university_id=university_id,
            scope_level='academic_year',
            academic_year_label=academic_year_label,
            semester_label='',
            assessment_period='',
        )
        for scope_id in (period_scope_id, semester_scope_id, year_scope_id):
            existing = bind.execute(
                sa.select(scope_source_table.c.id).where(
                    scope_source_table.c.scope_id == scope_id,
                    scope_source_table.c.period_id == int(row['period_id']),
                )
            ).scalar_one_or_none()
            if existing is None:
                bind.execute(
                    scope_source_table.insert().values(
                        scope_id=scope_id,
                        source_kind='live_period',
                        period_id=int(row['period_id']),
                    )
                )

    archive_rows = bind.execute(
        sa.select(
            archives.c.id,
            archives.c.university_id,
            archives.c.scope_level,
            archives.c.academic_year_label,
            archives.c.semester_label,
            archives.c.assessment_period_label,
        )
    ).mappings()
    for row in archive_rows:
        university_id = int(row['university_id'])
        scope_level = str(row['scope_level'])
        academic_year_label = str(row['academic_year_label'])
        semester_label = str(row['semester_label'] or '')
        assessment_period_label = str(row['assessment_period_label'] or '')

        native_scope_id = _ensure_scope_id(
            bind=bind,
            scope_cache=scope_cache,
            scope_table=scope_table,
            university_id=university_id,
            scope_level=scope_level,
            academic_year_label=academic_year_label,
            semester_label=semester_label if scope_level != 'academic_year' else '',
            assessment_period=assessment_period_label if scope_level == 'period' else '',
        )
        academic_year_scope_id = _ensure_scope_id(
            bind=bind,
            scope_cache=scope_cache,
            scope_table=scope_table,
            university_id=university_id,
            scope_level='academic_year',
            academic_year_label=academic_year_label,
            semester_label='',
            assessment_period='',
        )
        scope_ids = [native_scope_id]
        if scope_level == 'period':
            semester_scope_id = _ensure_scope_id(
                bind=bind,
                scope_cache=scope_cache,
                scope_table=scope_table,
                university_id=university_id,
                scope_level='semester',
                academic_year_label=academic_year_label,
                semester_label=semester_label,
                assessment_period='',
            )
            scope_ids.extend([semester_scope_id, academic_year_scope_id])
        elif scope_level == 'semester':
            scope_ids.append(academic_year_scope_id)

        for scope_id in scope_ids:
            existing = bind.execute(
                sa.select(scope_source_table.c.id).where(
                    scope_source_table.c.scope_id == scope_id,
                    scope_source_table.c.historical_archive_id == int(row['id']),
                )
            ).scalar_one_or_none()
            if existing is None:
                bind.execute(
                    scope_source_table.insert().values(
                        scope_id=scope_id,
                        source_kind='historical_archive',
                        historical_archive_id=int(row['id']),
                    )
                )

        row_count = bind.execute(
            sa.select(sa.func.count(records.c.id)).where(records.c.archive_id == int(row['id']))
        ).scalar_one()
        unmatched_student_count = bind.execute(
            sa.select(sa.func.count(records.c.id)).where(
                records.c.archive_id == int(row['id']),
                records.c.student_user_id.is_(None),
            )
        ).scalar_one()
        unmatched_faculty_count = bind.execute(
            sa.select(sa.func.count(records.c.id)).where(
                records.c.archive_id == int(row['id']),
                records.c.faculty_user_id.is_(None),
            )
        ).scalar_one()
        unmatched_subject_offering_count = bind.execute(
            sa.select(sa.func.count(records.c.id)).where(
                records.c.archive_id == int(row['id']),
                records.c.subject_offering_id.is_(None),
            )
        ).scalar_one()
        fully_linked_rows = bind.execute(
            sa.select(sa.func.count(records.c.id)).where(
                records.c.archive_id == int(row['id']),
                records.c.student_user_id.is_not(None),
                records.c.faculty_user_id.is_not(None),
                records.c.subject_offering_id.is_not(None),
            )
        ).scalar_one()

        if row_count and fully_linked_rows == row_count:
            linkage_status = 'fully_linked'
        elif fully_linked_rows:
            linkage_status = 'partially_linked'
        else:
            linkage_status = 'unlinked'

        bind.execute(
            archives.update()
            .where(archives.c.id == int(row['id']))
            .values(
                unmatched_student_count=int(unmatched_student_count or 0),
                unmatched_faculty_count=int(unmatched_faculty_count or 0),
                unmatched_subject_offering_count=int(unmatched_subject_offering_count or 0),
                linkage_status=linkage_status,
            )
        )


def upgrade() -> None:
    op.create_table(
        'evaluation_analysis_scopes',
        sa.Column('id', SQL_BIGINT, primary_key=True, autoincrement=True),
        sa.Column('university_id', sa.Integer(), nullable=False),
        sa.Column('scope_level', SCOPE_LEVEL, nullable=False),
        sa.Column('academic_year_label', sa.String(length=32), nullable=False),
        sa.Column('semester_label', sa.String(length=32), nullable=False, server_default=''),
        sa.Column('assessment_period', sa.String(length=32), nullable=False, server_default=''),
        sa.Column(
            'created_at',
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            'updated_at',
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(['university_id'], ['universities.id'], ondelete='CASCADE'),
        sa.UniqueConstraint(
            'university_id',
            'scope_level',
            'academic_year_label',
            'semester_label',
            'assessment_period',
            name='uq_eval_analysis_scopes_scope',
        ),
        _enum_check(
            'ck_eval_analysis_scopes_scope_level',
            'scope_level',
            ('period', 'semester', 'academic_year'),
        ),
        sa.CheckConstraint(
            "(scope_level = 'period' AND semester_label <> '' AND assessment_period <> '') "
            "OR (scope_level = 'semester' AND semester_label <> '' AND assessment_period = '') "
            "OR (scope_level = 'academic_year' AND semester_label = '' AND assessment_period = '')",
            name='ck_eval_analysis_scopes_fields',
        ),
    )
    op.create_index(
        'ix_evaluation_analysis_scopes_university_id',
        'evaluation_analysis_scopes',
        ['university_id'],
    )
    op.create_index(
        'ix_eval_analysis_scopes_university_lookup',
        'evaluation_analysis_scopes',
        [
            'university_id',
            'scope_level',
            'academic_year_label',
            'semester_label',
            'assessment_period',
        ],
    )

    op.create_table(
        'evaluation_analysis_scope_sources',
        sa.Column('id', SQL_BIGINT, primary_key=True, autoincrement=True),
        sa.Column('scope_id', SQL_BIGINT, nullable=False),
        sa.Column('source_kind', SCOPE_SOURCE_KIND, nullable=False),
        sa.Column('period_id', SQL_BIGINT, nullable=True),
        sa.Column('historical_archive_id', SQL_BIGINT, nullable=True),
        sa.Column(
            'created_at',
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ['historical_archive_id'],
            ['historical_evaluation_archives.id'],
            ondelete='CASCADE',
        ),
        sa.ForeignKeyConstraint(['period_id'], ['evaluation_periods.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(
            ['scope_id'],
            ['evaluation_analysis_scopes.id'],
            ondelete='CASCADE',
        ),
        sa.UniqueConstraint('scope_id', 'period_id', name='uq_eval_analysis_scope_sources_period'),
        sa.UniqueConstraint(
            'scope_id',
            'historical_archive_id',
            name='uq_eval_analysis_scope_sources_archive',
        ),
        _enum_check(
            'ck_eval_analysis_scope_sources_kind_enum',
            'source_kind',
            ('live_period', 'historical_archive'),
        ),
        sa.CheckConstraint(
            (
                "((source_kind = 'live_period' AND period_id IS NOT NULL "
                "AND historical_archive_id IS NULL) "
                "OR (source_kind = 'historical_archive' AND period_id IS NULL "
                "AND historical_archive_id IS NOT NULL))"
            ),
            name='ck_eval_analysis_scope_sources_kind',
        ),
    )
    op.create_index(
        'ix_eval_analysis_scope_sources_scope_id',
        'evaluation_analysis_scope_sources',
        ['scope_id'],
    )
    op.create_index(
        'ix_eval_analysis_scope_sources_period_id',
        'evaluation_analysis_scope_sources',
        ['period_id'],
    )
    op.create_index(
        'ix_eval_analysis_scope_sources_archive_id',
        'evaluation_analysis_scope_sources',
        ['historical_archive_id'],
    )

    with op.batch_alter_table('historical_evaluation_archives') as batch_op:
        batch_op.add_column(
            sa.Column(
                'scope_level',
                HIST_ARCHIVE_SCOPE_LEVEL,
                nullable=False,
                server_default='semester',
            )
        )
        batch_op.add_column(
            sa.Column(
                'assessment_period_label',
                sa.String(length=32),
                nullable=False,
                server_default='',
            )
        )
        batch_op.add_column(
            sa.Column(
                'analysis_status',
                HIST_ANALYSIS_STATUS,
                nullable=False,
                server_default='stored',
            )
        )
        batch_op.add_column(
            sa.Column(
                'linkage_status',
                HIST_LINKAGE_STATUS,
                nullable=False,
                server_default='unlinked',
            )
        )
        batch_op.add_column(
            sa.Column('unmatched_student_count', sa.Integer(), nullable=False, server_default='0')
        )
        batch_op.add_column(
            sa.Column('unmatched_faculty_count', sa.Integer(), nullable=False, server_default='0')
        )
        batch_op.add_column(
            sa.Column(
                'unmatched_subject_offering_count',
                sa.Integer(),
                nullable=False,
                server_default='0',
            )
        )
        batch_op.add_column(sa.Column('analysis_error_summary', sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column('analyzed_at', sa.DateTime(timezone=True), nullable=True))
        batch_op.alter_column(
            'semester_label',
            existing_type=sa.String(length=32),
            existing_nullable=False,
            server_default='',
        )
    op.drop_index(
        'ix_hist_eval_archives_university_term',
        table_name='historical_evaluation_archives',
    )
    op.create_index(
        'ix_hist_eval_archives_university_term',
        'historical_evaluation_archives',
        [
            'university_id',
            'scope_level',
            'academic_year_label',
            'semester_label',
            'assessment_period_label',
        ],
    )

    op.create_table(
        'historical_evaluation_analysis_responses',
        sa.Column('id', SQL_BIGINT, primary_key=True, autoincrement=True),
        sa.Column('archive_id', SQL_BIGINT, nullable=False),
        sa.Column('record_id', SQL_BIGINT, nullable=False),
        sa.Column('open_response_id', SQL_BIGINT, nullable=False),
        sa.Column('template_question_id', SQL_BIGINT, nullable=True),
        sa.Column('faculty_user_id', sa.Integer(), nullable=True),
        sa.Column('subject_id', SQL_BIGINT, nullable=True),
        sa.Column('subject_offering_id', SQL_BIGINT, nullable=True),
        sa.Column('evaluator_role', ANALYSIS_ROLE, nullable=False, server_default='student'),
        sa.Column('raw_text', sa.Text(), nullable=False),
        sa.Column('skipped', sa.Boolean(), nullable=False, server_default='0'),
        sa.Column('skip_reason', ANALYSIS_SKIP_REASON, nullable=True),
        sa.Column('truncated', sa.Boolean(), nullable=False, server_default='0'),
        sa.Column('primary_sentiment_label', ANALYSIS_SENTIMENT, nullable=True),
        sa.Column('primary_sentiment_distribution', sa.JSON(), nullable=True),
        sa.Column('primary_confidence_score', sa.Numeric(6, 4), nullable=True),
        sa.Column('sentiment_label', ANALYSIS_SENTIMENT, nullable=True),
        sa.Column('sentiment_distribution', sa.JSON(), nullable=True),
        sa.Column('confidence_score', sa.Numeric(6, 4), nullable=True),
        sa.Column('analysis_source', ANALYSIS_SOURCE, nullable=False, server_default='primary'),
        sa.Column('low_confidence', sa.Boolean(), nullable=False, server_default='0'),
        sa.Column('qualitative_score', sa.Numeric(6, 4), nullable=True),
        sa.Column(
            'created_at',
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            'updated_at',
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ['archive_id'],
            ['historical_evaluation_archives.id'],
            ondelete='CASCADE',
        ),
        sa.ForeignKeyConstraint(
            ['record_id'],
            ['historical_evaluation_records.id'],
            ondelete='CASCADE',
        ),
        sa.ForeignKeyConstraint(
            ['open_response_id'],
            ['historical_evaluation_open_responses.id'],
            ondelete='CASCADE',
        ),
        sa.ForeignKeyConstraint(
            ['template_question_id'], ['template_questions.id'], ondelete='SET NULL'
        ),
        sa.ForeignKeyConstraint(['faculty_user_id'], ['users.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['subject_id'], ['subjects.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(
            ['subject_offering_id'], ['subject_offerings.id'], ondelete='SET NULL'
        ),
        sa.UniqueConstraint(
            'open_response_id',
            name='uq_hist_eval_analysis_responses_open_response',
        ),
        _enum_check(
            'ck_hist_eval_analysis_responses_role',
            'evaluator_role',
            ('student', 'department_head'),
        ),
        _enum_check(
            'ck_hist_eval_analysis_responses_skip_reason',
            'skip_reason',
            ('empty_response', 'below_minimum_length'),
            nullable=True,
        ),
        _enum_check(
            'ck_hist_eval_analysis_responses_primary_label',
            'primary_sentiment_label',
            ('negative', 'neutral', 'positive'),
            nullable=True,
        ),
        _enum_check(
            'ck_hist_eval_analysis_responses_label',
            'sentiment_label',
            ('negative', 'neutral', 'positive'),
            nullable=True,
        ),
        _enum_check(
            'ck_hist_eval_analysis_responses_source',
            'analysis_source',
            ('primary', 'gemini', 'primary_fallback'),
        ),
    )
    op.create_index(
        'ix_hist_eval_analysis_responses_archive_id',
        'historical_evaluation_analysis_responses',
        ['archive_id'],
    )
    op.create_index(
        'ix_hist_eval_analysis_responses_record_id',
        'historical_evaluation_analysis_responses',
        ['record_id'],
    )
    op.create_index(
        'ix_hist_eval_analysis_responses_faculty_user_id',
        'historical_evaluation_analysis_responses',
        ['faculty_user_id'],
    )

    op.create_table(
        'historical_evaluation_analysis_keyphrases',
        sa.Column('id', SQL_BIGINT, primary_key=True, autoincrement=True),
        sa.Column('analysis_response_id', SQL_BIGINT, nullable=False),
        sa.Column('keyphrase_index', sa.Integer(), nullable=False),
        sa.Column('keyphrase_text', sa.String(length=255), nullable=False),
        sa.Column('normalized_keyphrase', sa.String(length=255), nullable=True),
        sa.Column('sentiment_source', KEYPHRASE_SOURCE, nullable=False),
        sa.Column('sentiment_label', ANALYSIS_SENTIMENT, nullable=True),
        sa.Column('analysis_source', ANALYSIS_SOURCE, nullable=True),
        sa.Column('confidence_score', sa.Numeric(6, 4), nullable=True),
        sa.Column('low_confidence', sa.Boolean(), nullable=False, server_default='0'),
        sa.Column(
            'created_at',
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ['analysis_response_id'],
            ['historical_evaluation_analysis_responses.id'],
            ondelete='CASCADE',
        ),
        sa.UniqueConstraint(
            'analysis_response_id',
            'keyphrase_index',
            name='uq_hist_eval_analysis_keyphrases_idx',
        ),
        _enum_check(
            'ck_hist_eval_analysis_keyphrases_sentiment_source',
            'sentiment_source',
            ('inherited', 'analyzed'),
        ),
        _enum_check(
            'ck_hist_eval_analysis_keyphrases_label',
            'sentiment_label',
            ('negative', 'neutral', 'positive'),
            nullable=True,
        ),
        _enum_check(
            'ck_hist_eval_analysis_keyphrases_analysis_source',
            'analysis_source',
            ('primary', 'gemini', 'primary_fallback'),
            nullable=True,
        ),
        sa.CheckConstraint(
            (
                "(sentiment_source = 'inherited' AND analysis_source IS NULL "
                "AND confidence_score IS NULL) "
                "OR (sentiment_source = 'analyzed' AND analysis_source IS NOT NULL)"
            ),
            name='ck_hist_eval_analysis_keyphrases_source',
        ),
    )

    _backfill_analysis_scopes()


def downgrade() -> None:
    op.drop_table('historical_evaluation_analysis_keyphrases')
    op.drop_index(
        'ix_hist_eval_analysis_responses_faculty_user_id',
        table_name='historical_evaluation_analysis_responses',
    )
    op.drop_index(
        'ix_hist_eval_analysis_responses_record_id',
        table_name='historical_evaluation_analysis_responses',
    )
    op.drop_index(
        'ix_hist_eval_analysis_responses_archive_id',
        table_name='historical_evaluation_analysis_responses',
    )
    op.drop_table('historical_evaluation_analysis_responses')

    op.drop_index(
        'ix_hist_eval_archives_university_term',
        table_name='historical_evaluation_archives',
    )
    with op.batch_alter_table('historical_evaluation_archives') as batch_op:
        batch_op.alter_column(
            'semester_label',
            existing_type=sa.String(length=32),
            existing_nullable=False,
            server_default=None,
        )
        batch_op.drop_column('analyzed_at')
        batch_op.drop_column('analysis_error_summary')
        batch_op.drop_column('unmatched_subject_offering_count')
        batch_op.drop_column('unmatched_faculty_count')
        batch_op.drop_column('unmatched_student_count')
        batch_op.drop_column('linkage_status')
        batch_op.drop_column('analysis_status')
        batch_op.drop_column('assessment_period_label')
        batch_op.drop_column('scope_level')
    op.create_index(
        'ix_hist_eval_archives_university_term',
        'historical_evaluation_archives',
        ['university_id', 'academic_year_label', 'semester_label'],
    )

    op.drop_index(
        'ix_eval_analysis_scope_sources_archive_id',
        table_name='evaluation_analysis_scope_sources',
    )
    op.drop_index(
        'ix_eval_analysis_scope_sources_period_id',
        table_name='evaluation_analysis_scope_sources',
    )
    op.drop_index(
        'ix_eval_analysis_scope_sources_scope_id',
        table_name='evaluation_analysis_scope_sources',
    )
    op.drop_table('evaluation_analysis_scope_sources')

    op.drop_index(
        'ix_eval_analysis_scopes_university_lookup',
        table_name='evaluation_analysis_scopes',
    )
    op.drop_index(
        'ix_evaluation_analysis_scopes_university_id',
        table_name='evaluation_analysis_scopes',
    )
    op.drop_table('evaluation_analysis_scopes')
