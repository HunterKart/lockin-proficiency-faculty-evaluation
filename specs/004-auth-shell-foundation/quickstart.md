# Quickstart — 004-auth-shell-foundation

Concise steps to implement and verify the authenticated shell foundation aligned with repo standards.

---

## Prerequisites

- `make setup`
- Prepare env files as per README (`apps/frontend`, `apps/backend`, and `infra`). Ensure `VITE_API_BASE_URL` points to the backend.

---

## Frontend (React 19, Vite, Tailwind v4, shadcn/ui)

1. Add shadcn/ui primitives via CLI
   - `npx shadcn@latest init`
   - `npx shadcn@latest add button popover dialog sheet avatar form input label switch textarea tooltip separator toast`
2. Shell + routing
   - Hide public header/footer on `/$role/dashboard` in `App.tsx` (already wired for auth gate).
   - Implement left side panel (shadcn/ui + Tailwind tokens). Persistent, collapsible to narrow rail; never fully hidden.
   - Centralize role menu → `src/routes/role-menu.ts` mapping to `?view=` values. Manage Profile header → `?view=profile`.
   - Create a `DashboardViewSwitch` to render the correct in-shell view by `view` search param. Default to role `home`.
3. Views (phase scope)
   - Profile: form for name fields (map Display name → `first_name` + `last_name`), username, email change initiation, password change (re-auth), profile image upload.
   - Contact Us: render the existing public contact component inside shell for `?view=contact`; prefill name/email; Back to Dashboard; hidden for super admin.
   - Notifications: shadcn/ui Popover anchored to two triggers — the account footer dropdown item “Notifications” and a bell icon at the upper‑right of the main content header — showing a benign empty state (no API calls). Use a Sheet fallback on small screens if needed.
4. Persistence
   - Theme toggle control in shell; bind to `user_preferences.theme_mode`; fall back to local storage when server write fails; reconcile on next success.
   - Panel collapsed state → `user_preferences.panel_collapsed` with local fallback.
5. Auth caching guardrails (README)
   - After login/PIN verify: call `clearAuthSessionCache`, refetch `sessionQueryOptions()`, then navigate to `session.redirectPath`.
   - Logout: call `resetAuthEnvironment`, navigate to `/login`, clear router cache.

---

## Backend (FastAPI, SQLAlchemy[asyncio])

1. Migrations (Alembic)
   - Add `users.profile_image_path` (nullable VARCHAR(255)).
   - Create `user_preferences` table with `user_id` PK/FC, `theme_mode`, `panel_collapsed`, `admin_group_state`, timestamps.
2. Endpoints under `apps/backend/app/api/v1/endpoints/` and mount in `router.py`
   - `PATCH /api/v1/users/me` — edit `first_name`, `last_name`, `middle_name?`, and `username` (UI “Display name” maps to first/last).
   - `GET /api/v1/users/me/preferences` — read preferences.
   - `PUT /api/v1/users/me/preferences` — upsert preferences.
   - `POST /api/v1/users/me/profile-image` — multipart PNG/JPEG; ≤ 5 MB; store disk path; return normalized URL.
   - `DELETE /api/v1/users/me/profile-image` — remove current image.
   - `POST /api/v1/auth/password/change` — `{ current_password, new_password }`, neutral errors, audit.
   - `POST /api/v1/users/me/email/change-initiate` — start email change with verification token to new address.
   - `POST /api/v1/users/me/email/change-confirm` — confirm via token; swap email.
3. Conventions
   - Async handlers only; parameterized SQLAlchemy; `slowapi` for public limits; include `requestId` in error responses; never log secrets/PII.

---

## Testing

- Backend (pytest + httpx + respx): tests for 200/4xx, neutral errors, auth guards, size/type validation for uploads, preferences upsert.
- Frontend (Vitest + Testing Library + MSW):
  - Role menu binds to allowed `view` values; unknown/unauthorized → redirect to `?view=home` with explanation.
  - Manage Profile form validation and success paths.
  - Theme/panel server persistence + local fallback behavior.
  - Notifications overlay opens/closes without navigation; accessible output.
  - Shell hides public header/footer inside dashboard.

---

## Run & Verify

- `make dev-backend` and `make dev-frontend`
- Create/update migrations → `make migrate` (or `make migrate-dc` in Docker)
- CI gates: `make ci`
