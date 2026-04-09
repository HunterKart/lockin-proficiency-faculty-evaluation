# Evaluations — Assignment Scheduling Cheatsheet

This note summarizes the current shipped behavior of the Evaluation Assignment module after the school-year scheduling validation fix completed on 2026-03-28.

## Current Status

- Evaluation Assignment is live for one-off scheduling only.
- The multi-year batch-planning flow has been removed from both backend and frontend.
- Assignment detail, pre-start edit, archive, restore, audit history, scheduler-backed lifecycle automation, and recipient notifications remain live.
- School-year management remains in-module and now blocks manual retirement once linked evaluation data exists.
- Assigned Evaluation Form templates remain editable for future use, but edits no longer cascade into existing assignments.

## Active Assignment Endpoints

- `GET /api/v1/evaluations/periods`
- `GET /api/v1/evaluations/periods/meta`
- `POST /api/v1/evaluations/periods/validate`
- `POST /api/v1/evaluations/periods`
- `GET /api/v1/evaluations/periods/{periodId}`
- `PUT /api/v1/evaluations/periods/{periodId}`
- `POST /api/v1/evaluations/periods/{periodId}/archive`
- `POST /api/v1/evaluations/periods/{periodId}/restore`
- `GET /api/v1/evaluations/templates/{templateId}/usage`
- `GET /api/v1/notifications`
- `POST /api/v1/notifications/{notificationId}/acknowledge`
- `POST /api/v1/notifications/acknowledge-all`

Removed endpoints:

- `POST /api/v1/evaluations/periods/batch/validate`
- `POST /api/v1/evaluations/periods/batch`

## One-Off Scheduling Rules

- Scheduling supports only `midterm` and `final`.
- The composer is one-off only. There is no planner-mode toggle or recurring workspace.
- The backend remains the business-rule authority. Frontend validation proactively blocks known slot reuse and occupied-calendar overlap conflicts, but final enforcement stays on the backend.
- Requests must provide both `school_year_id` and `term_id`, and the term must belong to the selected school year.
- New assignments must:
  - start at least 2 hours after current Philippine Standard Time
  - end after start
  - end no earlier than the start date plus 3 calendar days at `23:59` PST
  - last no more than 365 days
- No two non-archived assignments in the same university may have overlapping schedule windows anywhere, even across different school years.
- Within one school year, each semester + assessment-period slot may be used by only one non-archived assignment.
- `scheduled`, `active`, and `ended` assignments keep reserving dates and slots; `archived` releases them.
- Boundary-touching windows remain valid.
- When a new start date lands on the same day another assignment ends, the composer keeps that date selectable, defaults the start time to the earliest valid boundary time for that day, and explains earlier manual times inline in plain language.
- When earlier in-range months are fully blocked by existing assignment windows, the start-date picker opens on the first later month that still contains a selectable day.
- The review step still requires typing `SCHEDULE` before a new assignment is created.

## Assignment Lifecycle

- Lifecycle states remain `scheduled`, `active`, `ended`, and `archived`.
- Backend and API contracts still use `ended`, while the admin Assignment UI labels that state as `Closed`.
- Ordinary edit is allowed only while the assignment is `scheduled` and still more than 30 minutes away from `start_at`.
- Archive is allowed only while the assignment is `scheduled`, still pre-lock, and confirmed with `Archive Assignment`.
- Restore is allowed only for pre-start archived assignments with no downstream evaluation activity.
- Scheduler-backed jobs still advance assignments from `scheduled -> active -> ended`.
- While the Assignment workspace is open, the list, KPI summary, and open detail view auto-refresh on a short polling interval so worker-driven lifecycle changes appear without a manual browser refresh.
- Activation still materializes evaluator tasks using backend-owned eligibility rules. Assignment `scheduled`, `updated`, and `started` notifications use the roster-backed eligibility path, while the `starting soon` and `ending soon` reminders deliberately target every active student and department head in the same university tenant.

## Template Rules

- New assignments may still use eligible `active` or `assigned` templates.
- Archived templates are not assignment-eligible.
- Assignment bindings stay pinned to immutable template versions.
- Editing an assigned template creates a newer version for future use only.
- Existing assignments do not repoint automatically.
- To move a scheduled assignment onto a newer template version, the admin edits that assignment directly and saves it again.
- While assigned:
  - template edit is blocked while any linked assignment is `active`
  - `intended_evaluator` stays locked
  - `likert_scale` stays locked while any linked assignment is `scheduled` or `active`
  - `Save as draft` remains unavailable
  - archive remains blocked while any `scheduled` or `active` assignment still references the template
- The old selective-cascade flow has been removed.

This document is the surviving operational note for assigned-template behavior. Older planning docs that previously described the same rules were retired during repository cleanup.

## School-Year Rules

- School years remain tenant-scoped operational records used inside Assignment.
- Lifecycle states are `active` and `inactive` only.
- Past school years remain inactive and cannot be reactivated.
- Newly created present or future school years are active by default.
- Manual inactivation is blocked once the school year has linked core evaluation data.
- In the current implementation pass, linked core evaluation data means any persisted assignment tied to any term in that school year.
- School-year term editing remains intentionally narrow:
  - admins may add missing canonical terms
  - admins may remove only terms with no linked assignments or subject offerings

## Notifications And Inbox

- One-off create queues `scheduled` recipient notifications when notifications are enabled.
- Pre-start replace queues `updated` recipient notifications when notifications are enabled.
- `starting soon` reminder delivery runs 3 days before `start_at`, or immediately when a new or edited assignment is already inside that reminder window.
- `ending soon` reminder delivery runs 3 days before `end_at`, or immediately when the assignment is already inside that reminder window.
- The reminder audience is all active same-university students and department heads, regardless of enrollment or teaching-load records. Users from other universities must never be included.
- Activation emits the `started` recipient notification from the lifecycle job.
- Recipients with `email: null` still receive in-app notifications even when email delivery is skipped.
- The shared inbox returns presentation fields for the card-style notification panel and supports both single and bulk mark-as-read actions.

## Evaluator Queue Behavior

- `GET /api/v1/me/evaluations/pending?role=student|department_head` is the pending-work queue and now returns only currently actionable evaluations.
- Student Dashboard and Department Head Evaluate Faculty remain pending-only queue pages.
- Completed submissions stay on the dedicated Evaluation History pages and are no longer represented through a queue-page status filter.
- The active evaluation strip on those queue pages appears only when there is a real active role-facing schedule and can be hidden per browser.
- If no active role-facing schedule exists, the queue pages show a centered empty state plus up to three upcoming evaluation schedules.
- If the most recent role-facing schedule ended within the last five days, the queue pages show a recently-ended empty state instead of an empty table.
- If a role-facing schedule is active but the current evaluator has no assigned pending work, the queue pages show a finished-state empty message that makes it clear the evaluator already completed everything assigned for that period.
- The `Evaluations Completed` progress card appears only while the queue is in a live active-period state. It stays visible at `100%` when the evaluator already finished all assigned work, and it is hidden for no-active and recently-ended empty states.

## Evaluator Integrity Signals

- Student and department-head evaluation forms now use a backend-authoritative suspicious-response validation flow during submit.
- Submit outcomes are now `allow`, `warn`, or `block`:
  - `allow` persists immediately
  - `warn` requires a second explicit confirmation on the same submit endpoint
  - `block` prevents submission until the evaluator edits the flagged responses
- Warning and block snapshots are stored in `evaluation_task_drafts.draft_payload.validation_state` plus `last_validated_at` during the submission flow.
- Successful submissions also persist the legacy compatibility payload in `evaluation_submissions.nudges_triggered`, plus the richer metadata in `evaluation_submissions.validation_summary` and `evaluation_submission_items.validation_metadata`.
- There is no separate flagged-evaluations page. Suspicious indicators stay inside the Faculty Evaluation workflow and are stored as metadata only.
- Current rules, scoring, overrides, and stored payload shapes are documented in `docs/evaluations/evaluator-integrity-signals.md`.

## Dashboard And Analysis Current State

- The Dashboard module is restored and live-wired for Faculty, Department Head, and University Admin against the shared `results/*/dashboard` contract family.
- Dashboard score displays now intentionally render normalized backend values on a `0–100` display scale, not as `0–1` floats and not as percentages.
- Dashboard period-filter changes now retain the previous snapshot during refetch so the UI does not flash empty while a new period loads.
- The dashboard realistic manual-QA runner at `docs/manual-qa/dashboard-end-to-end-seed-and-checklist.md` drives the real evaluator submission -> lifecycle end -> analysis -> dashboard and Evaluation Results visibility flow, now prints seeded period labels plus persisted sentiment and Gemini/fallback counts per processed period, emits explicit Dashboard plus Evaluation Results surface-verification flags, and also supports `--report-json` for machine-readable verification.
- The dashboard manual-QA seed corpus now intentionally exercises positive, neutral, and negative response sentiment at the response level; the earlier positive/neutral-only skew was traced to overly mild low-score seed text and high floor Likert baselines, not to a broken primary sentiment model, and the realistic Docker rerun on `2026-04-08` confirmed that response rows persist all three labels directly from the primary model.
- Seeded dashboard records now carry full Academic Year, Semester, and Assessment Period metadata so Select Period filters populate consistently for the realistic and smoke QA datasets.
- Department Head dashboard self scope is now covered by the realistic manual-QA seed because seeded department heads who must surface in self scope also carry `faculty` eligibility for evaluatee matching.
- University Admin self scope is not part of the approved Dashboard contract and remains deferred.
- Dashboard human sign-off completed during `IP-12` rollout validation on `2026-04-09` against the live Docker dev stack and the shared `Dashboard Manual QA University` seed.

## Dashboard Module Final Architecture

- Backend data flow:
  - completed analysis runs materialize scoped result tables
  - [analysis_results.py](../../apps/backend/app/services/evaluations/analysis_results.py) resolves role scope, current or selected period, warning state, and dashboard collections
  - dashboard responses are served through the shared `results/*/dashboard` contract family
- Frontend data flow:
  - role dashboard wrappers load records plus dashboard response data
  - [AnalysisDashboard.tsx](../../apps/frontend/src/features/evaluations/shared/AnalysisDashboard.tsx) owns the shared presentational shell
  - [analysis-dashboard-visuals.ts](../../apps/frontend/src/features/evaluations/shared/analysis-dashboard-visuals.ts) owns trend and word-cloud chart configuration
- Dashboard layers:
  - Layer 1: scope and period controls
  - Layer 2: KPI cards for overall score, change from previous term, feedback tone, and response count
  - Layer 3: Performance Trend and Sentiment Breakdown visualizations
  - Layer 4: Strengths and Concerns plus the sentiment word cloud

## Canonical Dashboard Filter Pattern

- Time modes:
  - `Current Period` uses the latest visible completed analysis run for the active role scope
  - `Select Period` derives Academic Year, Semester, and Assessment Period from dashboard record metadata
- Empty-state signaling:
  - the disabled filter controls and their placeholders are the canonical no-data signal
  - there is no redundant subtitle under the Select Period filter row
- Loading behavior:
  - filter changes retain the previous dashboard snapshot during refetch
  - role and scope switches should not flash the whole dashboard empty during ordinary query transitions
- Role scope matrix:
  - Faculty: self
  - Department Head: self and department
  - University Admin: university and department
- Explicit non-scope:
  - University Admin self is not a dashboard scope in the current contract

## Dashboard Chart And Feedback Rules

- Trend chart:
  - composite bar + line chart aligned to the approved `da5e390ab3d5cf81e41458f51c0e975cbbb1acfc` reference
  - single-point datasets still render safely and show a dismissible insufficient-history notice
  - hover tooltips now distinguish:
    - first recorded period
    - earlier history outside the visible chart window
    - signed percentage-point change from the previous visible term
- Word cloud:
  - uses keyword frequency for visual weighting
  - low-signal domain-generic terms are filtered in the backend before aggregation reaches the dashboard
- Feedback tone:
  - derived in the frontend from sentiment counts returned by the dashboard contract

## Analysis Pipeline Integration Points Exercised By Dashboard

- Normalized scoring:
  - backend stores normalized scores
  - dashboard renders them on a `0–100` display scale
- Trend metadata:
  - backend now emits additive comparison metadata per trend point so the tooltip can distinguish hidden earlier history from a true first-recorded point
- Sentiment:
  - dashboard consumes persisted positive, neutral, and negative qualitative sentiment labels
- Keywords:
  - dashboard consumes the aggregated keyword summary produced by the analysis pipeline
- Fallback observability:
  - the dashboard manual-QA runner surfaces persisted response and keyphrase Gemini or primary-fallback counts per period
  - sentiment fallback now supports a dedicated ordered Gemini key pool, while AI Suggestions uses a separate Gemini pool for its saved-run generation flow

## AI Suggestions Current State

- AI Suggestions is live for Faculty and Department Head.
- The default route surface is a saved-runs list, not a generate-only placeholder.
- Successful non-empty generations are persisted as immutable saved snapshots.
- Duplicate filter submissions are blocked with an explicit confirmation flow before regeneration.
- Generate endpoints are rate-limited through `AI_SUGGESTIONS_GENERATE_RATE_LIMIT`.
- Saved runs support:
  - detail view
  - PDF export
  - archive
  - hard delete only after archive
- University Admin access remains out of scope.

## Dashboard Seed Coverage Expectations

- Faculty:
  - every seeded faculty account must surface non-empty self dashboard data
- Department Head:
  - every seeded department head must surface non-empty department dashboard data
  - at least one seeded department head per seeded department must also surface non-empty self dashboard data as an evaluatee
- University Admin:
  - university dashboard and each seeded department scope must be non-empty
  - University Admin self is not expected because it is outside the dashboard scope
- Period history:
  - the seeded dataset must exercise all three tooltip history states over time:
    - first recorded
    - hidden prior history outside the visible window
    - comparable prior term

## Current Source Of Truth

- Spec: `specs/009-evaluation-assignment/spec.md`
- Quickstart: `specs/009-evaluation-assignment/quickstart.md`
- Data model: `specs/009-evaluation-assignment/data-model.md`
- API contract: `specs/009-evaluation-assignment/contracts/evaluation-assignment.openapi.yaml`
- Manual QA seed and checklist: `docs/manual-qa/evaluator-execution-seed-and-checklist.md`
- Analysis-pipeline seed and checklist: `docs/manual-qa/analysis-pipeline/analysis-pipeline-seed-and-checklist.md`
- Dashboard end-to-end seed and checklist: `docs/manual-qa/dashboard-end-to-end-seed-and-checklist.md`
- Dashboard implementation plan: `docs/planning/plans/ip11-dashboard-development-plan-final-v3.md`
- Analysis-pipeline execution ledger: `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Evaluator integrity signal note: `docs/evaluations/evaluator-integrity-signals.md`
