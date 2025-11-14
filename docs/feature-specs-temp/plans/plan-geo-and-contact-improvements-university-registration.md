# Plan — Improvements to Geo and Contact within University Registration

This document is the authoritative action/implementation plan and a trackable task list for normalizing geographic inputs and improving the contact phone experience in the public University Registration flow. It aligns with the feature prompt in `docs/feature-specs-temp/prompts/improvements-to-geo-and-contact-within-university-registration.md`, adheres to repository standards in `AGENTS.md` and `helpful-standards/*`, and is designed for handover.

## Background & Goals

Recent QA revealed weaknesses in the university registration flow at `/signup/register-university`:

-   Location fields (Country, State/Province, City) are free-text, causing inconsistent data and weak UX.
-   The Contact phone field is a plain text input with no dial code awareness or validation.

This plan replaces those with:

1. Canonical, dependent geographic selectors powered by the CountryStateCity (CSC) SQL dataset, imported to our DB as read-only reference tables and served via minimal FastAPI endpoints (CSC is the strict reference; no free‑text fallbacks).
2. A modern international phone input (`shadcn-phone-input` wrapping `react-phone-number-input`) with client-side guidance and server-side normalization/validation (`phonenumbers`).

Clarifications and decisions (confirmed):

-   Use CSC strictly as the authoritative dataset; no free-text fallbacks.
-   Persist both `state_id` and `state_iso2` for resilience and debugging.
-   Use `city_id` as the canonical city key, and store display names in existing legacy columns for readability; add a separate `city_name` only if later needed.
-   Intake must accept either `stateIso2` or `stateId` (at least one required); if both are provided and inconsistent, return `GEO_STATE_INVALID`.
-   Countries with no states: allow a two-level flow (Country → City filtered by country), omitting state.
-   States with no cities: block submission with a clear message.
-   Implement server-side city search via `q` and require virtualization in the city list.
-   Normalize iso2 case-insensitively (uppercase on the server) and document this behavior.
-   Use shadcn/ui primitives (via latest docs through Context7) for comboboxes, dialogs, forms, and messages.
-   Apply a light IP-based rate limit on the public geo endpoints.
-   Keep admin/API and migrations conservative and reversible.

## Scope

-   Public registration route only (frontend + public intake backend), plus new read-only geo endpoints.
-   No changes to admin/super-admin UIs beyond any derived read views of submitted data.
-   Database additions are backward compatible (new columns are nullable). Existing historical records remain valid.

## Non-Functional Requirements

-   Follow error handling conventions: never leak internals; always include `requestId`; friendly messages.
-   Keep geo endpoints lightweight; return only UI-minimal fields. Reasonable latency with MySQL indexes in place.
-   Respect UI tokens, accessible patterns, and performance guidance from `helpful-standards/*`.

## Design Overview

1. Geo Reference Data

-   Import CSC SQL dumps from `backend/geo_sql` (trimmed inserts committed to the repo) into the main DB as read-only reference tables: `countries`, `states`, `cities` (plus any auxiliary tables the dataset eventually exposes, such as `regions` and `subregions`).
-   Expose minimal REST endpoints for cascading selects (iso case-insensitive; light rate limit):
    -   `GET /api/v1/geo/countries` → `[ { code: iso2, name } ]`
    -   `GET /api/v1/geo/countries/{iso2}/states` → `[ { id, iso2, name } ]` (always return both id and iso2 when available)
    -   `GET /api/v1/geo/countries/{iso2}/states/{stateIso2}/cities?q=...` → `[ { id, name } ]` (server-side `q` filtering; also accept `stateId` as a query parameter and resolve via `state_id` internally)
-   On submission, the backend resolves names from identifiers and persists both canonical identifiers and legacy readable names.

2. Public Intake Changes

-   Accept `countryIso2`, and either `stateIso2` or `stateId`, plus `cityId` (reject legacy free-text `country`, `province`, `city` after rollout; see Rollout Strategy).
-   Countries without states: allow submission with `countryIso2` + `cityId` only (state omitted/null), validating the city belongs to the country.
-   States without cities: block submission with a clear message.
-   Resolve and persist:
    -   `country_iso2`, `state_iso2` (when present), `state_id` (always when states exist for the country), `city_id`.
    -   `country`, `province`, `city` (legacy readable names, derived from reference tables).
-   Continue street de-duplication using readable names to maintain behavior.

3. Phone Input & Validation

-   Frontend: replace the plain text `registrantPhone` with `shadcn-phone-input` (flags + dial code), producing E.164 format; default to Philippines (+63) but allow users to change.
-   Backend: normalize and validate with the Python `phonenumbers` library; persist normalized E.164 or reject with `PHONE_INVALID`.

4. Tests & Docs

-   Update backend integration tests and add geo endpoint tests (use lightweight, test-only models/fixtures for CSC tables; keep them out of Alembic).
-   Update frontend tests (MSW handlers for geo endpoints; adjust payload; cover no-state flow, empty-city blocking, `q` search, and virtualization behavior as applicable).
-   Update `docs/database-schema.md` and `README.md` with geo ingestion, API details, case-insensitive iso behavior, and rate limits.

## Data Model Changes (Alembic)

Table: `university_registration_requests`

-   Add nullable columns:
    -   `country_iso2 CHAR(2)`
    -   `state_iso2 VARCHAR(255)`
    -   `state_id MEDIUMINT UNSIGNED`
    -   `city_id MEDIUMINT UNSIGNED`
-   Indexes for performance: `idx_reg_country_iso2`, `idx_reg_state_id`, `idx_reg_city_id`.
-   Keep existing `country`, `province`, `city` string columns for readability and previews.
-   Down migration drops only the newly added columns and indexes.

## API Endpoints

New router: `backend/app/api/v1/endpoints/geo.py` (mounted in `router.py` with prefix `/geo`). Apply a light IP-based rate limit. Treat iso codes as case-insensitive and normalize to uppercase.

-   `GET /api/v1/geo/countries`
    -   Returns `[ { code: string, name: string } ]` sorted by name.
-   `GET /api/v1/geo/countries/{countryIso2}/states`
    -   Returns `[ { id: number, iso2: string | null, name: string } ]` filtered by `country_code`.
-   `GET /api/v1/geo/countries/{countryIso2}/states/{stateIso2}/cities`
    -   Returns `[ { id: number, name: string } ]` filtered by `country_code` and `state_code`.
    -   Accepts `stateId` and `q` query parameters. When `stateId` is provided, use it as the canonical key. When `q` is provided, perform a case-insensitive substring filter on `name`.
-   `GET /api/v1/geo/countries/{countryIso2}/cities`
    -   Returns `[ { id: number, name: string } ]` filtered by `country_code` only. Supports the same `q` behavior and is used when the selected country has no states.

All endpoints:

-   Read-only; no inserts/updates.
-   Use `error_response` with `requestId` and explicit error codes for invalid params.

## Frontend UX Changes

Route: `frontend/src/routes/public/signup/register-university.tsx`

-   Replace `country`, `province`, `city` inputs with dependent searchable comboboxes using shadcn/ui primitives (Radix-based, accessible):
    -   Country combobox ⇒ select `iso2`.
    -   State combobox ⇒ disabled until country selected; loads states for that country; select `iso2` (and keep `id` on the option for reliable submission). If no states exist, hide/disable the state combobox and switch city fetch to country-only.
    -   City combobox ⇒
        -   When states exist: disabled until state selected; loads cities by country+state; supports `q` search and required virtualization.
        -   When no states exist for the country: loads cities by country only; supports `q` and virtualization.
-   Store selected identifiers in form state; compute readable labels for preview.
-   Submission payload: submit `countryIso2`, `cityId`, and either `stateId` or `stateIso2` when applicable; remove legacy free-text fields after rollout.
-   Keep existing street de-dup preview messages and behavior; labels use readable names from selected options.
-   Use shadcn/ui Form, Alert, and microcopy for empty/error states:
    -   No states: “No states/provinces available for this country.”
    -   No cities: “No cities available for this state/province.”
    -   Load error: “We couldn’t load options. Try again.”
-   Ensure full keyboard navigation and correct disabled state announcements.

Phone input:

-   Replace `Input type="tel"` with `shadcn-phone-input`. Default to Philippines (+63) but allow users to change.
-   Client-side validation via library helpers; output normalized E.164 for submission.

## Dependencies

-   Backend: add `phonenumbers` to `backend/requirements-prod.in` (propagates to dev via `-r`).
-   Frontend: add `shadcn-phone-input` and `react-phone-number-input` in `frontend/package.json`.
-   Prefer Context7 for up-to-date docs (shadcn/ui primitives, react-phone-number-input). Ensure versions compatible with React 19 and Vite.
-   Bundle hygiene: verify tree-shaking; consider lazy-loading the phone input if bundle size impact is significant.

## Acceptance Criteria (final enforcement)

Geo selectors:

-   Users can search and select Country → State/Province → City sequentially; dependent controls enable and reset correctly. When a country has no states, a two-level Country → City flow is allowed.
-   Preview shows human-readable names; submission payload includes `countryIso2`, `cityId`, and either `stateId` or `stateIso2` when states exist for the country.
-   Backend persists identifiers (`country_iso2`, `state_iso2`, `state_id`, `city_id`) and readable names in legacy columns.
-   Submissions containing legacy free-text `country/province/city` are rejected with a clear 400 and user-facing message (after rollout stage completes).

Phone input:

-   Frontend shows flags and dial codes; defaults to Philippines (+63); values normalize to E.164.
-   Backend rejects obviously invalid numbers with `PHONE_INVALID` and stores normalized E.164 for valid inputs.

Quality:

-   All new endpoints include `requestId` on errors; no secrets/PII in responses; iso2 is case-insensitive.
-   Tests updated and passing (backend + frontend). `make ci` green.

## Rollout Strategy (to keep CI green)

1. Backend first: extend intake to accept canonical identifiers (`countryIso2`, `cityId`, and either `stateIso2` or `stateId`). **Status: completed — backend now requires canonical geo identifiers and rejects legacy text fields.**
2. Update frontend and MSW/tests to use the new geo endpoints, cities `q` filtering, virtualization, and canonical payload.
3. Tighten the backend to strictly reject legacy free-text fields once the frontend/tests are fully migrated. (Will be confirmed once the frontend delivers the new payload.)

## Risks & Mitigations

-   Large city lists: Implement `?q=` server-side filtering now; debounce search in UI; require virtualization for city lists.
-   Reference data churn: The CSC dataset is stable; import is read-only. Document a re-import procedure if needed.

## Rollout & Ops

-   Add `make geo-import` guidance for local/dev ingestion. In CI, rely on minimal fixtures for tests (do not load full dataset). Keep geo models out of Alembic autogenerate.
-   Migration is additive; safe to roll forward/back without data loss (new columns nullable).

---

# Task List (Trackable)

Each checkbox maps directly to plan sections above. Keep this list updated during implementation.

## 1) Geo Reference Ingestion

-   [x] Write developer doc snippet under `README.md` explaining how to import CSC SQL from `backend/geo_sql` into the main DB (order: countries → states → cities; include auxiliary files if/when we add them).
-   [x] Add Makefile target `geo-import` with instructions (manual import acceptable, but target echoes steps and caveats).
-   [x] Verify imported tables exist and have rows in dev (`make geo-verify`).
-   [x] Create minimal test fixtures for PH → Cebu → Mandaue City (or similar) without full dump for integration tests (see `backend/tests/integration/conftest.py:16`).

## 2) Backend Geo Models & Endpoints

-   [x] Add read-only SQLAlchemy models for `countries`, `states`, `cities` with columns we consume.
-   [x] Implement `backend/app/api/v1/endpoints/geo.py` with endpoints:
    -   [x] `GET /api/v1/geo/countries` (code/name; case-insensitive iso)
    -   [x] `GET /api/v1/geo/countries/{iso2}/states` (id/iso2/name; case-insensitive iso)
    -   [x] `GET /api/v1/geo/countries/{iso2}/states/{stateIso2}/cities` (id/name; supports `q` and optional `stateId`; case-insensitive iso)
    -   [x] `GET /api/v1/geo/countries/{iso2}/cities` (id/name; supports `q` for countries without states).
    -   [x] Use consistent error handling via `error_response` and include `requestId`.
    -   [x] Mount router in `backend/app/api/v1/router.py`.
    -   [x] Add light IP-based rate limiting on the geo endpoints.
    -   [x] Backend tests for each endpoint using minimal seeded data.

## 3) Alembic Migration — Registration Identifiers

-   [x] Create migration adding `country_iso2`, `state_iso2`, `state_id`, `city_id` (nullable) to `university_registration_requests`.
-   [x] Add indexes: `idx_reg_country_iso2`, `idx_reg_state_id`, `idx_reg_city_id`.
-   [x] Keep revision id ≤ 32 chars; run `make alembic-check`.
-   [x] Implement down migration to drop the added columns/indexes only.

## 4) Backend Intake Changes

-   [x] In `public_university_registration.py`, switch to require `countryIso2`, `cityId`, and either `stateIso2` or `stateId`; after rollout, reject legacy `country/province/city`.
-   [x] In `services/registration/intake.py`:
    -   [x] Resolve `country`, `province`, `city` names from identifiers using reference tables.
    -   [x] Persist new identifier columns and legacy readable columns.
    -   [x] Maintain existing street de-dup behavior by passing resolved readable names into deduplication (now using resolved state names).
-   [x] Add `phonenumbers` validation/normalization for `registrant_phone` (if present). Reject invalid with `PHONE_INVALID` and friendly message.
-   [x] Extend/adjust backend integration tests to assert new behavior, including invalid identifier handling and phone normalization.
-   [x] Accept either `stateIso2` or `stateId` (if both present, validate consistency; else `GEO_STATE_INVALID`).
-   [x] Countries with no states: allow `countryIso2` + `cityId` only; validate city belongs to country.
-   [x] States with no cities: block submission with a clear message.
-   [x] Implement geo error codes: `GEO_COUNTRY_INVALID`, `GEO_STATE_INVALID`, `GEO_CITY_INVALID`, `GEO_MISMATCH`.
-   [x] Normalize iso2 to uppercase server-side; document case-insensitive behavior.

## 5) Frontend — Geo Comboboxes

-   [x] Create `frontend/src/api/geo.ts` for axios calls to new endpoints.
-   [x] Introduce accessible searchable comboboxes using shadcn/ui primitives (Combobox/Command/Popover) for Country/State/City with progressive enablement; ensure keyboard support and ARIA.
-   [x] Replace Step 1 fields to store `countryIso2`, `cityId`, and either `stateId` or `stateIso2` in form state; keep readable names for preview.
-   [x] Update submission to send `countryIso2`, `cityId`, and either `stateId` or `stateIso2`; remove legacy free-text fields after rollout.
-   [x] Error/loading/empty states for dropdowns; debounce search; implement city list virtualization.
-   [x] Handle “no states” (country-only cities) and “no cities for state/country” with blocking microcopy.
-   [x] Frontend tests updated to select values via combobox, verify payload shape, no-state flow, and blocking empty-city behavior (Vitest suite green).

## 6) Frontend — Phone Input

-   [x] Add `react-phone-number-input` (plus required assets) dependency and wire a local shadcn-styled wrapper component.
-   [x] Replace `Input type="tel"` with `PhoneInput` configured for E.164 output (default Philippines +63, country select + virtualization alignment).
-   [x] Client-side validation using library helpers (E.164 sanitization, helpful description).
-   [x] Tests asserting E.164 in payload and invalid input feedback (Vitest `register-university` suite updated).

## 7) MSW & Test Updates

-   [x] Add MSW handlers for `GET /api/v1/geo/*` endpoints with small mock datasets.
-   [x] Update registration submission MSW handler to expect new payload keys (countryIso2, cityId, stateId/stateIso2) and, after rollout, reject legacy fields.
-   [x] Ensure `onUnhandledRequest: 'error'` remains satisfied (no unhandled requests during Vitest run).

## 8) Documentation & Ops

-   [x] Update `docs/database-schema.md` with new columns and read-only geo tables.
-   [x] Update `README.md` with geo ingestion notes, endpoint summaries, case-insensitive iso behavior, and rate limiting.
-   [x] Ensure `helpful-standards/error-handling-guidelines.md` constraints continue to be met (reviewed—no changes required).

## 9) Dependency Hygiene

-   [x] Add `phonenumbers` to `backend/requirements-prod.in` and recompile per repo policy (pip-tools pins).
-   [x] Add frontend deps and ensure compatibility with React 19/Vite; run `make ci` (backend/super-admin and public integration tests now use canonical geo payloads and `make ci` passes end-to-end).
-   [x] Evaluate bundle size impact; enable lazy-loading of the phone input if necessary (current Vite build: `register-university` chunk 535 kB gzip 136 kB; monitor after remaining UI work, consider dynamic import if growth continues).

## Hotfix — Geo Availability & Status UX (2025-11-10)

-   [x] Ensure container images pick up the new `phonenumbers` dependency:
    -   [x] Recompile `backend/requirements-docker-dev.txt` so the CPU image mirrors `requirements-dev.txt`.
    -   [x] Document/reiterate in README that backend images must be rebuilt (`docker compose build backend`) whenever `requirements*.txt` changes.
-   [x] Import CSC SQL dumps (`backend/geo_sql`) into shared dev/prod databases; add a short how-to snippet to README while §8 docs work is pending.
    -   [x] README now includes a “Populating shared dev/prod databases” snippet covering the import order and when to use it; keep this until §8 documentation is finalized.
-   [x] Frontend status check should no longer render a blank shell; show the form immediately and use an inline “Checking registration status…” overlay while the `/status` query resolves (still prevent submission once status returns blocked).
-   [x] Seed CSC reference data via Alembic migration:
    -   [x] Create a dedicated `geo_reference` schema + staging tables.
    -   [x] Copy raw SQL files into the repo (`backend/geo_sql/`) so Alembic and manual imports can read them without depending on external archives. Trimmed SQL copies now live under `backend/geo_sql/`.
    -   [x] Write a migration that loads regions → subregions → countries → states → cities into staging tables, then inserts/updates the canonical `countries`, `states`, `cities` tables idempotently (e.g., `INSERT ... ON DUPLICATE KEY UPDATE` / MySQL MERGE pattern).
    -   [x] Document how to refresh the data (`alembic upgrade head` runs the migration once; `README` explains updating CSV/SQL seeds and re-running migrations).

### Analysis: migrate-dc Failure (2025-11-10)

Symptoms

-   `make migrate-dc` fails with `IndexError` pointing at `0018_seed_geo_reference.py` on `Path(__file__).resolve().parents[4]`.
-   Backend image previously crashed on `ModuleNotFoundError: phonenumbers`, which masked missing geo data; once fixed, the data import migration still fails.

Root Causes

-   The migration computes the repo root by climbing four parent directories from `/app/alembic/versions/0018_seed_geo_reference.py`. In the container, `Path(...).parents[4]` is out of range; correct root is `parents[2]` (i.e., `/app`).
-   Earlier attempts referenced `docs/geo/...`, which Docker never copied into the backend image (only `app/` ships). Relocating the dataset to `backend/geo_data`/`backend/geo_sql` ensures Docker images and local dev both see the files.
-   Tightly coupling migrations to on-disk repo paths is brittle; the proper pattern is to pull data from a location that exists in the runtime (mounted volume or baked into the image), or provide an explicit environment variable and fail with a clear message when missing.

New Failure (after first hotfix)

-   After wiring `GEO_DATA_DIR` and mounting the CSVs, `make migrate-dc` fails with `pymysql.err.ProgrammingError: (1146) Table '...countries' doesn't exist` triggered by the seeding migration attempting `INSERT INTO countries ...`.
-   This indicates the canonical geo tables (`countries`, `states`, `cities`) do not exist yet on a fresh database. We introduced seeding (0018) without first creating these tables via an earlier migration.

Plan — Migration Seeding Robustness

-   Data path & discovery
    -   [x] Replace brittle path math with an explicit env var `GEO_DATA_DIR` (default: `/app/geo_data`).
    -   [x] If the directory is missing, fail with a clear, actionable error (`DATA_DIR not found; mount docs CSVs into /app/geo_data or set GEO_DATA_DIR`).
-   Docker dev integration
    -   [x] Ensure `../backend` is mounted in dev compose so `backend/geo_data` appears at `/app/geo_data` automatically (no extra bind required once the dataset lives inside the backend tree).
    -   [x] Document the mount and the env var in README; clarify that prod builds can either bake the CSVs into the image at `/app/geo_data` or run the seed in a job with a volume.
-   Migration shape
    -   [x] Modify `0018_seed_geo_reference.py` to resolve `DATA_DIR` from `os.environ.get('GEO_DATA_DIR', '/app/geo_data')` and stream batches (already implemented) with idempotent upserts.
    -   [x] Add guardrails: small batch size, per-table progress logs (INFO), and explicit stats at the end (rows attempted/ingested), respecting Alembic’s autocommit for MySQL.
    -   [x] Accept CSV schema columns exactly used by our canonical tables; ignore non-required columns.
-   Geo tables creation
    -   [x] Ensure the canonical tables exist before seeding. To avoid rewriting the chain, extend the seeding migration (0018) to create `countries`, `states`, and `cities` when missing using information_schema checks (DDL only if not present). This keeps the chain append-only for already-applied environments while fixing fresh installs.
    -   [x] DDL types/indexes: MEDIUMINT UNSIGNED PK for ids (aligns with 0017’s foreign keys), `countries.iso2` indexed, `states`: indexes on `country_id` and `(country_id, iso2)`, `cities`: indexes on `country_id`, `state_id`, `(country_id, state_id)`. Avoid strict unique constraints that could block dataset oddities; rely on app-level normalization and lookups.
    -   [x] Optionally add simple covering index for name search if E2E perf requires it; otherwise rely on `(country_id)` and `(state_id)` filters plus `LIKE` (deemed unnecessary after validating EXPLAIN plans; keeping note for future).
-   Safety & performance
    -   [x] Skip seeding in ephemeral test runs by honoring `GEO_SEED=false` env to avoid long imports in CI (CI has its own minimal fixtures).
    -   [x] Ensure the canonical tables have PKs/unique constraints to make `ON DUPLICATE KEY` effective (already true for ID PKs).

Acceptance Criteria

-   `make migrate-dc` runs to completion on a clean dev stack with the CSVs mounted at `/app/geo_data`, and `SELECT COUNT(*)` shows non-zero rows for `countries`, `states`, `cities`.
-   Running `make migrate-dc` again is idempotent and finishes quickly.
-   If `GEO_DATA_DIR` is missing, Alembic aborts with a clear one-line actionable error, not a Python traceback.
-   CI is unaffected: running migrations in test mode doesn’t attempt the heavy seed when `GEO_SEED=false`.

Task List (Hotfix — Migrations)

-   [x] Update migration `0018_seed_geo_reference.py` to use `GEO_DATA_DIR` and provide clear errors; add `GEO_SEED` bypass.
-   [x] Update `infra/docker-compose.dev.yml` to mount CSVs into `/app/geo_data` and export `GEO_DATA_DIR` in the backend service env.
-   [x] Add README snippet under “Geo seeding” explaining the mount, env vars, and how to bake data for prod.
-   [x] Add DDL (create-if-missing) for `countries`, `states`, `cities` to 0018 so seeding never runs before the tables exist.
-   [x] Re-run `make migrate-dc`, verify counts for PH/Singapore sampling and overall totals. Re-run to confirm idempotency (validated after latest migration fixes; rerun is clean).

## Hotfix — City Combobox UX (2025-11-11)

-   [x] Provide a fallback list when virtualization hasn’t mounted yet so users immediately see city options (limited to first 200 entries). Virtualization still kicks in automatically once the scroll container is ready for very large lists.
-   [x] Monitor performance; if backend starts enforcing pagination/limits, update the frontend to leverage those endpoints.

## Hotfix — Inline Helper Alignment (2025-11-13)

-   [x] Analyze the misalignment on the Step 1 City field and Step 2 Contact phone field; confirm helper text stretching is the cause.
-   [x] Update the Step 1 address grid to align items to the start so helper descriptions don’t shift neighboring inputs.
-   [x] Update the Step 2 contact grid with the same `items-start` behavior to keep Work email and Contact phone aligned.
-   [x] Smoke-test `/signup/register-university` to ensure both fields stay aligned before and after selecting values.
-   [x] Run targeted frontend tests (register-university suite) to ensure no regressions.

## 10) Final Verification

-   [x] Run backend tests; verify geo lookups and phone normalization (`make ci` backend segment green on 2025‑11‑12).
-   [x] Run frontend tests; verify combobox UX, preview, and payload (Vitest `register-university` suite green on current iteration—will rerun at final review if needed).
-   [x] Manual QA on `/signup/register-university` for dependent selects, phone input, and submission success.
-   [x] Verify rate limiting behavior on geo endpoints (no undue throttling during normal usage).

---

## Notes on References (for implementation)

-   Geo database installation: prefer Context7 records if available; otherwise see https://docs.countrystatecity.in/database/installation/sql-server
-   Phone input:
    -   shadcn phone input: https://github.com/omeralpi/shadcn-phone-input and https://shadcn-phone-input.vercel.app/#setup
    -   react-phone-number-input: https://catamphetamine.gitlab.io/react-phone-number-input/
-   Apply guidance compatible with our pinned versions and repo patterns.
