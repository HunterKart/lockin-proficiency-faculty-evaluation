"""Utility to verify geo reference tables contain data."""

from __future__ import annotations

import os

from sqlalchemy import create_engine, text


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

        if missing:
            print('✗ Missing data in:', ', '.join(missing))
            return 1

        print('✓ All geo reference tables contain data.')
        return 0


if __name__ == '__main__':
    raise SystemExit(main())
