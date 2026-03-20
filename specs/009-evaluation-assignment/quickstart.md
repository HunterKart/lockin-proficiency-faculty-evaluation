# Quickstart: Evaluation Assignment Module (Dev)

**Feature**: `specs/009-evaluation-assignment/spec.md`
**Plan**: `specs/009-evaluation-assignment/plan.md`
**Contracts**: `specs/009-evaluation-assignment/contracts/evaluation-assignment.openapi.yaml`
**Date**: 2026-03-20

This quickstart describes the intended dev and smoke-test flow for the Evaluation Assignment module after implementation lands.

## Prerequisites

- Repo bootstrap completed (`make setup` or the documented equivalent in `DEVELOPER-SETUP.md`)
- MySQL and Redis available
- Backend migration state up to date
- Test accounts for:
  - one University Admin
  - at least one Student
  - at least one Department Head
- At least one eligible evaluation template for each required template mode

## Start the stack

```bash
make up
make migrate-dc
make dev-backend
make dev-frontend
```

The module also needs an RQ worker. Scheduled reminder/start behavior is part of the approved feature scope, so the supported runtime must include at least one standard worker started with scheduler support in both `infra/docker-compose.dev.yml` and `infra/docker-compose.dokploy.yml`.

Supported worker command shape:

```bash
rq worker --with-scheduler email default
```

For isolated local smoke tests outside the compose-managed path, a manual worker is acceptable only as a fallback:

```bash
cd /home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/apps/backend
. .venv/bin/activate
rq worker --url "$REDIS_URL" --with-scheduler email default
```

## Admin smoke-test via curl

The API is session-based. Login through the UI first, then reuse the authenticated cookie jar in curl.

### 1. Read assignment metadata

```bash
curl -sS 'http://localhost:8000/api/v1/evaluations/periods/meta' \
  -b cookies.txt | jq .
```

Confirm:

- `min_window_days = 3`
- `max_window_days = 45`
- `max_start_lead_days = 365`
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

### 3. Create a one-off assignment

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
- submitting a `term_id` that does not belong to the selected `school_year_id` returns a domain validation error instead of creating the assignment

### 4. Create a multi-window batch

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/evaluations/periods/batch' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "school_year_id": 101,
    "term_id": 301,
    "modality_id": 2,
    "template_setup": {
      "mode": "shared",
      "shared_template_id": 15
    },
    "notification_enabled": true,
    "windows": [
      {
        "assessment_period": "midterm",
        "start_at": "2026-08-10T08:00:00+08:00",
        "end_at": "2026-08-20T17:00:00+08:00"
      },
      {
        "assessment_period": "final",
        "start_at": "2026-10-10T08:00:00+08:00",
        "end_at": "2026-10-20T17:00:00+08:00"
      }
    ],
    "confirmation_phrase": "SCHEDULE"
  }' | jq .
```

Confirm:

- each row is created as an ordinary assignment
- no hidden scheduler or blueprint record is created
- one invalid row blocks the entire batch with row-indexed feedback

### 5. Read assignment detail + audit history

```bash
curl -sS 'http://localhost:8000/api/v1/evaluations/periods/123' \
  -b cookies.txt | jq .
```

Confirm:

- detail includes academic slice labels, lifecycle state, notification preference, version, `template_setup`, and audit events
- `can_edit`, `can_archive`, and `can_restore` reflect the current state correctly

### 6. Replace a scheduled pre-start assignment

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
- ordinary pre-start replacement uses the full request body plus `version`; it does not require the create/batch confirmation phrase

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
  -d '{ "version": 2 }' | jq .
```

Restore:

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/evaluations/periods/123/restore' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{ "version": 3 }' | jq .
```

Confirm:

- archive is blocked for active or ended assignments
- restore is blocked if tasks or submissions already exist
- audit entries exist for both actions

### 8. Manage school years

List/search:

```bash
curl -sS 'http://localhost:8000/api/v1/academic/school-years?status=all&q=2027&page=1&pageSize=25' \
  -b cookies.txt | jq .
```

Create:

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/academic/school-years' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{ "year_start": 2027 }' | jq .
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

### 10. Recipient notification inbox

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

## UI smoke-test

1. Login as a University Admin.
2. Open `Evaluation Assignment`.
3. Confirm:
   - the page is live, not read-only
   - the assessment-term picker shows only Midterm and Final
   - no ordinary delete action exists
   - no template-role mismatch override flow exists
   - school-year management is in-module and version-aware
   - one-off and batch flows both require typing `SCHEDULE`
   - the detail drawer/modal shows persisted audit history
   - shared mode uses one user-facing shared-template selection rather than mirrored role rows
4. Login as Student and Department Head users.
5. Confirm:
   - the shell notification bell uses real data rather than placeholder copy
   - unread notifications can be acknowledged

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
- scheduler-backed reminder/start behavior using the supported worker topology
