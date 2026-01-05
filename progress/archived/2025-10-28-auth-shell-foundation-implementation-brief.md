# Implementation Brief — Authenticated Shell Foundation (004-auth-shell-foundation)

Date: 2025-10-28
Repository: /home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation

## Scope & Branch

-   Feature branch: `004-auth-shell-foundation`
-   Specs directory: `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/specs/004-auth-shell-foundation`
    -   Plan: `.../plan.md`
    -   Spec: `.../spec.md`
    -   Research: `.../research.md`
    -   Data Model: `.../data-model.md`
    -   OpenAPI: `.../contracts/openapi.yaml`
    -   Tasks: `.../tasks.md`

## Golden Constraints

-   Route model: single dashboard path per role `/$role/dashboard` with `view` search param; no new paths (FR-023/024).
-   UI must use shadcn/ui + Tailwind v4 tokens; placeholders use `placeholder:text-muted-foreground`.
-   Backend async-only; include `requestId` in error payloads; rate limit public endpoints with slowapi; no secrets/PII in logs.
-   Tests are mandatory for all new code; CI gate via `make ci`.

## Tech Stack

-   Backend: Python 3.12.10, FastAPI (async), SQLAlchemy[asyncio], MySQL 8, Alembic, Redis, RQ, fastapi-users 14.0.1, Pydantic v2
-   Frontend: Node 24.11.1+, React 19, Vite, TypeScript, Tailwind CSS v4, shadcn/ui, TanStack Router/Query, Axios, Zod

## Progress Log — 2025-10-28

-   Completed Phase 1 setup tasks T001–T003:
    -   Hardened Axios client base URL resolution and normalized `requestId` propagation in `frontend/src/api/client.ts`; updated `ApiError` typing to surface captured IDs.
    -   Verified ignore files and existing shadcn/ui wiring; retained prior primitives without overwrite.
    -   Added required shadcn/ui components via CLI (`sheet`, `avatar`, `form`, `label`, `switch`, `textarea`, `tooltip`, `separator`) and introduced the Sonner-based toast replacement (`src/components/ui/sonner.tsx`).
-   Captured documentation references through Context7 to ensure CLI usage aligns with current shadcn guidance (toast → Sonner).

### Pending Next Steps

-   Finish Phase 1 by preparing backend router mounts (T004) for future auth/users endpoints before advancing to foundational data model work (T005–T009).
-   Keep `components.json` and newly generated UI primitives under version control; coordinate future shadcn additions to avoid overwriting customised components.

## Route Model & Navigation

-   Dashboard entry: `/$role/dashboard` where role ∈ {student, faculty, department-head, university-admin, super-admin}
-   View selection: `?view=home|profile|contact|insights|...` (per role; see spec “Role Menu → Route Bindings”)
-   Manage Profile: header routes to `?view=profile`
-   Unknown/unauthorized `view`: redirect to `?view=home` with short explanation

## Backend API Contracts (OpenAPI alignment)

-   `PATCH /api/v1/users/me` — update `first_name`, `last_name`, `middle_name?`, `username`
-   `GET /api/v1/users/me/preferences` — read `theme_mode`, `panel_collapsed`, `admin_group_state?`
-   `PUT /api/v1/users/me/preferences` — upsert preferences
-   `POST /api/v1/users/me/profile-image` — multipart PNG/JPEG, ≤5 MB (warn >2 MB in UI), return normalized URL
-   `DELETE /api/v1/users/me/profile-image` — remove avatar
-   `POST /api/v1/auth/password/change` — `{ current_password, new_password }` (neutral errors + rate limit)
-   `POST /api/v1/users/me/email/change-initiate` — send verification; record pending
-   `POST /api/v1/users/me/email/change-confirm` — confirm via token; swap email
-   `GET /api/v1/users/me/email/change-status` — `{ pending: boolean, new_email?: string }`

Notes

-   JSON field names are snake_case; `User` schema includes `university_id`, `first_name`, `token_version`, etc.
-   Profile image storage path on disk; API returns normalized URL.

## Data Model Changes

-   users: add `profile_image_path VARCHAR(255) NULL`
-   user_preferences (1:1 by `user_id`):
    -   `theme_mode ENUM('light','dark','system') DEFAULT 'system'`
    -   `panel_collapsed BOOLEAN DEFAULT FALSE`
    -   `admin_group_state JSON NULL`
    -   timestamps with `CURRENT_TIMESTAMP` and `ON UPDATE`

## Frontend Implementation Notes

-   Initialize shadcn/ui CLI; add primitives: button, dialog, sheet, avatar, form, input, label, switch, textarea, tooltip, separator, toast.
-   Add `frontend/src/routes/role-menu.ts` with role → items → `view` values (groups for University Admin).
-   Add `frontend/src/routes/app/dashboard-view-switch.tsx` to render by `view` (include standard placeholders).
-   Auth shell header must display avatar (fallback initials), full name, school ID, role. Manage Profile link to `?view=profile`.
-   Notifications overlay uses shadcn/ui, titled “Notifications”, benign empty state; no data calls this phase.
-   Theme toggle uses CSS tokens; server persistence with local fallback + reconciliation.
-   Collapsed sidebar: maintain current-route icon highlight + accessible tooltip.

## Testing Requirements (Constitution)

-   Backend (pytest + httpx.ASGITransport + respx):
    -   Users/me update, password change (neutral errors), email change (initiate/confirm/status), profile image validation, preferences get/put
    -   Error responses include `requestId` and leak no internals
    -   Tickets RBAC: submissions visible only to super admins (FR-018)
-   Frontend (Vitest + Testing Library + MSW):
    -   Shell landing hides public header/footer; route-by-role
    -   Role-menu routing, grouped sections render; unknown/unauthorized redirects with explanation
    -   Manage Profile validation; pending email indicator; avatar constraints with soft warning
    -   Theme persistence + local fallback reconciliation
    -   Notifications overlay accessibility
    -   Sidebar collapsed indicator + group persistence

## Implementation Order & Pointers

-   Start with Foundational DB + static serving
    -   `backend/app/models/user_preferences.py`
    -   add column in `backend/app/models/user.py`
    -   import in `backend/app/db/base.py`
    -   create Alembic migration and serve `backend/app/static/uploads/profile_images/`
-   US1 Shell landing; US2 Role-aware navigation + placeholders
-   US3 Manage Profile (+ password, email change incl. status, avatar)
-   US4 Theme persistence; US5 Notifications; US6 Contact in-shell; US7 Sidebar memory + indicator; Polish
-   Tasks file: `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/specs/004-auth-shell-foundation/tasks.md`

## Acceptance Checks by Story

-   US1: Shell renders for auth users; no public header/footer; `view=home` default
-   US2: Role menu routes resolve or show placeholders; unauthorized redirects with explanation; grouped admin sections
-   US3: Edit first/last/username; password change (re-auth, neutral errors); email change pending → confirm; avatar constraints + fallback
-   US4: Toggle theme applies instantly; persists; local fallback reconciles later
-   US5: Overlay titled “Notifications”; empty state; no navigation on close
-   US6: Contact in-shell; prefilled fields; Back to Dashboard; hidden for super admin; Tickets visibility restricted to super admins
-   US7: Panel collapse persists; admin groups remember expansion; collapsed-mode indicator + tooltip

## Commands

-   Setup: `make setup`
-   Dev: `make dev-backend` and `make dev-frontend`
-   Migrations: `make migrate` (or `make migrate-dc` in Docker)
-   CI gate: `make ci`

## Files Likely Touched

-   Backend
    -   `backend/app/api/v1/endpoints/users.py`
    -   `backend/app/api/v1/endpoints/auth.py`
    -   `backend/app/api/v1/router.py`
    -   `backend/app/models/user.py` (add `profile_image_path`)
    -   `backend/app/models/user_preferences.py` (new)
    -   `backend/app/db/base.py` (import new model)
    -   `backend/tests/*.py` (new tests)
-   Frontend
    -   `frontend/src/components/layout/AuthShell.tsx`
    -   `frontend/src/routes/role-menu.ts`
    -   `frontend/src/routes/app/dashboard-view-switch.tsx`
    -   `frontend/src/features/profile/*`
    -   `frontend/src/features/shell/*`
    -   `frontend/src/api/client.ts`
    -   `frontend/src/test/*.test.tsx`

## Risks & Gotchas

-   Do not add new route paths; bind views via `?view=` only
-   Keep API payloads snake_case; align Pydantic and OpenAPI
-   “Display name” in UI is first+last; no `display_name` column
-   Ensure requestId present in error responses; avoid leaking internal details
-   Remember to run shadcn/ui CLI and keep `frontend/components.json` accurate

## MVP Scope

-   US1 + US2 deliver navigable authenticated shell with placeholders and are recommended for the first merge.

---

## Compact Progress Summary — 2025-10-28 (Session Recap)

- **Backend changes**
  - Added `user_preferences` model with `theme_mode` enum, `panel_collapsed`, `admin_group_state` (mutable JSON), timestamps.
  - Added `users.profile_image_path` column and relationship to preferences; imported the model in `backend/app/db/base.py`.
  - Created Alembic migration `0011_user_prefs_profile_image` with dialect-aware enum handling and sensible defaults; added downgrade.
  - Mounted static file serving and ensured upload directory exists for profile images in `backend/app/main.py`.

- **Migrations (Docker/MySQL)**
  - Fixed `Data too long for column 'version_num'` by shortening the Alembic revision ID (≤32 chars) from `0011_user_prefs_and_profile_image` → `0011_user_prefs_profile_image`.
  - Verified `make migrate-dc` successfully applies all revisions up to HEAD.

- **Frontend foundations**
  - Introduced `AuthFormShell` and switched public auth routes to use it (`login.tsx`, `forgot-password.tsx`).
  - Implemented `AppShellLayout` (panel header + Logout) and refactored `dashboard-layout.tsx` to render authenticated content within it.
  - Completed T010: hid public `PublicHeader`/`PublicFooter` on dashboard routes by gating in `src/App.tsx`.
  - Preserved canonical route `/$role/dashboard` and existing redirect behavior in `routes/router.tsx`; left role view placeholder intact in `dashboard-role.tsx`.

- **Lint / Typecheck / Tests**
  - Resolved ESLint rule `react-refresh/only-export-components` by not exporting the `useFormField` hook from `components/ui/form.tsx` (hook remains internal).
  - `npm run lint`, `npm run typecheck` both pass.
  - Frontend tests: 20 files, 60 tests — all passing.
  - Backend tests: 46 tests — all passing.
  - `make ci` green end-to-end.

- **Documentation updates**
  - Added tooling note to `AGENTS.md`: Keep Alembic `revision` identifiers ≤32 chars for MySQL (`alembic_version.version_num`) to avoid migration failures. Prefer shortening slugs over altering the table.

- **What remains for Phase 3 (US1)**
  - T011: Compose authenticated shell with left sidebar + content inside `AppShellLayout` (retain current header/logout for test stability).
  - T012: Default `view=home` via route `validateSearch` and guard unauthenticated access in `dashboard-role.tsx`.
  - T013: Populate header block with avatar fallback, full name, school ID, and role using `/api/v1/auth/me`.
  - T014: Add a focused frontend test verifying shell hides public header/footer and lands by role.
