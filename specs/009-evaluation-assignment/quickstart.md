# Quickstart: Evaluation Assignment Module (Dev)

**Feature**: `specs/009-evaluation-assignment/spec.md`
**Plan**: `specs/009-evaluation-assignment/plan.md`
**Contracts**: `specs/009-evaluation-assignment/contracts/evaluation-assignment.openapi.yaml`
**Date**: 2026-03-20

This quickstart describes the current dev and smoke-test flow for the Evaluation Assignment module.

Phase 7B is now live in this slice: scheduler-backed lifecycle automation, activation-time evaluator-task materialization, template lock/release behavior, recipient assignment notifications, and the generic authenticated inbox.

## Prerequisites

- Repo bootstrap completed (`make setup` or the documented equivalent in `DEVELOPER-SETUP.md`)
- MySQL and Redis available
- Backend migration state up to date
- Test accounts for:
  - one University Admin
  - at least one Student
  - at least one Department Head
- At least one faculty user in the same university with a non-null home department
- Planned roster seed data or fixtures that create at least one `subject`, one matching `subject_offering`, and one `enrollment` for the assignment term and modality
- At least one eligible evaluation template for each required template mode

## Start the stack

```bash
make up
make migrate-dc
make dev-backend
make dev-frontend
```

The module also needs an RQ worker. Scheduled assignment lifecycle behavior is now part of the live feature surface, so the supported runtime must include at least one standard worker started with scheduler support in both `infra/docker-compose.dev.yml` and `infra/docker-compose.dokploy.yml`.

Supported worker command shape:

```bash
rq worker --with-scheduler email default
```

If your worker container was created before this command changed, recreate it so the running process actually picks up `--with-scheduler`:

```bash
docker compose -f infra/docker-compose.dev.yml up -d --no-deps --force-recreate worker
```

For isolated local smoke tests outside the compose-managed path, a manual worker is acceptable only as a fallback:

```bash
cd /home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend
. .venv/bin/activate
rq worker --url "$REDIS_URL" --with-scheduler email default
```

## Admin smoke-test via curl or Postman

The API is session-based. Login through the UI first, then reuse the authenticated cookie jar in curl or copy the same authenticated session into Postman.

### 1. Read assignment metadata

```bash
curl -sS 'http://localhost:8000/api/v1/evaluations/periods/meta' \
  -b cookies.txt | jq .
```

Confirm:

- `server_now` is returned in PST (`Asia/Manila`)
- `min_start_lead_hours = 2`
- `default_start_time = 06:00`
- `default_end_time = 23:59`
- `min_end_offset_days = 3`
- `max_window_days = 365`
- allowed assessment terms are `midterm` and `final`

### 2. List assignments with filters/search

```bash
curl -sS 'http://localhost:8000/api/v1/evaluations/periods?page=1&page_size=20&state=scheduled&q=midterm' \
  -b cookies.txt | jq .
```

Confirm:

- search is server-backed
- pagination reflects the filtered total
- list rows include version, notification preference, and `template_setup`

### 3. Validate a one-off assignment before review

```bash
curl -i -X POST 'http://localhost:8000/api/v1/evaluations/periods/validate' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "school_year_id": 101,
    "term_id": 301,
    "modality_id": 2,
    "assessment_period": "midterm",
    "start_at": "2026-08-10T08:00:00+08:00",
    "end_at": "2026-08-20T17:00:00+08:00",
    "template_setup": {
      "mode": "separate",
      "student_template_id": 11,
      "department_head_template_id": 12
    },
    "notification_enabled": true
  }'
```

Confirm:

- the endpoint returns `204 No Content` for a review-ready draft
- overlapping or template-ineligible drafts return the same user-safe `409` or `422` error envelope used by create
- the UI should keep the composer open and block the review dialog when this pre-review validation fails

### 4. Create a one-off assignment

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/evaluations/periods' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "school_year_id": 101,
    "term_id": 301,
    "modality_id": 2,
    "assessment_period": "midterm",
    "start_at": "2026-08-10T08:00:00+08:00",
    "end_at": "2026-08-20T17:00:00+08:00",
    "template_setup": {
      "mode": "separate",
      "student_template_id": 11,
      "department_head_template_id": 12
    },
    "notification_enabled": true,
    "confirmation_phrase": "SCHEDULE"
  }' | jq .
```

Confirm:

- response state is `scheduled`
- `template_setup` includes pinned template version ids/numbers
- `version` starts at `1`
- the row is immediately visible in `GET /api/v1/evaluations/periods`
- one-off scheduling permits a same-day start only when the submitted PST time is at least 2 hours ahead of `server_now`
- the earliest valid end boundary is the selected start date plus 3 calendar days at `23:59` PST
- reading the same assignment back through list/detail preserves the intended Philippine Standard Time schedule window rather than drifting to the browser's local timezone
- submitting a `term_id` that does not belong to the selected `school_year_id` returns a domain validation error instead of creating the assignment

### 5. Create multi-year evaluation assignments

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/evaluations/periods/batch' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "start_school_year_id": 101,
    "academic_year_count": 3,
    "modality_id": 2,
    "shared_template_id": 15,
    "notification_enabled": true,
    "slots": [
      {
        "semester": "1st Semester",
        "assessment_period": "midterm",
        "start_at": "2026-08-10T08:00:00+08:00",
        "end_at": "2026-08-20T17:00:00+08:00"
      },
      {
        "semester": "2nd Semester",
        "assessment_period": "final",
        "start_at": "2027-03-10T08:00:00+08:00",
        "end_at": "2027-03-20T17:00:00+08:00"
      }
    ],
    "confirmation_phrase": "SCHEDULE MULTIPLE"
  }' | jq .
```

Confirm:

- the response is a batch creation result containing ordinary assignment summaries
- the plan creates ordinary scheduled assignments for every enabled slot across the covered academic-year range, including the selected start year plus the requested additional years
- missing future school years are auto-created when required
- the same shared template is reused across the plan
- one invalid slot blocks the entire plan with no partial writes

Multi-year validation preview sample:

```json
{
  "start_school_year_id": 101,
  "start_school_year_label": "AY 2026 - 2027",
  "academic_year_count": 3,
  "covered_span_label": "AY 2026 - 2027 to AY 2029 - 2030",
  "auto_created_school_years": [
    {
      "school_year_id": null,
      "year_start": 2028,
      "year_end": 2029,
      "label": "AY 2028 - 2029",
      "auto_created": true
    },
    {
      "school_year_id": null,
      "year_start": 2029,
      "year_end": 2030,
      "label": "AY 2029 - 2030",
      "auto_created": true
    }
  ],
  "slots": [
    {
      "semester": "1st Semester",
      "assessment_period": "midterm",
      "assessment_label": "Midterm",
      "first_start_at": "2026-08-10T00:00:00.000Z",
      "first_end_at": "2026-08-20T09:00:00.000Z"
    },
    {
      "semester": "2nd Semester",
      "assessment_period": "final",
      "assessment_label": "Final",
      "first_start_at": "2027-03-10T00:00:00.000Z",
      "first_end_at": "2027-03-20T09:00:00.000Z"
    }
  ],
  "enabled_slot_count": 2,
  "generated_assignment_count": 8
}
```

Confirm:

- the covered academic-year span is correct for the selected start year plus the requested additional years
- auto-created school years are listed explicitly
- only the fixed valid slots are returned
- `generated_assignment_count` equals `enabled slots x (academic_year_count + 1)`
- a single enabled slot is accepted only when the run is filling an uncovered 1st Semester or 2nd Semester gap that existing assignments already leave otherwise complete
- the review step should require typing `SCHEDULE MULTIPLE`

### 6. Read assignment detail + audit history

```bash
curl -sS 'http://localhost:8000/api/v1/evaluations/periods/123' \
  -b cookies.txt | jq .
```

Confirm:

- detail includes academic slice labels, lifecycle state, notification preference, version, `template_setup`, and audit events
- `can_edit`, `can_archive`, and `can_restore` reflect the current state correctly, including the 30-minute lock window before `start_at`

### 7. Replace a scheduled pre-start assignment

```bash
curl -sS -X PUT 'http://localhost:8000/api/v1/evaluations/periods/123' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "version": 1,
    "school_year_id": 101,
    "term_id": 301,
    "modality_id": 2,
    "assessment_period": "final",
    "start_at": "2026-08-12T08:00:00+08:00",
    "end_at": "2026-08-25T17:00:00+08:00",
    "template_setup": {
      "mode": "shared",
      "shared_template_id": 15
    },
    "notification_enabled": false
  }' | jq .
```

Confirm:

- optimistic versioning works
- template pinning updates correctly for the new selection
- a visible audit entry is added
- ordinary pre-start replacement uses the full request body plus `version`; it does not require the one-off `SCHEDULE` or multi-year `SCHEDULE MULTIPLE` confirmation phrase
- ordinary pre-start replacement remains allowed while the assignment is still more than 30 minutes from `start_at`, even if live time has moved inside the original create-only 2-hour lead window

Stale-write sample:

```bash
curl -sS -X PUT 'http://localhost:8000/api/v1/evaluations/periods/123' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "version": 1,
    "school_year_id": 101,
    "term_id": 301,
    "modality_id": 2,
    "assessment_period": "final",
    "start_at": "2026-08-12T08:00:00+08:00",
    "end_at": "2026-08-25T17:00:00+08:00",
    "template_setup": {
      "mode": "shared",
      "shared_template_id": 15
    },
    "notification_enabled": false
  }' | jq .
```

Expect `409` with an assignment version conflict code and `requestId`.

### 7. Archive and restore

Archive:

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/evaluations/periods/123/archive' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{ "version": 2, "confirmation_phrase": "Archive Assignment" }' | jq .
```

Restore:

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/evaluations/periods/123/restore' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{ "version": 3 }' | jq .
```

Confirm:

- archive is blocked for active or ended assignments and for scheduled assignments inside the final 30 minutes before `start_at`
- archive requires the typed confirmation phrase `Archive Assignment`
- restore is blocked if tasks or submissions already exist
- audit entries exist for both actions
- templates referenced only by archived assignments are eligible to be released from the template `assigned` state once no scheduled or active assignment still references them

### 8. Manage school years

List/search:

```bash
curl -sS 'http://localhost:8000/api/v1/academic/school-years?q=2027&page=1&pageSize=5' \
  -b cookies.txt | jq .
```

Create:

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/academic/school-years' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{ "year_start": 2027, "terms": ["1st Semester", "2nd Semester", "Summer"] }' | jq .
```

Validate before create:

```bash
curl -sS 'http://localhost:8000/api/v1/academic/school-years/validate-create?yearStart=2027' \
  -b cookies.txt | jq .
```

Load edit-term state:

```bash
curl -sS 'http://localhost:8000/api/v1/academic/school-years/77/terms' \
  -b cookies.txt | jq .
```

Update terms:

```bash
curl -sS -X PATCH 'http://localhost:8000/api/v1/academic/school-years/77/terms' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{ "version": 1, "terms": ["1st Semester", "2nd Semester"] }' | jq .
```

Retire:

```bash
curl -sS -X PATCH 'http://localhost:8000/api/v1/academic/school-years/77' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{ "version": 1, "is_active": false }' | jq .
```

Reactivate:

```bash
curl -sS -X PATCH 'http://localhost:8000/api/v1/academic/school-years/77' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{ "version": 2, "is_active": true }' | jq .
```

Confirm:

- duplicate creates are blocked
- duplicate years are warned and disabled in the create dialog before submit
- the create dialog shows the derived academic year in a dedicated preview card
- empty term selections are rejected
- one-term years are allowed when explicitly confirmed in the UI
- school-year term edits load from a dedicated modal action and reuse the same one-term guardrail
- terms with linked assignment or roster records are locked in the edit modal and cannot be removed
- past years stay inactive
- created or reactivated eligible tenant-owned years become available in the same session
- tenant-owned operational rows are seeded before Assignment stops depending on transitional system rows
- stale school-year writes return `409`

### 9. Template usage visibility

```bash
curl -sS 'http://localhost:8000/api/v1/evaluations/templates/15/usage' \
  -b cookies.txt | jq .
```

Confirm:

- `scheduled_count` and `active_count` are distinct assignment counts
- shared-template assignments are not double-counted
- response includes enough filter context to open the Assignment page already scoped to the template

### 10. Lifecycle automation and activation-time evaluator-task materialization

Use a dedicated seeded or disposable dev fixture for this step. The public API still enforces `min_start_lead_hours = 2`, so a create request only 5 minutes in the future correctly fails validation. For activation smoke, seed or adjust a fixture whose `start_at` is only a few minutes away while still keeping a valid assignment window.

Before `start_at`, confirm no evaluator tasks exist yet:

```bash
docker compose -f infra/docker-compose.dev.yml exec db sh -lc 'mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" -e "SELECT COUNT(*) AS task_count FROM evaluation_tasks WHERE period_id = 123;"'
```

Keep the scheduler-backed worker running, wait until after `start_at`, then inspect the worker output if needed:

```bash
docker compose -f infra/docker-compose.dev.yml logs --tail=100 worker
```

Confirm the assignment state after activation:

```bash
docker compose -f infra/docker-compose.dev.yml exec db sh -lc 'mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" -e "SELECT id, state, start_at, end_at FROM evaluation_periods WHERE id = 123;"'
```

After activation, inspect the created evaluator tasks:

```bash
docker compose -f infra/docker-compose.dev.yml exec db sh -lc 'mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" -e "SELECT period_id, evaluator_id, evaluator_role, faculty_id, subject_id, status FROM evaluation_tasks WHERE period_id = 123 ORDER BY evaluator_role, evaluator_id, faculty_id, subject_id LIMIT 20;"'
```

For department-head tasks, confirm the evaluator and faculty share the same home department and that `subject_id` stays empty:

```bash
docker compose -f infra/docker-compose.dev.yml exec db sh -lc 'mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" -e "SELECT et.evaluator_id, evaluator.department_id AS evaluator_department_id, et.faculty_id, faculty.department_id AS faculty_home_department_id, et.subject_id FROM evaluation_tasks et JOIN users evaluator ON evaluator.id = et.evaluator_id JOIN users faculty ON faculty.id = et.faculty_id WHERE et.period_id = 123 AND et.evaluator_role = '\''department_head'\'' ORDER BY et.evaluator_id, et.faculty_id LIMIT 20;"'
```

Confirm self-target department-head rows are excluded:

```bash
docker compose -f infra/docker-compose.dev.yml exec db sh -lc 'mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" -e "SELECT COUNT(*) AS self_target_count FROM evaluation_tasks WHERE period_id = 123 AND evaluator_role = '\''department_head'\'' AND evaluator_id = faculty_id;"'
```

Inspect the template states tied to the smoke-test assignment while it is still scheduled or active:

```bash
docker compose -f infra/docker-compose.dev.yml exec db sh -lc 'mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" -e "SELECT id, status FROM evaluation_templates WHERE id IN (11, 12, 15);"'
```

Because a real-time activated assignment is already post-start and therefore not restorable on state rules alone, verify restore-blocked with a controlled archived fixture that already has activation-created tasks (for example by replaying activation against a future scheduled assignment in a disposable test fixture, then marking it archived):

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/evaluations/periods/123/restore' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{ "version": 3 }' | jq .
```

Confirm:

- the assignment moves from `scheduled` to `active` after `start_at`
- no `evaluation_tasks` rows exist before `start_at`
- student task rows appear after activation only for enrolled subject offerings that match the assignment term and modality
- department-head task rows appear after activation only when the evaluator has the `department_head` role, the target has the `faculty` role, both share the same home department, and those rows keep `subject_id` empty
- no department-head row exists when the evaluator and faculty are the same user
- no student or department-head rows exist for negative roster or null-department cases that should be excluded
- the assignment becomes non-restorable once persisted evaluator tasks exist
- templates referenced by the assignment remain in the protected `assigned` state while any scheduled or active assignment still uses them
- Supersede note: the blanket assigned-template edit lock previously described here is now refined by `docs/planning/plans/plan-evaluation-template-assigned-edit-and-selective-cascade.md`. Current code still keeps live-use archive protection, but some assigned templates remain editable while every live linked assignment is still scheduled and outside the assignment action-lock window.
- this backend behavior can be verified without any evaluator-facing UI

End-transition verification:

Because the public API enforces a minimum 3-day window, verify `active -> ended` transitions with a disposable dev fixture or seeded assignment whose `end_at` is already near in a controlled test dataset rather than by creating an invalid short window through the API.

After the fixture reaches `end_at`, inspect the period and template states again:

```bash
docker compose -f infra/docker-compose.dev.yml exec db sh -lc 'mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" -e "SELECT id, state, end_at FROM evaluation_periods WHERE id = 123;"'
docker compose -f infra/docker-compose.dev.yml exec db sh -lc 'mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" -e "SELECT id, status FROM evaluation_templates WHERE id IN (11, 12, 15);"'
```

Confirm:

- the assignment moves to `ended` after `end_at`
- templates are released from `assigned` once no scheduled or active assignment still references them

### 11. Recipient notification inbox

Login as a student or department head, then:

```bash
curl -sS 'http://localhost:8000/api/v1/notifications?limit=20' \
  -b recipient-cookies.txt | jq .
```

Mark one notification read:

```bash
curl -i -X POST 'http://localhost:8000/api/v1/notifications/55/acknowledge' \
  -b recipient-cookies.txt
```

Confirm:

- schedule/update/start/reminder events appear in-app when notifications are enabled
- opt-out assignments do not create new notifications
- recipients without an email address still receive in-app notifications
- notification execution and worker logs do not fail the flow merely because an eligible recipient has `email: null`
- the bell badge clears after the unread item is acknowledged through the shared overlay

## UI smoke-test

1. Login as a University Admin.
2. Open `Evaluation Assignment`.
3. Confirm:
   - the page is live, not read-only
   - the assessment-term picker shows only Midterm and Final
   - no ordinary delete action exists
   - no template-role mismatch override flow exists
   - school-year management is in-module and version-aware
   - one-off flow requires typing `SCHEDULE`
   - multi-year scheduling requires typing `SCHEDULE MULTIPLE`
   - the detail drawer/modal shows persisted audit history
   - shared mode uses one user-facing shared-template selection rather than mirrored role rows
   - list, review, and detail schedule windows preserve Philippine Standard Time semantics
   - a dirty one-off draft prompts before `X`, `Cancel`, overlay close, sidebar/view navigation, or browser refresh/tab close can discard it
   - `Open Evaluation Form` first opens the recovery chooser, and dirty drafts prompt only when `Import form` or `Create template` is actually chosen
   - `Continue editing` preserves the current draft, while `Discard Changes` completes the originally requested leave action
   - using `Back` from the summary returns to the composer without showing the unsaved-changes prompt or clearing the draft
   - `Open in Assignment` from template usage also honors the discard-confirmation flow before resetting the composer
4. Login as Student and Department Head users.
5. Confirm:
   - lifecycle automation can be verified through backend state and task rows
   - the non-super-admin notification bell shows unread state when a recipient has new assignment notifications
   - the shared overlay lists inbox items newest-first and supports `Mark as read`
   - acknowledging a recipient notification updates the unread bell state without changing the current dashboard URL

## Validation checklist before review

Run the focused checks for the changed surfaces, then the repo gates:

```bash
make fmt
make ci
npm --prefix apps/frontend run build
```

Then smoke-test:

- legacy template-version backfill behavior
- tenant school-year seed-and-cutover behavior
- adjacent-window acceptance
- PST round-trip behavior
- template lock while in use, then release after the final scheduled or active reference ends or is removed
- scheduler-backed start/end lifecycle behavior using the supported worker topology
- recipient notifications, reminder/start events, and missing-email in-app fallback

## SC-003 validation scenario

Use the documented single-university validation scenario for the assignment list:

1. Seed or prepare one university with hundreds of assignment rows spanning supported lifecycle states and both assessment terms.
2. From the Assignment workspace, perform 10 representative list interactions that cover text search, lifecycle-state filtering, assessment-term filtering, and clearing back to the default list.
3. Record the end-to-end time from interaction to settled list update using browser DevTools timings or an equivalent verification harness.

Confirm:

- at least 9 of the 10 interactions settle within about 1 second
- the measurements reflect the live server-backed list rather than local in-memory filtering
