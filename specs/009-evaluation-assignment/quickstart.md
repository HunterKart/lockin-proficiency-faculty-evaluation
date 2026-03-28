# Quickstart: Evaluation Assignment Module

**Feature**: `specs/009-evaluation-assignment/spec.md`
**Contracts**: `specs/009-evaluation-assignment/contracts/evaluation-assignment.openapi.yaml`
**Updated**: 2026-03-28

This quickstart describes the current smoke-test flow for the simplified Evaluation Assignment module.

## Prerequisites

- Backend and frontend are running
- MySQL and Redis are available
- Migrations are current
- One University Admin account exists
- At least one eligible template exists for the desired scheduling mode
- At least one active school year exists with the intended term

## Supported Runtime

Lifecycle automation and assignment notifications remain part of the live surface, so at least one RQ worker must run with scheduler support:

```bash
rq worker --with-scheduler email default
```

## 1. Read Assignment Metadata

```bash
curl -sS 'http://localhost:8000/api/v1/evaluations/periods/meta' \
  -b cookies.txt | jq .
```

Confirm:

- `server_now` is returned in PST
- `min_start_lead_hours = 2`
- `min_end_offset_days = 3`
- `max_window_days = 365`
- allowed assessment periods are `midterm` and `final`

## 2. Validate A One-Off Assignment Before Review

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

- a review-ready draft returns `204 No Content`
- university-wide window overlaps, school-year-scoped semester + assessment slot conflicts, school-year mismatches, or template-eligibility failures return the standard user-safe `409` or `422` envelope
- `scheduled`, `active`, and `ended` assignments continue reserving dates and slots until they are archived
- the UI keeps the composer open and blocks the review dialog when validation fails

## 3. Create A One-Off Assignment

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
- `template_setup` includes pinned template version ids and version numbers
- `version` starts at `1`
- exact boundary-touching windows remain valid, but any true overlap anywhere else in the university is rejected
- the row appears immediately in the assignment list

## 4. Edit A Pre-Start Assignment

```bash
curl -sS -X PUT 'http://localhost:8000/api/v1/evaluations/periods/123' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "version": 1,
    "school_year_id": 101,
    "term_id": 301,
    "modality_id": 2,
    "assessment_period": "midterm",
    "start_at": "2026-08-11T08:00:00+08:00",
    "end_at": "2026-08-21T17:00:00+08:00",
    "template_setup": {
      "mode": "shared",
      "shared_template_id": 15
    },
    "notification_enabled": false
  }' | jq .
```

Confirm:

- edits succeed only while the assignment is still `scheduled` and outside the 30-minute lock window
- stale writes return `409`
- the audit history shows `updated`

## 5. Archive And Restore

Archive:

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/evaluations/periods/123/archive' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "version": 2,
    "confirmation_phrase": "Archive Assignment"
  }' | jq .
```

Restore:

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/evaluations/periods/123/restore' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "version": 3
  }' | jq .
```

Confirm:

- archive is blocked for active, ended, or lock-window assignments
- restore is blocked after downstream evaluator tasks or submissions exist
- audit history shows `archived` and `restored`

## 6. Manage School Years

Create:

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/academic/school-years' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "year_start": 2028,
    "terms": ["1st Semester", "2nd Semester"]
  }' | jq .
```

Inactivate:

```bash
curl -sS -X PATCH 'http://localhost:8000/api/v1/academic/school-years/77' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "version": 1,
    "is_active": false
  }' | jq .
```

Confirm:

- duplicates are blocked
- past years remain inactive and cannot be reactivated
- term removal is blocked when linked assignments or subject offerings exist
- manual inactivation returns `409` with `SCHOOL_YEAR_IN_USE` when any linked assignment already exists in the school year

## 7. Verify Template Rules

- Editing an assigned template creates a newer template version for future use only.
- Existing assignments stay pinned to their current template version.
- Template archive remains blocked while any `scheduled` or `active` assignment still references the template.
- The old selective-cascade review flow no longer appears in the template wizard.
