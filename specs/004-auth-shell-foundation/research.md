# Phase 0 Research — 004-auth-shell-foundation

This document consolidates decisions that resolve open questions from the plan and aligns the feature with the repository’s standards and existing code.

Sources considered: README.md, AGENTS.md, .specify/memory/constitution.md, helpful-standards/*, apps/frontend/package.json, apps/backend/requirements-dev.txt, existing frontend routes and backend auth endpoints.

---

## Decisions

- **[Routing model: single dashboard path + search param]**
  - Decision: Keep the canonical path at `/$role/dashboard` and introduce a `view` search param to select in-shell views (e.g., `?view=home|profile|insights|contact`). Default to `home` per role.
  - Rationale: Satisfies spec (FR-023/024) without adding new paths; keeps caching/guards simple with TanStack Router loaders already in place.
  - Alternatives considered: Multiple nested routes per item → rejected to avoid path explosion and keep redirects stable with session-based role routing.

- **[Public header/footer inside shell]**
  - Decision: Hide public header/footer for all `/$role/dashboard` routes in `AppShell` (treat dashboard routes as authenticated shell context, not public pages).
  - Rationale: Matches spec FR-001 and UX consistency in Constitution II.
  - Alternatives considered: Keep header/footer and override per-page → rejected (visual drift, violates spec).

- **[Role menu configuration]**
  - Decision: Add a centralized `role → ordered menu items → view` map in `apps/frontend/src/routes/role-menu.ts` and render the side panel from this config. Manage Profile header routes to `?view=profile`.
  - Rationale: Prevents drift, enables unit tests, satisfies FR-005/020/021.
  - Alternatives considered: Hardcode per-screen menus → rejected (duplication, drift risk).

- **[Theme + side-panel state persistence]**
  - Decision: Persist in server via a new `user_preferences` table (MySQL) with columns: `user_id (FK)`, `theme_mode ENUM('light','dark','system')`, `panel_collapsed BOOL`, `admin_group_state JSON`, timestamps. Provide REST under `/api/v1/users/me/preferences` (GET/PUT).
  - Rationale: Meets persistence requirement with simple shape; separates preferences from core identity to reduce coupling and migration churn.
  - Alternatives considered: Columns on `users` → rejected (tight coupling, future expansion harder). Client-only localStorage → rejected (fails account-level persistence requirement).

- **[Profile image storage]**
  - Decision: For this phase, store uploaded images on local disk (e.g., `apps/backend/app/static/uploads/profile_images/`) and save the path in `users.profile_image_path` (new column). Expose endpoints: `POST /api/v1/users/me/profile-image` (multipart, validate PNG/JPEG, ≤5 MB), `DELETE /api/v1/users/me/profile-image`.
  - Rationale: Simple to operate locally/Dev Compose; fulfills constraints (FR-013/014). Column on `users` is sufficient for a single avatar.
  - Alternatives considered: Object storage (S3/GCS) now → deferred to a later milestone; separate `user_profile_images` table → unnecessary complexity for single current avatar.

- **[Manage Profile (name/username)]**
  - Decision: Add `PATCH /api/v1/users/me` with fields `{ first_name, last_name, middle_name?, username }`. Treat “Display name” in the UI as a presentation of `first_name + last_name`; no new `display_name` column is introduced in this phase. Enforce uniqueness of `username` per `(university_id, username)` with friendly errors per helpful-standards.
  - Rationale: Aligns with existing `User` model and `UserUpdate` schema (snake_case), avoids schema churn while meeting the UX requirement.
  - Alternatives considered: Add a `display_name` column → rejected (adds coupling for marginal value); separate endpoints per-field → rejected for overhead.

- **[Password change with re-auth]**
  - Decision: Add `POST /api/v1/auth/password/change` with `{ current_password, new_password }`, throttled by SlowAPI; respond neutrally on error; log audit with `requestId`.
  - Rationale: Matches FR-011, aligns with existing auth modules (`auth/password.py`) and throttling patterns.
  - Alternatives considered: Reuse reset-token flow for authenticated change → rejected (worse UX; unnecessary email round-trip).

- **[Email change with verification]**
  - Decision: Add a two-step flow backed by `verification_tokens`:
    - `POST /api/v1/users/me/email/change-initiate` → sends verification to the new email; returns pending state.
    - `POST /api/v1/users/me/email/change-confirm` → confirms via token; swaps primary email; clears pending.
    - Additionally expose `GET /api/v1/users/me/email/change-status` returning `{ pending: boolean, new_email?: string }` so the UI can reflect the pending state without overloading `GET /users/me`.
  - Rationale: Satisfies FR-012 using existing durable token schema; consistent with reset-password email patterns.
  - Alternatives considered: Immediate email swap → rejected (security risk); 1-step confirm via password only → rejected (email takeover risk).

- **[Notifications overlay anchor]**
  - Decision: Implement as a shadcn/ui Popover anchored to two triggers: (1) account footer dropdown item “Notifications” and (2) a bell icon at the upper‑right of the main content header. No API calls; show “No notifications yet”. On very small screens, allow a Sheet fallback for better ergonomics.
  - Rationale: Aligns with updated FR‑016, keeps interaction lightweight and in‑context, and avoids route churn. Shared state ensures both triggers open the same overlay instance.
  - Alternatives considered: Dialog/Sheet only → heavier than needed for a lightweight stream; separate route → rejected (navigation churn; violates “overlay” requirement).

- **[Contact Us in-shell]**
  - Decision: Render the existing public Contact component inside the dashboard when `?view=contact`; prefill name/email from session and include Back to Dashboard. Hide for super admin.
  - Rationale: Meets FR-017/024 without new paths and preserves shell context.
  - Alternatives considered: Navigate to `/contact` → rejected per spec.

- **[RBAC + unknown/unauthorized views]**
  - Decision: When `view` is unauthorized or unknown for the role, redirect to `?view=home` and show a plain-language explanation.
  - Rationale: Satisfies FR-006/022; keeps behavior deterministic.
  - Alternatives considered: 404 inside shell → rejected (worse UX).

- **[Frontend implementation notes]**
  - Decision: Use shadcn/ui CLI (AGENTS.md) to add primitives: `button`, `dialog`, `sheet`, `avatar`, `form`, `input`, `label`, `switch`, `textarea`, `tooltip`, `separator`, `toast`. Compose a headless `DashboardViewSwitch` to render by `view`. Use `placeholder:text-muted-foreground` for placeholder copy.
  - Rationale: Constitution II + Do/Don’t rules; enforces consistency.
  - Alternatives considered: Custom components/forked styles → rejected.
  - Default avatar strategy: use shadcn/ui `Avatar` fallback with user initials; when `profile_image_path` is present, render the normalized URL from the backend.

- **[Backend implementation notes]**
  - Decision: New endpoints under `apps/backend/app/api/v1/endpoints/` and mounted in `router.py`; async handlers; parameterized SQLAlchemy; `requestId` in errors; SlowAPI limits on public endpoints. Add Alembic migrations for `user_preferences` and `users.profile_image_path`.
  - Rationale: Constitution IV–VI; helpful-standards.
  - Alternatives considered: Ad-hoc DB writes or sync handlers → rejected.

- **[Performance & caching]**
  - Decision: Keep `['auth','session']` `gcTime: 0`; on login/PIN call `clearAuthSessionCache` then refetch `sessionQueryOptions()` before navigating; on logout call `resetAuthEnvironment` and clear router cache (README.md guidance).
  - Rationale: Prevent stale redirects; honors README guardrails.

- **[Testing]**
  - Decision: Backend: add tests for the new endpoints (200/4xx, neutral errors, audit logging). Frontend: test `view` switching, role menu binding, header/footer absence in shell, Manage Profile form validation, Contact Us prefill/return, theme/panel persistence (server + local fallback), notifications overlay accessibility.
  - Rationale: Constitution III; testing-guidelines.

---

## Open Items to Revisit Later

- Object storage for profile images (S3/GCS) and signed URLs.
- Multi-tenant preference overrides per tenant policy (future).
- Scale envelopes (target counts per tenant; concurrent users) — to be confirmed with stakeholders.

---

## Impact Summary

- DB: new table `user_preferences`; add `users.profile_image_path`.
- API: `PATCH /users/me`, `POST /users/me/profile-image`, `DELETE /users/me/profile-image`, `GET/PUT /users/me/preferences`, `POST /auth/password/change`, `POST /users/me/email/change-initiate`, `POST /users/me/email/change-confirm`.
- Frontend: hide public header/footer on `/$role/dashboard`; side panel + `view` switching; Manage Profile, Contact Us in-shell, theme/panel persistence, notifications overlay anchor.
