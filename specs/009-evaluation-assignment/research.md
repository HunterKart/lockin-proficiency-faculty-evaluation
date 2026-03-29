# Phase 0 Research: Evaluation Assignment Module

> Historical note: this research log captures the pre-simplification design investigation for feature 009 and still discusses removed multi-window and batch-planning behavior. Preserve it for historical context only. Use `spec.md`, `quickstart.md`, `data-model.md`, `contracts/evaluation-assignment.openapi.yaml`, and `docs/evaluations/README.md` as the current source of truth for shipped behavior.

**Feature**: `specs/009-evaluation-assignment/spec.md`
**Plan**: `specs/009-evaluation-assignment/plan.md`
**Date**: 2026-03-20

This document records the design decisions needed before implementation. The spec for feature 009 is authoritative; repository inspection, the current-state analysis, historical artifacts, and dependency docs were used to keep the implementation plan accurate and realistic.

## Repository References

- Governance and workflow:
  - `AGENTS.md`
  - `apps/backend/AGENTS.md`
  - `apps/frontend/AGENTS.md`
  - `.specify/memory/constitution.md`
  - `README.md`
  - `docs/README.md`
  - `helpful-standards/general-coding-rules.md`
  - `helpful-standards/development-guidelines.md`
  - `helpful-standards/testing-guidelines.md`
  - `helpful-standards/error-handling-guidelines.md`
  - `helpful-standards/ui-ux-principles.md`
- Feature authority and supporting context:
  - `specs/009-evaluation-assignment/spec.md`
  - `specs/009-evaluation-assignment/checklists/requirements.md`
  - `docs/planning/plans/evaluation-assignment-module-analysis.md`
  - `docs/evaluations/README.md`
  - `docs/database-schema.md`
- Historical context that still informs 009 but does not override it:
  - `specs/006-faculty-evaluation-flow/plan.md`
  - `specs/006-faculty-evaluation-flow/data-model.md`
  - `specs/006-faculty-evaluation-flow/contracts/assignments.yaml`
  - pre-disable write-path service from `1ddad50^`
- Dependency behavior:
  - Context7 `/rq/rq` scheduling docs for `enqueue_at`, `enqueue_in`, failover between idle schedulers, and `rq worker --with-scheduler`

## Decision 1: Rebuild on the existing assignment tables instead of replacing the schema

**Decision**: Keep `evaluation_periods` and `evaluation_period_templates` as the canonical assignment persistence layer and extend them only where the spec requires missing behavior.

Required schema additions:

- `evaluation_periods.version`
- `evaluation_periods.template_mode`
- `evaluation_periods.notification_enabled`
- `evaluation_period_templates.template_version_id`
- `school_years.version`

**Rationale**:

- The current repository already uses `evaluation_periods` for list/read behavior and has compatible lifecycle states.
- Replacing the schema would create migration churn without satisfying any spec requirement that the current tables cannot support.
- The existing relationships to `school_terms`, `modalities`, `evaluation_tasks`, and `evaluation_submissions` are already the right backbone for downstream lifecycle work.

**Alternatives considered**:

- Create a new `evaluation_assignments` table and migrate the current read path later: rejected because it duplicates an existing model and would increase implementation and migration risk.
- Keep the disabled write path and continue simulating edits in the frontend: rejected because it directly conflicts with feature 009.

## Decision 2: Pin template versions at assignment schedule time and define the legacy backfill rule

**Decision**: Store `template_version_id` on each `evaluation_period_templates` row and resolve it from `evaluation_template_versions` at assignment create/update time. For legacy assignment bindings that predate this column, backfill the pinned version to the linked template's current immutable version row at migration time when no trustworthy historical mapping exists.

**Behavior**:

- One-off create and batch create capture the current immutable version row for every selected template.
- In shared-template mode, both role rows point to the same `template_id` and the same `template_version_id`.
- Editing a scheduled assignment before start can replace templates and therefore replace pinned version references, but only after full validation and optimistic version checks.
- Active and ended assignments keep their original pinned version references permanently.
- Legacy rows that cannot be mapped to a historically exact version are explicitly treated as a migration approximation rather than a reconstructed ground truth.

**Rationale**:

- FR-030 explicitly requires assignments to remain tied to the template version selected when scheduled.
- The repo already has `evaluation_template_versions` and `template.version`; the missing piece is linking the assignment binding to that version snapshot.
- The approved bridge migration avoids leaving existing assignments in an undefined state while staying honest about the limits of historical recovery.
- This also aligns the assignment layer with `evaluation_tasks`, which already stores `template_version_id`.

**Alternatives considered**:

- Depend only on template locking and omit assignment-level version pinning: rejected because later template changes would not be safely attributable.
- Store the full template payload in `evaluation_periods.summary_snapshot`: rejected because that duplicates the existing version system and makes downstream joins harder.
- Block rollout until a perfect historical version mapping is reconstructed: rejected because the repo does not currently store enough information to guarantee that outcome for every legacy row.

## Decision 3: Shared-template mode stays dual-row in persistence, not a special one-row case

**Decision**: Keep one `evaluation_period_templates` row per evaluator role even in shared-template mode. Shared mode is represented by:

- `evaluation_periods.template_mode = "shared"`
- two assignment rows:
  - `evaluator_role = "student"`
  - `evaluator_role = "department_head"`
- both rows reference the same `template_id` and `template_version_id`

The service layer is responsible for expanding the public shared-template selection into those two internal rows.

**Rationale**:

- The current table already enforces one row per role via `(period_id, evaluator_role)` and downstream task creation is role-specific.
- This avoids special-case logic in lifecycle, task creation, and recipient resolution.
- The frontend and template-usage aggregation can still present shared mode as a single template selection while the backend preserves role-explicit semantics.

**Alternatives considered**:

- Add a synthetic `shared` binding row in `evaluation_period_templates`: rejected because it complicates downstream joins and conflicts with the existing PK and task role model.
- Add a second mapping table for shared template mode: rejected as unnecessary schema expansion.

## Decision 4: Ordinary pre-start edits may change the full assignment configuration without reusing create-only confirmation

**Decision**: While an assignment remains `scheduled` and is still more than 30 minutes away from `start_at`, the edit flow may change:

- school year / semester
- teaching modality
- assessment term
- start/end date-times
- template mode and selected templates
- notification preference

Edits still require the current assignment `version`, must keep a valid window shape, minimum end offset, duration limit, template eligibility, and overlap safety, but they do not rerun the create-only live-time lead rule once the assignment already exists.
Ordinary pre-start replacement does not require the typed `SCHEDULE` phrase; that confirmation stays limited to new assignment creation and multi-window batch confirmation per FR-014.
Archiving stays a destructive action and therefore requires the typed phrase `Archive Assignment`.

**Rationale**:

- The spec does not limit pre-start edits to a subset of fields.
- FR-014 only requires typed confirmation before a new assignment or multi-window planning run is confirmed, not before ordinary edits.
- Allowing the whole configuration to be corrected before start is the most useful operational behavior and matches the product intent in User Story 3.
- The create-only 2-hour lead check exists to stop unsafe first-time scheduling; once an assignment is already scheduled, live time naturally advances, so reapplying that same rule to unrelated edits would incorrectly block ordinary correction work before the 30-minute lifecycle lock window.
- Because evaluator tasks are not created before start, changing pre-start academic context does not invalidate persisted evaluator work.

**Alternatives considered**:

- Restrict edits to schedule dates only: rejected because it would force archive/recreate workarounds for ordinary admin mistakes.
- Allow template changes but not academic-slice changes: rejected because the spec treats the full assignment setup as reviewable before start.
- Reuse `SCHEDULE` on `PUT` replacements: rejected because it adds behavior the spec does not require and would expand the client/server contract without a matching product need.

## Decision 5: Use optimistic locking on both assignments and school years

**Decision**: Add `version` integers to `evaluation_periods` and `school_years`. Every update/archive/restore/activate/retire request must include the current version. Version mismatches return `409 Conflict` with a `requestId` and a specific stale-write code.

**Rationale**:

- FR-025 explicitly requires stale-write rejection for both assignments and school years.
- The repo already uses integer optimistic locking on evaluation templates, so this matches the existing pattern.
- Integer versions are easier to reason about than timestamp comparison across serialization boundaries.

**Alternatives considered**:

- Compare `updated_at` values instead of explicit versions: rejected because it is less explicit and easier to misuse in frontend state.
- Lock rows pessimistically across the full edit session: rejected because it is operationally brittle and unnecessary for the admin UX.

## Decision 6: School years are tenant-owned operational records, with a seeded cutover from legacy system rows

**Decision**: Treat tenant-owned `school_years` rows as the operational source for Evaluation Assignment. The module will:

- list/manage tenant-owned rows only in the School Year Manager once the cutover is complete
- use tenant-owned active years for assignment planning selectors
- seed tenant-owned operational years before Assignment stops depending on visible `university_id IS NULL` rows
- preserve legacy system rows in the database for compatibility/migration purposes, but not treat them as the long-term planning source for this module

Response DTOs may temporarily keep `owned_by_tenant` and `source` for compatibility, even though assignment-facing operational reads should converge to tenant-owned rows after the seed-and-cutover bridge.

**Rationale**:

- FR-035 makes school-year planning operationally tenant-specific.
- The current repo already distinguishes `source` and `owned_by_tenant`, which gives a clean migration path without pretending global rows are still the operational source.
- The existing academic endpoints and tests still expose mixed system plus tenant rows today, so the plan needs an explicit bridge rather than assuming tenant-owned coverage already exists.
- Assignment planning should not silently depend on mutable global years shared across universities.

**Alternatives considered**:

- Keep exposing global/system rows to the Assignment module indefinitely: rejected because it conflicts with FR-035.
- Delete all global rows during this feature: rejected because the spec does not require destructive migration and existing non-assignment consumers may still rely on them.
- Flip reads to tenant-only immediately without seeding: rejected because tenants that currently depend on system rows would break during rollout.

## Decision 7: Assignment audit history should come from `audit_logs`, not a new audit table

**Decision**: Persist assignment audit events in the existing `audit_logs` table and surface a normalized assignment-specific feed in the assignment detail response.

Planned event actions:

- `EVALUATION_ASSIGNMENT_CREATED`
- `EVALUATION_ASSIGNMENT_UPDATED`
- `EVALUATION_ASSIGNMENT_ARCHIVED`
- `EVALUATION_ASSIGNMENT_RESTORED`

Stored details should capture only the information needed for traceability and UI summaries, such as changed fields, old/new schedule windows, and template summaries.

**Rationale**:

- FR-024 requires persisted visible audit events, and `audit_logs` is already the repo-standard immutable activity log.
- A new audit table would duplicate existing infrastructure and add low-value maintenance burden.
- The detail UI needs a normalized read model, not a brand-new persistence concept.

**Alternatives considered**:

- Keep the current local/frontend-only audit panel: rejected because it does not satisfy FR-024.
- Create an `evaluation_assignment_audit_events` table: rejected because the existing shared audit table already fits the requirement.

## Decision 8: Notifications reuse the current `notifications` table plus RQ/email, with recipient resolution performed by a shared eligibility service

**Decision**: Use the existing `notifications` table for in-app records and the existing RQ/email infrastructure for email delivery. Notification orchestration will use one shared recipient-resolution service that is also reused for activation-time evaluator-task creation.

Notification behavior:

- Immediate events:
  - assignment scheduled
  - assignment updated
- Scheduled events:
  - reminder 3 days before `start_at`
  - assignment start

Recipient rules:

- Only student and department-head evaluators are first-wave recipients.
- Recipient resolution happens at send time, not by storing a frozen recipient list at schedule time.
- Student recipients are derived from `enrollments` joined to assignment-matching `subject_offerings`.
- Department-head recipients are derived from users with the `department_head` role whose `users.department_id` matches `faculty`-role users in the same university; feature 009 does not depend on a separate faculty-affiliation table, on `departments.head_user_id`, or on a matching subject offering for department-head selection.
- Self-target department-head pairs are excluded from both task materialization and notifications.
- In-app notification creation is always attempted for every eligible recipient.
- Email is queued only for recipients with a deliverable email address; `email: null` must not fail the assignment write or queued notification flow.

Operational requirement from RQ docs:

- At least one worker serving the relevant queues must run with scheduler support (`rq worker --with-scheduler`) so delayed reminder/start jobs are actually moved into the execution queue.
- Scheduler support belongs in the standard dev and Dokploy worker topology for this feature, not as an optional manual-only runbook step.

**Rationale**:

- The approved notification contract uses the repo's existing notification table for every eligible recipient and the existing email job patterns only when a deliverable email address exists, which fits the repo's nullable-user-email reality and existing Redis/RQ infrastructure.
- Resolving recipients at send time keeps notifications aligned with the same eligibility rules used for activation-time task materialization.
- The current repo model already exposes `users.department_id`, which is a simpler and more grounded home-department source than the older affiliation-table concept that only appears in docs.
- Current auth and route protection are role-based (`RoleName.DEPARTMENT_HEAD` / `RoleName.FACULTY`), while `departments.head_user_id` exists only as a department record attribute and is not part of the existing evaluator-flow authority model.
- Reusing the shell overlay avoids creating a second inbox UI system for non-super-admin roles.
- Upstream RQ docs require scheduler-enabled workers for delayed jobs and describe failover among idle schedulers only when those workers are also started with scheduler support.

**Alternatives considered**:

- Introduce a new notifications subsystem just for evaluations: rejected because the repo already has the primitives needed.
- Compute and persist the full recipient list on assignment create: rejected because it goes stale as roster/eligibility data changes before reminder or start time.
- Use `departments.head_user_id` as the department-head selector: rejected because it would bypass the repo's existing role-based user model and create a second competing source of evaluator identity.
- Depend on opportunistic request-time checks for reminder/start notifications: rejected because users may not visit the assignment UI at the right time.
- Treat `--with-scheduler` as an operator-only optional extra: rejected because the feature depends on timed jobs working in the standard stack.

## Decision 8A: Feature 009 owns the missing roster schema required for student eligibility

**Decision**: Feature 009 is responsible for adding the repo-backed `subjects`, `subject_offerings`, and `enrollments` tables and their ORM access surfaces if they are not already present in Alembic history.

**Rationale**:

- The current 009 contract now depends on roster-backed student eligibility, so leaving those tables as undocumented external prerequisites would keep implementation blocked.
- Current Alembic history and ORM metadata do not yet provide repo-managed access to these tables.
- The backend guide prefers ORM-backed async SQLAlchemy access over raw SQL, so 009 should add the missing model surfaces rather than treating roster reads as ad hoc queries.

**Alternatives considered**:

- Treat roster tables as an external prerequisite outside 009: rejected because it leaves CI/local implementation and testability unresolved.
- Defer student eligibility from 009: rejected because it conflicts with the approved first-wave requirements.

## Decision 9: Lifecycle transitions require scheduler-backed jobs, not UI-only state changes

**Decision**: Assignment lifecycle changes that depend on wall-clock time will be handled by backend lifecycle jobs:

- `scheduled -> active` at `start_at`
- `active -> ended` at `end_at`
- reminder notifications 3 days before `start_at`
- start notifications at `start_at`
- activation-time evaluator-task materialization in the backend

The request path still validates and persists the assignment, but actual time-driven transitions are performed by backend jobs rather than the admin UI.

**Rationale**:

- The module must remain correct even if no admin has the Assignment page open at transition time.
- Start notifications and task materialization cannot depend on manual refresh or opportunistic reads.
- The repo constitution already requires long-running and deferred work to use RQ.

**Alternatives considered**:

- Derive state purely from timestamps during reads and never persist transitions: rejected because activation needs side effects such as notifications and task creation.
- Use only opportunistic reconciliation on list/detail requests: rejected because it is not reliable enough for timed reminders or activation side effects.

## Decision 10: Keep the public assignment contract user-facing, with explicit academic-slice validation

**Decision**: The public API presents assignment template selection as a user-facing `template_setup` object instead of leaking the internal dual-row binding structure.

Public contract shape:

- shared mode create/update requests accept:
  - `template_setup.mode = "shared"`
  - `template_setup.shared_template_id`
- separate mode create/update requests accept:
  - `template_setup.mode = "separate"`
  - `template_setup.student_template_id`
  - `template_setup.department_head_template_id`
- create, batch, and replace requests keep both `school_year_id` and `term_id`
- the service rejects any request where `term_id` does not belong to `school_year_id`
- persisted assignment rows keep `term_id` as the canonical academic relation, and read-model school-year fields are derived through that term relation
- list/detail responses expose a user-facing `template_setup` projection with pinned version metadata
- pre-start assignment updates use full replacement `PUT` with the full request body plus `version`, but no `confirmation_phrase`

**Rationale**:

- The spec frames shared mode as one shared selection, not two mirrored public rows.
- The spec and UI both treat school year as a first-class planning choice, so dropping `school_year_id` from the public contract would remove useful context that admins are explicitly asked to choose.
- The current data model already persists assignments through `term_id`, so validating the pair is safer than duplicating a second school-year foreign key onto the assignment row.
- The backend can keep the existing dual-row storage model without pushing that implementation detail into the client contract.
- Locking updates to full replacement `PUT` removes the current ambiguity where the plan contract looked like full replacement but the quickstart still showed partial `PATCH`.
- Keeping `confirmation_phrase` off `PUT` aligns the contract with FR-014 and avoids manufacturing extra edit friction.

**Alternatives considered**:

- Expose `template_assignments` role-row arrays publicly in all create/update/list/detail payloads: rejected because it leaks storage shape into the UI and duplicates shared mode inputs.
- Drop `school_year_id` from create/update/batch and derive it entirely from `term_id`: rejected because it weakens the public planning contract and hides an input the spec treats as first-class.
- Keep `PATCH` as a partially specified update operation: rejected because it leaves client/server merge semantics ambiguous and easy to implement inconsistently.
- Require `confirmation_phrase` on `PUT` replacements: rejected because it changes the approved product behavior instead of clarifying it.

## Decision 11: Search, template usage counts, and batch validation must be query-backed and assignment-distinct

**Decision**:

- Move assignment search/filtering into SQL before pagination.
- Add assignment list filtering by `template_id` so Evaluation Form can deep-link into Assignment.
- Compute template usage counts as distinct assignment counts by lifecycle state, not counts of `evaluation_period_templates` rows.
- Validate batch-create requests atomically:
  - every window is validated against the same rules as one-off create
  - internal overlaps/duplicates inside the batch are detected before insert
  - no assignment is created unless the entire batch is valid

**Rationale**:

- The current Python-side `q` filtering after fetch cannot reliably satisfy SC-003 as datasets grow.
- Shared-template mode would double-count usage if the service simply counts assignment rows.
- FR-028 and FR-029 require row-specific feedback with no partial hidden results.

**Alternatives considered**:

- Keep search in Python and paginate afterwards: rejected for correctness and performance reasons.
- Count usage directly from `evaluation_period_templates`: rejected because shared-template mode produces two role rows per assignment.
- Treat batch create as repeated single-create calls: rejected because it risks partial success and weaker cross-row validation.

## Decision 12: Remove preview-only behaviors that conflict with the approved contract

**Decision**: The implementation must remove or replace the current preview-only behaviors that are not accepted by feature 009:

- remove `summer` as an assessment-term option for assignment scheduling
- remove ordinary hard delete for assignments
- remove cross-role mismatch warnings/overrides; ineligible templates are blocked
- replace the local audit timeline with persisted assignment audit data
- narrow backend and frontend access to University Admin only

**Rationale**:

- These are verified drifts on the current branch, not open product questions.
- Leaving them in place would make the module appear functional while violating the spec.

**Alternatives considered**:

- Preserve current preview behavior as "temporary" until later cleanup: rejected because it bakes known-invalid behavior into the live module.

## Decision 13: Keep the school-year manager intentionally narrow

**Decision**: School-year management for this feature remains limited to:

- search/filter/list
- create from starting year only
- activate / retire
- version-aware stale-write handling

No editing of the year range, no delete, and no extra lifecycle states beyond `active` / `inactive`.

**Rationale**:

- FR-032 through FR-039 define a deliberately narrow operational surface.
- The current create path already auto-derives `year_end` and creates terms, so expanding the manager now would add risk without spec value.

**Alternatives considered**:

- Add year-range editing or deletion because the manager already exists: rejected because the spec does not require it and it increases migration and audit complexity.

## Decision 14: Harden one-off scheduling with progressive disclosure and a non-mutating pre-review validator

**Decision**: The one-off Assignment composer should shift from rendering every section at once to a cumulative progressive flow:

- show `Academic Term` on fresh open
- reveal `Schedule window` only after the academic term section is complete
- reveal `Template specification` only after the proposed schedule is locally complete and valid
- reveal template selectors and the notification preference only after the admin chooses shared or separate template mode
- block the review dialog behind a new non-mutating `POST /api/v1/evaluations/periods/validate` check that reuses create-path overlap, timing, academic-slice, and template-eligibility validation

The same hardening pass also revises one-off timing constraints to:

- treat backend scheduling metadata as the source of truth for `server_now`, lead-time rules, and default clock values
- allow `start_at` on the current PST day only when it is at least 2 hours ahead of `server_now`
- default future-date starts to `06:00`, while same-day starts default to the earliest valid `server_now + 2h`
- require `end_at` to be no earlier than the start date plus 3 calendar days at `23:59`
- cap total duration at 365 days

The modal should standardize on shared form controls, use radio semantics for the template-mode choice, and remove duplicate non-interactive picker icons from the date and time inputs.

**Rationale**:

- The current all-at-once modal creates unnecessary cognitive load for the first-wave admin workflow.
- The overlap bug is materially worse when the admin is allowed into the confirmation dialog before server-side validation runs.
- Reusing the same create-path validation rules through a non-mutating validator keeps review gating consistent without persisting partial state.
- Exposing backend-owned timing metadata prevents the frontend from drifting when server-side lead-time or default-clock rules change.
- Radio semantics match the actual interaction: shared vs separate is a single mutually exclusive choice, not a checkbox state.
- Shared select primitives and native picker affordances reduce visual drift and remove misleading non-interactive icons.

**Alternatives considered**:

- Keep the current single-screen modal and only restyle it: rejected because the main issue is sequencing and review gating, not only field cosmetics.
- Run only local validation before review and leave overlap detection until the final create call: rejected because it preserves the existing false-progress bug.
- Convert the composer into a full one-section-at-a-time wizard: rejected because admins still need to revisit earlier sections without losing context.
