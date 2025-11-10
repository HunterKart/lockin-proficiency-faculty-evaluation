"""Utility to verify geo reference tables contain data."""

from __future__ import annotations

import os

from sqlalchemy import create_engine, text

MAX_DUPLICATE_ROWS = 10
DUPLICATE_QUERIES = (
    (
        'countries_iso2',
        """
        SELECT UPPER(TRIM(iso2)) AS iso, COUNT(*) AS copies
        FROM countries
        WHERE iso2 IS NOT NULL AND TRIM(iso2) != ''
        GROUP BY UPPER(TRIM(iso2))
        HAVING COUNT(*) > 1
        ORDER BY copies DESC
        """,
    ),
    (
        'states_iso2',
        """
        SELECT country_id, UPPER(TRIM(iso2)) AS iso, COUNT(*) AS copies
        FROM states
        WHERE iso2 IS NOT NULL AND TRIM(iso2) != ''
        GROUP BY country_id, UPPER(TRIM(iso2))
        HAVING COUNT(*) > 1
        ORDER BY copies DESC
        """,
    ),
    (
        'cities_names',
        """
        SELECT state_id, name, COUNT(*) AS copies
        FROM cities
        GROUP BY state_id, name
        HAVING COUNT(*) > 1
        ORDER BY copies DESC
        """,
    ),
)


def _resolve_database_url() -> str:
    candidates = [
        os.environ.get('ALEMBIC_DATABASE_URL'),
        os.environ.get('DATABASE_URL'),
        'mysql+pymysql://proficiency:proficiency@127.0.0.1:3306/proficiency_database?charset=utf8mb4',
    ]
    for url in candidates:
        if url:
            if url.startswith('mysql+aiomysql'):
                return url.replace('mysql+aiomysql', 'mysql+pymysql', 1)
            if url.startswith('mysql+asyncmy'):
                return url.replace('mysql+asyncmy', 'mysql+pymysql', 1)
            return url
    raise RuntimeError('DATABASE_URL or ALEMBIC_DATABASE_URL must be set.')


def main() -> int:
    url = _resolve_database_url()
    engine = create_engine(url)
    with engine.begin() as conn:
        counts = {}
        for table in ('countries', 'states', 'cities'):
            counts[table] = conn.execute(text(f'SELECT COUNT(*) FROM {table}')).scalar_one()

        missing = [table for table, count in counts.items() if count == 0]
        print('Geo reference table counts:')
        for table, count in counts.items():
            print(f'  {table:8s}: {count}')

        duplicate_flag = False
        print('\nDuplicate checks (post-normalization):')
        for label, sql in DUPLICATE_QUERIES:
            rows = conn.execute(text(sql)).fetchall()
            if not rows:
                print(f'  {label:15s}: none')
                continue
            duplicate_flag = True
            print(f'  {label:15s}: {len(rows)} issue(s). Top offenders:')
            for row in rows[:MAX_DUPLICATE_ROWS]:
                print('    ', dict(row._mapping))

        if missing:
            print('\n✗ Missing data in:', ', '.join(missing))
        if duplicate_flag:
            print('✗ Duplicate geo entries detected. Clean up data before re-importing.')

        if missing or duplicate_flag:
            return 1

        print('\n✓ All geo reference tables contain data with no detected duplicates.')
        return 0


if __name__ == '__main__':
    raise SystemExit(main())
