from __future__ import annotations

import sys
from importlib import import_module
from pathlib import Path

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from app.db.base import Base, import_all_models

ROOT = Path(__file__).resolve().parents[4]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def _run_upgrade(engine: sa.Engine, module_name: str) -> None:
    migration = import_module(module_name)
    with engine.begin() as connection:
        context = MigrationContext.configure(connection=connection)
        op_obj = Operations(context)
        op_obj._install_proxy()
        try:
            migration.upgrade()
        finally:
            op_obj._remove_proxy()


def _run_downgrade(engine: sa.Engine, module_name: str) -> None:
    migration = import_module(module_name)
    with engine.begin() as connection:
        context = MigrationContext.configure(connection=connection)
        op_obj = Operations(context)
        op_obj._install_proxy()
        try:
            migration.downgrade()
        finally:
            op_obj._remove_proxy()


def _create_pre_0036_schema(engine: sa.Engine) -> None:
    metadata = sa.MetaData()

    sa.Table('universities', metadata, sa.Column('id', sa.Integer(), primary_key=True))
    sa.Table('users', metadata, sa.Column('id', sa.Integer(), primary_key=True))
    sa.Table('evaluation_templates', metadata, sa.Column('id', sa.BigInteger(), primary_key=True))
    sa.Table(
        'evaluation_template_versions',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
    )
    sa.Table('evaluation_periods', metadata, sa.Column('id', sa.BigInteger(), primary_key=True))
    sa.Table('subjects', metadata, sa.Column('id', sa.BigInteger(), primary_key=True))
    sa.Table('subject_offerings', metadata, sa.Column('id', sa.BigInteger(), primary_key=True))
    sa.Table('template_questions', metadata, sa.Column('id', sa.BigInteger(), primary_key=True))
    sa.Table(
        'evaluation_submissions',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
    )

    metadata.create_all(engine)


def test_historical_evaluation_model_types_match_fk_targets() -> None:
    import_all_models()

    expected_types = {
        ('historical_evaluation_archives', 'id'): sa.BigInteger,
        ('historical_evaluation_archives', 'university_id'): sa.Integer,
        ('historical_evaluation_archives', 'template_id'): sa.BigInteger,
        ('historical_evaluation_archives', 'template_version_id'): sa.BigInteger,
        ('historical_evaluation_archives', 'source_period_id'): sa.BigInteger,
        ('historical_evaluation_archives', 'created_by_user_id'): sa.Integer,
        ('historical_evaluation_records', 'id'): sa.BigInteger,
        ('historical_evaluation_records', 'archive_id'): sa.BigInteger,
        ('historical_evaluation_records', 'student_user_id'): sa.Integer,
        ('historical_evaluation_records', 'faculty_user_id'): sa.Integer,
        ('historical_evaluation_records', 'subject_id'): sa.BigInteger,
        ('historical_evaluation_records', 'subject_offering_id'): sa.BigInteger,
        ('historical_evaluation_records', 'source_submission_id'): sa.BigInteger,
        ('historical_evaluation_sections', 'id'): sa.BigInteger,
        ('historical_evaluation_sections', 'record_id'): sa.BigInteger,
        ('historical_evaluation_open_responses', 'id'): sa.BigInteger,
        ('historical_evaluation_open_responses', 'record_id'): sa.BigInteger,
        ('historical_evaluation_open_responses', 'template_question_id'): sa.BigInteger,
    }

    for (table_name, column_name), expected_type in expected_types.items():
        column = Base.metadata.tables[table_name].c[column_name]
        assert type(column.type) is expected_type


def test_historical_evaluation_migration_declares_matching_column_types(monkeypatch) -> None:
    migration = import_module('apps.backend.alembic.versions.0036_historical_evaluations')
    engine = sa.create_engine('sqlite://')

    captured_tables: dict[str, dict[str, sa.Column]] = {}

    def capture_create_table(name: str, *columns, **kwargs) -> None:
        captured_tables[name] = {
            column.name: column for column in columns if isinstance(column, sa.Column)
        }

    monkeypatch.setattr(migration.op, 'create_table', capture_create_table)
    monkeypatch.setattr(migration.op, 'create_index', lambda *args, **kwargs: None)

    with engine.begin() as connection:
        context = MigrationContext.configure(connection=connection)
        op_obj = Operations(context)
        op_obj._install_proxy()
        try:
            migration.upgrade()
        finally:
            op_obj._remove_proxy()

    expected_types = {
        ('historical_evaluation_archives', 'id'): sa.BigInteger,
        ('historical_evaluation_archives', 'university_id'): sa.Integer,
        ('historical_evaluation_archives', 'template_id'): sa.BigInteger,
        ('historical_evaluation_archives', 'template_version_id'): sa.BigInteger,
        ('historical_evaluation_archives', 'source_period_id'): sa.BigInteger,
        ('historical_evaluation_archives', 'created_by_user_id'): sa.Integer,
        ('historical_evaluation_records', 'id'): sa.BigInteger,
        ('historical_evaluation_records', 'archive_id'): sa.BigInteger,
        ('historical_evaluation_records', 'student_user_id'): sa.Integer,
        ('historical_evaluation_records', 'faculty_user_id'): sa.Integer,
        ('historical_evaluation_records', 'subject_id'): sa.BigInteger,
        ('historical_evaluation_records', 'subject_offering_id'): sa.BigInteger,
        ('historical_evaluation_records', 'source_submission_id'): sa.BigInteger,
        ('historical_evaluation_sections', 'id'): sa.BigInteger,
        ('historical_evaluation_sections', 'record_id'): sa.BigInteger,
    }

    assert set(captured_tables) == {
        'historical_evaluation_archives',
        'historical_evaluation_records',
        'historical_evaluation_sections',
    }
    for (table_name, column_name), expected_type in expected_types.items():
        column = captured_tables[table_name][column_name]
        assert type(column.type) is expected_type


def test_historical_evaluation_migration_creates_and_removes_tables(tmp_path) -> None:
    db_url = f'sqlite:///{tmp_path / "historical_evaluations_migration.db"}'
    engine = sa.create_engine(db_url)

    _create_pre_0036_schema(engine)
    _run_upgrade(engine, 'apps.backend.alembic.versions.0036_historical_evaluations')
    _run_upgrade(engine, 'apps.backend.alembic.versions.0037_hist_eval_contract_align')

    inspector = sa.inspect(engine)
    for table_name in (
        'historical_evaluation_archives',
        'historical_evaluation_records',
        'historical_evaluation_sections',
        'historical_evaluation_open_responses',
    ):
        assert inspector.has_table(table_name), f'{table_name} table missing after upgrade'

    record_columns = {
        column['name'] for column in inspector.get_columns('historical_evaluation_records')
    }
    section_columns = {
        column['name'] for column in inspector.get_columns('historical_evaluation_sections')
    }
    assert 'class_section_label' in record_columns
    assert 'eval_comments' not in record_columns
    assert 'rating_values_csv' in section_columns
    assert 'answers_text' not in section_columns

    _run_downgrade(engine, 'apps.backend.alembic.versions.0037_hist_eval_contract_align')
    _run_downgrade(engine, 'apps.backend.alembic.versions.0036_historical_evaluations')

    inspector = sa.inspect(engine)
    for table_name in (
        'historical_evaluation_archives',
        'historical_evaluation_records',
        'historical_evaluation_sections',
        'historical_evaluation_open_responses',
    ):
        assert not inspector.has_table(table_name), f'{table_name} table not dropped on downgrade'


def test_historical_evaluation_contract_alignment_migration_declares_matching_column_types(
    monkeypatch,
) -> None:
    migration = import_module('apps.backend.alembic.versions.0037_hist_eval_contract_align')
    engine = sa.create_engine('sqlite://')

    created_tables: dict[str, dict[str, sa.Column]] = {}

    def capture_create_table(name: str, *columns, **kwargs) -> None:
        created_tables[name] = {
            column.name: column for column in columns if isinstance(column, sa.Column)
        }

    monkeypatch.setattr(migration.op, 'create_table', capture_create_table)
    monkeypatch.setattr(migration.op, 'create_index', lambda *args, **kwargs: None)
    monkeypatch.setattr(migration.op, 'execute', lambda *args, **kwargs: None)

    class _BatchAlter:
        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def alter_column(self, *args, **kwargs):
            return None

        def drop_column(self, *args, **kwargs):
            return None

        def add_column(self, *args, **kwargs):
            return None

    monkeypatch.setattr(migration.op, 'batch_alter_table', lambda *args, **kwargs: _BatchAlter())

    with engine.begin() as connection:
        context = MigrationContext.configure(connection=connection)
        op_obj = Operations(context)
        op_obj._install_proxy()
        try:
            migration.upgrade()
        finally:
            op_obj._remove_proxy()

    assert set(created_tables) == {'historical_evaluation_open_responses'}
    assert type(created_tables['historical_evaluation_open_responses']['id'].type) is sa.BigInteger
    assert (
        type(created_tables['historical_evaluation_open_responses']['record_id'].type)
        is sa.BigInteger
    )
    assert (
        type(created_tables['historical_evaluation_open_responses']['template_question_id'].type)
        is sa.BigInteger
    )


def test_analysis_scope_rollup_migration_declares_matching_column_types(monkeypatch) -> None:
    migration = import_module('apps.backend.alembic.versions.0040_analysis_scope_rollups')
    engine = sa.create_engine('sqlite://')

    created_tables: dict[str, dict[str, sa.Column]] = {}
    added_archive_columns: dict[str, sa.Column] = {}

    def capture_create_table(name: str, *columns, **kwargs) -> None:
        created_tables[name] = {
            column.name: column for column in columns if isinstance(column, sa.Column)
        }

    class _BatchAlter:
        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def add_column(self, column: sa.Column, *args, **kwargs) -> None:
            added_archive_columns[column.name] = column

        def alter_column(self, *args, **kwargs) -> None:
            return None

    monkeypatch.setattr(migration.op, 'create_table', capture_create_table)
    monkeypatch.setattr(migration.op, 'create_index', lambda *args, **kwargs: None)
    monkeypatch.setattr(migration.op, 'drop_index', lambda *args, **kwargs: None)
    monkeypatch.setattr(migration.op, 'batch_alter_table', lambda *args, **kwargs: _BatchAlter())
    monkeypatch.setattr(migration, '_backfill_analysis_scopes', lambda: None)

    with engine.begin() as connection:
        context = MigrationContext.configure(connection=connection)
        op_obj = Operations(context)
        op_obj._install_proxy()
        try:
            migration.upgrade()
        finally:
            op_obj._remove_proxy()

    assert {
        'evaluation_analysis_scopes',
        'evaluation_analysis_scope_sources',
        'historical_evaluation_analysis_responses',
        'historical_evaluation_analysis_keyphrases',
    }.issubset(created_tables)
    assert type(created_tables['evaluation_analysis_scopes']['id'].type) is sa.BigInteger
    assert type(created_tables['evaluation_analysis_scopes']['university_id'].type) is sa.Integer
    assert (
        type(created_tables['evaluation_analysis_scope_sources']['scope_id'].type) is sa.BigInteger
    )
    assert (
        type(created_tables['evaluation_analysis_scope_sources']['period_id'].type) is sa.BigInteger
    )
    assert (
        type(created_tables['historical_evaluation_analysis_responses']['archive_id'].type)
        is sa.BigInteger
    )
    assert (
        type(created_tables['historical_evaluation_analysis_responses']['faculty_user_id'].type)
        is sa.Integer
    )
    assert (
        type(
            created_tables['historical_evaluation_analysis_keyphrases']['analysis_response_id'].type
        )
        is sa.BigInteger
    )
    assert type(added_archive_columns['assessment_period_label'].type) is sa.String
    assert type(added_archive_columns['unmatched_student_count'].type) is sa.Integer
    assert type(added_archive_columns['analysis_error_summary'].type) is sa.JSON
