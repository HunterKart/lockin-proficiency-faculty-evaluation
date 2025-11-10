"""geo reference staging schema

Revision ID: 0019_geo_reference_staging
Revises: 0018_seed_geo_reference
Create Date: 2025-11-10 23:50:00.000000
"""

from __future__ import annotations

import os
from pathlib import Path

from alembic import op
from sqlalchemy import text


revision = '0019_geo_reference_staging'
down_revision = '0018_seed_geo_reference'
branch_labels = None
depends_on = None


SCHEMA = 'geo_reference'


def _geo_sql_dir() -> Path:
    raw = os.environ.get('GEO_SQL_DIR', '/app/geo_sql')
    return Path(raw).resolve()


def _require_sql(path: Path) -> Path:
    if not path.exists():
        raise RuntimeError(
            f'Geo SQL seed not found: {path}. Set GEO_SQL_DIR to a folder containing countries.sql, states.sql, and cities.sql.',
        )
    return path


def _exec_sql_file(connection, path: Path) -> None:
    statements = [chunk.strip() for chunk in path.read_text(encoding='utf-8').split(';') if chunk.strip()]
    for stmt in statements:
        connection.execute(text(stmt))


def _create_schema_and_tables(connection) -> None:
    connection.execute(text(f'CREATE SCHEMA IF NOT EXISTS {SCHEMA}'))

    connection.execute(
        text(
            f'''
            CREATE TABLE IF NOT EXISTS {SCHEMA}.countries_raw (
                id MEDIUMINT UNSIGNED NOT NULL PRIMARY KEY,
                name VARCHAR(191) NOT NULL,
                iso3 CHAR(3) NULL,
                iso2 CHAR(2) NULL,
                numeric_code CHAR(3) NULL,
                phonecode VARCHAR(32) NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            '''
        )
    )

    connection.execute(
        text(
            f'''
            CREATE TABLE IF NOT EXISTS {SCHEMA}.states_raw (
                id MEDIUMINT UNSIGNED NOT NULL PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                country_id MEDIUMINT UNSIGNED NOT NULL,
                country_code CHAR(2) NOT NULL,
                iso2 VARCHAR(255) NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            '''
        )
    )

    connection.execute(
        text(
            f'''
            CREATE TABLE IF NOT EXISTS {SCHEMA}.cities_raw (
                id MEDIUMINT UNSIGNED NOT NULL PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                state_id MEDIUMINT UNSIGNED NULL,
                state_code VARCHAR(255) NULL,
                country_id MEDIUMINT UNSIGNED NOT NULL,
                country_code CHAR(2) NOT NULL,
                latitude FLOAT NULL,
                longitude FLOAT NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            '''
        )
    )

    for table in ('countries_raw', 'states_raw', 'cities_raw'):
        connection.execute(text(f'TRUNCATE TABLE {SCHEMA}.{table}'))


def _load_seeds(connection) -> None:
    sql_dir = _geo_sql_dir()
    countries = _require_sql(sql_dir / 'countries.sql')
    states = _require_sql(sql_dir / 'states.sql')
    cities = _require_sql(sql_dir / 'cities.sql')
    _exec_sql_file(connection, countries)
    _exec_sql_file(connection, states)
    _exec_sql_file(connection, cities)


def _sync_canonical_tables(connection) -> None:
    connection.execute(
        text(
            '''
            INSERT INTO countries (id, name, iso3, iso2, numeric_code, phonecode)
            SELECT id, name, iso3, iso2, numeric_code, phonecode
            FROM geo_reference.countries_raw
            ON DUPLICATE KEY UPDATE
                name = VALUES(name),
                iso3 = VALUES(iso3),
                iso2 = VALUES(iso2),
                numeric_code = VALUES(numeric_code),
                phonecode = VALUES(phonecode)
            '''
        )
    )

    connection.execute(
        text(
            '''
            INSERT INTO states (id, name, country_id, country_code, iso2)
            SELECT id, name, country_id, country_code, iso2
            FROM geo_reference.states_raw
            ON DUPLICATE KEY UPDATE
                name = VALUES(name),
                country_id = VALUES(country_id),
                country_code = VALUES(country_code),
                iso2 = VALUES(iso2)
            '''
        )
    )

    connection.execute(
        text(
            '''
            INSERT INTO cities (id, name, state_id, state_code, country_id, country_code, latitude, longitude)
            SELECT id, name, state_id, state_code, country_id, country_code, latitude, longitude
            FROM geo_reference.cities_raw
            ON DUPLICATE KEY UPDATE
                name = VALUES(name),
                state_id = VALUES(state_id),
                state_code = VALUES(state_code),
                country_id = VALUES(country_id),
                country_code = VALUES(country_code),
                latitude = VALUES(latitude),
                longitude = VALUES(longitude)
            '''
        )
    )


def upgrade() -> None:
    connection = op.get_bind()
    _create_schema_and_tables(connection)
    _load_seeds(connection)
    _sync_canonical_tables(connection)


def downgrade() -> None:
    connection = op.get_bind()
    for table in ('cities_raw', 'states_raw', 'countries_raw'):
        connection.execute(text(f'DROP TABLE IF EXISTS {SCHEMA}.{table}'))
    connection.execute(text(f'DROP SCHEMA IF EXISTS {SCHEMA}'))
