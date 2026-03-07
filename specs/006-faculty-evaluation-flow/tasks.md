---

description: "Task list for implementing Faculty Evaluation Lifecycle"
---

# Tasks: Faculty Evaluation Lifecycle

**Input**: Design documents from `/specs/006-faculty-evaluation-flow/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: Tests are required by the project constitution; key test tasks are included for each user story.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- All descriptions include exact file paths

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm environment, tooling, and baseline project wiring for evaluation work.

 - [X] T001 Verify backend and frontend dev environment using `make setup`, `make dev-backend`, `make dev-frontend` as documented in README and quickstart (`/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/Makefile`)
 - [X] T002 [P] Ensure backend `.env` includes evaluation-related configuration keys (e.g., overlap limits, anonymity thresholds) in `apps/backend/.env`
 - [X] T003 [P] Ensure frontend `.env` points to the correct API base URL for evaluations in `apps/frontend/.env`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core evaluation infrastructure that MUST be complete before any user story implementation.

 - [X] T004 Add evaluation lifecycle SQLAlchemy models and relationships as per data model in `apps/backend/app/models/evaluations.py`
 - [X] T005 Create Alembic migration to add evaluation tables (templates, criteria, questions, periods, tasks, submissions, flags, usage view/materialization) in `apps/backend/app/db/migrations/versions/<revision>_evaluation_lifecycle.py`
 - [X] T006 [P] Register evaluation models in SQLAlchemy metadata and import wiring in `apps/backend/app/db/base.py`
 - [X] T007 [P] Add evaluation-specific settings (e.g., max template overlap, minimum evaluators for aggregation, flag thresholds) to `apps/backend/app/core/config.py`
 - [X] T008 Implement shared evaluation domain service skeletons (templates, periods, tasks, submissions) in `apps/backend/app/services/evaluations/__init__.py`
 - [X] T009 Wire base evaluations API router module into main API router in `apps/backend/app/api/v1/router.py`
 - [X] T010 [P] Add MSW evaluation handlers file and registration stub for pending/history/templates/assignments in `apps/frontend/src/test/api/evaluations.ts`
 - [X] T011 [P] Add evaluation feature index and route stubs (admin + evaluator areas) in `apps/frontend/src/features/evaluations/index.ts` and `apps/frontend/src/pages` TanStack Router config

- [X] T069 [P] Add pytest tests for evaluation models and relationships in `apps/backend/tests/models/test_evaluations_models.py`
- [X] T070 [P] Add migration integration tests ensuring evaluation tables apply cleanly in a test database in `apps/backend/tests/integration/test_evaluations_migrations.py`
 - [X] T071 [P] Extend MSW setup to register evaluation handlers for new routes in `apps/frontend/src/test/setup.ts` and `apps/frontend/src/test/api/evaluations.ts`
- [X] T072 [P] Extend backend test fixtures and respx configuration to cover new evaluation endpoints in `apps/backend/tests/conftest.py`

**Checkpoint**: Foundational evaluation infrastructure is in place; user story phases can begin in parallel.

---

## Phase 3: User Story 1 – Admin Manages Evaluation Templates (Priority: P1) 🎯 MVP

**Goal**: Allow University Admins to create, edit, activate, and archive reusable evaluation templates with a clear lifecycle and validation rules.

**Independent Test**: Using only evaluation template screens and APIs, an admin can create a valid template (with 2–10 criteria whose weights total 100 and at least two but no more than twenty-five questions per criterion), see it marked Active, edit it back to Draft when rules are broken, and archive it with a typed confirmation phrase while respecting assigned-lock constraints.

### Tests for User Story 1

- [X] T012 [P] [US1] Add pytest API tests for template listing, creation, update, and archival in `apps/backend/tests/api/test_evaluation_templates.py`
- [X] T013 [P] [US1] Add frontend Vitest + MSW tests for template tabs (Draft/Active/Assigned/Archived) and wizard flow in `apps/frontend/src/test/evaluations/test_template_wizard.tsx`

### Implementation for User Story 1

- [X] T014 [P] [US1] Implement evaluation template CRUD service methods (create, update with validation, archive with soft-delete window) in `apps/backend/app/services/evaluations/templates.py` (implements FR-002–FR-007)
- [X] T015 [P] [US1] Implement evaluation template list/detail/create/update/archive endpoints according to `contracts/templates.yaml` in `apps/backend/app/api/v1/endpoints/evaluations_templates.py` (implements FR-001–FR-008)
- [X] T016 [US1] Implement optimistic-locking and lifecycle checks (draft/active/assigned/archived) for templates in `apps/backend/app/services/evaluations/templates.py` (supports FR-005–FR-008, FR-025)
- [X] T017 [US1] Implement typed-phrase archival check and 30-day soft-delete behavior for templates in `apps/backend/app/services/evaluations/templates.py` (implements archival behavior in FR-007)
- [X] T018 [US1] Add serialization schemas for templates, criteria, and questions aligned to OpenAPI contracts in `apps/backend/app/schemas/evaluations/templates.py`
- [X] T019 [P] [US1] Implement admin Evaluation Form page layout with tabbed template listing and metadata columns using shadcn/ui and Tailwind in `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`
- [X] T020 [P] [US1] Implement multi-step template wizard UI (metadata, criteria/weights, questions, preview, confirm) using shadcn/ui components in `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`
- [X] T021 [US1] Implement template data hooks (`useEvaluationTemplates`, create/update/archive mutations) backed by Axios + TanStack Query in `apps/frontend/src/hooks/useEvaluationTemplates.ts`
- [X] T022 [US1] Implement template preview modal and archival confirmation dialog in `apps/frontend/src/features/evaluations/admin/TemplatePreviewAndArchive.tsx`
- [X] T023 [US1] Ensure client-side validations (2–10 criteria counts, weights sum to 100, per-criterion Likert minimums/maximums, open-ended caps) mirror backend rules and surface inline errors in `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`
- [x] T083 [US1] Improve template wizard validation UX by replaying backend validation messages per-step, keeping the wizard open when activation blockers occur, and rendering the blockers panel in `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx` plus related hooks/routes.
- [x] T081 [US1] Implement template unarchive service + endpoint + tests (dynamic confirmation messaging, soft-delete window enforcement) in `apps/backend/app/services/evaluations/templates.py`, `apps/backend/app/api/v1/endpoints/evaluations_templates.py`, and `apps/backend/tests/api/test_evaluation_templates.py`
- [x] T082 [US1] Add frontend unarchive UX (list action, confirmation dialog, TanStack Query mutation, MSW/Vitest coverage) in `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`, `apps/frontend/src/features/evaluations/admin/TemplatePreviewAndArchive.tsx`, `apps/frontend/src/hooks/useEvaluationTemplates.ts`, `apps/frontend/src/api/evaluations/templates.ts`, and `apps/frontend/src/test/evaluations/template-preview-and-archive.test.tsx`
- [X] T073 [US1] Update `specs/006-faculty-evaluation-flow/spec.md` and related docs to describe dynamic criteria counts, question limits, Save as draft per step, and evaluator-style preview expectations
- [X] T074 [US1] Create shared evaluator question components (Likert + open-ended) and reuse them in the wizard preview and template preview modal in `apps/frontend/src/features/evaluations/components/*` and `apps/frontend/src/features/evaluations/admin/*`
- [X] T075 [US1] Add frontend tests covering preview scale counts, required indicators, and wizard question-limit gating in `apps/frontend/src/test/evaluations/template-wizard.test.tsx`
- [X] T090 [US1] Implement template import preview/confirm contracts + importer service (CSV/XLSX column mapping, DOCX/PDF heuristics, warnings) plus endpoints/tests in `apps/backend/app/services/evaluations/template_importer.py`, `apps/backend/app/api/v1/endpoints/evaluations_templates.py`, `apps/backend/tests/api/test_evaluation_templates.py`, and `specs/006-faculty-evaluation-flow/contracts/templates.yaml`
- [X] T091 [US1] Implement template export helper (XLSX/CSV/DOCX/PDF generation, dependency fallbacks) and `/templates/{templateId}/export` endpoint responses in `apps/backend/app/services/evaluations/template_exporter.py` and `apps/backend/app/api/v1/endpoints/evaluations_templates.py`
- [X] T092 [US1] Add frontend import mode for `TemplateWizard` (upload/mapping/preview steps, warning acknowledgements) plus per-template export actions in `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`, `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`, `apps/frontend/src/features/evaluations/admin/TemplatePreviewAndArchive.tsx`, and `apps/frontend/src/hooks/useEvaluationTemplates.ts`
- [X] T093 [US1] Add Vitest/MSW coverage for import/export flows (upload + warning gating, mapping adjustments, export error handling) in `apps/frontend/src/test/evaluations/template-wizard.test.tsx` and `apps/frontend/src/test/evaluations/template-preview-and-archive.test.tsx`

**Checkpoint**: User Story 1 fully functional and independently testable (backend + frontend).

---

## Phase 4: User Story 2 – Admin Configures Evaluation Period Assignments (Priority: P1)

**Goal**: Allow University Admins to configure evaluation periods and assign templates per role, with proper timing rules, locking, usage visibility, and unassign constraints.

**Independent Test**: With at least one active template per role, an admin can create a period with valid start/end times, assign templates, see them become Assigned/locked, view usage, and unassign only from scheduled periods; invalid timings and mismatched roles show warnings or blocking errors.

### Tests for User Story 2

- [X] T024 [P] [US2] Add pytest API tests for evaluation period creation, update, cancellation, and usage endpoints in `apps/backend/tests/api/test_evaluation_periods.py`
- [X] T025 [P] [US2] Add frontend Vitest tests for Evaluation Assignment page (empty-state, warnings, lock behavior) in `apps/frontend/src/test/evaluations/assignment-page.test.tsx`

### Implementation for User Story 2

- [X] T026 [P] [US2] Implement evaluation periods and period-template assignment services (create/update/cancel, state transitions, template lock/unlock) in `apps/backend/app/services/evaluations/assignments.py` (implements FR-009–FR-012, FR-011)
- [X] T027 [P] [US2] Implement evaluation periods and usage endpoints per `contracts/assignments.yaml` in `apps/backend/app/api/v1/endpoints/evaluations_periods.py` (implements FR-009–FR-011b)
- [X] T028 [US2] Implement template usage/assignments view data aggregation (X active, Y scheduled, listing of periods) in `apps/backend/app/services/evaluations/template_usage.py` (implements FR-011a–FR-011b)
- [X] T029 [US2] Implement admin Evaluation Assignment page UI with term/assessment selectors, date-time pickers, and template pickers per role in `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`
- [X] T030 [P] [US2] Implement frontend hooks for periods and usage (`useEvaluationAssignments`, `useTemplateUsage`) in `apps/frontend/src/hooks/useEvaluationAssignments.ts`
- [X] T031 [US2] Implement mismatch warning modal and confirm flow when assigning templates with non-matching intended evaluator labels in `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`
- [X] T077 [US2] Add academic metadata enforcement (school year, semester, modality selectors + inline School Year Manager) and lifecycle hints to `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx` and supporting API endpoints/hooks.
- [X] T078 [US2] Strengthen assignment confirmation UX (typed phrase, wider summary modal, inline error handling) to mirror template archival safeguards in `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`
- [X] T032 [US2] Implement unassign behavior for scheduled periods only, ensuring template status updates correctly when no non-ended periods reference it in `apps/backend/app/services/evaluations/assignments.py` (implements FR-011c)
- [X] T079 [US2] Enforce configurable window validation (min/max duration and lead time) in `apps/backend/app/services/evaluations/assignments.py` + mirror client-side validation/messages in `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`; add targeted backend + frontend tests.
- [X] T094 [US2] Expose evaluation period limits via `GET /api/v1/evaluations/periods/meta`, fetch them on the frontend, and add apps/backend/frontend tests covering config overrides in `apps/backend/app/api/v1/endpoints/evaluations_periods.py`, `apps/backend/tests/api/test_evaluation_periods.py`, `apps/frontend/src/hooks/useEvaluationAssignments.ts`, and `apps/frontend/src/test/evaluations/assignment-page.test.tsx`
- [X] T095 [US2] Normalize timezone handling by treating datetime-local inputs as PST: update serialization/helpers, surface timezone hints, and add regression tests verifying ISO payloads in `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx` and `apps/frontend/src/test/evaluations/assignment-page.test.tsx`
- [X] T096 [US2] Harden period creation by removing modality defaults, enforcing assessment-period allow-list, and adding overlap locking/tests in `apps/backend/app/services/evaluations/assignments.py`, `apps/backend/app/models/evaluations.py`, `apps/backend/tests/api/test_evaluation_periods.py`, and `apps/backend/alembic/versions/*_drop_modality_default.py`

- [X] T073 [US2] Implement backend Period summary DTO including term, assessment period, window timing, and selected templates for confirmation (implements FR-013) in `apps/backend/app/schemas/evaluations/assignments.py` and `apps/backend/app/services/evaluations/assignments.py`
- [X] T074 [US2] Implement frontend summary step or modal that shows the Period summary before final confirmation (implements FR-013) in `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`

**Checkpoint**: User Stories 1 and 2 independently functional and testable.

---

## Phase 5: User Story 3 – Students Complete One-Time Faculty Evaluations (Priority: P1)

**Goal**: Enable students to see pending evaluations, complete each faculty/faculty–subject evaluation once per period, and move completed evaluations into their history.

**Independent Test**: With templates and a period configured, a student can see pending faculty–subject tasks, open an evaluation with guidance + countdown, submit once within the active window, see the task disappear from pending, and see the submission in history; repeat attempts are blocked with a clear message.

### Tests for User Story 3

- [ ] T033 [P] [US3] Add pytest API tests for student pending task listing, submission, and repeat-submission blocking in `apps/backend/tests/api/test_student_evaluations.py`
- [ ] T034 [P] [US3] Add frontend Vitest tests for student Dashboard evaluation list and submit flow using MSW in `apps/frontend/src/test/evaluations/test_student_dashboard.tsx`

### Implementation for User Story 3

- [ ] T035 [P] [US3] Implement evaluator task derivation service (student tasks per faculty–subject, unique per period) in `apps/backend/app/services/evaluations/tasks.py` (implements FR-014–FR-016)
- [ ] T036 [US3] Implement student-facing pending tasks and submission endpoints per `contracts/evaluations.yaml` in `apps/backend/app/api/v1/endpoints/evaluations_tasks.py` (implements FR-014–FR-016)
- [ ] T037 [US3] Enforce single-submission-per-task and per faculty/faculty–subject combination in `apps/backend/app/services/evaluations/submissions.py` (implements FR-016)
- [ ] T038 [P] [US3] Implement student Dashboard pending evaluations table and “Start evaluation” modal with countdown and guidance in `apps/frontend/src/features/evaluations/student/StudentDashboardEvaluations.tsx`
- [ ] T039 [US3] Implement student evaluation form rendering for Likert and open-ended questions based on template snapshot in `apps/frontend/src/features/evaluations/student/StudentEvaluationForm.tsx`
- [ ] T040 [US3] Implement `usePendingEvaluations` and `useSubmitEvaluation` hooks (with optimistic updates removing completed tasks) in `apps/frontend/src/hooks/useEvaluationTasks.ts`

- [ ] T075 [US3] Implement idempotent submission handling for retries and timeouts so that connectivity issues do not corrupt stored evaluations (implements FR-024) in `apps/backend/app/services/evaluations/submissions.py`
- [ ] T076 [US3] Implement clear frontend messaging and retry behavior on submission failure, including guidance when an evaluation is already submitted (implements FR-024) in `apps/frontend/src/features/evaluations/student/StudentEvaluationForm.tsx`

**Checkpoint**: Student evaluation flow works end-to-end and can be tested without department head or admin screens.

---

## Phase 6: User Story 4 – Department Heads Evaluate Faculty and Review History (Priority: P2)

**Goal**: Enable Department Heads to see pending evaluations for faculty in their department, complete evaluations, and view their own history, separate from student flows.

**Independent Test**: With department head templates and periods assigned, a Department Head can see a scoped faculty list, submit evaluations within the active window, see tasks disappear, and view their own history; they never see student submissions or other evaluators’ data.

### Tests for User Story 4

- [ ] T041 [P] [US4] Add pytest API tests for department head pending tasks and submissions in `apps/backend/tests/api/test_department_head_evaluations.py`
- [ ] T042 [P] [US4] Add frontend Vitest tests for Department Head Evaluate Faculty page and history page in `apps/frontend/src/test/evaluations/test_department_head_flows.tsx`

### Implementation for User Story 4

- [ ] T043 [P] [US4] Extend task derivation logic to generate department-head-only tasks scoped to department faculty in `apps/backend/app/services/evaluations/tasks.py`
- [ ] T044 [US4] Implement department head pending evaluation endpoints (reusing evaluator contracts) in `apps/backend/app/api/v1/endpoints/evaluations_tasks.py`
- [ ] T045 [P] [US4] Implement Department Head Evaluate Faculty page with faculty table and start-evaluation actions in `apps/frontend/src/features/evaluations/department-head/DepartmentHeadEvaluatePage.tsx`
- [ ] T046 [US4] Implement separate Evaluation History view for Department Heads, reusing shared history components but scoped to their own submissions in `apps/frontend/src/features/evaluations/department-head/DepartmentHeadHistoryPage.tsx`

**Checkpoint**: Department Head flows operate independently of student flows and pass tests.

---

## Phase 7: User Story 5 – Anonymity, Nudges, and Integrity Flags (Priority: P2)

**Goal**: Protect evaluator anonymity while adding client-side nudges and server-side integrity checks/flags for low-effort or recycled submissions.

**Independent Test**: Submissions that are clearly low-effort or duplicated are flagged internally without changing evaluator UX; admins cannot see any personally identifying evaluator information, only aggregated/flagged data.

### Tests for User Story 5

- [ ] T047 [P] [US5] Add pytest tests for low-variance and empty open-ended flagging, plus recycled-content detection path in `apps/backend/tests/services/test_evaluation_integrity.py`
- [ ] T048 [P] [US5] Add frontend Vitest tests for nudges (identical scores, fast completion) being shown and remaining non-blocking in `apps/frontend/src/test/evaluations/test_nudges.tsx`

### Implementation for User Story 5

- [ ] T049 [P] [US5] Implement integrity check service for low-variance and empty open-ended flags in `apps/backend/app/services/evaluations/integrity.py` (implements FR-023)
- [ ] T050 [US5] Implement RQ worker job for recycled-content detection and flag updates in `apps/backend/app/workers/evaluations.py` (implements FR-023)
- [ ] T051 [P] [US5] Record client nudges (identical scores, fast completion, dismiss events) as part of submission payload in `apps/backend/app/services/evaluations/submissions.py` (implements FR-022)
- [ ] T052 [US5] Implement countdown timers and nudge UI components in evaluator forms using shadcn/ui in `apps/frontend/src/features/evaluations/shared/EvaluationNudges.tsx` (implements FR-022)
- [ ] T053 [US5] Ensure any current or future reporting/analytics helpers only return aggregated data when the number of distinct evaluators meets or exceeds the configured minimum, and surface no per-evaluator detail (implements FR-021 and FR-026) in `apps/backend/app/services/evaluations/aggregation.py`

---

## Phase 8: User Story 6 – Role-Based Access and Evaluation Windows (Priority: P2)

**Goal**: Enforce strict role-based access and evaluation windows, ensuring evaluators only access valid tasks during active periods and see clear messaging otherwise.

**Independent Test**: Attempts to access evaluations outside active windows or for unauthorized faculty/subjects are consistently blocked with appropriate messages; authorized evaluators can complete tasks within windows without seeing technical details.

### Tests for User Story 6

- [ ] T054 [P] [US6] Add pytest access-control and window-enforcement tests for evaluation endpoints in `apps/backend/tests/api/test_evaluation_access_control.py`
- [ ] T055 [P] [US6] Add frontend Vitest tests for blocked access messaging when evaluation links are visited outside valid windows in `apps/frontend/src/test/evaluations/test_access_messages.tsx`

### Implementation for User Story 6

- [ ] T056 [US6] Implement role-based permission checks for all evaluation endpoints (students vs department heads) using existing auth/role infrastructure in `apps/backend/app/api/v1/endpoints/evaluations_tasks.py` (implements FR-019)
- [ ] T057 [P] [US6] Implement period state checks (scheduled/active/ended) and window enforcement for evaluation task access in `apps/backend/app/services/evaluations/tasks.py` (implements FR-020)
- [ ] T058 [US6] Implement frontend guards and friendly error views when evaluators hit closed or unauthorized links in `apps/frontend/src/features/evaluations/shared/EvaluationGuards.tsx`

---

## Phase 9: User Story 7 – Evaluation History Browsing and Search (Priority: P3)

**Goal**: Allow evaluators (students and Department Heads) to browse, filter, search, and sort their past evaluations with accurate details and read-only views.

**Independent Test**: A user with a rich evaluation history can filter by term, assessment period, faculty, and (for students) subject; results are correctly scoped to them and detail views match submitted answers.

### Tests for User Story 7

- [ ] T059 [P] [US7] Add pytest API tests for evaluation history listing and detail endpoints with filters in `apps/backend/tests/api/test_evaluation_history.py`
- [ ] T060 [P] [US7] Add frontend Vitest tests for history filtering/search/sorting and detail modal behavior in `apps/frontend/src/test/evaluations/test_history_views.tsx`

### Implementation for User Story 7

- [ ] T061 [US7] Implement history listing and detail endpoints per `contracts/evaluations.yaml`, scoped to the authenticated evaluator, in `apps/backend/app/api/v1/endpoints/evaluations_history.py`
- [ ] T062 [P] [US7] Implement shared history data hooks (`useEvaluationHistory`) for both students and Department Heads in `apps/frontend/src/hooks/useEvaluationHistory.ts`
- [ ] T063 [P] [US7] Implement shared history table component with filters and sort controls in `apps/frontend/src/features/evaluations/shared/EvaluationHistoryTable.tsx`
- [ ] T064 [US7] Implement read-only detail modal/page showing stored responses with contextual metadata (faculty, subject, term, assessment period) in `apps/frontend/src/features/evaluations/shared/EvaluationHistoryDetail.tsx`

---

## Phase 10: Polish & Cross-Cutting Concerns

**Purpose**: Final improvements that enhance quality across all user stories.

- [ ] T065 [P] Review and refine evaluation-related error responses to ensure requestId inclusion and user-safe messaging in `apps/backend/app/api/v1/endpoints/evaluations_*.py`
- [ ] T066 [P] Add or update feature documentation for admin and evaluator flows in `docs/evaluations/README.md`
- [ ] T067 [P] Optimize key evaluation queries (templates, tasks, history) to avoid N+1 issues using eager loading where appropriate in `apps/backend/app/services/evaluations/*.py`
- [X] T068 Run full CI (`make ci`) and resolve any evaluation-related lint/type/test issues in the repository root (baseline run after US1 template wizard adjustments)

- [ ] T077 [P] Design and document a load/performance test scenario for evaluation submissions and assignment saves that validates SC-001–SC-003 in `docs/evaluations/performance-testing.md`
- [ ] T078 [P] Define a UX validation checklist for evaluation flows (history correctness, trust in anonymity, completion times) that maps to SC-004–SC-005 and SC-009 in `docs/evaluations/ux-validation.md`
- [ ] T079 [P] Document the process for monitoring support tickets related to evaluations and reviewing them against SC-008 in `docs/runbooks/evaluations-support.md`
- [ ] T080 [P] Add basic accessibility tests (keyboard navigation and ARIA roles) for at least one key evaluation screen in `apps/frontend/src/test/evaluations/test_accessibility.tsx`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 – Setup**: No prerequisites; must complete before foundational work.
- **Phase 2 – Foundational**: Depends on Setup; **blocks** all user story phases.
- **Phases 3–9 – User Stories 1–7**: Depend on Foundational; can run in parallel where noted, but recommended sequence is P1 stories (US1–US3) → P2 stories (US4–US6) → P3 (US7).
- **Phase 10 – Polish**: Depends on completion of desired user stories for this release (at minimum US1–US3).

### User Story Dependencies

- **US1 (Templates)**: Base for everything; should be implemented first.
- **US2 (Assignments)**: Depends on US1 templates existing but otherwise independent of evaluator flows.
- **US3 (Student Evaluations)**: Depends on US1 + US2 for template + period data.
- **US4 (Department Head Evaluations)**: Depends on US1 + US2; reuses evaluator infrastructure from US3.
- **US5 (Anonymity/Nudges/Flags)**: Depends on submission paths (US3/US4) but logic is orthogonal to history/assignment screens.
- **US6 (Access/Windows)**: Cross-cuts all evaluator endpoints; should be layered once basic flows exist.
- **US7 (History Browsing/Search)**: Depends on submissions from US3/US4 and should be built after at least one evaluator flow is stable.

### Parallel Opportunities

- Tasks marked **[P]** can run in parallel where team capacity allows:
  - Model/migration wiring vs service scaffolding (T004–T008).
  - Backend API work and frontend UI/hooks per story (e.g., T014/T015 vs T019/T020).
  - Tests can be authored in parallel with implementation as long as file overlaps are avoided (backend vs frontend, or distinct test files).
- Different user stories can be developed in parallel once Foundational tasks are completed, provided shared files (e.g., router registration) are coordinated.

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 (Setup) and Phase 2 (Foundational).
2. Implement Phase 3 (US1 – Admin template management) end-to-end with tests (T012–T023).
3. Validate US1 independently using only admin template screens and API tests.
4. Optionally deploy/demo this as the first evaluation module milestone.

### Incremental Delivery

1. After MVP, add Phase 4 (US2 – Assignments) to connect templates to academic periods.
2. Next, add Phase 5 (US3 – Student Evaluations) to enable real evaluations in production windows.
3. Add Phase 6 (US4 – Department Head Evaluations) to complete evaluator coverage.
4. Add Phase 7 (US5 – Anonymity/Flags) and Phase 8 (US6 – Access/Windows) to harden trust and correctness.
5. Add Phase 9 (US7 – History Browsing/Search) and Phase 10 (Polish) for long-term usability and maintainability.

### Parallel Team Strategy

With multiple developers:

1. Swarm on Setup + Foundational (Phases 1–2).
2. Once ready:
   - Developer A: US1 (templates backend + UI).
   - Developer B: US2 (assignments backend + UI).
   - Developer C: US3 (student evaluator flows).
3. After US1–US3 stabilize, parallelize US4–US7 and Polish tasks, with clear ownership of backend vs frontend slices and shared design documents as references.
