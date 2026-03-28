# Tasks: Authenticated Shell Foundation

**Input**: Design documents from `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/specs/004-auth-shell-foundation/`
**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Tests are REQUIRED by the constitution. Each story includes backend and/or frontend tests as applicable. Gate on `make ci`.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

-   **[P]**: Can run in parallel (different files, no dependencies)
-   **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
-   Include exact file paths in descriptions (absolute paths)

## Phase 1: Setup (Shared Infrastructure)

Purpose: Confirm core wiring for UI components, API client, and backend router mounts.

-   [x] T001 Update Axios base URL and error interceptors in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/api/client.ts` to ensure `VITE_API_BASE_URL` is used and `requestId` is captured.
-   [x] T002 [P] Initialize shadcn/ui via CLI (`npx shadcn@latest init`) in repo root; ensure `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/components.json` is created and accurate.
-   [x] T003 [P] Add shadcn/ui primitives (`button dialog sheet avatar form input label switch textarea tooltip separator sonner`) using CLI to `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/`.
-   [x] T004 Prepare backend router mounts in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/api/v1/router.py` to include placeholders for `users` and `auth` endpoints.

## Phase 2: Foundational (Blocking Prerequisites)

Purpose: Minimal schema/model scaffolding and static serving used across multiple stories.

-   [x] T005 Create `UserPreferences` model in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/models/user_preferences.py` with fields `user_id`, `theme_mode`, `panel_collapsed`, `admin_group_state`, timestamps.
-   [x] T006 Add `profile_image_path` column to User model in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/models/user.py` (nullable `String(255)`).
-   [x] T007 Import new model in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/db/base.py` so Alembic sees it.
-   [x] T008 Create Alembic migration `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/alembic/versions/004_user_prefs_and_profile_image.py` to add `user_preferences` table and `users.profile_image_path` (with downgrade).
-   [x] T009 [P] Create upload directory `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/static/uploads/profile_images/` and ensure it is served by FastAPI static files in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/main.py`.

## Phase 3: US1 (P1) Land in the authenticated shell by role

Goal: Authenticated users land on role-appropriate Dashboard inside the shell; public header/footer do not render in shell.
Independent Test: Log in for each role and verify shell with left panel renders; correct dashboard loads.

-   [x] T010 [US1] Hide public header/footer for `/$role/dashboard` routes by adjusting shell gating in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/App.tsx`.
-   [x] T011 [P] [US1] Ensure role dashboard route renders the authenticated shell in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/routes/app/dashboard-layout.tsx` (compose shell layout with sidebar and content).
-   [x] T012 [US1] Default `view` search param to `home` in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/routes/app/dashboard-role.tsx` and guard unauthenticated access.
-   [x] T013 [US1] Populate panel header block with avatar fallback, full name, school ID, and role in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/components/layout/AppShellLayout.tsx`.
-   [x] T014 [P] [US1] Frontend test: shell hides public header/footer and lands by role in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/test/auth-shell-landing.test.tsx`.

## Phase 4: US2 (P1) Role-aware navigation and routing

Goal: Role-specific navigation in side panel; each item routes to existing page or placeholder; unauthorized routes redirect to Dashboard with explanation.
Independent Test: For each role, click menu items and confirm navigation; unauthorized route redirects with plain-language message.

-   [x] T015 [P] [US2] Add role menu map in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/routes/role-menu.ts` mapping role → ordered items → `view` values (per FR-020, FR-023) with grouped sections for University Admin.
-   [x] T016 [P] [US2] Implement `DashboardViewSwitch` in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/routes/app/dashboard-view-switch.tsx` to render by `view` (including standard placeholders).
-   [x] T017 [US2] Add unauthorized/unknown `view` redirect to `?view=home` with short explanation in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/routes/app/dashboard-role.tsx`.
-   [x] T018 [P] [US2] Frontend test: role menu binds to allowed views; unauthorized redirect shows explanation in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/test/role-menu-routing.test.tsx`.

## Phase 5: US3 (P1) Manage Profile is fully functional

Goal: Edit name/username, change password with re-auth, upload/replace profile image with constraints, and email change with verification; default avatar when absent.
Independent Test: Update each field; validate image constraints; initiate email change; verify pending and completion; sensitive actions require re-auth.

Backend

-   [x] T019 [US3] Implement `PATCH /api/v1/users/me` (first_name, last_name, middle_name?, username) in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/api/v1/endpoints/users.py`; mount in router at `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/api/v1/router.py`.
-   [x] T020 [US3] Implement `POST /api/v1/auth/password/change` in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/api/v1/endpoints/auth.py` with neutral errors and SlowAPI limits; mount in router.
-   [x] T021 [US3] Implement `POST /api/v1/users/me/email/change-initiate` and `POST /api/v1/users/me/email/change-confirm` in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/api/v1/endpoints/users.py` using `verification_tokens`.
-   [x] T022 [US3] Implement `GET /api/v1/users/me/email/change-status` in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/api/v1/endpoints/users.py` returning `{ pending, new_email? }`.
-   [x] T023 [US3] Implement `POST /api/v1/users/me/profile-image` and `DELETE /api/v1/users/me/profile-image` in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/api/v1/endpoints/users.py` with PNG/JPEG and ≤5 MB validation; store to `app/static/uploads/profile_images/` and persist `profile_image_path`.

Frontend

-   [x] T024 [P] [US3] Create Manage Profile view in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/features/profile/ManageProfile.tsx` for name/username edits (UI “Display name” composes first+last), wired to PATCH endpoint.
-   [x] T025 [P] [US3] Add password change form in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/features/profile/PasswordChangeForm.tsx` calling `/auth/password/change`.
-   [x] T026 [P] [US3] Add email change initiate UI with pending indicator in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/features/profile/EmailChange.tsx` calling initiate/confirm/status endpoints.
-   [x] T027 [US3] Implement avatar uploader with constraints in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/features/profile/AvatarUploader.tsx`; show default avatar when empty and a soft warning for files > 2 MB.
-   [x] T028 [US3] Wire panel header “Manage Profile” link to `?view=profile` in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/components/layout/AuthShell.tsx`.

Tests

-   [x] T029 [P] [US3] Backend tests: PATCH /users/me (validations, username uniqueness), password change (neutral errors), email change initiate/confirm/status, profile image constraints in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/tests/test_users_profile.py`.
-   [x] T030 [P] [US3] Frontend tests: ManageProfile field validation, password change, email change pending indicator, avatar constraints in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/test/manage-profile.test.tsx`.

## Phase 6: US4 (P2) Theme switcher with persistence and fallback

Goal: Toggle light/dark instantly across shell and content; persist with account; local fallback when server unavailable with later reconciliation.
Independent Test: Toggle theme and reload; verify persistence across routes/sessions; simulate offline and confirm local persistence then reconciliation.

Backend

-   [x] T031 [US4] Implement `GET /api/v1/users/me/preferences` and `PUT /api/v1/users/me/preferences` in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/api/v1/endpoints/users.py` returning/saving `theme_mode` and `panel_collapsed`.

Frontend

-   [x] T032 [P] [US4] Add Theme toggle control in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/features/shell/ThemeToggle.tsx`; bind to server; apply CSS tokens.
-   [x] T033 [US4] Implement local fallback and reconciliation logic in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/features/shell/ThemeToggle.tsx` and persist to `localStorage` when server write fails.
-   [x] T034 [P] [US4] Frontend tests: server persistence + local fallback reconciliation in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/test/theme-toggle.test.tsx`.

## Phase 7: US5 (P2) Notifications overlay anchor

Goal: An in‑shell Notifications overlay opens from two triggers: (1) the account footer dropdown item “Notifications” and (2) a bell icon at the upper‑right of the main content header. No backend calls; closing restores prior page state without navigation.
Independent Test: Open/close overlay from both triggers without navigation; empty state visible; accessible labels/roles present.

-   [x] T035 [P] [US5] Implement shared Notifications overlay component (shadcn/ui Popover, `npx shadcn@latest add popover`; Sheet fallback on small screens) in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/features/shell/NotificationsOverlay.tsx`.
-   [x] T036 [P] [US5] Add header bell trigger at the upper‑right of the main content header and connect it to the shared overlay.
-   [x] T037 [P] [US5] Update account footer dropdown: change “Notifications” action to open the shared overlay (remove navigation to any route).
-   [x] T038 [P] [US5] Remove/retire route-based notifications view (e.g., `?view=notifications`) and adjust allowed view guards/tests accordingly.
-   [x] T039 [P] [US5] Frontend test: both triggers open the same overlay; ESC and outside‑click close; ARIA roles/labels are present; URL does not change in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/test/notifications-overlay.test.tsx`.

## Phase 8: US6 (P2) Contact Us round-trip

Goal: Render existing public Contact inside shell; prefill name/email; include “Back to Dashboard”; reliably return to Dashboard; hidden for super admin.
Independent Test: From shell, open Contact; fields prefilled; submit/cancel returns to Dashboard; session preserved.

-   [x] T037 [P] [US6] Extract reusable contact form to `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/features/contact/ContactForm.tsx` from `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/routes/public/contact.tsx`.
-   [x] T038 [US6] Implement in-shell Contact view at `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/features/shell/ContactView.tsx` that uses `ContactForm` with prefilled session values and “Back to Dashboard”.
-   [x] T039 [US6] Hide “Contact Us” in menu for super admin in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/routes/role-menu.ts`.
-   [x] T040 [US6] Backend test: Tickets visibility RBAC (submissions visible only to super admins) in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/tests/test_tickets_visibility.py`.

## Phase 9: US7 (P3) Collapsible panel and admin groups remember state

Goal: Side panel collapses/expands (this is already complete and already implemented/developed); admin groups remember expansion/collapsed state; persist via preferences with local fallback; collapsed mode shows current route icon highlight + tooltip.
Independent Test: Toggle panel; reload; state persists; admin groups remember open/close; collapsed-mode indicator present.

-   [x] T041 [P] [US7] Implement side panel collapse/expand with pointer cursor in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/components/layout/AuthShell.tsx`; persist `panel_collapsed` via preferences API.
-   [x] T042 [US7] Persist admin group expansion state (JSON) via preferences in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/components/layout/AuthShell.tsx` using `admin_group_state`.
-   [x] T043 [US7] Add collapsed-mode current route indicator (icon highlight + accessible tooltip) in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/components/layout/AuthShell.tsx`.
-   [x] T044 [P] [US7] Frontend tests: collapsed indicator + group persistence in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/test/sidebar-collapsed-state.test.tsx`.

## Final Phase: Polish & Cross‑Cutting Concerns

-   [x] T045 Ensure all interactive controls use pointer cursor, disabled states are consistent in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/styles/globals.css` and related component files.
-   [x] T046 Add short non-technical explanation component for unauthorized redirects in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/features/shell/UnauthorizedNotice.tsx` and use in redirect path.
-   [x] T047 Wire “Log out” control at bottom of panel in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/frontend/src/components/layout/AuthShell.tsx` to reuse existing sign-out and navigate to `/login`.
-   [x] T048 Add SlowAPI rate limiting to password change and email-change-initiate endpoints in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/api/v1/endpoints/auth.py` and `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/app/api/v1/endpoints/users.py`.
-   [x] T049 Backend tests: error responses include `requestId` and leak no internals in `/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend/tests/test_error_handling.py`.

---

## Dependencies (Story Order)

-   US1 → US2 → US3 → US4 → US5 → US6 → US7
-   Foundational (Phase 2) must precede US3/US4/US7

## Parallel Execution Examples

-   Within US3: T024/T025/T026 run in parallel to T023 (frontend vs backend split).
-   Within US4: T032 can start in parallel with T031 using mocked preferences.
-   Within US2: T015 and T016 can proceed in parallel.
-   Global: T009 (static files) can run in parallel with model/migration tasks.

## Independent Test Criteria per Story

-   US1: Landing in shell by role; header/footer absent; default view; header block populated.
-   US2: Role menu routes resolve or show placeholders; unauthorized view redirects with explanation; grouped sections render for University Admin.
-   US3: Profile edits; password change (re-auth, neutral errors); avatar constraints + soft warning; email change pending → confirm.
-   US4: Theme toggles instantly; persists across sessions; local fallback reconciles.
-   US5: Notifications overlay opens/closes from both triggers; titled “Notifications”; “No notifications yet” state; accessible; no route changes.
-   US6: Contact in-shell; prefilled fields; Back to Dashboard; hidden for super admin; Tickets visibility restricted to super admins.
-   US7: Panel collapse persists; admin groups remember expansion state; collapsed-mode indicator present.

## MVP Scope

-   Recommended MVP: US1 (shell landing) + US2 (role-aware navigation with placeholders). This delivers cohesive navigation and enables early validation.

## Format Validation

-   All tasks follow the required checklist format: `- [ ] T### [P?] [Story?] Description with absolute file path`.
-   Story labels are present only for story phases (US1–US7). Setup and Foundational have no story label per rules.
