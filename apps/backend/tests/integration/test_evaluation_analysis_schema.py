from __future__ import annotations

import sys
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations

BACKEND_ROOT = Path(__file__).resolve().parents[2]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

FOUNDATION_MIGRATION_PATH = (
    BACKEND_ROOT / 'alembic' / 'versions' / '0035_analysis_pipeline_foundation.py'
)
INGESTION_MIGRATION_PATH = (
    BACKEND_ROOT / 'alembic' / 'versions' / '0036_analysis_quantitative_ingestion.py'
)

EXPECTED_ANALYSIS_TABLES = [
    'evaluation_analysis_runs',
    'evaluation_analysis_batches',
    'evaluation_analysis_quantitative_accumulators',
    'evaluation_analysis_quantitative_criterion_accumulators',
    'evaluation_analysis_responses',
    'evaluation_analysis_keyphrases',
    'evaluation_analysis_faculty_quantitative_results',
    'evaluation_analysis_faculty_qualitative_results',
    'evaluation_analysis_faculty_composite_results',
    'evaluation_analysis_subject_results',
    'evaluation_analysis_department_results',
    'evaluation_analysis_university_results',
]


def _load_migration_module(path: Path, module_name: str):
    spec = spec_from_file_location(module_name, path)
    assert spec is not None and spec.loader is not None
    migration = module_from_spec(spec)
    spec.loader.exec_module(migration)
    return migration


def _create_analysis_foundation_prerequisites(engine: sa.Engine) -> None:
    metadata = sa.MetaData()
    sa.Table(
        'evaluation_periods',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
    )
    sa.Table(
        'evaluation_submissions',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
    )
    sa.Table(
        'evaluation_submission_items',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
    )
    sa.Table(
        'template_questions',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
    )
    sa.Table(
        'template_criteria',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
    )
    sa.Table('departments', metadata, sa.Column('id', sa.BigInteger(), primary_key=True))
    metadata.create_all(bind=engine)


def _check_constraint_sqls(inspector: sa.Inspector, table_name: str) -> list[str]:
    return [
        str(constraint.get('sqltext')) for constraint in inspector.get_check_constraints(table_name)
    ]


def test_evaluation_analysis_migration_creates_expected_tables_and_constraints(
    tmp_path,
) -> None:
    db_url = f'sqlite:///{tmp_path / "analysis_migration.db"}'
    engine = sa.create_engine(db_url)
    foundation_migration = _load_migration_module(
        FOUNDATION_MIGRATION_PATH,
        'analysis_pipeline_foundation_migration',
    )
    ingestion_migration = _load_migration_module(
        INGESTION_MIGRATION_PATH,
        'analysis_pipeline_quantitative_ingestion_migration',
    )

    _create_analysis_foundation_prerequisites(engine)

    with engine.begin() as connection:
        context = MigrationContext.configure(connection=connection)
        op_obj = Operations(context)
        op_obj._install_proxy()
        try:
            foundation_migration.upgrade()
            ingestion_migration.upgrade()
        finally:
            op_obj._remove_proxy()

    inspector = sa.inspect(engine)
    for table_name in EXPECTED_ANALYSIS_TABLES:
        assert inspector.has_table(table_name), f'{table_name} table missing after upgrade'

    accumulator_columns = {
        column['name']
        for column in inspector.get_columns('evaluation_analysis_quantitative_accumulators')
    }
    assert 'question_average' in accumulator_columns

    accumulator_indexes = {
        index['name']
        for index in inspector.get_indexes('evaluation_analysis_quantitative_accumulators')
    }
    assert 'ix_eval_analysis_accums_period_faculty_role' in accumulator_indexes

    criterion_accumulator_columns = {
        column['name']
        for column in inspector.get_columns(
            'evaluation_analysis_quantitative_criterion_accumulators'
        )
    }
    assert {
        'question_average_map',
        'criterion_average',
        'criterion_weight',
        'criterion_weight_normalized',
        'weighted_sum',
        'question_count',
    }.issubset(criterion_accumulator_columns)

    criterion_accumulator_indexes = {
        index['name']
        for index in inspector.get_indexes(
            'evaluation_analysis_quantitative_criterion_accumulators'
        )
    }
    assert 'ix_eval_analysis_criterion_accums_period_faculty_role' in criterion_accumulator_indexes

    criterion_constraint_sqls = _check_constraint_sqls(
        inspector, 'evaluation_analysis_quantitative_criterion_accumulators'
    )
    assert any('department_head' in sql for sql in criterion_constraint_sqls)

    response_constraint_sqls = _check_constraint_sqls(inspector, 'evaluation_analysis_responses')
    assert any("'primary'" in sql and 'low_confidence' in sql for sql in response_constraint_sqls)

    keyphrase_constraint_sqls = _check_constraint_sqls(inspector, 'evaluation_analysis_keyphrases')
    assert any(
        'sentiment_source' in sql and 'analysis_source IS NOT NULL' in sql
        for sql in keyphrase_constraint_sqls
    )
    keyphrase_columns = {
        column['name'] for column in inspector.get_columns('evaluation_analysis_keyphrases')
    }
    assert 'analysis_response_id' in keyphrase_columns
    assert 'qualitative_response_id' not in keyphrase_columns

    run_constraint_sqls = _check_constraint_sqls(inspector, 'evaluation_analysis_runs')
    assert any('single_source_department_head' in sql for sql in run_constraint_sqls)

    subject_constraint_sqls = _check_constraint_sqls(
        inspector, 'evaluation_analysis_subject_results'
    )
    assert any("'quantitative_only'" in sql for sql in subject_constraint_sqls)

    with engine.begin() as connection:
        context = MigrationContext.configure(connection=connection)
        op_obj = Operations(context)
        op_obj._install_proxy()
        try:
            ingestion_migration.downgrade()
            foundation_migration.downgrade()
        finally:
            op_obj._remove_proxy()

    inspector = sa.inspect(engine)
    for table_name in EXPECTED_ANALYSIS_TABLES:
        assert not inspector.has_table(table_name), f'{table_name} table not dropped on downgrade'
