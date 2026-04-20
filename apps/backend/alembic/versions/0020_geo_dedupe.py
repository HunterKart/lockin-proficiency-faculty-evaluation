"""deduplicate geo reference tables"""

from __future__ import annotations

from alembic import op
from sqlalchemy import text

revision = "0020_geo_dedupe"
down_revision = "0019_geo_reference_staging"
branch_labels = None
depends_on = None


def _normalize_iso(connection, table: str, column: str) -> None:
    connection.execute(
        text(
            f"""
            UPDATE {table}
            SET {column} = NULL
            WHERE {column} IS NOT NULL
              AND (TRIM({column}) = '' OR UPPER(TRIM({column})) = 'NULL')
            """
        )
    )
    connection.execute(
        text(
            f"""
            UPDATE {table}
            SET {column} = UPPER(TRIM({column}))
            WHERE {column} IS NOT NULL
            """
        )
    )


def _deduplicate_countries(connection) -> None:
    duplicates = (
        connection.execute(
            text(
                """
            SELECT iso2
            FROM countries
            WHERE iso2 IS NOT NULL
            GROUP BY iso2
            HAVING COUNT(*) > 1
            """
            )
        )
        .scalars()
        .all()
    )
    for iso in duplicates:
        ids = (
            connection.execute(
                text("SELECT id FROM countries WHERE iso2 = :iso ORDER BY id"),
                {"iso": iso},
            )
            .scalars()
            .all()
        )
        canonical_id = ids[0]
        for duplicate_id in ids[1:]:
            connection.execute(
                text(
                    "UPDATE states SET country_id = :canonical WHERE country_id = :duplicate"
                ),
                {"canonical": canonical_id, "duplicate": duplicate_id},
            )
            connection.execute(
                text(
                    "UPDATE cities SET country_id = :canonical WHERE country_id = :duplicate"
                ),
                {"canonical": canonical_id, "duplicate": duplicate_id},
            )
            connection.execute(
                text("DELETE FROM countries WHERE id = :duplicate"),
                {"duplicate": duplicate_id},
            )


def _deduplicate_states(connection) -> None:
    duplicates = (
        connection.execute(
            text(
                """
            SELECT country_id, iso2
            FROM states
            WHERE iso2 IS NOT NULL
            GROUP BY country_id, iso2
            HAVING COUNT(*) > 1
            """
            )
        )
        .mappings()
        .all()
    )
    for row in duplicates:
        ids = (
            connection.execute(
                text(
                    "SELECT id FROM states WHERE country_id = :country_id AND iso2 = :iso ORDER BY id"
                ),
                {"country_id": row["country_id"], "iso": row["iso2"]},
            )
            .scalars()
            .all()
        )
        canonical_id = ids[0]
        for duplicate_id in ids[1:]:
            connection.execute(
                text(
                    "UPDATE cities SET state_id = :canonical WHERE state_id = :duplicate"
                ),
                {"canonical": canonical_id, "duplicate": duplicate_id},
            )
            connection.execute(
                text(
                    "UPDATE university_registration_requests SET state_id = :canonical WHERE state_id = :duplicate"
                ),
                {"canonical": canonical_id, "duplicate": duplicate_id},
            )
            connection.execute(
                text("DELETE FROM states WHERE id = :duplicate"),
                {"duplicate": duplicate_id},
            )


def _deduplicate_cities(connection) -> None:
    rows = connection.execute(
        text("SELECT id, state_id, name FROM cities ORDER BY state_id, name, id")
    ).mappings()
    seen: dict[tuple[int | None, str], int] = {}
    duplicates: list[tuple[int, int]] = []
    for row in rows:
        normalized_name = (row["name"] or "").strip().lower()
        key = (row["state_id"], normalized_name)
        if key not in seen:
            seen[key] = row["id"]
            continue
        duplicates.append((row["id"], seen[key]))

    if not duplicates:
        return

    for duplicate_id, canonical_id in duplicates:
        connection.execute(
            text(
                "UPDATE university_registration_requests SET city_id = :canonical WHERE city_id = :duplicate"
            ),
            {"canonical": canonical_id, "duplicate": duplicate_id},
        )
        connection.execute(
            text("DELETE FROM cities WHERE id = :duplicate"),
            {"duplicate": duplicate_id},
        )


def _index_exists(connection, table: str, name: str) -> bool:
    query = text(
        """
        SELECT COUNT(*)
        FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = :table
          AND index_name = :name
        """
    )
    count = connection.execute(query, {"table": table, "name": name}).scalar_one()
    return count > 0


def _add_indexes(connection) -> None:
    if not _index_exists(connection, "countries", "uq_countries_iso2"):
        connection.execute(
            text("ALTER TABLE countries ADD UNIQUE INDEX uq_countries_iso2 (iso2)")
        )
    if not _index_exists(connection, "states", "uq_states_country_iso2"):
        connection.execute(
            text(
                "ALTER TABLE states ADD UNIQUE INDEX uq_states_country_iso2 (country_id, iso2)"
            )
        )


def _drop_indexes(connection) -> None:
    if _index_exists(connection, "states", "uq_states_country_iso2"):
        connection.execute(text("ALTER TABLE states DROP INDEX uq_states_country_iso2"))
    if _index_exists(connection, "countries", "uq_countries_iso2"):
        connection.execute(text("ALTER TABLE countries DROP INDEX uq_countries_iso2"))


def upgrade() -> None:
    connection = op.get_bind()
    _normalize_iso(connection, "countries", "iso2")
    _normalize_iso(connection, "states", "iso2")
    _deduplicate_countries(connection)
    _deduplicate_states(connection)
    _deduplicate_cities(connection)
    _add_indexes(connection)


def downgrade() -> None:
    connection = op.get_bind()
    _drop_indexes(connection)
