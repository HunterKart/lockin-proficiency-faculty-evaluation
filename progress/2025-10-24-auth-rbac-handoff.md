# Handoff — Tenant Auth & RBAC Foundation (2025-10-24)

## Snapshot

-   Branch: `003-tenant-auth-rbac`
-   US1–US5 shipped previously; this cut adds the UCLM tenant seed set, documentation polish, and regression coverage.

## Completed Work (this iteration)

-   Added reusable seed helpers at `backend/app/db/seeds/uclm.py` and Alembic revision `0008_seed_uclm_and_users` to provision the UCLM tenant, registration request, canonical role rows, and 11 sample users with salted credentials and PIN hashes where required.
-   Created `backend/tests/integration/auth/test_seed_data.py` to validate the seed helper (counts per role, hashed PINs, university metadata).
-   Synced docs (`docs/database-schema.md`, `specs/003-tenant-auth-rbac/quickstart.md`) with the seeded schema/state and documented development-only credentials and rate-limit environment toggles.
-   Touched polish tasks (T056–T060) and updated `specs/003-tenant-auth-rbac/tasks.md` to mark US6/P tasks complete.
-   Ran `pytest` for backend suites; all targeted tests are green.
-   Stabilized frontend auth/login Vitest suites by extending the `@tanstack/react-router` mock with `useRouterState` across `frontend/src/test/*.test.tsx`, matching the runtime hook usage introduced in `frontend/src/routes/public/login.tsx`.
-   Removed the legacy `.eslintignore` file that conflicted with the flat config and moved the ignore patterns into `globalIgnores` within `frontend/eslint.config.js` to clear the CLI warning.
-   Normalized backend import groups (standard-library → third-party → first-party) per `ruff`'s `I` rules across auth services, models, and Alembic migrations; this keeps `ruff check --select I` and `make lint` green without follow-up churn.
-   Captured the above regressions, fixes, and linting guardrails in `AGENTS.md` so future contributors avoid repeating these failures.

## Current State

-   Local environments running `alembic upgrade head` now receive the UCLM tenant + 11 users automatically; seed logic is idempotent and shared between migration and tests.
-   Seeded accounts: three students, three faculty, three department heads, one university admin, one super admin; admin/super admin carry hashed six-digit PINs (`482915`, `907531` respectively).
-   Documentation and quickstart list the development credentials so QA can locate/remove them when preparing production data.
-   No outstanding auth tasks remain in Phase 8 / Polish.

## Seed Data (Do Not Remove)

> **Important:** Keep this section intact in future updates unless the seed data strategy changes. It documents development-only identities that **must not** ship to production environments. If deployment automation needs to strip these records, reference the identifiers below.

-   University: `University of Cebu: Lapu-Lapu and Mandaue (UCLM)` — acronym `UCLM`, address `A. C. Cortes Avenue, Mandaue City, Philippines, 6014`, registration request contact `arlene.mendoza@uclm.edu.ph`.
-   Role seed expectations: `student`, `faculty`, `department_head`, `university_admin`, `super_admin`.
-   User credentials (dev only):  
    - Students: `uclm.maria.santos`, `uclm.jose.cruz`, `uclm.angela.reyes`  
    - Faculty: `uclm.luis.ramirez`, `uclm.patricia.gomez`, `uclm.ramon.villanueva`  
    - Department heads: `uclm.carmen.flores`, `uclm.eduardo.perez`, `uclm.noemi.castillo`  
    - University admin: `uclm.helen.bautista` — PIN `482915`  
    - Super admin: `uclm.victor.delgado` — PIN `907531`
-   All passwords are salted/hashed; see `backend/app/db/seeds/uclm.py` for plaintext inputs used during seeding.
-   Removal strategy for production: delete Alembic revision `0008_seed_uclm_and_users` (or run its downgrade) and re-seed with environment-specific data; alternatively, prune rows by email/username/tenant acronym at deploy time.

## Next Up

1. Coordinate with deployment to ensure the seed revision is either excluded or replaced for production installs.
2. Optional: add CLI tooling to toggle seed data post-migration if multiple environments require different fixtures.
3. Run `make ci` before merging into mainline to re-validate full stack (pending).

## Notes

-   Throttling service still backed by Redis; tests use InMemory stub—reset between cases when expanding coverage.
-   Account lock writes set `users.status='locked'`; ensure downstream flows handle locked status when adding role-guarded routes.
-   Reset tokens persisted in `verification_tokens`; future flows (email verification, high-risk approvals) can reuse the same module.
-   Remember to keep the “Seed Data (Do Not Remove)” section synced with any future changes to development fixtures.
