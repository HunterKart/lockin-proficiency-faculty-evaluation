# Handoff — Tenant Auth & RBAC Foundation (2025-10-24)

## Snapshot

-   Branch: `003-tenant-auth-rbac`
-   US1–US5 shipped previously; this cut adds the UCLM tenant seed set, documentation polish, and regression coverage.

## Completed Work (this iteration)

-   Resolved login failures for seeded UCLM users by normalizing the MySQL `users.status` enum to lowercase via Alembic revision `0009_normalize_user_status_enum`; earlier environments created the enum with uppercase values so SQLAlchemy rejected the `'active'` payload returned from queries. The migration now introspects the existing ENUM, drops the constraint to `VARCHAR`, rewrites legacy rows, and recreates the ENUM with the lowercase literal set—fresh databases are left untouched.
-   Updated the ORM enum mapping (`backend/app/models/user.py`) to persist and hydrate the `UserStatus` enum using its string values, preventing future case mismatches between SQLAlchemy and MySQL.
-   Tightened login validation feedback: the backend now returns actionable messages for missing identifier/password inputs with audit-friendly codes, and the frontend surfaces those messages inline (including client-side checks before issuing the request). Added unit and integration tests on both stacks to cover success, throttling, validation, and elevated PIN paths.
-   Locked down the placeholder dashboards: `/dashboard/*` routes now require an active session, redirect unauthenticated visitors to `/login`, coerce authenticated users to their role-appropriate dashboard, and expose a logout action that hard-expire the auth cookie. Added React Query/TanStack Router guards, a reusable session loader, placeholder components with logout affordances, and Vitest coverage to prevent regressions.
-   Login now honours `?redirect=` query strings (including dashboard routes with search/hash fragments) so users bounced from protected pages return to their intended destination after authenticating.
-   Seeded an additional student test account (`uclm-23210792`, Jimarnie Parro Branzuela) to support forgot-password flows; hashes and counts update automatically through the shared helper and regression tests.
-   Converted authentication to a server-trusted, cookie-based workflow: non-“remember me” sessions now issue browser-session cookies, persistent sessions set explicit `Max-Age`/`Expires`, and all cookies ship with `HttpOnly`, `Secure`, and `SameSite=Lax`. `/dashboard/*` and auth APIs re-fetch `/api/v1/auth/session` to gate access, and the SPA bootstraps session state on load so refreshes keep users signed in while browser tabs remain open.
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

-   `alembic upgrade head` now coerces legacy uppercase `users.status` values to lowercase and redefines the enum to keep MySQL in sync with the application enum, unblocking login for development tenants.
-   Server-issued auth cookies drive SPA state: non–“remember me” logins use browser-session cookies, while persistence requests set a 30-day lifetime. Cookies are `HttpOnly; Secure; SameSite=Lax`, `/dashboard/*` is gated until `/api/v1/auth/session` confirms the session, and logout actively expires the cookie.
-   CI backstops login coverage with new FastAPI integration tests (validation + success + PIN) and Vitest/MSW flows validating dynamic frontend error handling, plus protected-route tests confirming dashboard gating, logout behaviour, and redirect handling for authenticated roles.
-   Local environments running `alembic upgrade head` now receive the UCLM tenant + 12 users automatically; seed logic is idempotent and shared between migration and tests.
-   Seeded accounts: four students, three faculty, three department heads, one university admin, one super admin; admin/super admin carry hashed six-digit PINs (`482915`, `907531` respectively).
-   Documentation and quickstart list the development credentials so QA can locate/remove them when preparing production data.
-   No outstanding auth tasks remain in Phase 8 / Polish.

## Seed Data (Do Not Remove)

> **Important:** Keep this section intact in future updates unless the seed data strategy changes. It documents development-only identities that **must not** ship to production environments. If deployment automation needs to strip these records, reference the identifiers below.

-   University: `University of Cebu: Lapu-Lapu and Mandaue (UCLM)` — acronym `UCLM`, address `A. C. Cortes Avenue, Mandaue City, Philippines, 6014`, registration request contact `arlene.mendoza@uclm.edu.ph`.
-   Role seed expectations: `student`, `faculty`, `department_head`, `university_admin`, `super_admin`.
-   User credentials (dev only):  
    - Students: `uclm.maria.santos`, `uclm.jose.cruz`, `uclm.angela.reyes`, `uclm-23210792`  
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
4. QA the refreshed session model in real browsers (open tab refresh vs. full browser restart) and capture any edge cases (e.g., multi-tab logout).
5. Document env expectations for `AUTH_COOKIE_SECURE`/domain overrides in deployment runbooks and confirm staging/prod values.

## Notes

-   Throttling service still backed by Redis; tests use InMemory stub—reset between cases when expanding coverage.
-   Account lock writes set `users.status='locked'`; ensure downstream flows handle locked status when adding role-guarded routes.
-   Reset tokens persisted in `verification_tokens`; future flows (email verification, high-risk approvals) can reuse the same module.
-   Remember to keep the “Seed Data (Do Not Remove)” section synced with any future changes to development fixtures.
