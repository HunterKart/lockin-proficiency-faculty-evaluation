# Implementation Plan: Evaluation Assignment Module

> Historical note: this plan records the pre-simplification implementation design for feature 009 and still includes removed multi-window and batch-planning scope. Preserve it for history only. Use `spec.md`, `quickstart.md`, `data-model.md`, `contracts/evaluation-assignment.openapi.yaml`, and `docs/evaluations/README.md` as the current source of truth for shipped behavior.

**Branch**: `009-evaluation-assignment` | **Date**: 2026-03-20 | **Spec**: `specs/009-evaluation-assignment/spec.md`
**Input**: Feature specification from `specs/009-evaluation-assignment/spec.md`

**Note**: This plan is a Phase 0–2 design artifact. Implementation tasks belong in `specs/009-evaluation-assignment/tasks.md`, which is produced later by `/speckit.tasks`.

## Summary

Rebuild the currently read-only Evaluation Assignment module into a working University Admin workflow that supports one-off scheduling, multi-window planning, school-year management, pre-start edits, archiving/restoring, template in-use visibility, participant notifications, backend activation-time evaluator-task materialization, and scheduler-backed `active -> ended` transitions while using the existing `users.department_id` field as the faculty/department-head home-department source of truth and while owning the missing repo-backed roster foundation needed for student eligibility.

The implementation reuses the existing evaluation stack where it already fits: `evaluation_periods`, `evaluation_period_templates`, template version snapshots, `evaluation_tasks`, `audit_logs`, `notifications`, the RQ/email queue, the current academic reference/catalog endpoints, and the existing user `department_id` relation for faculty home-department scoping. The required work is to close the spec gaps on top of that baseline: add optimistic locking for assignments and school years, pin template versions at schedule time with a bridge migration for legacy rows, seed tenant-owned operational school years before Assignment stops depending on visible system rows, add the missing roster tables and ORM access required for student eligibility, remove preview-only behaviors that conflict with the spec, harden access to University Admin only, make search/filtering query-backed instead of in-memory, add a persisted assignment audit feed, add an atomic batch-create flow for multi-window planning, keep the public assignment API user-facing instead of storage-shaped, add backend-side activation-time evaluator-task creation for eligible student and department-head evaluators, explicitly recalculate template lock/release state from scheduled or active assignment references, and make scheduler-capable workers part of the standard runtime so timed notifications, lifecycle jobs, activation-time task materialization, and ended-state transitions actually run.

**Authority note**: `specs/009-evaluation-assignment/spec.md` is the behavioral source of truth for this feature. Repository code, `AGENTS.md`, `.specify/memory/constitution.md`, `helpful-standards/*`, `README.md`, `docs/database-schema.md`, `docs/evaluations/README.md`, and `docs/planning/plans/evaluation-assignment-module-analysis.md` were used to keep the plan technically accurate, but they do not override feature 009 when they conflict with it.

## Technical Context

**Language/Version**: Backend Python 3.12 (FastAPI); Frontend TypeScript 5.9 (React 19)
**Primary Dependencies**: FastAPI (async), SQLAlchemy asyncio, Alembic, MySQL 8, Redis, RQ, slowapi, Pydantic v2; React 19, Vite, TanStack Router, TanStack Query, Axios, Zod, Tailwind CSS v4, shadcn/ui
**Storage**: MySQL 8 for operational data (`evaluation_periods`, `evaluation_period_templates`, `school_years`, `audit_logs`, `notifications`, plus planned `subjects`, `subject_offerings`, and `enrollments` owned by this feature's backend foundation); Redis for queueing and rate-limit support
**Testing**: Backend `pytest` + `pytest-asyncio` + `httpx.ASGITransport`; Frontend Vitest + Testing Library + MSW; contract verification by request/response regression tests against the planned DTOs
**Target Platform**: Linux server runtime via Docker Compose; browser-based SPA for University Admin, Student, and Department Head shells
**Project Type**: Monorepo web application with `apps/backend/` and `apps/frontend/`
**Performance Goals**: For normal single-university workloads, assignment list search/filter changes should reflect new results within about 1 second (SC-003). Other admin flows should remain comfortably responsive for day-to-day planning, and multi-window creates must remain atomic with no partial writes, but those implementation expectations are not separate measurable feature gates.
**Constraints**: Async-only I/O in FastAPI; Philippine Standard Time via `app.core.timezone`; no hard delete for assignments; University Admin-only management access; optimistic stale-write rejection for assignments and school years; notification targeting must reuse the same eligibility rules later used for evaluator task creation; 009 owns the repo-backed roster schema required for student eligibility if Alembic history does not already create it; student eligibility must come from assignment-matching `enrollments` plus `subject_offerings`; department-head eligibility must use `users.department_id` as the faculty home-department source of truth, require the `department_head` role on the evaluator and the `faculty` role on the target, and exclude self-target pairs; username-only accounts may have `email: null`, so missing email must not break assignment saves or in-app notification delivery
**Scale/Scope**: Tenant-scoped admin workflows per university, with dozens of school years, hundreds of assignments, and potentially thousands of student/department-head recipients for immediate or scheduled notifications

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

Pre-design check: PASS.

- **Principle I – Simplicity and Maintainability**: Reuse the existing evaluation period, template, audit, notification, and academic-reference foundations instead of introducing replacement tables or a separate scheduler domain.
- **Principle II – Consistent and High-Quality UX**: Keep the current Assignment workspace layout as the baseline, remove preview-only drift (`summer` assessment option, delete flow, mismatch overrides), and continue using shadcn/ui + Tailwind tokens.
- **Principle III – Rigorous Testing**: Plan includes backend API and integration coverage for create/update/archive/restore/batch/school-year version conflicts, tenant-only planner reads, notification orchestration and replay safety, activation-time evaluator-task materialization, and inbox behavior, plus frontend integration coverage for admin flows and recipient notification shell behavior; manual curl/Postman and console verification is also required for lifecycle behavior that has no evaluator UI in this feature.
- **Principle IV – Secure and Configuration-Driven Development**: Access remains tenant-scoped; errors keep `requestId`; public-facing notification delivery skips missing-email recipients safely instead of leaking failures into UI responses.
- **Principle V – Asynchronous and Performant Backend**: All database work remains async; scheduled notification and lifecycle work stays on RQ rather than blocking request handlers.
- **Principle VI – Modular and Reusable Architecture**: Use one eligibility resolver for assignment notifications and activation-time evaluator-task materialization; reuse the shell notification overlay for non-super-admin recipients instead of forking a second notification UI.
- **Principle VII – Prompt-Aware and Evidence-Based Planning**: Decisions below are grounded in the 009 spec, current repository inspection, Context7 RQ scheduling docs, and existing repo guardrails.

Post-Phase-1 re-check: PASS. The design stays inside the current stack, adds no new frameworks, and keeps the implementation aligned with repo conventions and the feature spec.

## Project Structure

### Documentation (this feature)

```text
specs/009-evaluation-assignment/
├── spec.md
├── plan.md
├── checklists/
│   └── requirements.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── evaluation-assignment.openapi.yaml
└── tasks.md
```

### Source Code (repository root)

```text
apps/backend/app/
├── api/v1/endpoints/
│   ├── academic.py                         # Extend tenant-only planner reads, school-year search/versioning, and University Admin-only access
│   ├── evaluations_periods.py             # Replace disabled write path with live assignment APIs
│   └── notifications.py                   # New generic authenticated notification endpoints
├── core/
│   └── config.py                          # Notification + scheduling settings, assessment-term metadata
├── jobs/
│   ├── email_dispatch.py                  # Add assignment notification email jobs
│   └── evaluations.py                     # New lifecycle/reminder/start/end jobs
├── models/
│   ├── academic.py                        # Add school-year version + roster foundation models
│   ├── audit_log.py                       # Reuse for assignment audit feed
│   ├── evaluations.py                     # Add assignment version/template-mode/template-version pinning
│   └── notification.py                    # Reuse existing in-app notification table
├── schemas/
│   ├── academic.py                        # Add school-year version/search DTOs
│   ├── common.py                          # Reuse error envelope with requestId
│   ├── evaluations/
│   │   └── assignments.py                 # Add create/update/detail/batch/audit DTOs
│   └── notifications.py                   # New recipient notification DTOs
└── services/
    ├── evaluations/
    │   ├── assignment_lifecycle.py        # Start/end transitions + lifecycle guard/orchestration helpers
    │   ├── assignment_notifications.py    # Recipient resolution + in-app/email dispatch
    │   ├── eligibility.py                 # Shared student + department-head eligibility resolver
    │   ├── tasks.py                       # Activation-time evaluator-task materialization
    │   ├── assignment_usage.py            # Distinct assignment counts for template usage
    │   └── assignments.py                 # Core create/list/detail/update/archive/restore/batch logic
    └── notifications/
        └── inbox.py                       # Generic list/acknowledge helpers for all roles

apps/backend/alembic/versions/
└── 00xx_evaluation_assignment_module.py   # Add missing assignment + school-year columns/indexes

apps/backend/tests/
├── api/
│   ├── test_academic_references.py        # Update for search/versioning/tenant-only operational behavior
│   ├── test_evaluation_periods.py         # Replace 501-path assertions with live behavior
│   └── test_notifications.py             # New recipient notification API tests
└── integration/
    └── test_evaluation_assignment_module.py # Assignment lifecycle, audit, batch, activation/materialization, and template release coverage

infra/
├── docker-compose.dev.yml                 # Standard dev worker must include scheduler support
└── docker-compose.dokploy.yml             # Standard deployed worker must include scheduler support

apps/frontend/src/
├── api/
│   ├── academic.ts                        # Add school-year search/version payloads
│   ├── evaluations/periods.ts            # Replace read-only DTOs with live contracts
│   └── notifications.ts                  # New generic notification client
├── components/layout/
│   └── AppShellLayout.tsx                # Use real notifications for students/department heads
├── features/evaluations/admin/
│   ├── AssignmentPage.tsx                # Enable create/edit/archive/restore/batch flows
│   ├── assignment-backend-disabled.ts    # Remove read-only scaffolding
│   └── TemplatesPage.tsx                 # Link template usage into Assignment with filter context
├── features/shell/
│   └── NotificationsOverlay.tsx          # Reuse existing overlay for generic recipient inbox
├── hooks/
│   └── useAcademicReferences.ts          # Preserve same-session invalidation behavior
└── routes/
    ├── app/dashboard-view-switch.tsx     # Enforce University Admin access for evaluation assignment views
    └── role-menu.ts                      # Existing menu authority remains

apps/frontend/src/test/
├── api/
│   └── evaluations.ts                    # Update MSW contracts for live assignment/school-year flows
├── evaluations/
│   ├── assignment-page.test.tsx
│   ├── assignment-page-guard.test.tsx
│   └── assignment-notifications.test.tsx
└── notifications-overlay.test.tsx
```

**Structure Decision**: Use the existing `apps/backend` + `apps/frontend` web-app layout. The backend remains service-first behind slim FastAPI endpoints, and the frontend keeps the existing admin assignment screen while replacing preview-only logic with contract-backed TanStack Query flows.

## Verified Design Baseline

The plan intentionally corrects the current branch where it drifts from feature 009:

- The current backend write APIs are disabled with `501 EVALUATION_ASSIGNMENT_DISABLED`; the plan restores them rather than layering more preview logic on the frontend.
- `evaluation_periods` already has the correct lifecycle states (`scheduled`, `active`, `ended`, `archived`), but it is missing `version`, `template_mode`, and `notification_enabled`.
- `evaluation_period_templates` already models one row per evaluator role, but it is missing `template_version_id`, which is required to satisfy FR-030.
- `school_years` already exists and is editable, but it is missing optimistic versioning and server-side search support.
- The current academic reference endpoints still expose mixed system plus tenant school years, and the existing tests assert that compatibility behavior today; the feature plan therefore needs an explicit seed-and-cutover bridge instead of assuming tenant-only rows already exist everywhere.
- The current assignment list search runs in Python after fetch; the planned implementation moves search and pagination into the database query.
- The current Assignment routing/client surface does not yet preserve `template_id` filter context from Evaluation Form and does not provide the required no-valid-template recovery path, so the plan adds explicit consumer-side filter persistence and recovery wiring.
- The current admin access check allows `SUPER_ADMIN`; the planned implementation narrows the module to `UNIVERSITY_ADMIN` only per FR-040 and adds an explicit frontend route guard.
- The standard dev and Dokploy worker configs do not currently run with `rq worker --with-scheduler`, so timed reminder/start behavior will not execute unless runtime config becomes part of the implementation scope.
- The current preview includes `summer` as an assessment term, cross-role mismatch warnings, a delete flow, and a local audit panel; all four conflict with the approved spec and are removed or replaced.
- The current planning contract mirrors dual role-row persistence in public payloads and uses `PATCH` semantics for assignment edits; the corrected design keeps storage expansion internal and standardizes pre-start updates as full replacement `PUT`.
- The current template service already uses `TemplateStatus.ASSIGNED` to block ordinary edit and archive actions, so 009 must drive that status from scheduled or active assignment references instead of leaving template lock and release behavior implicit.

## Proposed Defaults

- **Assignment confirmation phrase**: `SCHEDULE`
- **Assignment list default ordering**: `start_at DESC, id DESC`
- **Assignment page default pagination**: `page_size=20`, max `page_size=100`
- **School-year manager default pagination**: `pageSize=5`, max `pageSize=100`
- **Notification preference default**: enabled for new assignments
- **Reminder timing**: 3 days before `start_at`
- **Batch create atomicity**: all-or-nothing transaction; no partial success responses
- **Window conflict rule**: treat assignment windows as half-open intervals for create, replace, and batch validation, so `existing.end_at == new.start_at` remains valid while true overlaps are blocked
- **Academic-slice write validation**: create, batch, and replace requests keep both `school_year_id` and `term_id`; the service rejects any pair where `term_id` does not belong to `school_year_id`, and persisted school-year reads are derived from the selected term relation
- **Legacy assignment template-version backfill**: when no trustworthy historical mapping exists, pin each existing binding to the linked template's current immutable version row at migration time and document it as a legacy approximation
- **School-year cutover**: seed tenant-owned operational school years before Assignment stops depending on visible system rows; keep system rows as transitional compatibility data only
- **Assignment update semantics**: `PUT /api/v1/evaluations/periods/{id}` performs full replacement with required `version`; partial `PATCH` is not part of the approved assignment contract
- **Template lock semantics**: `evaluation_templates.status = assigned` is the effective in-use state for templates referenced by any scheduled or active assignment; ended or archived assignments keep pinned history through `template_version_id` but do not keep a template assigned by themselves
- **Notification fallback**: always create in-app notifications for eligible recipients when notifications are enabled; skip email delivery for recipients whose account has `email: null` without failing the write path or queued job
- **PST input semantics**: backend persistence stays timezone-aware through `app.core.timezone`, and frontend scheduling inputs must preserve Asia/Manila (`+08:00`) meaning rather than browser-local timezone behavior
- **Scheduler topology**: at least one standard worker in both dev and Dokploy runs with `--with-scheduler`; manual ad hoc workers are not the accepted release path
- **SC-003 validation scenario**: record 10 representative list search/filter interactions against a seeded single-university dataset with hundreds of assignment rows spanning supported states and assessment terms; at least 9 of 10 must settle within about 1 second end-to-end in the documented verification flow
- **Template usage counts**: distinct assignment count per template and lifecycle state, never row-counts from shared-template dual bindings
- **Batch validation error shape**: keep the repo-wide `ErrorResponse` envelope; row-scoped batch failures MUST return `error.code = ASSIGNMENT_BATCH_VALIDATION_FAILED` plus `error.meta.window_errors[]`, while shared batch-context failures that are not attributable to a specific row MAY return the generic `ErrorResponse` shape without `window_errors`

## US1 Hardening Addendum

The initial US1 MVP is further hardened before later stories proceed:

- one-off scheduling uses cumulative progressive disclosure so the admin completes `Academic Term`, then `Schedule window`, then `Template specification`
- `POST /api/v1/evaluations/periods/validate` performs non-mutating pre-review validation and blocks the summary dialog until overlap and eligibility checks pass
- one-off timing rules are revised to use backend-provided scheduling metadata, default future-date starts to `06:00`, default same-day starts to `server_now + 2h`, require the earliest valid end boundary to be `start date + 3 days @ 23:59`, and cap total duration at 365 days
- the template specification step is mode-first, uses radio semantics for the shared-vs-separate choice, reveals template selectors only after mode selection, and keeps the notification preference with that revealed content
- one-off planner selects use the shared form-select primitive and the date/time fields rely on native interactive picker affordances without duplicate decorative icons
- one-off create keeps an unsaved-draft exit guard across local close paths, Assignment view/filter navigation, template-recovery exits back to Evaluation Form, and browser unload, while treating summary `Back` as a safe in-flow return to the composer

## Phase 0 – Research (output: `specs/009-evaluation-assignment/research.md`)

Phase 0 resolves the implementation decisions that were ambiguous or drifted on the current branch:

- how to extend the existing assignment schema instead of replacing it
- how to keep the public `school_year_id` plus `term_id` inputs aligned while persisting the assignment through the existing term relation
- how to pin template versions without breaking current template-lock semantics and while defining a safe legacy backfill rule
- how to represent shared-template mode while preserving one row per evaluator role internally without leaking that storage shape into the public contract
- how to add safe optimistic locking for assignments and school years
- how to expose visible assignment audit history from `audit_logs`
- how to deliver immediate and scheduled notifications with the existing RQ + email stack and required scheduler-backed worker topology
- how to keep template `assigned` status recalculated from scheduled or active assignment references without breaking template version pinning for historical assignments
- how to keep school-year operations tenant-scoped despite legacy mixed system/tenant rows, including the seed-and-cutover bridge
- how to make template usage counts and assignment search accurate at scale

All of those decisions are captured in `research.md` with rationale and rejected alternatives. There are no unresolved `NEEDS CLARIFICATION` items left in this plan.

## Phase 1 – Design & Contracts (outputs: `data-model.md`, `contracts/*`, `quickstart.md`)

### Data Modeling

- Extend `evaluation_periods` with `template_mode`, `notification_enabled`, and `version`.
- Keep `evaluation_periods.term_id` as the canonical persisted academic relation; validate the submitted `school_year_id` against the selected term instead of duplicating a second school-year foreign key on the assignment row.
- Extend `evaluation_period_templates` with `template_version_id`, keeping `(period_id, evaluator_role)` as the primary key and defining the legacy backfill rule for existing rows.
- Keep `evaluation_period_templates.assigned_state`, `assigned_at`, and `released_at` as the binding-level lifecycle record used to drive template lock/release recalculation and in-use counts.
- Extend `school_years` with `version`; keep tenant-owned records as the operational source for this module and document the seeded cutover from mixed system rows.
- Reuse `audit_logs` for visible assignment events (`create`, `edit`, `archive`, `restore`).
- Reuse `notifications` for recipient inbox records and existing RQ/email job plumbing for email delivery and scheduled reminder/start/end lifecycle events, with missing-email recipients falling back to in-app delivery only.

### Contracts

- Define live contracts for:
  - assignment meta/list/detail/create/update/archive/restore
  - atomic multi-window batch create
  - template usage visibility and filter context
  - school-year list/search/create/activate/retire with optimistic locking
  - generic authenticated in-app notification list/acknowledge APIs
- Keep the error envelope aligned with the repo-wide `requestId` format.
- Keep evaluation endpoints on snake_case payloads to stay close to the existing assignment DTOs and client wiring, but expose a user-facing `template_setup` object rather than public role-row arrays; preserve the current academic pagination aliases (`pageSize`, `totalItems`, `totalPages`) for the school-year manager.
- Keep admin-only management endpoints explicit about `403` responses in the OpenAPI contract, including assignment metadata, assignment CRUD/lifecycle routes, template usage, planner reads, modalities, and school-year manager routes.
- Keep both `school_year_id` and `term_id` in assignment write payloads, require the server to reject mismatched pairs, and derive assignment read-model school-year fields from the persisted term relation.
- Standardize pre-start assignment updates as full replacement `PUT /api/v1/evaluations/periods/{id}` with required `version`.
- Keep typed `SCHEDULE` confirmation on one-off create and batch create only; ordinary pre-start replacement uses full-body review plus optimistic locking, not a second confirmation phrase.
- Treat overlap checks for create, replace, and batch flows as half-open interval validation so boundary-touching windows remain valid.
- For multi-window batch validation, document row-scoped failures through `error.meta.window_errors[]` with zero-based `window_index`, optional `field`, stable `code`, and display-ready `message`.
- Document assignment read/write timestamp behavior as PST-preserving across API round-trips and UI flows.
- Document transitional school-year compatibility metadata clearly while keeping Assignment-facing operational reads tenant-owned after cutover.

### Quickstart

- Document the dev flow for running backend, frontend, and worker services.
- Document that scheduled reminder/start notifications require standard dev and Dokploy worker configs to include at least one RQ worker started with scheduler support (`rq worker --with-scheduler` per upstream RQ docs); local manual workers remain a smoke-test fallback only.
- Capture curl/Postman/UI smoke tests for one-off create, batch create, edit, archive/restore, school-year lifecycle, template usage, activation-time evaluator-task materialization, recipient notifications, adjacent-window acceptance, PST round-trip behavior, template lock/release recalculation, scheduler-backed end transitions, and the SC-003 validation scenario, including console-level checks where no evaluator UI exists yet.

### Agent Context

- Run `.specify/scripts/bash/update-agent-context.sh codex` after the artifacts are written so future implementation turns inherit the updated stack and planning context.

## Phase 2 – Implementation Outline (planning only)

### Backend workstreams

1. Replace disabled evaluation-assignment endpoints with a dedicated service layer for list/detail/create/update/archive/restore and batch create.
2. Add Alembic migrations for assignment versioning, template mode, notification preference, template version pinning, school-year versioning, supporting indexes, the legacy template-version backfill, the tenant school-year seed-and-cutover bridge, and the planned `subjects`, `subject_offerings`, and `enrollments` roster foundation required for student eligibility.
3. Tighten the academic reference surfaces:
   - narrow `academic.py` assignment-planning and school-year manager endpoints to `UNIVERSITY_ADMIN`
   - keep `/api/v1/academic/terms` tenant-owned after the seed/cutover bridge while preserving same-session planner refresh behavior
   - keep school-year manager writes optimistic-lock protected
4. Implement assignment lifecycle helpers:
   - validate that submitted `term_id` belongs to submitted `school_year_id` while keeping `term_id` as the persisted academic relation
   - overlap detection with row-level locking for the relevant academic slice using the shared half-open interval rule so `existing.end_at == new.start_at` remains valid across create, replace, and batch flows
   - create/update snapshotting
   - archive/restore guards
   - scheduled activation/end transitions
   - assignment binding state transitions plus template lock/release recalculation on create, replace, archive, restore, activation, and end, with templates released from `assigned` once no scheduled or active assignment still references them
   - extend the academic model layer and ORM metadata so `subjects`, `subject_offerings`, and `enrollments` are queryable through repo-managed async SQLAlchemy patterns
   - shared recipient resolution used by notifications and activation-time evaluator-task creation, with students derived from `enrollments` joined to assignment-matching `subject_offerings` and department heads derived from `department_head`-role users whose `users.department_id` matches `faculty`-role users in the same university without requiring a subject-offering or teaching-load match
   - idempotent activation-time evaluator-task materialization with one student task per unique `(period_id, evaluator_id, faculty_id, subject_id)` and one department-head task per unique `(period_id, evaluator_id, faculty_id)` with `subject_id = NULL`, excluding self-target pairs
5. Extend notification handling:
   - immediate schedule/update notifications
   - scheduled reminder/start/end jobs where lifecycle delivery needs them
   - replay-safe in-app delivery for eligible recipients even when `email` is null, with email dispatch skipped rather than raised
   - generic recipient inbox list/acknowledge endpoints
6. Update the standard worker runtime config in `infra/docker-compose.dev.yml` and `infra/docker-compose.dokploy.yml` so scheduler-backed jobs run in the supported stack.
7. Update tests for optimistic locking, tenant-only planner reads, no-partial batch failures, template eligibility, adjacent-window acceptance, PST round-trip behavior, template usage counts, term/school-year mismatch rejection, notification opt-out behavior, immediate and scheduled notification replay safety, missing-email fallback to in-app delivery, legacy backfill/cutover behavior, roster-backed student eligibility, department-head role restrictions, same-department faculty targeting, null-department exclusions, self-target exclusions, and template release after archive, template swap, or end when no scheduled or active references remain.

### Frontend workstreams

1. Remove `ASSIGNMENT_READ_ONLY_MODE` and the preview-only write shims.
2. Align the admin assignment UI with the 009 contract:
   - Midterm/Final only
   - no delete action
   - no cross-role mismatch override
   - real detail audit history
   - user-facing `template_setup` create/edit flows instead of role-row payload editing
   - typed `SCHEDULE` confirmation for one-off and batch creation
   - PST-preserving create/edit/review/detail/list behavior instead of browser-local scheduling drift
   - keep school year as a first-class planner input while relying on server validation to ensure the selected term belongs to that year
3. Wire the school-year manager and planner reads to live search/filter/create/activate/retire APIs with version-aware stale-write handling and cutover-safe tenant-owned operational reads.
4. Add real template-usage navigation from Evaluation Form into Assignment filter context, including Assignment-side `template_id` handling, preserved route/search state, and the no-valid-template recovery path back to Evaluation Form.
5. Reuse the existing shell notification overlay for student and department-head inboxes.
6. Add route-level defense so manual URL entry cannot expose evaluation-assignment management to non-University-Admin roles.

### Validation expectations before implementation handoff

- Backend: `make fmt`, focused backend pytest suites covering lifecycle/materialization/idempotency, tenant-only planner reads, and notification orchestration/replay, then `make ci`
- Frontend: targeted Vitest unit/integration runs, then `npm --prefix apps/frontend run build`
- Cross-cutting: verify term/school-year mismatch rejection, adjacent-window acceptance, and PST round-trip behavior; verify the legacy backfill/cutover bridge; confirm the standard worker configs include scheduler support; smoke-test the SC-001 one-off scheduling flow and SC-003 list scenario through the quickstart; smoke-test the scheduler-backed reminder/start/end path in a dev environment that uses the supported worker topology; and manually verify activation-time evaluator-task creation plus template lock/release recalculation through curl/Postman and database-console inspection, including student task grain, negative roster exclusions, department-head home-department matching, self-target exclusion, template release once no scheduled or active references remain, and missing-email recipients still receiving in-app notifications when notifications are enabled
