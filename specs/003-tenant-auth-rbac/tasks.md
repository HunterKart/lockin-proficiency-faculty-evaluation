# Tasks: Tenant-Aware Auth, RBAC, and Password Reset

**Input**: Design documents from `/specs/003-tenant-auth-rbac/`
**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

## Format: `[ID] [P?] [Story] Description`

- [P] = can run in parallel (different files, no dependencies)
- [Story] = user story label (US1, US2, ...). Only include on user-story phases.
- Include exact file paths in descriptions.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish auth module structure, env/config hooks, and documentation pointers.

- [X] T001 Create backend auth service package structure in `apps/backend/app/services/auth/` (create `__init__.py`, `email.py`, `throttling.py`, `user_manager.py`)
- [X] T002 [P] Create backend auth endpoints package in `apps/backend/app/api/v1/endpoints/auth/` (create `__init__.py`)
- [X] T003 [P] Add contracts pointer comment to `apps/backend/app/api/v1/endpoints/auth/__init__.py` referencing `specs/003-tenant-auth-rbac/contracts/openapi.yaml`
- [X] T004 Ensure mail config keys in `apps/backend/app/core/config.py` are documented in `README.md: Configuration (Environment)` (MAIL_* entries already present; confirm and adjust wording)
- [X] T005 Link feature quickstart in repo docs: add a short note in `specs/003-tenant-auth-rbac/quickstart.md` to run `make migrate` / `make migrate-dc` before testing flows

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure for auth, RBAC, email verification, and throttling.

- [X] T006 Implement `verification_tokens` SQLAlchemy model in `apps/backend/app/models/verification_token.py` per `docs/database-schema.md`
- [X] T007 Create Alembic revision to add `verification_tokens` table in `apps/backend/alembic/versions/<timestamp>_add_verification_tokens.py`
- [X] T008 Implement base `roles` and `user_roles` models in `apps/backend/app/models/role.py` and `apps/backend/app/models/user_role.py` aligned to `docs/database-schema.md`
- [X] T009 Create Alembic revision to add `roles` and `user_roles` in `apps/backend/alembic/versions/<timestamp>_add_roles_user_roles.py`
- [X] T010 Implement `universities` and `university_registration_requests` models in `apps/backend/app/models/university.py`
- [X] T011 Create Alembic revision to add universities tables in `apps/backend/alembic/versions/<timestamp>_add_universities_and_registration.py`
- [X] T012 Implement `users` model (with `pin_hash`, `token_version`) in `apps/backend/app/models/user.py` (support email/username fields and tenant FK)
- [X] T013 Create Alembic revision to add `users` table in `apps/backend/alembic/versions/<timestamp>_add_users_table.py`
- [X] T014 Implement minimal `audit_logs` model for security events in `apps/backend/app/models/audit_log.py`
- [X] T015 Create Alembic revision to add `audit_logs` table in `apps/backend/alembic/versions/<timestamp>_add_audit_logs.py`
- [X] T016 Wire SQLAlchemy Base imports in `apps/backend/app/db/base.py` to include new models (users, roles, user_roles, verification_tokens, universities, audit_logs)
- [X] T017 Implement FastAPI Users DB adapter and schemas in `apps/backend/app/schemas/user.py` and `apps/backend/app/services/auth/user_manager.py` (username-or-email authentication support)
- [X] T018 Configure CookieTransport + JWTStrategy in `apps/backend/app/services/auth/user_manager.py` (remember-me honored via cookie max-age)
- [X] T019 Initialize FastAPI Users instance and routers in `apps/backend/app/api/v1/endpoints/auth/__init__.py` (expose verify and reset routers under `/auth` prefix)
- [X] T020 Implement mail dependency + send helpers in `apps/backend/app/services/auth/email.py` using fastapi-mail (templated reset email)
- [X] T021 Implement Redis throttling service in `apps/backend/app/services/auth/throttling.py` (60-minute rolling window + 24-hour ceiling; separate login vs PIN ladders)
- [X] T022 Add neutral error helper in `apps/backend/app/api/responses.py` to standardize messages for auth errors and throttling
- [X] T023 Mount auth routers in `apps/backend/app/api/v1/router.py` (include `auth` endpoints package)
- [X] T024 Ensure `apps/backend/app/main.py` imports router with prefix from settings and includes CORS/SlowAPI if required

- [X] T061 Configure slowapi limiter in `apps/backend/app/main.py` and `apps/backend/app/core/config.py` (initialize limiter, attach middleware)
- [X] T062 [P] Apply slowapi rate limits to public auth endpoints (`/auth/login`, `/auth/forgot-password`, `/auth/pin/verify`) in their modules
- [X] T063 Implement RequestID middleware in `apps/backend/app/main.py` (set `X-Request-ID` if absent; include in error responses/logs)
- [X] T064 [P] Add audit logging helper in `apps/backend/app/services/auth/audit.py` to record events with time, user, IP, tenant
- [X] T065 Implement `GET /me` in `apps/backend/app/api/v1/endpoints/auth/me.py` and mount in router
- [X] T066 [P] Add minimal RBAC helper in `apps/backend/app/services/auth/rbac.py` (role/tenant checks for future guarded routes)

**Checkpoint**: Foundation ready — user story implementation can begin in parallel.

---

## Phase 3: User Story 1 — Standard login + role routing + remember me (Priority: P1) 🎯 MVP

**Goal**: Students, faculty, and department heads can login with email or username and password; on success, session cookie is issued and client routes by role; optional remember-me persists up to 30 days.

**Independent Test**: Can login as seeded standard role and reach role dashboard; neutral errors on bad credentials; remember-me persists across browser restarts (standard roles only).

### Implementation (US1)

- [X] T025 [P] [US1] Implement POST `/auth/login` in `apps/backend/app/api/v1/endpoints/auth/login.py` (email-or-username, neutral errors, remember-me persistence for standard roles)
- [X] T026 [US1] Implement GET `/auth/session` in `apps/backend/app/api/v1/endpoints/auth/session.py` (returns userId, role, tenantId)
- [X] T027 [US1] Implement POST `/auth/logout` in `apps/backend/app/api/v1/endpoints/auth/session.py` (clear cookie)
- [X] T028 [P] [US1] Update `apps/backend/app/api/v1/router.py` to include login/session routes (import and include)
- [X] T029 [P] [US1] Add role→route mapping util in `apps/frontend/src/routes/public/login.tsx` to navigate to placeholder dashboards
- [X] T030 [US1] Wire login form to call `/auth/login` in `apps/frontend/src/routes/public/login.tsx` using `apiClient` and handle 200 success path
- [X] T031 [US1] Implement neutral error handling UI in `apps/frontend/src/routes/public/login.tsx` (no field-specific leaks)
- [X] T032 [US1] Implement remember-me checkbox behavior in `apps/frontend/src/routes/public/login.tsx` (send flag; persist only for standard roles)

### Tests (US1)

- [X] T067 [US1] Record `AUTH_LOGIN_SUCCESS/FAILURE` events with IP and tenant in `apps/backend/app/api/v1/endpoints/auth/login.py`
- [X] T068 [US1] Backend tests in `apps/backend/tests/integration/auth/test_login.py` (neutral error on invalid; success returns role+tenant; remember-me cookie for standard roles)
- [X] T069 [P] [US1] Frontend tests in `apps/frontend/src/test/auth-login.integration.test.tsx` using MSW (neutral error UI; success routing by role)

**Checkpoint**: US1 completes a working MVP: standard roles can authenticate and route by role.

---

## Phase 4: User Story 2 — Admin/Super Admin PIN step (Priority: P1)

**Goal**: Elevated roles require a second step; after valid primary credentials, a PIN modal is prompted; only after correct six-digit PIN is the session finalized.

**Independent Test**: Admin and super admin can complete PIN step; neutral errors on wrong PIN; “remember me” is disallowed for elevated roles with a gentle notice.

### Implementation (US2)

- [X] T033 [P] [US2] Enhance POST `/auth/login` in `apps/backend/app/api/v1/endpoints/auth/login.py` to return `202 { pin_required, pin_challenge_id }` for elevated roles; no session cookie yet
- [X] T034 [US2] Implement POST `/auth/pin/verify` in `apps/backend/app/api/v1/endpoints/auth/pin_verify.py` (verify challenge + PIN; throttle; issue session cookie)
- [X] T035 [P] [US2] Integrate throttling service for PIN failures in `apps/backend/app/services/auth/throttling.py` (separate namespace)
- [X] T036 [P] [US2] In `apps/frontend/src/routes/public/login.tsx`, handle `202` PIN-required response: open modal, collect PIN, call `/auth/pin/verify`
- [X] T037 [US2] Show gentle notice when elevated role checks “Remember me” in `apps/frontend/src/routes/public/login.tsx`; ensure persistence is blocked

### Tests (US2) and Enforcement

- [X] T070 [US2] Force non-persistent cookie for elevated roles in `apps/backend/app/api/v1/endpoints/auth/pin_verify.py` (ignore `rememberMe`)
- [X] T071 [US2] Record `PIN_SUCCESS/FAILURE` events with IP and tenant in `apps/backend/app/api/v1/endpoints/auth/pin_verify.py`
- [X] T072 [US2] Backend tests in `apps/backend/tests/integration/auth/test_pin.py` (login returns 202; correct PIN → 200 + session; wrong PIN → neutral + throttling)
- [X] T073 [P] [US2] Frontend tests in `apps/frontend/src/test/auth-pin.integration.test.tsx` (modal opens on 202; verifies flow and blocked persistence)

**Checkpoint**: Elevated users can authenticate with two steps; sessions finalized only after PIN.

---

## Phase 5: User Story 3 — Forgot password request (Priority: P2)

**Goal**: Single email field with neutral confirmation regardless of existence; valid accounts receive a time-limited, single-use reset link; requests rate-limited.

**Independent Test**: Submitting any email yields the same confirmation; valid accounts (within rate limits) get an email; events recorded.

### Implementation (US3)

- [X] T038 [P] [US3] Expose POST `/auth/forgot-password` via FastAPI Users router in `apps/backend/app/api/v1/endpoints/auth/__init__.py`
- [X] T039 [US3] Implement `on_after_forgot_password` in `apps/backend/app/services/auth/user_manager.py` to send email via `fastapi-mail`
- [X] T040 [P] [US3] Add Redis rate limits for reset emails in `apps/backend/app/services/auth/throttling.py` (3/hour, 10/day per user)
- [X] T041 [US3] Record `FORGOT_PASSWORD_SENT` events in `apps/backend/app/models/audit_log.py` usage (persist from endpoint)
- [X] T042 [US3] Wire front-end forgot-password form to call `/auth/forgot-password` in `apps/frontend/src/routes/public/forgot-password.tsx`; keep neutral confirmation copy

### Tests (US3) and UX Clarifications

- [X] T074 [US3] Update label to "Email" and validate with `email-validator` server-side (frontend copy in `apps/frontend/src/routes/public/forgot-password.tsx`)
- [X] T075 [US3] Backend tests in `apps/backend/tests/integration/auth/test_forgot_password.py` (always 202; triggers send for existing; respects rate limits)
- [X] T076 [P] [US3] Frontend tests in `apps/frontend/src/test/forgot-password.integration.test.tsx` (neutral confirmation regardless of email)

**Checkpoint**: Forgot password operates neutrally with rate limits and email send.

---

## Phase 6: User Story 4 — Reset password with single-use link (Priority: P2)

**Goal**: Follow signed, single-use link to restricted reset view; enforce password policy and difference from current; rotate password, invalidate sessions, redirect to login.

**Independent Test**: Valid link allows reset and invalidates sessions; expired or used links show explanation with path to request new email.

### Implementation (US4)

- [X] T043 [P] [US4] Implement POST `/auth/reset-password` handler in `apps/backend/app/api/v1/endpoints/auth/password.py` using FastAPI Users reset, plus `verification_tokens` single-use enforcement
- [X] T044 [US4] On success, bump `users.token_version` and clear Redis session mappings in `apps/backend/app/services/auth/user_manager.py`
- [X] T045 [US4] Record `RESET_SUCCESS` and `RESET_TOKEN_USED`/`RESET_TOKEN_EXPIRED` events via `audit_logs`
- [X] T046 [P] [US4] Add new route `apps/frontend/src/routes/public/reset-password.tsx` to accept `token` from URL, call `/auth/reset-password`, and redirect to `/login` with success message
- [X] T047 [US4] Implement password policy UI and inline validation in `apps/frontend/src/routes/public/reset-password.tsx` (8–16 chars; letter, number, symbol)

### Tests (US4) and Policy Enforcement

- [X] T077 [US4] Enforce server-side check that new password differs from current in `apps/backend/app/api/v1/endpoints/auth/password.py` (neutral error on violation)
- [X] T078 [US4] Set reset token TTL to 60 minutes and validate expiry in `apps/backend/app/services/auth/user_manager.py` or token service
- [X] T079 [US4] Backend tests in `apps/backend/tests/integration/auth/test_reset_password.py` (success rotates and invalidates sessions; expired token; reused token; policy failure)
- [X] T080 [P] [US4] Frontend tests in `apps/frontend/src/test/reset-password.integration.test.tsx` (policy UI; success redirect)

**Checkpoint**: Reset flow enforces policy and session hygiene; UX explains expired/used links.

---

## Phase 7: User Story 5 — Progressive throttling & lock protections (Priority: P2)

**Goal**: Apply 60-minute rolling window throttling with ladder (15s, 30s, 3m, 30m) and hard-lock; 24-hour safety ceiling; same progression for PIN.

**Independent Test**: Failure sequences produce required delays; clean 60-minute gap resets ladder; hard-lock enforced within 24-hour ceiling.

### Implementation (US5)

- [X] T048 [P] [US5] Integrate throttling checks into `/auth/login` in `apps/backend/app/api/v1/endpoints/auth/login.py` with neutral wait messaging
- [X] T049 [P] [US5] Integrate throttling checks into `/auth/pin/verify` in `apps/backend/app/api/v1/endpoints/auth/pin_verify.py`
- [X] T050 [US5] Implement account hard-lock state transition (set `users.status='locked'`) with audit log in backend handlers
- [X] T051 [US5] Surface neutral “try again later” messages on the frontend for both primary login and PIN modal paths in `apps/frontend/src/routes/public/login.tsx`

### Tests (US5)

- [X] T081 [US5] Unit tests in `apps/backend/tests/unit/auth/test_throttling.py` (ladder 15s→30s→3m→30m; reset after 60m quiet; 24h hard-lock ceiling)

**Checkpoint**: Throttling and lock protections are enforced and observable.

---

## Phase 8: User Story 6 — Seed tenant and 11 users (Priority: P3)

**Goal**: Seed UCLM tenant and registration request, plus 11 users (3 students, 3 faculty, 3 department heads, 1 university admin, 1 super admin) with salted password hashes and PINs for elevated roles.

**Independent Test**: After migration, tenant and users exist; role flows behave per role including PIN where applicable.

### Implementation (US6)

- [X] T052 [P] [US6] Create Alembic seed revision `apps/backend/alembic/versions/<timestamp>_seed_uclm_and_users.py` inserting UCLM with address and registration request
- [X] T053 [US6] Insert `roles` rows (student, faculty, department_head, university_admin, super_admin) in the same seed revision
- [X] T054 [US6] Insert 11 users with unique username/email and salted password hashes; set PIN hashes for admin and super admin
- [X] T055 [US6] Insert `user_roles` assignments for each user and link to UCLM tenant

### Tests (US6)

- [X] T082 [US6] Backend tests in `apps/backend/tests/integration/auth/test_seed_data.py` (UCLM exists; 11 users; roles and PINs present)

**Checkpoint**: Development environment contains realistic tenant and user set.

---

## Phase N: Polish & Cross-Cutting Concerns

**Purpose**: Hardening, docs, and UX consistency.

- [X] T056 [P] Update `docs/database-schema.md` if any field names or intents change during implementation (keep schema authoritative)
- [X] T057 Ensure neutral copy across auth flows matches spec in backend responses and frontend labels
- [X] T058 [P] Update `specs/003-tenant-auth-rbac/quickstart.md` with any new routes or prerequisites discovered during implementation
- [X] T059 Add audit logging for success/failure events across all handlers where missing
- [X] T060 Validate rate limiting for resets and public endpoints via configuration

---

## Dependencies & Execution Order

### Phase Dependencies

- Setup (Phase 1): No dependencies — can start immediately
- Foundational (Phase 2): Depends on Setup — BLOCKS all user stories
- User Stories (Phase 3+): Depend on Foundational completion
  - P1 stories (US1, US2) can proceed in parallel
  - P2 stories (US3, US4, US5) can proceed in parallel after P1 if desired (independent)
- Polish: Depends on targeted user stories being complete

### User Story Dependencies

- US1 (P1): Independent after Foundational; forms MVP
- US2 (P1): Independent after Foundational; complements US1 for elevated roles
- US3 (P2): Independent after Foundational
- US4 (P2): Depends on US3’s email issuance semantics but can be developed in parallel with mocked tokens
- US5 (P2): Independent after Foundational; integrates into US1/US2 handlers
- US6 (P3): Independent after Foundational; recommended before manual E2E testing

### Parallel Opportunities

- Setup tasks T002–T003 in parallel
- Foundational tasks T006–T015 (model + migration files) largely parallel by table, with care to avoid revision conflicts; T016–T024 can parallelize by file
- US1 frontend (T029–T032) parallel to backend endpoints (T025–T028)
- US2 modal/front (T036–T037) parallel to backend PIN endpoints (T033–T035)
- US3 email hooks (T038–T041) parallel to frontend wiring (T042)
- US4 backend (T043–T045) parallel to frontend (T046–T047)
- US5 throttling hooks (T048–T051) integrate independently once service exists
- US6 seed tasks (T052–T055) run after models exist; can be done in parallel with other stories if migrations are sequenced

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 (Setup)
2. Complete Phase 2 (Foundational)
3. Complete Phase 3 (US1) and validate end-to-end with a standard role
4. STOP and validate with stakeholders; proceed once accepted

### Incremental Delivery

- Deliver P1 stories first (US1 + US2) for secure access control
- Add recovery flows (US3 + US4), then protections (US5)
- Seed (US6) supports demos and onboarding at any point after Foundational
