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

    inspector = sa.inspect(engine)
    for table_name in (
        'historical_evaluation_archives',
        'historical_evaluation_records',
        'historical_evaluation_sections',
    ):
        assert inspector.has_table(table_name), f'{table_name} table missing after upgrade'

    _run_downgrade(engine, 'apps.backend.alembic.versions.0036_historical_evaluations')

    inspector = sa.inspect(engine)
    for table_name in (
        'historical_evaluation_archives',
        'historical_evaluation_records',
        'historical_evaluation_sections',
    ):
        assert not inspector.has_table(table_name), f'{table_name} table not dropped on downgrade'
