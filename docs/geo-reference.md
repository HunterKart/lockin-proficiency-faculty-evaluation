# Geo Reference Data (Countries / States / Cities)

This repo ships a built-in geographic reference dataset (CountryStateCity) used for address and location lookups.

## How the data is seeded

- Alembic migration `0018_seed_geo_reference` imports CSV files from `apps/backend/geo_data/`.
- Migration `0019_geo_reference_staging` can load trimmed SQL inserts from `apps/backend/geo_sql/` into staging tables, then sync canonical tables.

Supported environment variables:

- `GEO_DATA_DIR` — folder containing `countries.csv`, `states.csv`, `cities.csv`.
- `GEO_SQL_DIR` — folder containing `countries.sql`, `states.sql`, `cities.sql`.
- `GEO_SEED=false` — skip the heavy seed step.

## Docker dev stack (recommended)

1. Build images when dependencies change: `make build`
2. Start the stack: `make up`
3. Apply migrations + seed data: `make migrate-dc`

`infra/docker-compose.dev.yml` mounts `../backend` into the backend container, so `apps/backend/geo_data` and `apps/backend/geo_sql` are available at `/app/geo_data` and `/app/geo_sql`.

## Outside Docker

Point Alembic at your CSV folder before upgrading:

```bash
export GEO_DATA_DIR=/abs/path/to/apps/backend/geo_data
alembic -c apps/backend/alembic.ini upgrade head
```

To skip seeding:

```bash
export GEO_SEED=false
alembic -c apps/backend/alembic.ini upgrade head
```

## Populating shared databases (SQL import)

If you maintain a shared MySQL instance outside Compose, you can import the trimmed SQL once:

```bash
mysql < apps/backend/geo_sql/countries.sql
mysql < apps/backend/geo_sql/states.sql
mysql < apps/backend/geo_sql/cities.sql
```

Helpful commands:

- `make geo-import` prints import commands (in the correct order).
- `make geo-verify` sanity-checks the geo reference tables using your configured database URL.

## Geo API endpoints

Public lookup endpoints (case-insensitive `iso2`):

- `GET /api/v1/geo/countries` → `{ code, name }[]`
- `GET /api/v1/geo/countries/{countryIso2}/states` → `{ id, iso2, name }[]`
- `GET /api/v1/geo/countries/{countryIso2}/states/{stateIso2}/cities?q=` → `{ id, name }[]` (also accepts `?stateId=`)
- `GET /api/v1/geo/countries/{countryIso2}/cities?q=` → `{ id, name }[]` (for countries without states)

Rate limiting is controlled by `GEO_REFERENCE_RATE_LIMIT` (default `300/minute`).

