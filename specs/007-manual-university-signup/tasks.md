  ---
description: "Atomic task list for implementing 007-manual-university-signup"
---

# Tasks: Manual University User Signup

**Feature**: `007-manual-university-signup`  
**Input**: Design documents in `specs/007-manual-university-signup/` (`plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`)  
**Contract**: `specs/007-manual-university-signup/contracts/manual-signup.openapi.yaml`

**Tests**: Included (plan.md commits to backend integration tests per public endpoint + frontend MSW tests).

## Format: `- [ ] [ID] [P?] [Story?] Description with file path`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[US#]**: Which user story this task belongs to
- **Every task line** must start with `- [ ] T###` and include a concrete file path (or `Makefile` for repo commands)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Add the feature’s source-code entry points and placeholders so later tasks have stable targets.

- [x] T001 Create public manual signup router module skeleton in `apps/backend/app/api/v1/endpoints/public_manual_signup.py`
- [x] T002 Wire the new router into `apps/backend/app/api/v1/router.py`
- [x] T003 Create manual signup request/response DTOs in `apps/backend/app/schemas/manual_signup.py` (mirror `contracts/manual-signup.openapi.yaml`)
- [x] T004 Create manual signup domain service skeleton in `apps/backend/app/services/auth/manual_signup.py` (one method per endpoint)
- [x] T005 Create frontend manual signup API module scaffold + DTO types only in `apps/frontend/src/api/manual-signup.ts` (no network implementation; full wrappers are implemented in T037)
- [x] T006 Create in-memory signup draft store utilities in `apps/frontend/src/lib/manual-signup/draft.ts` (no localStorage; resettable)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Cross-cutting prerequisites that MUST be complete before implementing the story flows.

**⚠️ CRITICAL**: No user story work should start until this phase is complete.

- [x] T007 Add manual signup settings (TTLs, schedules, rate limits) in `apps/backend/app/core/config.py` (include: ticket TTL default 15m; pending cookie TTL default 2h; OTP TTL 5m; resend cooldowns [30s, 60s, 90s, 120s] with 5th-attempt lock 5m; email-change limit 3 with 5m lock that restarts on attempts; wrong-OTP free attempts 3 then lock schedule [30s, 60s, 5m, 15m, 60m]; pending resume rate limit default 5/min; pending password-reset request rate limit default 3/min)
- [x] T008 Update password policy to 8–25 chars (letter + number + symbol) in `apps/backend/app/services/auth/user_manager.py`
- [x] T009 Implement manual-signup JWT helpers for access tickets + pending cookies in `apps/backend/app/services/auth/manual_signup_tokens.py` (reuse existing JWT patterns from `apps/backend/app/services/auth/user_manager.py`; avoid introducing a parallel token system)
- [x] T010 Add manual-signup cookie helpers (set/expire + flags) in `apps/backend/app/services/auth/cookie.py` for `manual_signup_token` (HttpOnly, SameSite=Lax, path `/api/v1/public/manual-signup`, Secure/domain consistent with auth cookies)
- [x] T011 Implement OTP helpers (6-digit generation, hash/verify, constant-time compare) in `apps/backend/app/services/auth/otp.py` (all expiry/lock comparisons use `apps/backend/app/core/timezone.py`)
- [x] T012 Add OTP email sender method for signup verification in `apps/backend/app/services/auth/email.py`
- [x] T046 Add SlowAPI rate limits for each manual-signup endpoint in `apps/backend/app/api/v1/endpoints/public_manual_signup.py` (limits sourced from `apps/backend/app/core/config.py`; cover: `POST /access-code/verify`, `GET /programs`, `POST /details/confirm`, `POST /create-account`, `GET /pending`, `POST /pending/resume`, `POST /otp/verify`, `POST /password/reset/request`, `POST /password/reset/confirm`)

**Checkpoint**: Foundation ready — user story implementation can now begin.

---

## Phase 3: User Story 1 - Self-register with Access Code + Email Verification (Priority: P1) 🎯 MVP

**Goal**: A user can complete Steps 1–4 and reach an activated account, then proceed to login.

**Independent Test**: Starting at `/signup/university/verify-invitation`, a user can verify a valid Access Code, enter details, set a compliant password, enter the correct OTP, and reach `/signup/university/success` (then login works).

### Tests for User Story 1

- [x] T013 [P] [US1] Add manual-signup seed fixtures (university + roles + departments/programs + registration codes) in `apps/backend/tests/integration/conftest.py`
- [x] T014 [P] [US1] Add Step 1 verify access code tests (eligible roles only; invalid/expired/ineligible; no tenant disclosure; no access-code consumption) in `apps/backend/tests/integration/public/test_manual_signup.py`
- [x] T015 [P] [US1] Add Step 3→4 happy-path tests (create-account consumes access code exactly once; pending; otp verify activates; login still blocked until activated; use a non-university email like `account@gmail.com`) in `apps/backend/tests/integration/public/test_manual_signup.py`
- [x] T016 [P] [US1] Add MSW handlers for manual signup endpoints in `apps/frontend/src/test/api/manual-signup.ts`
- [x] T017 [P] [US1] Expand happy-path UI flow test using MSW in `apps/frontend/src/test/signup-university-flow.test.tsx`

### Implementation for User Story 1

#### Data model + migrations

- [x] T018 [P] [US1] Add `RegistrationCode` model in `apps/backend/app/models/registration_code.py` (eligibility: status/expiry/max uses)
- [x] T019 [P] [US1] Add `Department` model in `apps/backend/app/models/department.py` (tenant-scoped uniqueness on name)
- [x] T020 [P] [US1] Add `Program` model in `apps/backend/app/models/program.py` (tenant-scoped uniqueness on program_code; FK to department)
- [x] T021 [P] [US1] Add `SignupEmailOtp` model in `apps/backend/app/models/signup_email_otp.py` (one active row per user)
- [x] T022 [US1] Update `User` with `department_id` + real FKs for `program_id` and `registration_code_id` in `apps/backend/app/models/user.py` (`department_id` MUST be nullable at DB level; enforce per-role requiredness in validation)
- [x] T023 [US1] Register new models for Alembic autogenerate in `apps/backend/app/db/base.py`
- [x] T024 [US1] Create Alembic migration for manual signup tables/constraints in `apps/backend/alembic/versions/` (create new tables first, then add FKs/columns to `users`; revision id ≤ 32 chars; MySQL-safe; no edits to existing revisions)
- [x] T025 [US1] Create Alembic seed migration for initial access codes + minimal academic structure in `apps/backend/alembic/versions/` (seeded marker; deterministic/idempotent; include codes for all eligible roles: student/faculty/department_head for at least one test university; store codes in normalized form, e.g., uppercase)

#### Backend services + endpoints (happy path)

- [x] T026 [P] [US1] Implement username normalization + validation helpers in `apps/backend/app/services/auth/manual_signup.py` (match rules in `specs/007-manual-university-signup/plan.md`)
- [x] T027 [US1] Implement access code verification + signed short-lived ticket issuance in `apps/backend/app/services/auth/manual_signup.py` (normalize input: trim + case-insensitive match; reject non-eligible roles including admins; do not consume code here; uses `apps/backend/app/services/auth/manual_signup_tokens.py`)
- [x] T028 [US1] Implement `POST /api/v1/public/manual-signup/access-code/verify` in `apps/backend/app/api/v1/endpoints/public_manual_signup.py` (tenant-safe errors + requestId-aware logging)
- [x] T029 [US1] Implement programs lookup (ticket + department scoping) in `apps/backend/app/services/auth/manual_signup.py` and `apps/backend/app/api/v1/endpoints/public_manual_signup.py`
- [x] T030 [US1] Implement details confirmation (department/program validation + email/university-issued ID (schoolId)/username conflicts) in `apps/backend/app/services/auth/manual_signup.py`
- [x] T031 [US1] Implement `POST /api/v1/public/manual-signup/details/confirm` in `apps/backend/app/api/v1/endpoints/public_manual_signup.py` (200 ok / 409 conflict; neutral wording to reduce account enumeration)
- [x] T032 [US1] Implement create-account (create user as pending: `status=unverified`, `is_verified=false`, `is_active=false`; role link; OTP row; initial OTP email; set `manual_signup_token`) in `apps/backend/app/services/auth/manual_signup.py` (MUST atomically consume Access Code via `UPDATE ... WHERE current_uses < max_uses`; on 0 rows updated return `409` “code exhausted”)
- [x] T033 [US1] Implement `POST /api/v1/public/manual-signup/create-account` in `apps/backend/app/api/v1/endpoints/public_manual_signup.py` (sets `manual_signup_token` cookie; requestId-aware logging)
- [x] T034 [US1] Implement pending status resolution in `apps/backend/app/services/auth/manual_signup.py` and `GET /api/v1/public/manual-signup/pending` in `apps/backend/app/api/v1/endpoints/public_manual_signup.py` (401 on missing/invalid cookie; requestId-aware logging)
- [x] T035 [US1] Implement OTP verify (activate user: `status=active`, `is_verified=true`, `is_active=true`; clear OTP; expire cookie) in `apps/backend/app/services/auth/manual_signup.py`
- [x] T036 [US1] Implement `POST /api/v1/public/manual-signup/otp/verify` in `apps/backend/app/api/v1/endpoints/public_manual_signup.py` (requestId-aware logging)
- [x] T078 [US2] Add explicit constraint-to-error mapping for manual signup conflicts (e.g., email/username/school_id) with tenant-safe codes/messages and internal logging; align with `spec.md`/`research.md` guidance before exposing user-facing distinctions.

#### Lifecycle recovery (zombie-user mitigation)

- [x] T065 [US1] Add pending-signup resume endpoint `POST /api/v1/public/manual-signup/pending/resume` in `apps/backend/app/api/v1/endpoints/public_manual_signup.py` (verify identifier+password for unverified users only; set `manual_signup_token`; tenant-safe errors; requestId-aware logging + `error_response`; rate limited)
- [x] T066 [US1] Implement pending-signup resume in `apps/backend/app/services/auth/manual_signup.py` (no normal auth session; return same payload as pending status; if OTP expired/missing, attempt to issue a new OTP using the same resend cooldown/lock semantics as `POST /otp/resend`; if blocked, return pending timestamps without sending a new OTP)
- [x] T067 [P] [US1] Add backend integration tests for pending resume in `apps/backend/tests/integration/public/test_manual_signup.py` (wrong password, already-activated, tenant-safe behavior, expired OTP → new OTP issued; resend cooldown/lock prevents OTP re-issue)
- [x] T068 [US1] Wire Step 4 recovery UI (resume form shown when pending cookie is missing/invalid) in `apps/frontend/src/routes/public/signup/email-verification.tsx`
- [x] T069 [P] [US1] Add MSW handlers + UI tests for pending resume (and pending password reset, if surfaced in UI) in `apps/frontend/src/test/api/manual-signup.ts` and `apps/frontend/src/test/signup-university-flow.test.tsx`

#### Pending password reset (pre-activation recovery)

- [x] T071 [US1] Add pending password reset request endpoint `POST /api/v1/public/manual-signup/password/reset/request` in `apps/backend/app/api/v1/endpoints/public_manual_signup.py` (tenant-safe; requestId-aware logging + `error_response`; rate limited; Turnstile gating is handled in T047)
- [x] T072 [US1] Add pending password reset confirm endpoint `POST /api/v1/public/manual-signup/password/reset/confirm` in `apps/backend/app/api/v1/endpoints/public_manual_signup.py` (tenant-safe; requestId-aware logging + `error_response`; valid token updates password only; does not activate account)
- [x] T073 [US1] Implement pending password reset request/confirm in `apps/backend/app/services/auth/manual_signup.py` (allow only pending manual-signup users: `status=unverified`, `is_active=false`; neutral responses for request; reuse existing reset token mechanics with `RESET_PASSWORD` intent; do not introduce a second token system)
- [x] T074 [P] [US1] Add backend integration tests for pending password reset in `apps/backend/tests/integration/public/test_manual_signup.py` (request is neutral; confirm invalid/expired; confirm success keeps account inactive/unverified; active users cannot use pending reset endpoints)
- [x] T075 [P] [US1] Add frontend API wrapper + MSW handlers for pending password reset in `apps/frontend/src/api/manual-signup.ts` and `apps/frontend/src/test/api/manual-signup.ts`
- [x] T076 [US1] Wire “Forgot password?” recovery for pending manual signup in `apps/frontend/src/routes/public/signup/email-verification.tsx` and reuse `apps/frontend/src/routes/public/forgot-password.tsx` + `apps/frontend/src/routes/public/reset-password.tsx` with `flow=manual-signup-pending` to call the manual-signup pending reset endpoints
- [x] T077 [P] [US1] Add frontend tests for pending password reset recovery in `apps/frontend/src/test/signup-university-flow.test.tsx` (MSW handlers required)

#### Concurrency regression

- [x] T070 [P] [US1] Add concurrency regression test for single-use Access Code consumption in `apps/backend/tests/integration/public/test_manual_signup.py` (two concurrent create-account requests; exactly one succeeds; other returns `409`)

#### Frontend wiring (happy path)

- [x] T037 [P] [US1] Implement manual signup API wrappers in `apps/frontend/src/api/manual-signup.ts` (verify, programs, confirm, create, pending, pending resume, verify OTP, pending password reset request/confirm)
- [x] T038 [US1] Wire Step 1 verify call + loading/error states in `apps/frontend/src/routes/public/signup/verify-invitation.tsx`
- [x] T039 [US1] Wire Step 2 form + department/program selects + username suggestion in `apps/frontend/src/routes/public/signup/account-details.tsx`
- [x] T040 [US1] Wire Step 3 password validation + create-account call (and update helper text to match 8–25 + letter/number/symbol) in `apps/frontend/src/routes/public/signup/set-password.tsx`
- [x] T041 [US1] Wire Step 4 pending fetch + verify OTP call in `apps/frontend/src/routes/public/signup/email-verification.tsx` (disable resend/change-email until US2; FR-020–FR-023 are delivered in US2)
- [x] T042 [US1] Clear draft state on success in `apps/frontend/src/routes/public/signup/success.tsx`

**Checkpoint**: User Story 1 is fully functional and independently demoable.

---

## Phase 4: User Story 2 - Safeguards, Conflicts, and Verification Throttles (Priority: P2)

**Goal**: The flow is abuse-resistant and safe: Turnstile gating (when enabled), tenant-safe errors, throttled resends/email changes, and progressive wrong-OTP lockouts.

**Independent Test**: A tester can intentionally trigger invalid access codes, conflicts, repeated resend/change-email actions, and wrong OTP entries and observe correct blocking + countdown behavior.

### Tests for User Story 2

- [x] T043 [P] [US2] Add throttling + lockout tests in `apps/backend/tests/integration/public/test_manual_signup_throttling.py`
- [x] T044 [P] [US2] Add Turnstile-enabled tests (mock verifier) in `apps/backend/tests/integration/public/test_manual_signup_turnstile.py`
- [x] T045 [P] [US2] Add Step 4 resend/countdown UI tests with MSW in `apps/frontend/src/test/signup-university-flow.throttling.test.tsx`

### Implementation for User Story 2

- [x] T047 [US2] Require Turnstile verification (when enabled/required) for Step 1 verify, pending resume, pending password reset request, and Step 4 resend/change-email in `apps/backend/app/api/v1/endpoints/public_manual_signup.py`
- [x] T048 [US2] Implement resend cooldown schedule + lock semantics in `apps/backend/app/services/auth/manual_signup.py` and expose `POST /api/v1/public/manual-signup/otp/resend` in `apps/backend/app/api/v1/endpoints/public_manual_signup.py`
- [x] T049 [US2] Implement change-email flow + throttling in `apps/backend/app/services/auth/manual_signup.py` and expose `POST /api/v1/public/manual-signup/email/change` in `apps/backend/app/api/v1/endpoints/public_manual_signup.py`
- [x] T050 [US2] Implement progressive wrong-OTP lockouts (free 3 wrong; then 30s/60s/5m/15m/60m; attempts while locked do not increment) in `apps/backend/app/services/auth/manual_signup.py` and surface `verifyLockedUntil` via `apps/backend/app/api/v1/endpoints/public_manual_signup.py`
- [x] T051 [US2] Ensure all errors are tenant-safe and include request IDs in responses and logs in `apps/backend/app/api/v1/endpoints/public_manual_signup.py`
- [x] T052 [US2] Enable resend + change-email UX with server-driven countdowns in `apps/frontend/src/routes/public/signup/email-verification.tsx`
- [x] T053 [US2] Add Turnstile UI plumbing (when required) in `apps/frontend/src/routes/public/signup/verify-invitation.tsx` and `apps/frontend/src/routes/public/signup/email-verification.tsx`

**Checkpoint**: User Stories 1 AND 2 work independently, with US2 hardening layered in.

---

## Phase 5: User Story 3 - Backward Navigation Retains In-Progress Inputs (Priority: P3)

**Goal**: Users can navigate backward in Steps 1–3 without losing inputs; refresh discards in-progress data for Steps 1–3 with a clear warning.

**Independent Test**: A tester can reach Step 3, go back to Step 2 and Step 1, and see prior inputs preserved (without completing signup).

### Implementation for User Story 3

- [x] T054 [P] [US3] Extend draft store to persist step 1–3 inputs across navigation in `apps/frontend/src/lib/manual-signup/draft.ts`
- [x] T055 [US3] Prefill Step 1 from draft and preserve “origin” behavior in `apps/frontend/src/routes/public/signup/verify-invitation.tsx`
- [x] T056 [US3] Prefill Step 2 inputs and retain selects when navigating back in `apps/frontend/src/routes/public/signup/account-details.tsx`
- [x] T057 [US3] Ensure Step 3 back navigation keeps Step 2 draft intact in `apps/frontend/src/routes/public/signup/set-password.tsx`
- [x] T058 [US3] Show post-refresh discard warning when Step 2/3 loads without required draft state in `apps/frontend/src/routes/public/signup/account-details.tsx` and `apps/frontend/src/routes/public/signup/set-password.tsx`
- [x] T059 [US3] Add regression test for back-navigation retention in `apps/frontend/src/test/signup-university-flow.test.tsx`

**Checkpoint**: All user stories are functional and independently testable.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Quality gates, docs validation, and production-readiness checks that span stories.

- [x] T060 [P] Run formatters in `Makefile` via `make fmt`
- [x] T061 Run linters and typechecks in `Makefile` via `make lint` and `make typecheck`
- [x] T062 Run apps/backend/frontend tests in `Makefile` via `make test`
- [x] T063 Run migration guards in `Makefile` via `make alembic-check` and validate `make migrate-dc`
- [x] T064 Validate and update smoke steps in `specs/007-manual-university-signup/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately
- **Foundational (Phase 2)**: Depends on Setup — BLOCKS all user stories
- **User Stories (Phase 3+)**: Depend on Foundational completion
- **Polish (Phase 6)**: Depends on all desired stories being complete

### User Story Dependencies

- **US1 (P1)**: Can start after Foundational — no dependency on US2/US3
- **US2 (P2)**: Builds on US1’s endpoints/models; can be developed after Foundational but validates best with US1 in place
- **US3 (P3)**: Frontend-only; can be developed after Foundational, but easiest to validate once US1 wiring exists

### Dependency Graph (story order)

```mermaid
graph TD
  P1[US1: End-to-end signup] --> P2[US2: Hardening + throttles]
  P1 --> P3[US3: Back navigation + refresh warnings]
```

---

## Parallel Example: User Story 1

You can parallelize these [P] tasks immediately:

- T018 `apps/backend/app/models/registration_code.py`
- T019 `apps/backend/app/models/department.py`
- T020 `apps/backend/app/models/program.py`
- T021 `apps/backend/app/models/signup_email_otp.py`

And these test tasks:

- T013 `apps/backend/tests/integration/conftest.py`
- T016 `apps/frontend/src/test/api/manual-signup.ts`

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 → Phase 2
2. Implement Phase 3 (US1)
3. Validate US1 independently (tests + quick manual run)

### Incremental Delivery

1. US1 (core value) → demo
2. US2 (abuse resistance) → demo
3. US3 (retention UX) → demo
