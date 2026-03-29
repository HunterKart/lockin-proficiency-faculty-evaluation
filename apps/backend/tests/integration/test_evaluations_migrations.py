from __future__ import annotations

import sys
from importlib import import_module
from pathlib import Path

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from app.models.university import University
from app.models.user import User

EXPECTED_TABLES = [
    'evaluation_templates',
    'evaluation_template_versions',
    'template_criteria',
    'template_questions',
    'evaluation_periods',
    'evaluation_period_templates',
    'evaluation_tasks',
    'evaluation_submissions',
    'evaluation_submission_items',
    'evaluation_submission_flags',
]


def test_evaluation_migration_creates_and_removes_tables(tmp_path) -> None:
    db_url = f'sqlite:///{tmp_path / "eval_migration.db"}'

    engine = sa.create_engine(db_url)
    migration = import_module(
        'apps.backend.alembic.versions.1583140889df_0022_evaluation_lifecycle'
    )

    # Create prerequisite tables (universities, users) referenced by evaluation schema.
    University.__table__.create(bind=engine)
    User.__table__.create(bind=engine)

    with engine.begin() as connection:
        context = MigrationContext.configure(connection=connection)
        op_obj = Operations(context)
        op_obj._install_proxy()
        try:
            migration.upgrade()
        finally:
            op_obj._remove_proxy()

    inspector = sa.inspect(engine)
    for table in EXPECTED_TABLES:
        assert inspector.has_table(table), f'{table} table missing after upgrade'

    with engine.begin() as connection:
        context = MigrationContext.configure(connection=connection)
        op_obj = Operations(context)
        op_obj._install_proxy()
        try:
            migration.downgrade()
        finally:
            op_obj._remove_proxy()

    inspector = sa.inspect(engine)
    for table in EXPECTED_TABLES:
        assert not inspector.has_table(table), f'{table} table not dropped on downgrade'


ROOT = Path(__file__).resolve().parents[4]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
