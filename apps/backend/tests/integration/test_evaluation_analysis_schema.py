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

MIGRATION_PATH = BACKEND_ROOT / 'alembic' / 'versions' / '0035_analysis_pipeline_foundation.py'

EXPECTED_ANALYSIS_TABLES = [
    'evaluation_analysis_runs',
    'evaluation_analysis_batches',
    'evaluation_analysis_quantitative_accumulators',
    'evaluation_analysis_responses',
    'evaluation_analysis_keyphrases',
    'evaluation_analysis_faculty_quantitative_results',
    'evaluation_analysis_faculty_qualitative_results',
    'evaluation_analysis_faculty_composite_results',
    'evaluation_analysis_subject_results',
    'evaluation_analysis_department_results',
    'evaluation_analysis_university_results',
]


def _load_migration_module():
    spec = spec_from_file_location('analysis_pipeline_foundation_migration', MIGRATION_PATH)
    assert spec is not None and spec.loader is not None
    migration = module_from_spec(spec)
    spec.loader.exec_module(migration)
    return migration


def _create_analysis_foundation_prerequisites(engine: sa.Engine) -> None:
    metadata = sa.MetaData()
    sa.Table('evaluation_periods', metadata, sa.Column('id', sa.BigInteger(), primary_key=True))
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
    sa.Table('template_questions', metadata, sa.Column('id', sa.BigInteger(), primary_key=True))
    sa.Table('departments', metadata, sa.Column('id', sa.BigInteger(), primary_key=True))
    metadata.create_all(bind=engine)


def _check_constraint_sqls(inspector: sa.Inspector, table_name: str) -> list[str]:
    return [
        str(constraint.get('sqltext')) for constraint in inspector.get_check_constraints(table_name)
    ]


def test_evaluation_analysis_migration_creates_expected_tables_and_constraints(tmp_path) -> None:
    db_url = f'sqlite:///{tmp_path / "analysis_migration.db"}'
    engine = sa.create_engine(db_url)
    migration = _load_migration_module()

    _create_analysis_foundation_prerequisites(engine)

    with engine.begin() as connection:
        context = MigrationContext.configure(connection=connection)
        op_obj = Operations(context)
        op_obj._install_proxy()
        try:
            migration.upgrade()
        finally:
            op_obj._remove_proxy()

    inspector = sa.inspect(engine)
    for table_name in EXPECTED_ANALYSIS_TABLES:
        assert inspector.has_table(table_name), f'{table_name} table missing after upgrade'

    response_constraint_sqls = _check_constraint_sqls(inspector, 'evaluation_analysis_responses')
    assert any(
        'primary_fallback' in sql and 'low_confidence' in sql for sql in response_constraint_sqls
    )

    keyphrase_constraint_sqls = _check_constraint_sqls(inspector, 'evaluation_analysis_keyphrases')
    assert any(
        'sentiment_source' in sql and 'analysis_source IS NOT NULL' in sql
        for sql in keyphrase_constraint_sqls
    )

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
            migration.downgrade()
        finally:
            op_obj._remove_proxy()

    inspector = sa.inspect(engine)
    for table_name in EXPECTED_ANALYSIS_TABLES:
        assert not inspector.has_table(table_name), f'{table_name} table not dropped on downgrade'
