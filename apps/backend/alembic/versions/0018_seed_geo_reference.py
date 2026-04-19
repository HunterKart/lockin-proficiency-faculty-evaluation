"""seed geo reference tables

Revision ID: 0018_seed_geo_reference
Revises: 0017_registration_geo_codes
Create Date: 2025-11-10 00:00:00.000000
"""

from __future__ import annotations

import csv
import os
from pathlib import Path
from typing import Iterator

from alembic import op
from sqlalchemy import text
from sqlalchemy.engine import Connection


revision = "0018_seed_geo_reference"
down_revision = "0017_registration_geo_codes"
branch_labels = None
depends_on = None


FALSE_VALUES = {"0", "false", "no", "off"}


def _geo_data_dir() -> Path:
    raw = os.environ.get("GEO_DATA_DIR", "/app/geo_data")
    return Path(raw).resolve()


def _should_seed() -> bool:
    raw = os.environ.get("GEO_SEED", "true").strip().lower()
    return raw not in FALSE_VALUES


def _require_file(path: Path) -> Path:
    if not path.exists():
        raise RuntimeError(
            f"Geo dataset file not found: {path}. Mount the CSC CSV files and set GEO_DATA_DIR.",
        )
    return path


def _read_csv(path: Path) -> Iterator[dict[str, str]]:
    with path.open("r", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        yield from reader


def _chunk(
    iterator: Iterator[dict[str, str]], size: int = 1000
) -> Iterator[list[dict[str, str]]]:
    batch: list[dict[str, str]] = []
    for row in iterator:
        batch.append(row)
        if len(batch) >= size:
            yield batch
            batch = []
    if batch:
        yield batch


def _insert_records(
    connection: Connection, sql: str, rows: list[dict[str, object]]
) -> None:
    connection.execute(text(sql), rows)


def _load_countries(connection: Connection, data_dir: Path) -> None:
    path = _require_file(data_dir / "countries.csv")
    sql = """
    INSERT INTO countries (id, name, iso3, iso2, numeric_code, phonecode)
    VALUES (:id, :name, :iso3, :iso2, :numeric_code, :phonecode)
    ON DUPLICATE KEY UPDATE
        name = VALUES(name),
        iso3 = VALUES(iso3),
        iso2 = VALUES(iso2),
        numeric_code = VALUES(numeric_code),
        phonecode = VALUES(phonecode)
    """
    for batch in _chunk(_read_csv(path)):
        rows = [
            {
                "id": int(row["id"]),
                "name": row["name"],
                "iso3": (row["iso3"] or None),
                "iso2": (row["iso2"] or None),
                "numeric_code": (row["numeric_code"] or None),
                "phonecode": (row["phonecode"] or None),
            }
            for row in batch
        ]
        _insert_records(connection, sql, rows)


def _load_states(connection: Connection, data_dir: Path) -> None:
    path = _require_file(data_dir / "states.csv")
    sql = """
    INSERT INTO states (id, name, country_id, country_code, iso2)
    VALUES (:id, :name, :country_id, :country_code, :iso2)
    ON DUPLICATE KEY UPDATE
        name = VALUES(name),
        country_id = VALUES(country_id),
        country_code = VALUES(country_code),
        iso2 = VALUES(iso2)
    """
    for batch in _chunk(_read_csv(path)):
        rows = [
            {
                "id": int(row["id"]),
                "name": row["name"],
                "country_id": int(row["country_id"]),
                "country_code": row["country_code"],
                "iso2": (row["iso2"] or None),
            }
            for row in batch
        ]
        _insert_records(connection, sql, rows)


def _load_cities(connection: Connection, data_dir: Path) -> None:
    path = _require_file(data_dir / "cities.csv")
    sql = """
    INSERT INTO cities (id, name, state_id, state_code, country_id, country_code, latitude, longitude)
    VALUES (:id, :name, :state_id, :state_code, :country_id, :country_code, :latitude, :longitude)
    ON DUPLICATE KEY UPDATE
        name = VALUES(name),
        state_id = VALUES(state_id),
        state_code = VALUES(state_code),
        country_id = VALUES(country_id),
        country_code = VALUES(country_code),
        latitude = VALUES(latitude),
        longitude = VALUES(longitude)
    """
    for batch in _chunk(_read_csv(path), size=500):
        rows = []
        for row in batch:
            latitude = float(row["latitude"]) if row["latitude"] else None
            longitude = float(row["longitude"]) if row["longitude"] else None
            rows.append(
                {
                    "id": int(row["id"]),
                    "name": row["name"],
                    "state_id": int(row["state_id"]) if row["state_id"] else None,
                    "state_code": row["state_code"] or None,
                    "country_id": int(row["country_id"]),
                    "country_code": row["country_code"],
                    "latitude": latitude,
                    "longitude": longitude,
                },
            )
        _insert_records(connection, sql, rows)


def upgrade() -> None:
    if not _should_seed():
        print("Skipping geo seed (GEO_SEED set to false).")
        return

    data_dir = _geo_data_dir()
    if not data_dir.exists():
        raise RuntimeError(
            f"Geo dataset directory not found: {data_dir}. Set GEO_DATA_DIR or mount the CSC CSVs.",
        )

    connection = op.get_bind()
    _ensure_geo_tables(connection)

    print(f"Loading geo reference data from {data_dir}...")
    _load_countries(connection, data_dir)
    _load_states(connection, data_dir)
    _load_cities(connection, data_dir)
    print("Geo reference data loaded successfully.")


def downgrade() -> None:
    # Data-only migration; leave the reference tables intact on downgrade.
    pass


def _ensure_table(connection: Connection, ddl: str, table_name: str) -> None:
    query = text(
        """
        SELECT COUNT(*)
        FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = :table_name
        """,
    )
    exists = connection.execute(query, {"table_name": table_name}).scalar_one()
    if exists == 0:
        connection.execute(text(ddl))


def _ensure_geo_tables(connection: Connection) -> None:
    countries_ddl = """
    CREATE TABLE countries (
        id MEDIUMINT UNSIGNED NOT NULL,
        name VARCHAR(191) NOT NULL,
        iso3 CHAR(3) NULL,
        iso2 CHAR(2) NULL,
        numeric_code CHAR(3) NULL,
        phonecode VARCHAR(32) NULL,
        created_at DATETIME(6) NULL,
        updated_at DATETIME(6) NULL,
        PRIMARY KEY (id),
        KEY idx_countries_iso2 (iso2)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """

    states_ddl = """
    CREATE TABLE states (
        id MEDIUMINT UNSIGNED NOT NULL,
        name VARCHAR(255) NOT NULL,
        country_id MEDIUMINT UNSIGNED NOT NULL,
        country_code CHAR(2) NOT NULL,
        iso2 VARCHAR(255) NULL,
        created_at DATETIME(6) NULL,
        updated_at DATETIME(6) NULL,
        PRIMARY KEY (id),
        KEY idx_states_country (country_id),
        KEY idx_states_country_iso2 (country_id, iso2)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """

    cities_ddl = """
    CREATE TABLE cities (
        id MEDIUMINT UNSIGNED NOT NULL,
        name VARCHAR(255) NOT NULL,
        state_id MEDIUMINT UNSIGNED NULL,
        state_code VARCHAR(255) NULL,
        country_id MEDIUMINT UNSIGNED NOT NULL,
        country_code CHAR(2) NOT NULL,
        latitude FLOAT NULL,
        longitude FLOAT NULL,
        created_at DATETIME(6) NULL,
        updated_at DATETIME(6) NULL,
        PRIMARY KEY (id),
        KEY idx_cities_country (country_id),
        KEY idx_cities_state (state_id),
        KEY idx_cities_country_state (country_id, state_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """

    _ensure_table(connection, countries_ddl, "countries")
    _ensure_table(connection, states_ddl, "states")
    _ensure_table(connection, cities_ddl, "cities")
