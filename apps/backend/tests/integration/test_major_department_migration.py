from __future__ import annotations

import sys
from importlib import import_module
from pathlib import Path

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations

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


def _create_pre_0035_schema(engine: sa.Engine) -> None:
    metadata = sa.MetaData()

    sa.Table('universities', metadata, sa.Column('id', sa.Integer(), primary_key=True))
    sa.Table('users', metadata, sa.Column('id', sa.Integer(), primary_key=True))
    sa.Table(
        'departments',
        metadata,
        sa.Column('id', sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column('university_id', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('short_name', sa.String(length=50), nullable=True),
        sa.Column('parent_department_id', sa.Integer(), nullable=True),
        sa.Column('head_user_id', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['university_id'], ['universities.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['parent_department_id'], ['departments.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['head_user_id'], ['users.id'], ondelete='SET NULL'),
        sa.UniqueConstraint('university_id', 'name', name='uq_departments_university_name'),
    )

    metadata.create_all(engine)


def _seed_pre_0035_departments(engine: sa.Engine) -> None:
    with engine.begin() as connection:
        connection.execute(sa.text('INSERT INTO universities (id) VALUES (1), (2)'))
        connection.execute(
            sa.text(
                """
                INSERT INTO departments (
                    id,
                    university_id,
                    name,
                    short_name,
                    parent_department_id,
                    head_user_id
                )
                VALUES
                    (1, 1, 'College of Computer Studies', 'CCS', NULL, NULL),
                    (2, 1, 'Senior High School Department', 'SHS', NULL, NULL),
                    (3, 2, 'Basic Education Department', 'BED', NULL, NULL)
                """
            )
        )


def test_major_department_migration_backfills_existing_departments(tmp_path) -> None:
    db_url = f'sqlite:///{tmp_path / "major_department_migration.db"}'
    engine = sa.create_engine(db_url)

    _create_pre_0035_schema(engine)
    _seed_pre_0035_departments(engine)
    _run_upgrade(
        engine,
        'apps.backend.alembic.versions.0035_major_department_refactor',
    )

    inspector = sa.inspect(engine)
    assert inspector.has_table('major_departments')
    assert 'major_department_id' in {
        column['name'] for column in inspector.get_columns('departments')
    }
    assert 'parent_department_id' not in {
        column['name'] for column in inspector.get_columns('departments')
    }
    assert 'uq_departments_university_name' not in {
        constraint['name']
        for constraint in inspector.get_unique_constraints('departments')
        if constraint.get('name')
    }

    with engine.begin() as connection:
        major_departments = (
            connection.execute(
                sa.text(
                    """
                SELECT university_id, name, code
                FROM major_departments
                ORDER BY university_id, id
                """
                )
            )
            .mappings()
            .all()
        )
        assert major_departments == [
            {'university_id': 1, 'name': 'College', 'code': 'COL'},
            {'university_id': 1, 'name': 'Senior High School', 'code': 'SHS'},
            {'university_id': 1, 'name': 'Basic Education', 'code': 'BAS'},
            {'university_id': 2, 'name': 'College', 'code': 'COL'},
            {'university_id': 2, 'name': 'Senior High School', 'code': 'SHS'},
            {'university_id': 2, 'name': 'Basic Education', 'code': 'BAS'},
        ]

        mapped_departments = (
            connection.execute(
                sa.text(
                    """
                SELECT d.name AS department_name, md.code AS major_code
                FROM departments AS d
                JOIN major_departments AS md ON md.id = d.major_department_id
                ORDER BY d.id
                """
                )
            )
            .mappings()
            .all()
        )
        assert mapped_departments == [
            {'department_name': 'College of Computer Studies', 'major_code': 'COL'},
            {'department_name': 'Senior High School Department', 'major_code': 'SHS'},
            {'department_name': 'Basic Education Department', 'major_code': 'BAS'},
        ]

        college_major_department_id = connection.execute(
            sa.text(
                """
                SELECT id
                FROM major_departments
                WHERE university_id = 1 AND code = 'COL'
                """
            )
        ).scalar_one()
        connection.execute(
            sa.text(
                """
                INSERT INTO departments (
                    university_id,
                    major_department_id,
                    name,
                    short_name
                )
                VALUES (:university_id, :major_department_id, :name, :short_name)
                """
            ),
            {
                'university_id': 1,
                'major_department_id': int(college_major_department_id),
                'name': 'College of Computer Studies',
                'short_name': 'CCS-2',
            },
        )
        duplicate_count = connection.execute(
            sa.text(
                """
                SELECT COUNT(*)
                FROM departments
                WHERE university_id = 1 AND name = 'College of Computer Studies'
                """
            )
        ).scalar_one()
        assert int(duplicate_count) == 2
