# Tasks: Super Admin & University Registration

**Input**: Design documents from `/specs/005-super-admin-university-registration/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: Each user story includes explicit backend and frontend test tasks derived from quickstart.md and research.md.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2)
- All tasks include explicit file paths

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Shared configuration updates required by multiple stories

- [X] T001 Update `apps/backend/app/core/config.py` to add settings for registration activation URLs, polling cadence, and mail subjects referenced across stories
- [X] T002 [P] Add environment documentation for registration notifications/activation to `README.md` under backend configuration

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core data and shared utilities that all user stories depend on

- [X] T003 Create Alembic migration under `apps/backend/alembic/versions/` implementing data-model.md changes for registration requests, documents, universities, and verification tokens
- [X] T004 Update `apps/backend/app/models/university.py` and `apps/backend/app/models/verification_token.py` to match new columns/enums introduced by the migration
- [X] T005 [P] Add shared registration schemas and reason constants in `apps/backend/app/schemas/university_registration.py` and `apps/backend/app/services/registration/reasons.py`

**Checkpoint**: Foundation ready — user story implementation can begin.

---

## Phase 3: User Story 1 - Submit and Triage Registration (Priority: P1) 🎯 MVP

**Goal**: Registrants can submit university applications with attachments; Super Admins receive notifications, view pending requests, claim ownership, and approve or reject with reasons.

**Independent Test**: From a clean state, submit a registration, verify confirmation email, observe it appear in the Super Admin workbench, claim it, approve and reject via API/UI, and verify notifications/logs without relying on later stories.

### Tests for User Story 1

- [X] T006 [P] [US1] Add backend integration tests covering submission, claim, approve, and reject flows in `apps/backend/tests/integration/super_admin/test_registration_requests.py`
- [X] T007 [P] [US1] Add Vitest/MSW coverage for Super Admin request list and decision flows in `apps/frontend/src/test/features/super-admin/registration.requests.test.tsx`

### Implementation for User Story 1

- [X] T008 [US1] Implement intake service with attachment validation and storage in `apps/backend/app/services/registration/intake.py`
- [X] T009 [US1] Build public submission endpoint in `apps/backend/app/api/v1/endpoints/public_university_registration.py`
- [X] T010 [US1] Implement registration triage service (claim/unclaim/approve/reject logic) in `apps/backend/app/services/registration/triage.py`
- [X] T011 [US1] Expose Super Admin request endpoints in `apps/backend/app/api/v1/endpoints/super_admin_registration_requests.py`
- [X] T012 [US1] Create notification and audit emission helpers in `apps/backend/app/services/registration/notifications.py`
- [X] T013 [P] [US1] Extend Super Admin notification feed endpoint in `apps/backend/app/api/v1/endpoints/super_admin_notifications.py`
- [X] T014 [US1] Add Axios client functions for registration operations in `apps/frontend/src/api/admin/registration.ts`
- [X] T015 [US1] Implement Super Admin requests workbench (tabs, filters, pagination) in `apps/frontend/src/features/super-admin/registration/requests-workbench.tsx`
- [X] T016 [US1] Build request detail modal with decision forms and attachment list in `apps/frontend/src/features/super-admin/registration/request-detail-modal.tsx`
- [X] T017 [US1] Implement public registration form with attachment uploader in `apps/frontend/src/routes/public/signup/register-university.tsx`
 - [X] T018 [US1] Wire polling-based notification hook and toast integration in `apps/frontend/src/features/super-admin/notifications/use-super-admin-notifications.ts`
 - [X] T085 [US1] Implement empty-state messages in requests workbench (guidance copy) in `apps/frontend/src/features/super-admin/registration/requests-workbench.tsx`
 - [X] T086 [P] [US1] Add empty-state UI tests for requests workbench in `apps/frontend/src/test/features/super-admin/requests-empty-state.test.tsx`
 - [X] T069 [US1] Add registrant confirmation email template `apps/backend/app/services/registration/_assets/confirmation_email.html` with two-business-day expectation
 - [X] T070 [US1] Integrate confirmation email send + audit on submission in `apps/backend/app/services/registration/intake.py`
 - [X] T071 [US1] Add approval email template `apps/backend/app/services/registration/_assets/approval_email.html` and rejection template `apps/backend/app/services/registration/_assets/rejection_email.html`
 - [X] T072 [US1] Implement decision email sender in `apps/backend/app/services/registration/email.py` including reason code, university name, and request ID
 - [X] T073 [P] [US1] Backend tests for confirmation/decision email content and auditing in `apps/backend/tests/integration/super_admin/test_registration_emails.py`
 - [X] T074 [US1] Frontend: surface non-blocking email failure feedback (toast) for submission/decision flows in `apps/frontend/src/features/super-admin/registration/request-detail-modal.tsx` and `apps/frontend/src/routes/public/signup/register-university.tsx`
 - [X] T075 [P] [US1] UI responsiveness: enforce ≈25/≈15/≈10 rows and stacked layout in requests workbench `apps/frontend/src/features/super-admin/registration/requests-workbench.tsx` with tests `apps/frontend/src/test/features/super-admin/requests-responsive.test.tsx`

**Checkpoint**: User Story 1 independently functional.

---

## Phase 4: User Story 2 - Claim Expiry and Reclaim (Priority: P2)

**Goal**: Claimed requests auto-expire after 15 minutes of inactivity (modal closed), disabling decisions, notifying the prior claimer, and returning the request to the queue with reclaim support.

**Independent Test**: Claim a request, stop heartbeats, wait 15 minutes (or simulate), verify expiry notification, disabled controls, and successful reclaim without relying on later stories.

### Tests for User Story 2

- [ ] T019 [P] [US2] Add backend integration tests for heartbeat, auto-expiry, and reclaim in `apps/backend/tests/integration/super_admin/test_registration_claim_expiry.py`
- [ ] T020 [P] [US2] Add Vitest tests for countdown and expiry UI states in `apps/frontend/src/test/features/super-admin/registration-claim-expiry.test.tsx`

### Implementation for User Story 2

- [ ] T021 [US2] Extend `apps/backend/app/services/registration/triage.py` and `apps/backend/app/api/v1/endpoints/super_admin_registration_requests.py` with heartbeat handling and expiry guards
- [ ] T022 [US2] Implement scheduled claim sweeper job in `apps/backend/app/services/registration/claim_sweeper.py`
- [ ] T023 [US2] Register claim sweeper with RQ scheduler (update `apps/backend/app/main.py` and `infra/docker-compose.dev.yml` as needed)
- [ ] T024 [US2] Emit claim expiry notifications in `apps/backend/app/services/registration/notifications.py`
- [ ] T025 [US2] Create heartbeat hook and timer logic in `apps/frontend/src/features/super-admin/registration/use-claim-heartbeat.ts`
 - [ ] T026 [US2] Update request modal to handle disabled controls and reclaim prompts in `apps/frontend/src/features/super-admin/registration/request-detail-modal.tsx`
 - [ ] T076 [US2] Extend audit logging for claim expiry notifications (success/failure) in `apps/backend/app/services/registration/notifications.py`

**Checkpoint**: Claim lifecycle resilient to inactivity.

---

## Phase 5: User Story 3 - Activation After Approval (Priority: P2)

**Goal**: On approval, send a 24-hour activation email, allow registrant to set a six-digit PIN, and activate the university plus first admin account with resend support.

**Independent Test**: Approve a request, confirm activation email payload, complete PIN setup via activation endpoints, ensure university status flips to active, and verify resend path handles expired tokens.

### Tests for User Story 3

- [ ] T027 [P] [US3] Add backend integration tests for activation verify/complete/resend in `apps/backend/tests/integration/public/test_university_activation.py`
- [ ] T028 [P] [US3] Add Vitest tests for activation page and PIN validation in `apps/frontend/src/test/routes/public/university-activation.test.tsx`

### Implementation for User Story 3

- [ ] T029 [US3] Implement activation token service in `apps/backend/app/services/registration/activation.py`
- [ ] T030 [US3] Extend public registration endpoints for token verify, completion, and resend in `apps/backend/app/api/v1/endpoints/public_university_registration.py`
- [ ] T031 [US3] Add activation email template asset in `apps/backend/app/services/registration/_assets/activation_email.html`
- [ ] T032 [US3] Implement activation mail sender in `apps/backend/app/services/registration/email.py`
- [ ] T033 [US3] Update `apps/backend/app/models/verification_token.py` and related schemas to support `UNIVERSITY_ACTIVATION`
- [ ] T034 [US3] Build activation route UI in `apps/frontend/src/routes/public/signup/university-activation.tsx`
 - [ ] T035 [US3] Add public API client helpers for activation flows in `apps/frontend/src/api/public.ts`
 - [ ] T077 [US3] Audit activation completion and resend events in `apps/backend/app/services/registration/activation.py`
 - [ ] T078 [US3] Surface non-blocking email failure feedback for resend in `apps/frontend/src/routes/public/signup/university-activation.tsx`
 - [ ] T096 [US3] Redirect to role dashboard after successful PIN setup in `apps/frontend/src/routes/public/signup/university-activation.tsx`
 - [ ] T097 [P] [US3] Add routing tests asserting post-activation redirect in `apps/frontend/src/test/routes/public/university-activation-routing.test.tsx`

**Checkpoint**: Approval completes with secure activation loop.

---

## Phase 6: User Story 4 - Status-Aware Public Page (Priority: P2)

**Goal**: Returning registrants see state-aware messaging: under-review notice, approved activation prompt with resend link, or rejection reason with resubmission option.

**Independent Test**: Using cookie token, verify status endpoint responses for submitted/in-review, approved, and rejected; confirm frontend renders correct state and toggles form availability without later stories.

### Tests for User Story 4

- [ ] T036 [P] [US4] Add backend integration tests for status endpoint and cookie flow in `apps/backend/tests/integration/public/test_university_registration_status.py`
- [ ] T037 [P] [US4] Add Vitest tests for status-aware public page states in `apps/frontend/src/test/routes/public/register-university-status.test.tsx`

### Implementation for User Story 4

- [ ] T038 [US4] Extend status endpoint logic in `apps/backend/app/api/v1/endpoints/public_university_registration.py` to use hashed lookup tokens and resubmission chains
- [ ] T039 [US4] Update intake service token issuance and self-linking in `apps/backend/app/services/registration/intake.py`
 - [ ] T040 [US4] Implement status-aware UI (state banners + resubmit toggle) in `apps/frontend/src/routes/public/signup/register-university.tsx` and supporting hook `apps/frontend/src/routes/public/signup/use-registration-status.ts`
 - [ ] T079 [US4] Ensure rejected state shows reason and re-enables form; add tests in `apps/frontend/src/test/routes/public/register-university-status.test.tsx`
 - [ ] T099 [US4] Apply slowapi rate limiting to status and resend endpoints and add throttling tests in `apps/backend/tests/integration/public/test_rate_limits.py`

**Checkpoint**: Public intake experience guides registrants clearly.

---

## Phase 7: User Story 5 - Dashboard Visibility and Auto-Refresh (Priority: P3)

**Goal**: Super Admin dashboard shows accurate totals, recent requests, and recent logs with predictable auto-refresh.

**Independent Test**: Seed sample data, load dashboard, confirm metrics and tables update within refresh interval with stable sorting/empty states.

### Tests for User Story 5

- [ ] T041 [P] [US5] Add backend integration tests for dashboard summary endpoint in `apps/backend/tests/integration/super_admin/test_dashboard_summary.py`
- [ ] T042 [P] [US5] Add Vitest tests for dashboard polling behavior in `apps/frontend/src/test/features/super-admin/dashboard-summary.test.tsx`

### Implementation for User Story 5

- [ ] T043 [US5] Implement dashboard summary service aggregating counts in `apps/backend/app/services/registration/dashboard.py`
- [ ] T044 [US5] Expose dashboard summary endpoint in `apps/backend/app/api/v1/endpoints/super_admin_dashboard.py`
- [ ] T045 [US5] Build dashboard cards and tables with TanStack Query polling in `apps/frontend/src/features/super-admin/dashboard/dashboard-home.tsx`
 - [ ] T046 [US5] Connect dashboard route to summary hook in `apps/frontend/src/routes/app/dashboard-role.tsx`
 - [ ] T080 [P] [US5] UI responsiveness: enforce ≈25/≈15/≈10 rows and stacked layout on dashboard tables in `apps/frontend/src/features/super-admin/dashboard/dashboard-home.tsx` with tests `apps/frontend/src/test/features/super-admin/dashboard-responsive.test.tsx`
 - [ ] T081 [US5] Centralize polling intervals (15s dashboard/notifications; 30s workbench idle) at `apps/frontend/src/lib/constants/polling.ts` and refactor hooks to consume it
 - [ ] T102 [P] [US5] Add notifications polling interval test in `apps/frontend/src/test/features/super-admin/notifications-polling.test.ts`
 - [ ] T104 [US5] Implement empty-state messages for dashboard requests/logs tables in `apps/frontend/src/features/super-admin/dashboard/dashboard-home.tsx`
 - [ ] T105 [P] [US5] Add dashboard empty-state UI tests in `apps/frontend/src/test/features/super-admin/dashboard-empty-state.test.tsx`

**Checkpoint**: Dashboard delivers situational awareness without manual refresh.

---

## Phase 8: User Story 6 - User Management (Priority: P3)

**Goal**: Super Admins can list, filter, search, create, edit, and archive users with confirmation phrases and retention rules.

**Independent Test**: Use API/UI to create a user, edit fields, archive with required phrase, verify soft-delete exclusions, and check 30-day retention scheduling.

### Tests for User Story 6

- [ ] T047 [P] [US6] Add backend integration tests for user CRUD and archive flows in `apps/backend/tests/integration/super_admin/test_user_management.py`
- [ ] T048 [P] [US6] Add Vitest tests for user table filtering and archive confirmation in `apps/frontend/src/test/features/super-admin/user-management.test.tsx`

### Implementation for User Story 6

- [ ] T049 [US6] Implement user management service utilities in `apps/backend/app/services/super_admin/users.py`
- [ ] T050 [US6] Expose Super Admin user endpoints in `apps/backend/app/api/v1/endpoints/super_admin_users.py`
- [ ] T051 [US6] Ensure audit + notification hooks fire for user actions in `apps/backend/app/services/registration/notifications.py`
- [ ] T052 [US6] Add Axios client helpers for user admin in `apps/frontend/src/api/admin/users.ts`
- [ ] T053 [US6] Build user management page with role tabs and filters in `apps/frontend/src/features/super-admin/users/user-management-page.tsx`
 - [ ] T054 [US6] Implement archive confirmation dialog component in `apps/frontend/src/features/super-admin/users/user-archive-dialog.tsx`
 - [ ] T082 [US6] Audit user create/edit/archive outcomes and email failures in `apps/backend/app/services/super_admin/users.py`
 - [ ] T090 [P] [US6] Add empty-state UI tests for Users page in `apps/frontend/src/test/features/super-admin/users-empty-state.test.tsx`
 - [ ] T089 [US6] Implement empty-state messages in Users page in `apps/frontend/src/features/super-admin/users/user-management-page.tsx`

**Checkpoint**: User lifecycle managed safely and auditable.

---

## Phase 9: User Story 7 - System Logs and Archival (Priority: P3)

**Goal**: Super Admins can browse, filter, search, and archive system logs with toggles for archived entries.

**Independent Test**: Seed audit logs, verify filters and archive toggle behavior via API/UI independently of other stories.

### Tests for User Story 7

- [ ] T055 [P] [US7] Add backend integration tests for log filters and archival toggle in `apps/backend/tests/integration/super_admin/test_system_logs.py`
- [ ] T056 [P] [US7] Add Vitest tests for system logs table interactions in `apps/frontend/src/test/features/super-admin/system-logs.test.tsx`

### Implementation for User Story 7

- [ ] T057 [US7] Implement system log query service in `apps/backend/app/services/super_admin/system_logs.py`
- [ ] T058 [US7] Add system log endpoints to `apps/backend/app/api/v1/endpoints/super_admin_system_logs.py`
 - [ ] T059 [US7] Build system logs page with filters, pagination, and archive toggle in `apps/frontend/src/features/super-admin/system-logs/system-logs-page.tsx`
 - [ ] T083 [P] [US7] Backend tests verifying required identifiers on newly added audit events in `apps/backend/tests/integration/super_admin/test_audit_completeness.py`
 - [ ] T092 [P] [US7] Add empty-state UI tests for System Logs in `apps/frontend/src/test/features/super-admin/system-logs-empty-state.test.tsx`
 - [ ] T091 [US7] Implement empty-state messages in System Logs page in `apps/frontend/src/features/super-admin/system-logs/system-logs-page.tsx`
 - [ ] T106 [P] [US7] Add filter/search persistence tests across pagination for System Logs in `apps/frontend/src/test/features/super-admin/system-logs-persistence.test.tsx`

**Checkpoint**: System logs independently browsable and archivable.

---

## Phase 10: User Story 8 - Tickets (Priority: P3)

**Goal**: Super Admins can list contact inquiries, reply via email, view history, and archive tickets.

**Independent Test**: Seed tickets, reply through UI, confirm email/logging, archive ticket, and verify default lists exclude archived entries.

### Tests for User Story 8

- [ ] T060 [P] [US8] Add backend integration tests for ticket reply and archive flows in `apps/backend/tests/integration/super_admin/test_tickets.py`
- [ ] T061 [P] [US8] Add Vitest tests for ticket modal interactions in `apps/frontend/src/test/features/super-admin/tickets.test.tsx`

### Implementation for User Story 8

- [ ] T062 [US8] Implement ticket service helpers in `apps/backend/app/services/super_admin/tickets.py`
- [ ] T063 [US8] Add Super Admin ticket endpoints in `apps/backend/app/api/v1/endpoints/super_admin_tickets.py`
- [ ] T064 [US8] Build tickets page with filters and pagination in `apps/frontend/src/features/super-admin/tickets/tickets-page.tsx`
 - [ ] T065 [US8] Implement ticket detail modal with reply composer and history in `apps/frontend/src/features/super-admin/tickets/ticket-detail-modal.tsx`
 - [ ] T084 [US8] Audit ticket reply sends/failures and surface non-blocking UI feedback in `apps/backend/app/services/super_admin/tickets.py` and `apps/frontend/src/features/super-admin/tickets/ticket-detail-modal.tsx`
 - [ ] T094 [P] [US8] Add empty-state UI tests for Tickets page in `apps/frontend/src/test/features/super-admin/tickets-empty-state.test.tsx`
 - [ ] T093 [US8] Implement empty-state messages in Tickets page in `apps/frontend/src/features/super-admin/tickets/tickets-page.tsx`

**Checkpoint**: Ticket triage operational for Super Admins.

---

## Phase 11: Polish & Cross-Cutting Concerns

- [ ] T066 [P] Update the original super-admin/signup planning brief (not retained in this repository) and `/specs/005-super-admin-university-registration/quickstart.md` with final behavior notes
- [ ] T067 [P] Run `make migrate`, `make dev-backend`, `make dev-frontend`, and `make ci`, capturing results in `progress/#` notes
- [ ] T068 Perform manual QA checklist from quickstart.md and record findings in `progress/super-admin-university-registration.md`
 - [ ] T095 [P] Verify filter/search persistence across pagination for Requests workbench in `apps/frontend/src/test/features/super-admin/requests-persistence.test.tsx`
 - [ ] T098 Apply slowapi rate limiting to `POST /public/university-registration` and add throttling test in `apps/backend/tests/integration/public/test_rate_limits.py`
 - [ ] T100 Verify or implement scheduled 30‑day permanent deletion for archived logs/users (document in README ops section) and add a minimal verification test in `apps/backend/tests/integration/super_admin/test_retention_cleanup.py`
 - [ ] T101 [P] Add client-side pre‑upload validation tests for type/size/aggregate limits in `apps/frontend/src/test/routes/public/register-university-attachments.test.tsx`
 - [ ] T103 [P] Add backend test asserting no reassignment path and claimer-only decisions in `apps/backend/tests/integration/super_admin/test_claim_permissions.py`

---

## Dependencies & Execution Order

- **Phase 1 → Phase 2**: Complete shared configuration (T001–T002) before applying migrations and shared schemas (T003–T005).
- **Phase 2 → User Stories**: All user stories depend on migration/model updates (T003–T004) and shared constants (T005).
- **User Story Order**: US1 (P1) unlocks core flows. US2 builds on claim mechanics from US1. US3 and US4 depend on approval + status endpoints from US1. US5–US8 consume the underlying data/services but can proceed once US1 foundations are stable.
- **Polish Phase**: Execute T066–T068 after all targeted user stories reach acceptance.

## Parallel Opportunities

- Configuration documentation (T002) can run alongside code updates (T001).
- Migration authoring (T003) and schema/constants work (T005) can proceed once table requirements are clear, while model updates (T004) follow migration shape.
- Within each user story, backend and frontend tests (e.g., T006 & T007) can be authored in parallel. Many frontend components (e.g., T015 & T016) can proceed concurrently with backend endpoints once contracts are defined.
- Later user stories (US5–US8) can be staffed in parallel after US1/US2 stabilize shared APIs.

## Implementation Strategy

1. **MVP first (US1)**: Deliver submission, triage, and decisions end-to-end before layering expiry, activation, and dashboards.
2. **Iterative enhancements**: US2–US4 refine lifecycle robustness; subsequent stories add administrative breadth (dashboard, users, logs, tickets).
3. **Testing alongside implementation**: Maintain parity between backend pytest suites and frontend Vitest coverage per story to satisfy constitution testing mandates.
4. **Polling + notifications cohesion**: Centralize TanStack Query keys and notification services early (T012–T018) to reduce rework when adding dashboard and expiry features.
5. **Finalize with polish**: Use Phase 11 tasks to synchronize documentation, run quickstart validations, and capture manual QA before merge.
