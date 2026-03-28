# Tasks: Evaluation Assignment Module

> Historical note: this task file still records the original implementation plan, including the now-removed recurring multi-year planning scope. Preserve it for implementation history only. Use `spec.md`, `quickstart.md`, `data-model.md`, `contracts/evaluation-assignment.openapi.yaml`, `docs/evaluations/README.md`, and the current code as the source of truth for shipped behavior.

**Input**: Design documents from `/specs/009-evaluation-assignment/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/evaluation-assignment.openapi.yaml`, `quickstart.md`
**Supporting Context**: `docs/planning/plans/evaluation-assignment-module-analysis.md`, `docs/planning/plans/evaluation-assignment-module-feature-brief.md` (supporting only; the feature artifacts above remain authoritative)

**Tests**: Required by the constitution and explicitly covered in the feature artifacts. Each story includes backend and frontend regression work that should be written before or alongside implementation, and backend-only lifecycle behavior with no evaluator UI in this feature also requires documented manual verification in the quickstart.

**Organization**: Tasks are grouped by user story so each story can be implemented and validated independently once Setup and Foundational work are complete.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel with other tasks in the same phase because it targets different files and does not depend on incomplete tasks in that phase
- **[Story]**: User story label for traceability (`[US1]`, `[US2]`, `[US3]`, `[US4]`)
- Every task names the concrete file path that should be created or updated

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Put the shared config, test scaffolding, and fixture state in place before schema and story work starts.

- [x] T001 Add shared assignment scheduling defaults and reminder timing settings in `apps/backend/app/core/config.py`
- [x] T002 [P] Create the feature-wide backend workflow scaffold in `apps/backend/tests/integration/test_evaluation_assignment_module.py`
- [x] T003 [P] Expand live assignment, school-year, and notification fixture state in `apps/frontend/src/test/api/evaluations.ts`

**Checkpoint**: Shared config and test scaffolding are ready for schema and contract implementation.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core backend/frontend prerequisites that must land before any user story can be completed safely.

**⚠️ CRITICAL**: No user story is complete until this phase is done.

- [x] T004 Create Alembic revision `apps/backend/alembic/versions/0030_eval_assignment_module.py` for assignment versioning, template pinning, school-year versioning, supporting indexes, legacy template-version backfill, tenant school-year seed/cutover, and the planned `subjects`, `subject_offerings`, and `enrollments` roster tables required for student eligibility
- [x] T005 [P] Add assignment `template_mode`, `notification_enabled`, `version`, and template-version relationships in `apps/backend/app/models/evaluations.py`
- [x] T006 [P] Add school-year optimistic-locking fields in `apps/backend/app/models/academic.py`
- [x] T060 Add `Subject`, `SubjectOffering`, and `Enrollment` ORM models plus relationships in `apps/backend/app/models/academic.py` and register them in `apps/backend/app/db/base.py`
- [x] T007 [P] Replace read-only assignment DTOs with live list/detail/create/replace/multi-year-batch/audit contracts in `apps/backend/app/schemas/evaluations/assignments.py`
- [x] T008 [P] Add versioned school-year request and response schemas in `apps/backend/app/schemas/academic.py`
- [x] T009 Create shared assignment validation, PST-aware normalization, half-open interval overlap detection with boundary-touching acceptance, template pinning, and summary-snapshot helpers in `apps/backend/app/services/evaluations/assignments.py`
- [x] T010 [P] Create lifecycle transition, assignment-binding state, template lock/release recalculation, audit, and restore-guard helpers in `apps/backend/app/services/evaluations/assignment_lifecycle.py`
- [x] T061 [P] Create the shared roster-backed eligibility resolver in `apps/backend/app/services/evaluations/eligibility.py` for student and department-head recipient/task selection, including same-university filters, role checks, null-department exclusions, and self-target exclusion
- [x] T011 Enforce University Admin-only backend access and contract-aligned list filters in `apps/backend/app/api/v1/endpoints/evaluations_periods.py`
- [x] T062 [P] Add tenant-only `/api/v1/academic/terms` planner-read coverage and `university_admin`-only academic-access regression checks in `apps/backend/tests/api/test_academic_references.py`
- [x] T063 Extend `apps/backend/app/api/v1/endpoints/academic.py` so `/api/v1/academic/terms` stays tenant-owned after cutover, `/api/v1/academic/modalities` and planner reads reject non-`university_admin` callers, and the planner-read contract stays aligned with the admin-only Assignment surface
- [x] T012 [P] Restrict the evaluation-assignment dashboard view to `university_admin` in `apps/frontend/src/routes/app/dashboard-view-switch.tsx`
- [x] T013 [P] Keep the evaluation view registry aligned with the guarded assignment surface in `apps/frontend/src/features/evaluations/index.tsx`
- [x] T014 [P] Update route-guard regression coverage for the live assignment surface in `apps/frontend/src/test/evaluations/assignment-page-guard.test.tsx`

**Checkpoint**: Schema, roster models, DTOs, shared eligibility services, academic planner-read guardrails, school-year manager foundations, and route guardrails are in place; story work can now proceed.

---

## Phase 3: User Story 1 - Schedule a Valid Assignment (Priority: P1) 🎯 MVP

**Goal**: Let a University Admin create a valid future assignment through a progressively disclosed composer, confirm it with `SCHEDULE`, and see it immediately in the Assignment workspace with correct template usage and list/search behavior.

**Independent Test**: From the Assignment workspace, create a future Midterm or Final assignment by completing the `Academic Term` section first, then the schedule window, then the template specification, confirm it with `SCHEDULE`, and verify that invalid overlaps are blocked before review, the scheduled record appears immediately with the correct academic term details, template specification, notification preference, template usage links, and preserved Assignment filter context when opened from Evaluation Form.

### Tests for User Story 1

- [x] T015 [P] [US1] Replace disabled mutation assertions with live assignment meta/list/create coverage, including boundary-touching window acceptance and overlap rejection, in `apps/backend/tests/api/test_evaluation_periods.py`
- [x] T016 [P] [US1] Cover one-off scheduling, PST round-trip behavior, live list refresh, template-usage navigation, no-valid-template recovery, and unsaved-draft exit protection in `apps/frontend/src/test/evaluations/assignment-page.test.tsx`

### Implementation for User Story 1

- [x] T017 [US1] Implement assignment meta, list, create, and template-usage endpoints in `apps/backend/app/api/v1/endpoints/evaluations_periods.py` (depends on T009)
- [x] T018 [P] [US1] Implement template usage aggregation and Assignment filter-context responses in `apps/backend/app/services/evaluations/assignment_usage.py`
- [x] T019 [P] [US1] Replace preview-only assignment client types and mutations with live contract calls, including `template_id` list filtering, in `apps/frontend/src/api/evaluations/periods.ts`
- [x] T020 [P] [US1] Remove read-only mutation shims and export live assignment types in `apps/frontend/src/features/evaluations/admin/assignment-backend-disabled.ts`
- [x] T021 [US1] Rebuild the one-off scheduling flow, `SCHEDULE` confirmation step, query-backed workspace refresh, no-valid-template recovery path, and unsaved-draft exit protection in `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`
- [x] T022 [P] [US1] Show distinct template in-use counts and Assignment deep links in `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`
- [x] T056 [P] [US1] Preserve `template_id` filter context in Assignment routing and search state in `apps/frontend/src/routes/router.tsx`
- [x] T066 [P] [US1] Add pre-review validation coverage and revise one-off timing defaults and metadata shape in `apps/backend/tests/api/test_evaluation_periods.py`, `apps/backend/tests/integration/test_evaluation_assignment_module.py`, and `apps/backend/tests/unit/test_config_settings.py`
- [x] T067 [P] [US1] Extend the live assignment client and MSW fixtures with `POST /api/v1/evaluations/periods/validate`, the revised metadata contract, and validation-state plumbing in `apps/frontend/src/api/evaluations/periods.ts`, `apps/frontend/src/api/evaluations/periods.test.ts`, `apps/frontend/src/features/evaluations/admin/assignment-backend-disabled.ts`, and `apps/frontend/src/test/api/evaluations.ts`
- [x] T068 [US1] Harden the one-off composer into a cumulative progressive flow with section-owned inline errors, pre-review server validation, and `SCHEDULE` reset handling in `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`
- [x] T069 [P] [US1] Standardize one-off planner form controls with shared shadcn select/calendar primitives and radio-style template-mode controls, remove native picker chrome, and keep the schedule composer theme-safe in light and dark mode.
- [x] T070 [P] [US1] Add regression coverage for progressive disclosure, pre-review overlap blocking, confirmation reset, and template-mode control consistency in `apps/frontend/src/test/evaluations/assignment-page.test.tsx`
- [x] T071 [P] [US1] Refresh the US1 hardening artifacts and docs for progressive disclosure, template specification wording, validate-before-review behavior, revised timing rules, and unsaved-draft exit protection in `specs/009-evaluation-assignment/spec.md`, `specs/009-evaluation-assignment/plan.md`, `specs/009-evaluation-assignment/research.md`, `specs/009-evaluation-assignment/data-model.md`, `specs/009-evaluation-assignment/quickstart.md`, `specs/009-evaluation-assignment/contracts/evaluation-assignment.openapi.yaml`, and `docs/evaluations/README.md`

**Checkpoint**: One-off scheduling works end-to-end and the workspace reflects new assignments immediately.

---

## Phase 4: User Story 2 - Manage School Years for Planning (Priority: P1)

**Goal**: Let a University Admin list, search, create, activate, retire, and safely edit term availability for tenant-owned school years inside the module, choose which current terms each new year should expose for planning, and use newly eligible years in the same session.

**Independent Test**: Open the school-year manager, add a new year by entering the starting year and selecting one or more current terms, confirm the derived range from the preview card, explicitly confirm the save when only one term is selected, edit a school's term set from the manager action column, and then use that year in the assignment planner without leaving the module.

### Tests for User Story 2

- [x] T023 [P] [US2] Replace mixed-source school-year lifecycle assertions with tenant-only search, create-validation coverage, selectable-term create coverage, safe term-edit coverage, manager version-conflict, and same-session availability coverage in `apps/backend/tests/api/test_academic_references.py`
- [x] T024 [P] [US2] Cover school-year manager create/search/activate/retire behavior, preview-card create UX, locked-term edit behavior, reduced-term reuse, single-term confirmation, and duplicate pre-submit blocking in `apps/frontend/src/test/evaluations/assignment-page.test.tsx`

### Implementation for User Story 2

- [x] T025 [US2] Implement tenant-only school-year manager list/search/create/create-validation/activate/retire behavior with selectable terms, safe term editing, and optimistic locking in `apps/backend/app/api/v1/endpoints/academic.py`
- [x] T026 [P] [US2] Send `q`, `pageSize`, and `version` through the school-year client contract in `apps/frontend/src/api/academic.ts`
- [x] T027 [P] [US2] Preserve same-session school-year invalidation and search state in `apps/frontend/src/hooks/useAcademicReferences.ts`
- [x] T028 [US2] Rework the modal-based school-year manager, simplify the create-school-year modal, add icon-based edit actions plus a dedicated terms-edit modal, and keep planner selectors aligned with tenant-only operational years in `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`

**Checkpoint**: School-year management is live, tenant-scoped, and immediately reflected in the planner during the same session.

---

## Phase 5: User Story 3 - Review and Revise a Pre-Start Assignment (Priority: P1)

**Goal**: Let a University Admin open an assignment, review its persisted audit history, edit allowed fields before start, and archive or restore the record while enforcing lifecycle and stale-write rules.

**Independent Test**: Open a scheduled assignment, change allowed fields before start, verify the saved update and audit entry, then archive and restore the same assignment while confirming that active/ended or stale versions are rejected.

### Tests for User Story 3

- [x] T029 [P] [US3] Add backend detail, replace, archive, restore, downstream-activity restore blocking, audit, and stale-write coverage in `apps/backend/tests/integration/test_evaluation_assignment_module.py`
- [x] T030 [P] [US3] Cover live detail, edit, archive, restore, PST-preserving schedule round-trip, and stale-write recovery in `apps/frontend/src/test/evaluations/assignment-page.test.tsx`

### Implementation for User Story 3

- [x] T031 [US3] Implement assignment detail, full `PUT` replacement, archive, and restore endpoints in `apps/backend/app/api/v1/endpoints/evaluations_periods.py`
- [x] T032 [P] [US3] Persist assignment audit events and pre-start restore guards in `apps/backend/app/services/evaluations/assignment_lifecycle.py`
- [x] T033 [P] [US3] Extend the assignment client with detail, replace, archive, and restore calls in `apps/frontend/src/api/evaluations/periods.ts`
- [x] T034 [US3] Replace the preview detail panel with live audit history and scheduled-only actions in `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`

**Checkpoint**: Assignment detail, edit, archive, and restore behavior is live and traceable through persisted audit history.

---

## Phase 6: User Story 4 - Plan Multiple Future Assignments in One Run (Priority: P2)

**Goal**: Let a University Admin create multi-year evaluation assignments in one run, reusing one shared template, one modality, and fixed valid academic slots across a configurable academic-year range while enforcing all-or-nothing validation.

**Independent Test**: Start a multi-year planning flow, choose one starting academic year, one academic-year count, one teaching modality, one shared template, and at least two valid fixed slots, confirm the review with `SCHEDULE MULTIPLE`, and verify that the generated assignments are saved, missing future academic years are auto-created when needed, and the generated assignments appear as normal scheduled assignments; then retry with one invalid slot and verify that the run is blocked with specific feedback.

### Tests for User Story 4

- [x] T035 [P] [US4] Add multi-year batch create coverage in `apps/backend/tests/integration/test_evaluation_assignment_module.py`, including auto-creation of missing future academic years, generated assignments, and all-or-nothing overlap rejection
- [x] T036 [P] [US4] Cover multi-year review, PST-preserving fixed-slot schedules, validation failures, typed confirmation with `SCHEDULE MULTIPLE`, and the single-table assignment workspace behavior in `apps/frontend/src/test/evaluations/assignment-page.test.tsx`

### Implementation for User Story 4

- [x] T037 [US4] Implement multi-year batch validate/create endpoints in `apps/backend/app/api/v1/endpoints/evaluations_periods.py`
- [x] T038 [P] [US4] Add transactional multi-year batch validation and create orchestration in `apps/backend/app/services/evaluations/recurring_plans.py`, enforcing the fixed valid slot set, semester/year anchoring, future academic-year auto-creation, gap-fill-aware minimum-slot rules, and no-partial-write behavior
- [x] T039 [P] [US4] Extend the assignment client with multi-year batch validate/create support in `apps/frontend/src/api/evaluations/periods.ts` and `apps/frontend/src/features/evaluations/admin/assignment-backend-disabled.ts`
- [x] T040 [US4] Replace the old multi-window planner in `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx` with the multi-year scheduling flow, reusing one-off date/time pickers, `Review Schedule`, typed confirmation, and a single assignment table

**Checkpoint**: Multi-year scheduling creates generated ordinary assignments atomically, auto-creates missing future academic years, and rejects partial failures with specific feedback.

---

## Phase 7: Required Lifecycle, Notifications & Validation

**Purpose**: Complete the required notification, activation, scheduler, documentation, and validation work that spans multiple stories. This phase is mandatory before implementation handoff; it is not optional polish.

- [x] T041 [P] Add authenticated inbox DTOs in `apps/backend/app/schemas/notifications.py`
- [x] T042 [P] Implement assignment schedule/update/reminder/start notification orchestration in `apps/backend/app/services/evaluations/assignment_notifications.py`, reusing `apps/backend/app/services/evaluations/eligibility.py` so students come from assignment-matching `enrollments` plus `subject_offerings` and department heads come from `department_head`-role users matched to `faculty`-role users in the same home department without requiring subject-offering matches, excluding self-target pairs, and preserving in-app delivery when a recipient has `email: null`
- [x] T043 [P] Implement generic inbox list and acknowledge helpers in `apps/backend/app/services/notifications/inbox.py`
- [x] T044 Implement authenticated notification endpoints and router wiring in `apps/backend/app/api/v1/endpoints/notifications.py` and `apps/backend/app/api/v1/router.py`
- [x] T045 [P] Add assignment email dispatch helpers in `apps/backend/app/jobs/email_dispatch.py`, skipping email cleanly for recipients whose account has `email: null` while leaving in-app delivery intact
- [x] T046 [P] Add start/end lifecycle jobs, deterministic job rescheduling/cancellation, and activation hooks in `apps/backend/app/jobs/evaluations.py`
- [x] T057 Implement activation-time evaluator-task materialization, end-transition hooks, and idempotency guards in `apps/backend/app/services/evaluations/tasks.py` and `apps/backend/app/jobs/evaluations.py`, reusing `apps/backend/app/services/evaluations/eligibility.py` to create one student task per unique student/faculty/subject combination from assignment-matching `enrollments` and `subject_offerings`, plus one department-head task per unique department-head/faculty combination where the evaluator has the `department_head` role, the target has the `faculty` role, `users.department_id` matches, department-head selection does not require subject-offering matches, `subject_id` stays `NULL`, and `evaluator_id != faculty_id`, while releasing template in-use state after end or template removal when no scheduled or active references remain
- [x] T047 Update worker commands to run with scheduler support in `infra/docker-compose.dev.yml` and `infra/docker-compose.dokploy.yml`
- [x] T048 [P] Add authenticated notification client calls in `apps/frontend/src/api/notifications.ts`
- [x] T049 [P] Populate the shared inbox trigger and overlay with live data in `apps/frontend/src/components/layout/AppShellLayout.tsx` and `apps/frontend/src/features/shell/NotificationsOverlay.tsx`
- [x] T050 [P] Add backend notification API coverage in `apps/backend/tests/api/test_notifications.py`
- [x] T064 [P] Add backend notification orchestration, reminder/start scheduling, missing-email fallback, and replay-safety coverage in `apps/backend/tests/integration/test_evaluation_assignment_notifications.py`
- [x] T065 [P] Add targeted recipient eligibility edge-case coverage in `apps/backend/tests/services/test_assignment_eligibility.py`, including eligible recipients whose account has `email: null`
- [x] T051 [P] Add assignment notification delivery coverage in `apps/frontend/src/test/evaluations/assignment-notifications.test.tsx`
- [x] T052 [P] Update shared overlay behavior coverage in `apps/frontend/src/test/notifications-overlay.test.tsx`
- [x] T058 [P] Add backend activation/materialization and end-transition coverage in `apps/backend/tests/integration/test_evaluation_assignment_module.py`, including student task creation from assignment-matching enrolled subject offerings, department-head task creation from matching `department_head`-role evaluators and same-department `faculty`-role targets with `subject_id = NULL` even when no subject-offering match exists for that faculty pair, replay safety, restore blocking once tasks exist, null-department exclusion, mismatched-role exclusion, self-target exclusion, and template release after archive, template swap, or end when no scheduled or active references remain
- [x] T053 Update live assignment and schema docs in `docs/evaluations/README.md` and `docs/database-schema.md`
- [x] T054 Update setup and runtime instructions for scheduler-backed workers in `README.md` and `DEVELOPER-SETUP.md`
- [x] T059 Update feature quickstart with SC-001 one-off timing validation, scheduler-backed start/end lifecycle, adjacent-window acceptance, PST verification, template lock/release verification, curl/Postman/console verification, the negative roster/department exclusion cases, self-target exclusion checks, the SC-003 validation scenario, and an explicit note that recipient notifications remain deferred to the next slice
- [x] T055 Run the feature smoke-test checklist plus SC-001 and SC-003 validation in `specs/009-evaluation-assignment/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Starts immediately
- **Foundational (Phase 2)**: Depends on Setup and blocks all story completion
- **User Story 1 (Phase 3)**: Depends on Foundational
- **User Story 2 (Phase 4)**: Depends on Foundational
- **User Story 3 (Phase 5)**: Depends on Foundational and builds on the live assignment aggregate introduced in User Story 1
- **User Story 4 (Phase 6)**: Depends on Foundational and reuses the create/validation flow from User Story 1
- **Required Lifecycle & Validation (Phase 7)**: Depends on the relevant story interfaces being complete and is mandatory before feature handoff

### User Story Dependencies

- **US1**: First deliverable MVP after Phase 2
- **US2**: Can start after Phase 2; backend/client work can proceed alongside US1, but frontend work shares `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`
- **US3**: Starts after US1 establishes live assignment detail and persistence semantics
- **US4**: Starts after US1 establishes shared create validation and the live planner shell
- **Feature handoff**: Requires Phase 7; do not treat the feature as implementation-complete until the required lifecycle, activation, notification, and verification tasks are done

### Within Each User Story

- Write or update the listed regression tests before finalizing implementation
- Backend contract/service work precedes the UI mutation flow that depends on it
- Shared client and hook updates precede final `AssignmentPage.tsx` wiring
- Complete and validate each story before moving to the next dependent story

### Parallel Opportunities

- T002 and T003 can run in parallel once T001 is understood
- In Phase 2, T005-T010, T012-T014, and T062 can run in parallel after T004 starts, while T060 should be sequenced with the shared `apps/backend/app/models/academic.py` work and T011/T061/T063 wait for the contract/model surfaces they consume
- In Phase 2, T063 owns only planner-read and academic-access guardrails; T025 remains the sole owner of school-year manager behavior, so do not split manager CRUD/search/version work back into T063
- In US1, T015, T016, T018, T019, T020, and T022 can run in parallel while T017 is being finalized
- In US2, T023, T024, T026, and T027 can run in parallel before T028 merges the UI
- In US3, T029, T030, T032, and T033 can run in parallel before T034 lands the full detail flow
- In US4, T035, T036, T038, and T039 can run in parallel before T040 lands the multi-year scheduling UI
- In Phase 7, T041-T043, T045-T046, T048, T050-T052, T058-T059, T064-T065, and the documentation tasks can be split across contributors once the target interfaces are settled; T057 should follow the shared lifecycle job interfaces because it also edits `apps/backend/app/jobs/evaluations.py` and depends on T061
- Frontend work for US1-US4 converges on `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx` and `apps/frontend/src/test/evaluations/assignment-page.test.tsx`, so those merges should be sequenced carefully even when backend work is parallelized

---

## Parallel Example: User Story 1

```bash
# Backend and client prep after Phase 2:
Task T015 - Replace disabled mutation assertions with live assignment meta/list/create coverage in apps/backend/tests/api/test_evaluation_periods.py
Task T018 - Implement template usage aggregation and Assignment filter-context responses in apps/backend/app/services/evaluations/assignment_usage.py
Task T019 - Replace preview-only assignment client types and mutations with live contract calls in apps/frontend/src/api/evaluations/periods.ts
Task T020 - Remove read-only mutation shims and export live assignment types in apps/frontend/src/features/evaluations/admin/assignment-backend-disabled.ts
Task T022 - Show distinct template in-use counts and Assignment deep links in apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx
```

## Parallel Example: User Story 2

```bash
# School-year contract and cache work after Phase 2:
Task T023 - Replace mixed-source school-year lifecycle assertions with tenant-only search and version-conflict coverage in apps/backend/tests/api/test_academic_references.py
Task T026 - Send q, pageSize, and version through the school-year client contract in apps/frontend/src/api/academic.ts
Task T027 - Preserve same-session school-year invalidation and search state in apps/frontend/src/hooks/useAcademicReferences.ts
```

## Parallel Example: User Story 3

```bash
# Detail/edit backend and client work after US1:
Task T029 - Add backend detail, replace, archive, restore, audit, and stale-write coverage in apps/backend/tests/integration/test_evaluation_assignment_module.py
Task T032 - Persist assignment audit events and pre-start restore guards in apps/backend/app/services/evaluations/assignment_lifecycle.py
Task T033 - Extend the assignment client with detail, replace, archive, and restore calls in apps/frontend/src/api/evaluations/periods.ts
```

## Parallel Example: User Story 4

```bash
# Recurring-plan backend and client work after US1:
Task T035 - Add multi-year batch create and no-partial-write overlap coverage in apps/backend/tests/integration/test_evaluation_assignment_module.py
Task T038 - Add transactional multi-year batch validation and create orchestration in apps/backend/app/services/evaluations/recurring_plans.py
Task T039 - Extend the assignment client with multi-year batch validate/create mutations in apps/frontend/src/api/evaluations/periods.ts
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational
3. Complete Phase 3: User Story 1
4. Validate the one-off scheduling flow independently
5. Demo or review the MVP internally before expanding the surface; do not treat this as feature handoff before Phase 7

### Incremental Delivery

1. Finish Setup + Foundational so schema, roster models, DTOs, and shared eligibility services are stable
2. Ship US1 for live scheduling
3. Ship US2 so planners can manage future school years without leaving the module
4. Ship US3 for detail, edit, archive, restore, and visible auditability
5. Ship US4 for recurring multi-year planning
6. Finish Phase 7 for required lifecycle activation, notifications, scheduler runtime, validation, and documentation alignment

### Parallel Team Strategy

1. One contributor owns the migration/model/schema foundation in Phase 2
2. A second contributor can prepare frontend client/test updates once DTO shapes are stable
3. After Phase 2, backend-heavy tasks for US1/US2 can proceed in parallel while frontend work is sequenced around the shared `AssignmentPage.tsx` surface
4. Reserve a final integration pass for Phase 7 because notifications, scheduler topology, and docs cut across every delivered story

---

## Notes

- `[P]` tasks assume different files and no unresolved dependency on another incomplete task in the same phase
- `docs/planning/plans/evaluation-assignment-module-feature-brief.md` and `docs/planning/plans/evaluation-assignment-module-analysis.md` were used as supporting context; the spec, plan, research, data model, contract, and quickstart documents remain the authoritative implementation inputs for this task list
- `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx` and `apps/frontend/src/test/evaluations/assignment-page.test.tsx` are the highest-conflict files across stories; sequence those edits carefully
- Keep request failures user-safe with `requestId`, preserve Philippine Standard Time handling, and keep RQ-backed timed work out of request handlers
