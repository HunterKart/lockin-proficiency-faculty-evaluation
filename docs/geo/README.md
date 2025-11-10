# Geo Reference Maintenance

Recent geo refactors load the CountryStateCity dataset through both CSV and SQL pipelines. If
migrations are re-run or manual imports occur, duplicate rows can appear (e.g., two rows with
`iso2='PH'` but different casing). The frontend UI surfaces whatever the geo API returns, so duplicates
impact selectors immediately.

## Quick diagnostics

1. Use the provided helper script to confirm counts and surface duplicate keys:

```bash
make geo-verify
```

`backend/scripts/geo_verify.py` now reports table counts and prints any duplicate ISO codes / IDs it
finds.

2. Run the targeted SQL snippets below whenever you import fresh data or suspect duplication. They
mirror the normalization the API performs (trim + uppercase) so the results align with what users see.

```sql
-- Countries that collapse to the same ISO2 code the UI uses
SELECT UPPER(TRIM(iso2)) AS iso, COUNT(*) AS copies
FROM countries
WHERE iso2 IS NOT NULL AND TRIM(iso2) != ''
GROUP BY UPPER(TRIM(iso2))
HAVING COUNT(*) > 1
ORDER BY copies DESC;

-- States duplicated within the same country when normalizing ISO2
SELECT country_id, UPPER(TRIM(iso2)) AS iso, COUNT(*) AS copies
FROM states
WHERE iso2 IS NOT NULL AND TRIM(iso2) != ''
GROUP BY country_id, UPPER(TRIM(iso2))
HAVING COUNT(*) > 1
ORDER BY copies DESC;

-- Cities with repeated IDs per state (after imports this usually indicates a collision)
SELECT state_id, name, COUNT(*) AS copies
FROM cities
GROUP BY state_id, name
HAVING COUNT(*) > 1
ORDER BY copies DESC;
```

If any query returns rows, prioritize cleaning up the canonical tables before running migrations that
depend on unique ISO codes or before exporting data for analytics.

## Operational tips

- Always run `make geo-verify` (or the SQL above) after bulk imports to catch duplicates early.
- When cleaning data manually, update dependent `states`/`cities` foreign keys *before* deleting
  duplicate `countries` rows to keep referential integrity intact.
- Keep `GEO_DATA_DIR` and `GEO_SQL_DIR` aligned so CSV and SQL imports reference the same snapshot; mixing
  mismatched versions is a common source of duplication.
