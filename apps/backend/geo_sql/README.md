# Geo Reference SQL Seeds

This directory stores compact SQL inserts derived from the CountryStateCity dataset. The
Alembic migration `0019_geo_reference_staging.py` loads these files into prefixed staging
tables (`geo_reference_*_raw`) inside the primary application database before syncing the
canonical `countries`/`states`/`cities` tables that the application queries.

Files:

- `countries.sql`
- `states.sql`
- `cities.sql`

Each file contains `INSERT` statements targeting the staging tables:

- `geo_reference_countries_raw`
- `geo_reference_states_raw`
- `geo_reference_cities_raw`

### Refresh workflow

1. Obtain the latest CSV or SQL dump from CountryStateCity.
2. Regenerate these SQL files (keeping only the columns referenced by the app).
3. Commit the updated files and run `alembic upgrade head`.

By default, the backend container expects these files to live at `/app/geo_sql`, but you can
override the location via `GEO_SQL_DIR` when running migrations.
