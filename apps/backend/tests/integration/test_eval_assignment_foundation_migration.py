from __future__ import annotations

import json
import sys
from datetime import UTC, date, datetime, timedelta
from importlib import import_module
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations

ROOT = Path(__file__).resolve().parents[4]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def _load_migration(module_name: str):
    return import_module(module_name)


def _sqlite_datetime(value: datetime) -> str:
    return value.isoformat(sep=' ')


def _run_upgrade(engine: sa.Engine, module_name: str) -> None:
    migration = _load_migration(module_name)
    with engine.begin() as connection:
        context = MigrationContext.configure(connection=connection)
        op_obj = Operations(context)
        op_obj._install_proxy()
        try:
            migration.upgrade()
        finally:
            op_obj._remove_proxy()


def _create_0030_helper_schema(engine: sa.Engine) -> None:
    metadata = sa.MetaData()
    sql_big_int = sa.BigInteger().with_variant(sa.Integer(), 'sqlite')

    sa.Table('universities', metadata, sa.Column('id', sa.Integer(), primary_key=True))
    sa.Table('departments', metadata, sa.Column('id', sa.Integer(), primary_key=True))
    sa.Table('users', metadata, sa.Column('id', sa.Integer(), primary_key=True))
    sa.Table('modalities', metadata, sa.Column('id', sql_big_int, primary_key=True))
    sa.Table(
        'school_years',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True, autoincrement=True),
        sa.Column('university_id', sa.Integer(), nullable=True),
        sa.Column('year_start', sa.SmallInteger(), nullable=False),
        sa.Column('year_end', sa.SmallInteger(), nullable=False),
        sa.Column('is_active', sa.Boolean(), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.UniqueConstraint(
            'university_id',
            'year_start',
            'year_end',
            name='uq_school_year_university',
        ),
    )
    sa.Table(
        'school_terms',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True),
        sa.Column('school_year_id', sql_big_int, nullable=False),
        sa.Column('university_id', sa.Integer(), nullable=True),
        sa.Column('semester', sa.String(length=32), nullable=False),
    )
    sa.Table(
        'evaluation_periods',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True),
        sa.Column('university_id', sa.Integer(), nullable=False),
        sa.Column('term_id', sql_big_int, nullable=False),
        sa.Column('modality_id', sql_big_int, nullable=False),
        sa.Column('assessment_period', sa.String(length=32), nullable=False),
        sa.Column('state', sa.String(length=32), nullable=False),
        sa.Column('start_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('end_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('template_mode', sa.String(length=32), nullable=True),
        sa.Column('summary_snapshot', sa.JSON(), nullable=True),
    )
    sa.Table(
        'evaluation_templates',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('intended_evaluator', sa.String(length=32), nullable=False),
        sa.Column('likert_scale', sa.String(length=32), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
    )
    sa.Table(
        'evaluation_template_versions',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True, autoincrement=True),
        sa.Column('template_id', sql_big_int, nullable=False),
        sa.Column('version_number', sa.Integer(), nullable=False),
        sa.Column('payload', sa.JSON(), nullable=False),
        sa.UniqueConstraint(
            'template_id',
            'version_number',
            name='uq_template_versions_template',
        ),
    )
    sa.Table(
        'template_criteria',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True),
        sa.Column('template_id', sql_big_int, nullable=False),
        sa.Column('order_index', sa.Integer(), nullable=False),
        sa.Column('title', sa.String(length=255), nullable=False),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('weight_pct', sa.Numeric(5, 2), nullable=False),
    )
    sa.Table(
        'template_questions',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True),
        sa.Column('template_id', sql_big_int, nullable=False),
        sa.Column('criterion_id', sql_big_int, nullable=True),
        sa.Column('type', sa.String(length=32), nullable=False),
        sa.Column('prompt', sa.Text(), nullable=False),
        sa.Column('placeholder', sa.String(length=255), nullable=True),
        sa.Column('is_required', sa.Boolean(), nullable=False),
        sa.Column('order_index', sa.Integer(), nullable=False),
    )
    sa.Table(
        'evaluation_period_templates',
        metadata,
        sa.Column('period_id', sql_big_int, nullable=False),
        sa.Column('template_id', sql_big_int, nullable=False),
        sa.Column('evaluator_role', sa.String(length=32), nullable=False),
        sa.Column('assigned_state', sa.String(length=32), nullable=False),
        sa.Column('assigned_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('released_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('assigned_by', sa.Integer(), nullable=False),
        sa.Column('template_version_id', sql_big_int, nullable=True),
        sa.PrimaryKeyConstraint(
            'period_id',
            'evaluator_role',
            name='pk_evaluation_period_templates',
        ),
    )

    metadata.create_all(engine)


def _seed_0030_helper_state(engine: sa.Engine) -> None:
    current_year = date.today().year
    start_at = datetime.now(tz=UTC) + timedelta(days=14)
    end_at = start_at + timedelta(days=7)

    with engine.begin() as connection:
        connection.execute(
            sa.text(
                """
                INSERT INTO universities (id) VALUES (1)
                """
            )
        )
        connection.execute(sa.text('INSERT INTO departments (id) VALUES (1)'))
        connection.execute(sa.text('INSERT INTO users (id) VALUES (1)'))
        connection.execute(sa.text('INSERT INTO modalities (id) VALUES (1)'))
        connection.execute(
            sa.text(
                """
                INSERT INTO school_years (
                    id,
                    university_id,
                    year_start,
                    year_end,
                    is_active,
                    version
                )
                VALUES (1, NULL, :year_start, :year_end, 1, 1)
                """
            ),
            {
                'year_start': current_year,
                'year_end': current_year + 1,
            },
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO school_terms (
                    id,
                    school_year_id,
                    university_id,
                    semester
                )
                VALUES (1, 1, NULL, '1st Semester')
                """
            )
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO evaluation_templates (
                    id,
                    name,
                    intended_evaluator,
                    likert_scale,
                    version
                )
                VALUES (101, 'Shared Template', 'shared', '4_point', 7)
                """
            )
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO evaluation_periods (
                    id,
                    university_id,
                    term_id,
                    modality_id,
                    assessment_period,
                    state,
                    start_at,
                    end_at,
                    template_mode,
                    summary_snapshot
                )
                VALUES (
                    501,
                    1,
                    1,
                    1,
                    'midterm',
                    'scheduled',
                    :start_at,
                    :end_at,
                    NULL,
                    NULL
                )
                """
            ),
            {
                'start_at': _sqlite_datetime(start_at),
                'end_at': _sqlite_datetime(end_at),
            },
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO evaluation_period_templates (
                    period_id,
                    template_id,
                    evaluator_role,
                    assigned_state,
                    assigned_at,
                    released_at,
                    assigned_by,
                    template_version_id
                )
                VALUES (
                    501,
                    101,
                    'shared',
                    'scheduled',
                    :assigned_at,
                    NULL,
                    1,
                    NULL
                )
                """
            ),
            {'assigned_at': _sqlite_datetime(start_at)},
        )


def _create_post_0030_schema(engine: sa.Engine) -> None:
    metadata = sa.MetaData()

    sa.Table('universities', metadata, sa.Column('id', sa.Integer(), primary_key=True))
    sa.Table('departments', metadata, sa.Column('id', sa.Integer(), primary_key=True))
    sa.Table('users', metadata, sa.Column('id', sa.Integer(), primary_key=True))
    sa.Table('modalities', metadata, sa.Column('id', sa.BigInteger(), primary_key=True))
    sa.Table(
        'school_years',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
        sa.Column('university_id', sa.Integer(), nullable=True),
        sa.Column('year_start', sa.SmallInteger(), nullable=False),
        sa.Column('year_end', sa.SmallInteger(), nullable=False),
        sa.Column('is_active', sa.Boolean(), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
    )
    sa.Table(
        'evaluation_periods',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
        sa.Column('university_id', sa.Integer(), nullable=False),
        sa.Column('term_id', sa.BigInteger(), nullable=False),
        sa.Column('modality_id', sa.BigInteger(), nullable=False),
        sa.Column('assessment_period', sa.String(length=32), nullable=False),
        sa.Column('state', sa.String(length=32), nullable=False),
        sa.Column('start_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('end_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('template_mode', sa.String(length=32), nullable=False),
        sa.Column('notification_enabled', sa.Boolean(), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('summary_snapshot', sa.JSON(), nullable=True),
    )
    sa.Table(
        'evaluation_templates',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('intended_evaluator', sa.String(length=32), nullable=False),
    )
    sa.Table(
        'evaluation_template_versions',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
        sa.Column('template_id', sa.BigInteger(), nullable=False),
        sa.Column('version_number', sa.Integer(), nullable=False),
        sa.Column('payload', sa.JSON(), nullable=False),
    )
    sa.Table(
        'evaluation_period_templates',
        metadata,
        sa.Column('period_id', sa.BigInteger(), nullable=False),
        sa.Column('template_id', sa.BigInteger(), nullable=False),
        sa.Column('template_version_id', sa.BigInteger(), nullable=False),
        sa.Column('evaluator_role', sa.String(length=32), nullable=False),
    )
    sa.Table(
        'subjects',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
        sa.Column('university_id', sa.Integer(), nullable=False),
        sa.Column('department_id', sa.Integer(), nullable=False),
        sa.Column('edp_code', sa.String(length=50), nullable=False),
        sa.Column('subject_name_abbreviated', sa.String(length=50), nullable=False),
        sa.Column('subject_type', sa.String(length=32), nullable=False),
    )
    sa.Table(
        'subject_offerings',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
        sa.Column('university_id', sa.Integer(), nullable=False),
        sa.Column('subject_id', sa.BigInteger(), nullable=False),
        sa.Column('faculty_id', sa.Integer(), nullable=False),
        sa.Column('school_term_id', sa.BigInteger(), nullable=False),
        sa.Column('modality_id', sa.BigInteger(), nullable=True),
        sa.Index(
            'ix_subject_offerings_assignment_lookup',
            'university_id',
            'school_term_id',
            'modality_id',
        ),
        sa.Index(
            'ix_subject_offerings_faculty_term',
            'faculty_id',
            'school_term_id',
        ),
    )
    sa.Table(
        'enrollments',
        metadata,
        sa.Column('id', sa.BigInteger(), primary_key=True),
        sa.Column('university_id', sa.Integer(), nullable=False),
        sa.Column('student_id', sa.Integer(), nullable=False),
        sa.Column('subject_offering_id', sa.BigInteger(), nullable=False),
        sa.Index('ix_enrollments_university_student', 'university_id', 'student_id'),
        sa.Index('ix_enrollments_subject_offering_id', 'subject_offering_id'),
    )

    metadata.create_all(engine)


def _create_pre_0033_execution_schema(engine: sa.Engine) -> None:
    metadata = sa.MetaData()
    sql_big_int = sa.BigInteger().with_variant(sa.Integer(), 'sqlite')

    sa.Table('universities', metadata, sa.Column('id', sa.Integer(), primary_key=True))
    sa.Table('departments', metadata, sa.Column('id', sa.Integer(), primary_key=True))
    sa.Table('users', metadata, sa.Column('id', sa.Integer(), primary_key=True))
    sa.Table('modalities', metadata, sa.Column('id', sql_big_int, primary_key=True))
    sa.Table('school_years', metadata, sa.Column('id', sql_big_int, primary_key=True))
    sa.Table(
        'school_terms',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True),
        sa.Column('school_year_id', sql_big_int, nullable=False),
        sa.Column('university_id', sa.Integer(), nullable=True),
        sa.Column('semester', sa.String(length=32), nullable=False),
    )
    sa.Table(
        'subjects',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True),
        sa.Column('university_id', sa.Integer(), nullable=False),
        sa.Column('department_id', sa.Integer(), nullable=False),
        sa.Column('edp_code', sa.String(length=50), nullable=False),
        sa.Column('subject_name_abbreviated', sa.String(length=50), nullable=False),
        sa.Column('subject_full_name', sa.String(length=255), nullable=True),
        sa.Column('subject_type', sa.String(length=32), nullable=False),
        sa.UniqueConstraint(
            'university_id',
            'edp_code',
            name='uq_subjects_university_edp_code',
        ),
    )
    sa.Table(
        'subject_offerings',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True),
        sa.Column('university_id', sa.Integer(), nullable=False),
        sa.Column('subject_id', sql_big_int, nullable=False),
        sa.Column('faculty_id', sa.Integer(), nullable=False),
        sa.Column('school_term_id', sql_big_int, nullable=False),
        sa.Column('modality_id', sql_big_int, nullable=True),
    )
    sa.Table(
        'enrollments',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True),
        sa.Column('university_id', sa.Integer(), nullable=False),
        sa.Column('student_id', sa.Integer(), nullable=False),
        sa.Column('subject_offering_id', sql_big_int, nullable=False),
    )
    sa.Table(
        'evaluation_periods',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True),
        sa.Column('university_id', sa.Integer(), nullable=False),
        sa.Column('term_id', sql_big_int, nullable=False),
        sa.Column('modality_id', sql_big_int, nullable=False),
    )
    sa.Table(
        'evaluation_tasks',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True),
        sa.Column('period_id', sql_big_int, nullable=False),
        sa.Column('template_id', sql_big_int, nullable=False),
        sa.Column('template_version_id', sql_big_int, nullable=False),
        sa.Column('evaluator_id', sa.Integer(), nullable=False),
        sa.Column('evaluator_role', sa.String(length=32), nullable=False),
        sa.Column('faculty_id', sql_big_int, nullable=False),
        sa.Column('subject_id', sql_big_int, nullable=True),
        sa.Column('status', sa.String(length=32), nullable=False),
        sa.Column('due_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('started_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('submitted_at', sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint(
            'period_id',
            'evaluator_id',
            'faculty_id',
            'subject_id',
            'evaluator_role',
            name='uq_evaluation_tasks_assignment',
        ),
    )
    sa.Table(
        'evaluation_submissions',
        metadata,
        sa.Column('id', sql_big_int, primary_key=True),
        sa.Column('task_id', sql_big_int, nullable=False),
        sa.Column('template_version_id', sql_big_int, nullable=False),
        sa.Column('period_id', sql_big_int, nullable=False),
        sa.Column('evaluator_id', sa.Integer(), nullable=False),
        sa.Column('evaluator_role', sa.String(length=32), nullable=False),
        sa.Column('faculty_id', sql_big_int, nullable=False),
        sa.Column('subject_id', sql_big_int, nullable=True),
        sa.Column('submitted_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('task_id', name='uq_evaluation_submissions_task'),
    )

    metadata.create_all(engine)


def _seed_pre_0033_execution_state(engine: sa.Engine) -> None:
    current_time = datetime.now(tz=UTC)

    with engine.begin() as connection:
        connection.execute(sa.text('INSERT INTO universities (id) VALUES (1)'))
        connection.execute(sa.text('INSERT INTO departments (id) VALUES (1)'))
        connection.execute(sa.text('INSERT INTO users (id) VALUES (101), (102), (103)'))
        connection.execute(sa.text('INSERT INTO modalities (id) VALUES (1)'))
        connection.execute(sa.text('INSERT INTO school_years (id) VALUES (1)'))
        connection.execute(
            sa.text(
                """
                INSERT INTO school_terms (id, school_year_id, university_id, semester)
                VALUES (1, 1, 1, '1st Semester')
                """
            )
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO subjects (
                    id,
                    university_id,
                    department_id,
                    edp_code,
                    subject_name_abbreviated,
                    subject_full_name,
                    subject_type
                )
                VALUES
                    (201, 1, 1, 'SINGLE-101', 'SINGLE101', 'Single Offering Subject', 'Standard'),
                    (202, 1, 1, 'MULTI-201', 'MULTI201', 'Multi Offering Subject', 'Lab')
                """
            )
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO subject_offerings (
                    id,
                    university_id,
                    subject_id,
                    faculty_id,
                    school_term_id,
                    modality_id
                )
                VALUES
                    (301, 1, 201, 101, 1, 1),
                    (302, 1, 202, 101, 1, 1),
                    (303, 1, 202, 101, 1, 1)
                """
            )
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO enrollments (id, university_id, student_id, subject_offering_id)
                VALUES (401, 1, 102, 301)
                """
            )
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO evaluation_periods (id, university_id, term_id, modality_id)
                VALUES (501, 1, 1, 1)
                """
            )
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO evaluation_tasks (
                    id,
                    period_id,
                    template_id,
                    template_version_id,
                    evaluator_id,
                    evaluator_role,
                    faculty_id,
                    subject_id,
                    status,
                    due_at
                )
                VALUES
                    (601, 501, 1, 1, 102, 'student', 101, 201, 'pending', :due_at),
                    (602, 501, 1, 1, 103, 'department_head', 101, NULL, 'pending', :due_at)
                """
            ),
            {'due_at': _sqlite_datetime(current_time + timedelta(days=7))},
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO evaluation_submissions (
                    id,
                    task_id,
                    template_version_id,
                    period_id,
                    evaluator_id,
                    evaluator_role,
                    faculty_id,
                    subject_id,
                    submitted_at
                )
                VALUES (701, 601, 1, 501, 102, 'student', 101, 201, :submitted_at)
                """
            ),
            {'submitted_at': _sqlite_datetime(current_time)},
        )


def _seed_post_0030_state(
    engine: sa.Engine,
    *,
    assessment_period: str,
    current_tenant_active: bool = True,
) -> None:
    current_year = date.today().year
    start_at = datetime.now(tz=UTC) + timedelta(days=14)
    end_at = start_at + timedelta(days=7)

    with engine.begin() as connection:
        connection.execute(sa.text('INSERT INTO universities (id) VALUES (1)'))
        connection.execute(
            sa.text(
                """
                INSERT INTO school_years (
                    id,
                    university_id,
                    year_start,
                    year_end,
                    is_active,
                    version
                )
                VALUES
                    (1, NULL, :past_start, :past_end, 1, 1),
                    (2, NULL, :current_start, :current_end, 1, 1),
                    (11, 1, :past_start, :past_end, 1, 1),
                    (12, 1, :current_start, :current_end, :current_tenant_active, 1)
                """
            ),
            {
                'past_start': current_year - 3,
                'past_end': current_year - 2,
                'current_start': current_year,
                'current_end': current_year + 1,
                'current_tenant_active': int(current_tenant_active),
            },
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO evaluation_templates (id, name, intended_evaluator)
                VALUES
                    (101, 'Student Template', 'student'),
                    (102, 'Department Template', 'department_head')
                """
            )
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO evaluation_template_versions (id, template_id, version_number, payload)
                VALUES
                    (201, 101, 3, '{"name": "Student Template"}'),
                    (202, 102, 4, '{"name": "Department Template"}')
                """
            )
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO evaluation_periods (
                    id,
                    university_id,
                    term_id,
                    modality_id,
                    assessment_period,
                    state,
                    start_at,
                    end_at,
                    template_mode,
                    notification_enabled,
                    version,
                    summary_snapshot
                )
                VALUES (
                    501,
                    1,
                    4,
                    2,
                    :assessment_period,
                    'scheduled',
                    :start_at,
                    :end_at,
                    'separate',
                    1,
                    1,
                    '{"existing_key": "keep-me"}'
                )
                """
            ),
            {
                'assessment_period': assessment_period,
                'start_at': _sqlite_datetime(start_at),
                'end_at': _sqlite_datetime(end_at),
            },
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO evaluation_period_templates (
                    period_id,
                    template_id,
                    template_version_id,
                    evaluator_role
                )
                VALUES
                    (501, 101, 201, 'student'),
                    (501, 102, 202, 'department_head')
                """
            )
        )


def test_eval_assignment_module_helper_backfills_shared_bindings_and_template_versions() -> None:
    migration = _load_migration('apps.backend.alembic.versions.0030_eval_assignment_module')
    engine = sa.create_engine('sqlite:///:memory:')
    _create_0030_helper_schema(engine)
    _seed_0030_helper_state(engine)

    periods_table = migration._table(
        'evaluation_periods',
        sa.Column('id', sa.BigInteger()),
        sa.Column('template_mode', sa.String(length=32)),
    )
    period_templates_table = migration._table(
        'evaluation_period_templates',
        sa.Column('period_id', sa.BigInteger()),
        sa.Column('template_id', sa.BigInteger()),
        sa.Column('evaluator_role', sa.String(length=32)),
        sa.Column('assigned_state', sa.String(length=32)),
        sa.Column('assigned_at', sa.DateTime(timezone=True)),
        sa.Column('released_at', sa.DateTime(timezone=True)),
        sa.Column('assigned_by', sa.Integer()),
        sa.Column('template_version_id', sa.BigInteger()),
    )
    evaluation_templates_table = migration._table(
        'evaluation_templates',
        sa.Column('id', sa.BigInteger()),
        sa.Column('name', sa.String(length=255)),
        sa.Column('intended_evaluator', sa.String(length=32)),
        sa.Column('likert_scale', sa.String(length=32)),
        sa.Column('version', sa.Integer()),
    )
    template_versions_table = migration._table(
        'evaluation_template_versions',
        sa.Column('id', sa.BigInteger()),
        sa.Column('template_id', sa.BigInteger()),
        sa.Column('version_number', sa.Integer()),
        sa.Column('payload', sa.JSON()),
    )
    template_criteria_table = migration._table(
        'template_criteria',
        sa.Column('id', sa.BigInteger()),
        sa.Column('template_id', sa.BigInteger()),
        sa.Column('order_index', sa.Integer()),
        sa.Column('title', sa.String(length=255)),
        sa.Column('description', sa.Text()),
        sa.Column('weight_pct', sa.Numeric(5, 2)),
    )
    template_questions_table = migration._table(
        'template_questions',
        sa.Column('id', sa.BigInteger()),
        sa.Column('template_id', sa.BigInteger()),
        sa.Column('criterion_id', sa.BigInteger()),
        sa.Column('type', sa.String(length=32)),
        sa.Column('prompt', sa.Text()),
        sa.Column('placeholder', sa.String(length=255)),
        sa.Column('is_required', sa.Boolean()),
        sa.Column('order_index', sa.Integer()),
    )

    with engine.begin() as connection:
        migration._backfill_template_modes(
            connection,
            periods_table=periods_table,
            period_templates_table=period_templates_table,
        )
        migration._normalize_shared_template_bindings(
            connection,
            periods_table=periods_table,
            period_templates_table=period_templates_table,
        )
        version_ids_by_template = migration._ensure_current_template_versions(
            connection,
            evaluation_templates_table=evaluation_templates_table,
            template_criteria_table=template_criteria_table,
            template_questions_table=template_questions_table,
            template_versions_table=template_versions_table,
            period_templates_table=period_templates_table,
        )
        migration._backfill_template_version_ids(
            connection,
            period_templates_table=period_templates_table,
            template_version_ids_by_template=version_ids_by_template,
        )

    with engine.connect() as connection:
        template_version_rows = (
            connection.execute(
                sa.text(
                    """
                    SELECT id, template_id, version_number
                    FROM evaluation_template_versions
                    """
                )
            )
            .mappings()
            .all()
        )
        assert len(template_version_rows) == 1
        template_version_id = int(template_version_rows[0]['id'])
        assert template_version_rows[0]['template_id'] == 101
        assert template_version_rows[0]['version_number'] == 7

        period_template_rows = (
            connection.execute(
                sa.text(
                    """
                    SELECT
                        evaluator_role,
                        template_id,
                        template_version_id,
                        assigned_state,
                        assigned_by
                    FROM evaluation_period_templates
                    WHERE period_id = 501
                    ORDER BY evaluator_role
                    """
                )
            )
            .mappings()
            .all()
        )
        assert period_template_rows == [
            {
                'evaluator_role': 'department_head',
                'template_id': 101,
                'template_version_id': template_version_id,
                'assigned_state': 'scheduled',
                'assigned_by': 1,
            },
            {
                'evaluator_role': 'student',
                'template_id': 101,
                'template_version_id': template_version_id,
                'assigned_state': 'scheduled',
                'assigned_by': 1,
            },
        ]


def test_eval_assignment_module_helper_seeds_tenant_school_years_with_lookup_id() -> None:
    migration = _load_migration('apps.backend.alembic.versions.0030_eval_assignment_module')
    engine = sa.create_engine('sqlite:///:memory:')
    _create_0030_helper_schema(engine)
    _seed_0030_helper_state(engine)

    school_years_table = migration._table(
        'school_years',
        sa.Column('id', sa.BigInteger()),
        sa.Column('university_id', sa.Integer()),
        sa.Column('year_start', sa.SmallInteger()),
        sa.Column('year_end', sa.SmallInteger()),
        sa.Column('is_active', sa.Boolean()),
        sa.Column('version', sa.Integer()),
    )
    school_terms_table = migration._table(
        'school_terms',
        sa.Column('id', sa.BigInteger()),
        sa.Column('school_year_id', sa.BigInteger()),
        sa.Column('university_id', sa.Integer()),
        sa.Column('semester', sa.String(length=32)),
    )
    universities_table = migration._table('universities', sa.Column('id', sa.Integer()))

    with engine.begin() as connection:
        migration._seed_tenant_school_years(
            connection,
            school_years_table=school_years_table,
            school_terms_table=school_terms_table,
            universities_table=universities_table,
        )

    with engine.connect() as connection:
        tenant_school_year = (
            connection.execute(
                sa.text(
                    """
                    SELECT id, university_id, year_start, year_end, is_active, version
                    FROM school_years
                    WHERE university_id = 1
                    """
                )
            )
            .mappings()
            .one()
        )
        tenant_school_year_id = int(tenant_school_year['id'])
        assert tenant_school_year['is_active'] == 1
        assert tenant_school_year['version'] == 1

        tenant_terms = (
            connection.execute(
                sa.text(
                    """
                    SELECT school_year_id, university_id, semester
                    FROM school_terms
                    WHERE university_id = 1
                    """
                )
            )
            .mappings()
            .all()
        )
        assert tenant_terms == [
            {
                'school_year_id': tenant_school_year_id,
                'university_id': 1,
                'semester': '1st Semester',
            }
        ]


def test_eval_assignment_guardrails_upgrade_normalizes_and_backfills(tmp_path) -> None:
    db_url = f'sqlite:///{tmp_path / "eval_assignment_guardrails.db"}'
    engine = sa.create_engine(db_url)
    _create_post_0030_schema(engine)
    _seed_post_0030_state(engine, assessment_period=' MIDTERM ')

    _run_upgrade(
        engine,
        'apps.backend.alembic.versions.0031_eval_assignment_guardrails',
    )

    with engine.connect() as connection:
        period_row = (
            connection.execute(
                sa.text(
                    """
                SELECT assessment_period, summary_snapshot
                FROM evaluation_periods
                WHERE id = 501
                """
                )
            )
            .mappings()
            .one()
        )
        assert period_row['assessment_period'] == 'midterm'
        snapshot = period_row['summary_snapshot']
        if isinstance(snapshot, str):
            snapshot = json.loads(snapshot)
        assert snapshot['existing_key'] == 'keep-me'
        assert snapshot['assessment_period'] == 'midterm'
        assert snapshot['assessment_period_label'] == 'Midterm'
        assert snapshot['template_mode'] == 'separate'
        assert snapshot['template_setup']['student_template']['template_version_id'] == 201
        assert snapshot['template_setup']['student_template']['template_version_number'] == 3
        assert snapshot['template_setup']['student_template']['legacy_backfill_used'] is True
        assert (
            snapshot['template_setup']['department_head_template']['legacy_backfill_used'] is True
        )

        school_year_rows = (
            connection.execute(
                sa.text(
                    """
                SELECT id, is_active
                FROM school_years
                WHERE id IN (11, 12)
                ORDER BY id
                """
                )
            )
            .mappings()
            .all()
        )
        assert {int(row['id']): bool(row['is_active']) for row in school_year_rows} == {
            11: False,
            12: True,
        }

    inspector = sa.inspect(engine)
    assert inspector.has_table('subjects')
    assert inspector.has_table('subject_offerings')
    assert inspector.has_table('enrollments')
    assert {index['name'] for index in inspector.get_indexes('subject_offerings')} >= {
        'ix_subject_offerings_assignment_lookup',
        'ix_subject_offerings_faculty_term',
    }
    assert {index['name'] for index in inspector.get_indexes('enrollments')} >= {
        'ix_enrollments_university_student',
        'ix_enrollments_subject_offering_id',
    }

    with pytest.raises(sa.exc.IntegrityError):
        with engine.begin() as connection:
            connection.execute(
                sa.text(
                    """
                    INSERT INTO evaluation_periods (
                        id,
                        university_id,
                        term_id,
                        modality_id,
                        assessment_period,
                        state,
                        start_at,
                        end_at,
                        template_mode,
                        notification_enabled,
                        version
                    )
                    VALUES (
                        999,
                        1,
                        4,
                        2,
                        'prelim',
                        'scheduled',
                        :start_at,
                        :end_at,
                        'separate',
                        1,
                        1
                    )
                    """
                ),
                {
                    'start_at': _sqlite_datetime(datetime.now(tz=UTC) + timedelta(days=30)),
                    'end_at': _sqlite_datetime(datetime.now(tz=UTC) + timedelta(days=37)),
                },
            )


def test_eval_assignment_guardrails_upgrade_rejects_unsupported_legacy_periods(
    tmp_path,
) -> None:
    db_url = f'sqlite:///{tmp_path / "eval_assignment_guardrails_invalid.db"}'
    engine = sa.create_engine(db_url)
    _create_post_0030_schema(engine)
    _seed_post_0030_state(engine, assessment_period='Prelim')

    with pytest.raises(RuntimeError, match='Unsupported legacy assessment_period value'):
        _run_upgrade(
            engine,
            'apps.backend.alembic.versions.0031_eval_assignment_guardrails',
        )


def test_eval_assignment_guardrails_preserves_inactive_current_tenant_years(
    tmp_path,
) -> None:
    db_url = f'sqlite:///{tmp_path / "eval_assignment_guardrails_inactive_current.db"}'
    engine = sa.create_engine(db_url)
    _create_post_0030_schema(engine)
    _seed_post_0030_state(
        engine,
        assessment_period='midterm',
        current_tenant_active=False,
    )

    _run_upgrade(
        engine,
        'apps.backend.alembic.versions.0031_eval_assignment_guardrails',
    )

    with engine.connect() as connection:
        school_year_rows = (
            connection.execute(
                sa.text(
                    """
                    SELECT id, is_active
                    FROM school_years
                    WHERE id IN (11, 12)
                    ORDER BY id
                    """
                )
            )
            .mappings()
            .all()
        )

    assert {int(row['id']): bool(row['is_active']) for row in school_year_rows} == {
        11: False,
        12: False,
    }


def test_eval_execution_foundation_upgrade_backfills_offering_subject_metadata(
    tmp_path,
) -> None:
    db_url = f'sqlite:///{tmp_path / "eval_execution_foundation.db"}'
    engine = sa.create_engine(db_url)
    _create_pre_0033_execution_schema(engine)
    _seed_pre_0033_execution_state(engine)

    _run_upgrade(
        engine,
        'apps.backend.alembic.versions.0033_eval_execution_foundation',
    )

    with engine.connect() as connection:
        offering_rows = (
            connection.execute(
                sa.text(
                    """
                    SELECT id, subject_id, edp_code, subject_type
                    FROM subject_offerings
                    ORDER BY id
                    """
                )
            )
            .mappings()
            .all()
        )
        task_row = (
            connection.execute(
                sa.text(
                    """
                    SELECT identity_key, subject_offering_id
                    FROM evaluation_tasks
                    WHERE id = 601
                    """
                )
            )
            .mappings()
            .one()
        )
        submission_row = (
            connection.execute(
                sa.text(
                    """
                    SELECT subject_offering_id
                    FROM evaluation_submissions
                    WHERE id = 701
                    """
                )
            )
            .mappings()
            .one()
        )

    assert offering_rows == [
        {
            'id': 301,
            'subject_id': 201,
            'edp_code': 'SINGLE-101',
            'subject_type': 'Standard',
        },
        {
            'id': 302,
            'subject_id': 202,
            'edp_code': None,
            'subject_type': 'Lab',
        },
        {
            'id': 303,
            'subject_id': 202,
            'edp_code': None,
            'subject_type': 'Lab',
        },
    ]
    assert task_row == {
        'identity_key': 'subject_offering:301',
        'subject_offering_id': 301,
    }
    assert submission_row == {'subject_offering_id': 301}


def test_subject_offering_cutover_upgrade_requires_complete_offering_owned_metadata(
    tmp_path,
) -> None:
    db_url = f'sqlite:///{tmp_path / "subject_offering_cutover_blocked.db"}'
    engine = sa.create_engine(db_url)
    _create_pre_0033_execution_schema(engine)
    _seed_pre_0033_execution_state(engine)

    _run_upgrade(
        engine,
        'apps.backend.alembic.versions.0033_eval_execution_foundation',
    )

    with pytest.raises(RuntimeError, match='requires offering-owned edp_code and subject_type'):
        _run_upgrade(
            engine,
            'apps.backend.alembic.versions.0034_subject_offering_cutover',
        )


def test_subject_offering_cutover_upgrade_drops_legacy_subject_owned_fields(
    tmp_path,
) -> None:
    db_url = f'sqlite:///{tmp_path / "subject_offering_cutover_ready.db"}'
    engine = sa.create_engine(db_url)
    _create_pre_0033_execution_schema(engine)
    _seed_pre_0033_execution_state(engine)

    _run_upgrade(
        engine,
        'apps.backend.alembic.versions.0033_eval_execution_foundation',
    )

    with engine.begin() as connection:
        connection.execute(
            sa.text(
                """
                UPDATE subject_offerings
                SET edp_code = CASE id
                    WHEN 302 THEN 'MULTI-202-A'
                    WHEN 303 THEN 'MULTI-202-B'
                    ELSE edp_code
                END
                WHERE id IN (302, 303)
                """
            )
        )

    _run_upgrade(
        engine,
        'apps.backend.alembic.versions.0034_subject_offering_cutover',
    )

    inspector = sa.inspect(engine)
    subject_columns = {column['name'] for column in inspector.get_columns('subjects')}
    offering_columns = {
        column['name']: column for column in inspector.get_columns('subject_offerings')
    }
    offering_unique_constraints = {
        constraint['name']
        for constraint in inspector.get_unique_constraints('subject_offerings')
        if constraint.get('name')
    }

    assert 'department_id' not in subject_columns
    assert 'edp_code' not in subject_columns
    assert 'subject_type' not in subject_columns
    assert offering_columns['edp_code']['nullable'] is False
    assert offering_columns['subject_type']['nullable'] is False
    assert 'uq_subject_offerings_university_edp_code' in offering_unique_constraints
