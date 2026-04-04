# Evaluator Execution QA Seed And Checklist

This guide is for local and dev manual testing of the evaluator execution flow after Phase 2.

It covers:

- how to seed the sample data
- which accounts to use
- what data the seed creates
- a short checklist for student and department-head testing

## What This Seed Does

The QA seed creates a small, repeatable test setup for the live evaluator flow.

It creates:

- one active `midterm` evaluation period
- one simple student evaluation template
- one simple department-head evaluation template
- two subject offerings with offering-owned `edp_code`, `subject_type`, and schedule fields
- one pending student evaluation
- one pending department-head evaluation
- one completed student history row
- one completed department-head history row
- one flagged student submission example for internal review checks

The seed is meant for manual QA only. It is not part of the normal migration flow.

## Before You Start

- Make sure the backend migrations have already been applied.
- Make sure the backend can connect to the database you want to test.
- Make sure the frontend and backend dev servers are running if you want to test through the UI.

## How To Run The Seed

Local:

```bash
cd apps/backend
./.venv/bin/python scripts/seed_evaluator_execution_qa.py
```

Docker:

```bash
docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/python scripts/seed_evaluator_execution_qa.py
```

If you also need the reusable analysis-pipeline QA slice in the same run, use:

```bash
./.venv/bin/python scripts/seed_evaluator_execution_qa.py --include-analysis
```

The analysis-specific workflow is documented in `docs/manual-qa/analysis-pipeline/analysis-pipeline-seed-and-checklist.md`.

Important when `--include-analysis` is used:

- the analysis QA slice reuses the same UCLM evaluator accounts
- that can add extra submitted rows to Evaluation History
- it must not add extra pending rows to the student or department-head queues
- after running `scripts/run_analysis_pipeline_qa.py`, the pending counts for the original evaluator-execution QA slice should stay the same

What to expect after it runs:

- it prints the seeded account credentials
- it prints the current pending and history identifiers
- it refreshes only its own QA execution data

Important:

- the seed is rerunnable
- each rerun can change evaluation and submission IDs
- use the printed values from the latest run if the IDs change

## Seeded Accounts

Use these accounts for the main manual checks:

- Student: `uclm.maria.santos` / `Passw0rd!`
- Department head: `uclm.carmen.flores` / `LeadTeam6!`
- University admin: `uclm.helen.bautista` / `AdminWork7!`
- University admin PIN: `482915`

## Seeded Data Shape

The student flow is tied to subject offerings.

- the student should see a pending evaluation for `QA-EVAL-1001`
- the student should also have one completed history row for `QA-EVAL-1002`

The department-head flow is tied to faculty in the headed department.

- the department head should see one pending evaluation for `Luis Ramirez`
- the department head should also have one completed history row for `Patricia Gomez`

## Fast Manual QA Checklist

### Student

- Log in as `uclm.maria.santos`.
- Confirm the pending evaluation appears on the student dashboard or home screen.
- Open the pending evaluation and confirm:
  - faculty is shown
  - subject is shown
  - `EDP Code` is `QA-EVAL-1001`
  - schedule fields are shown
  - progress starts at `0%`
- Answer only a few items and wait for autosave.
- Refresh the page and confirm the draft returns.
- Try leaving the page with unsaved changes and confirm the warning appears when expected.
- Try submitting with open-ended text shorter than `30` characters and confirm it is blocked.
- Try submitting with open-ended text longer than `2000` characters and confirm it is blocked.
- Submit with valid answers and confirm:
  - the pending row disappears
  - a new history row appears
  - the history detail is read-only

### Department Head

- Log in as `uclm.carmen.flores`.
- Confirm the pending evaluation appears in the department-head queue.
- Open the pending evaluation and confirm:
  - faculty is shown
  - department context is shown
  - subject offering details are not forced into the department-head view
- Save a partial draft and refresh the page.
- Confirm the draft returns.
- Try submitting with open-ended text shorter than `30` characters and confirm it is blocked.
- Submit with valid answers and confirm:
  - the pending row disappears
  - a new history row appears
  - the history detail is read-only

### Shared Checks

- Confirm autosave status changes while editing.
- Confirm draft progress updates after partial answers.
- Confirm the same validation rules apply in both roles.
- Confirm student pages only show the student-owned evaluation data.
- Confirm department-head pages only show the department-owned evaluation data.
- Confirm history screens do not allow editing.

### Integrity And Review Warning Checks

- Fill Likert answers very quickly with repeated extreme values.
- Use generic or repetitive open-ended text.
- Confirm the evaluator warning or review prompt appears if the UI surfaces it.
- If submit is still allowed, confirm the submission succeeds and is recorded.

Note:

- internal submission flags are backend review data
- evaluator-facing history may not show those internal flags directly

## Optional API Spot Checks

These are useful if the UI looks wrong and you need to confirm whether the problem is frontend or backend.

- `GET /api/v1/me/evaluations/pending?role=student`
- `GET /api/v1/me/evaluations/overview?role=student`
- `GET /api/v1/me/evaluations/history?role=student`
- `GET /api/v1/me/evaluations/pending?role=department_head`
- `GET /api/v1/me/evaluations/overview?role=department_head`
- `GET /api/v1/me/evaluations/history?role=department_head`

Expected before you submit the seeded pending rows:

- one pending student row
- one student history row
- one pending department-head row
- one department-head history row

Expected when there is no active role-facing schedule:

- the pending queue page should show an empty-state message instead of a blank or misleading table
- the page should also show up to three upcoming evaluation schedules

Expected when the latest role-facing schedule ended within the last five days:

- the queue page should show the recently-ended empty state instead of a pending table

## If You Want A Clean QA Reset

Run the seed again.

That refreshes the QA evaluation period and rebuilds its pending and history rows without touching unrelated data.
