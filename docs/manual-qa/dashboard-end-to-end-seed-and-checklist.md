# Dashboard End-To-End Seed And Checklist

This guide seeds a realistic dashboard-focused QA tenant and drives the full evaluation pipeline end to end:

- roster and offerings are created
- evaluator tasks are materialized from real eligibility rules
- student and department-head evaluations are submitted through the live execution service
- periods are ended through the lifecycle job
- analysis is produced through the live analysis job
- faculty, department-head, and university-admin dashboard and evaluation-results views are verified before the script exits successfully

The script does not seed dashboard result tables directly.

## What It Creates

- one isolated manual-QA tenant: `Dashboard Manual QA University` (`DMQ`)
- three dashboard-visible periods:
    - `AY 2025-2026 1st Semester Midterm`
    - `AY 2025-2026 1st Semester Finals`
    - `AY 2025-2026 2nd Semester Midterm`
- a realistic default roster:
    - `3` departments
    - `9` faculty
    - `3` department heads
    - `54` students
    - `48` subject offerings across the seeded terms
- one university-admin account
- live faculty, department, and university analysis results backed by the shared dashboard contract family

The latest seeded period intentionally leaves a small slice of student tasks unsubmitted so the dataset includes a realistic mixed-completion latest run.
The current seed corpus also includes clearly positive, mixed, and negative open-ended response wording so response-level sentiment analysis is exercised across all three labels during smoke and realistic runs.
Seeded department heads that must appear in dashboard self scope are also given faculty evaluatee eligibility so the live assignment rules can materialize real self-view data for them.

## Prerequisites

- backend migrations are already applied
- the backend points to the database you want to inspect
- `analysis_pipeline_enabled=true`
- the staged analysis model release exists locally
- backend analysis assets were bootstrapped with `make bootstrap-analysis-assets` or equivalent

This runner checks Alembic head and analysis preflight before seeding.
During the in-process QA run, the lifecycle step suppresses auto-enqueue for analysis so the script can execute the analysis job inline without racing live `analysis-worker` containers for the same run row lock.

## Run The Flow

Local realistic dataset:

```bash
cd apps/backend
./.venv/bin/python scripts/run_dashboard_manual_qa.py
```

Local smoke dataset:

```bash
cd apps/backend
./.venv/bin/python scripts/run_dashboard_manual_qa.py --profile smoke
```

Docker realistic dataset:

```bash
docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/python scripts/run_dashboard_manual_qa.py
```

Machine-readable report:

```bash
docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/python scripts/run_dashboard_manual_qa.py --report-json
```

## Expected Output

The script prints:

- Alembic head revision
- seeded population counts
- seeded evaluatee coverage counts for faculty and department heads
- scope-verification flags for:
    - faculty self
    - department-head self
    - department-head department
    - university-admin university
    - university-admin department
- surface-verification flags for:
    - dashboard
    - evaluation results
- one line per processed period with:
    - `school_year_label`
    - `semester`
    - `assessment_period_label`
    - `period_id`
    - `run_id`
    - final analysis status
    - created submission count
    - pending-after-end count for intentionally unsubmitted tasks
    - incomplete-results warning state
    - persisted response sentiment counts for `positive`, `neutral`, and `negative`
    - persisted fallback counts for:
        - response rows analyzed by Gemini
        - response rows that persisted as `primary_fallback`
        - keyphrases analyzed by Gemini
        - keyphrases that persisted as `primary_fallback`
        - total fallback-related count
- the university-admin credentials
- all department-head credentials
- all faculty credentials

If the script exits successfully, the backend also verified that:

- every seeded faculty has non-empty records and dashboard data
- every seeded department head has non-empty records and self-scope dashboard data
- the seeded university admin has non-empty university records and dashboard data
- the seeded university admin can switch into every department scope exposed by the dashboard selector
- representative Faculty, Department Head, and University Admin Evaluation Results `overview` and `template-detail` contracts also resolve with non-empty live data for the seeded periods

## Manual UI Checklist

Use the printed faculty, department-head, and university-admin accounts to inspect the restored dashboard UI.

- Faculty:
    - confirm records list contains the three seeded periods
    - confirm Select Period exposes populated Academic Year, Semester, and Period options matching the seeded labels
    - confirm selected filter values fit inside their controls without clipping or truncating mid-label
    - confirm the Overall Evaluation Score card shows `0–100` scale values like `84.2`, not normalized values like `0.842`
    - confirm switching to Select Period keeps the previous dashboard snapshot visible while the new period loads
    - confirm dashboard trend chart has multiple points and renders the approved bar + line combination
    - confirm a one-point trend dataset still renders safely with the insufficient-history note if you narrow the dataset to a single valid period, and that the note can be hidden and shown again
    - confirm KPI cards, strengths, concerns, sentiment, and keyword collections are populated
- Department head:
    - confirm records list contains the three seeded periods
    - confirm the self scope returns non-empty dashboard data for the printed department-head account
    - confirm department-scope dashboard shows faculty preview data for the headed department
    - confirm the latest period still renders correctly with the mixed-completion seeded run
    - confirm scope switches between Department and Self do not flash the whole dashboard empty during refetch
- University admin:
    - confirm university records list contains the three seeded periods
    - confirm the department selector exposes every seeded department
    - confirm the department picker stays disabled with explicit copy if a run ever exposes no available departments for department scope
    - confirm both university-wide and department-scoped dashboards show live data
    - confirm the department-scope trend chart renders the approved bar + line combination
    - do not expect a University Admin self dashboard scope; that is outside the approved dashboard contract
- Trend tooltip delta validation:
    - hover the oldest visible trend point in a dataset with no earlier history and confirm the tooltip says `First recorded period - no prior term to compare`
    - hover the oldest visible trend point in a dataset where earlier history exists outside the visible chart window and confirm the tooltip says `Earlier data exists outside the current view window - change from previous term unavailable`
    - hover later visible points and confirm the tooltip shows a signed `pp` delta such as `+4.2 pp from previous term` or `No change from previous term`
- Empty filter-state behavior:
    - confirm Select Period relies on the disabled filter controls and their placeholders as the only no-data signal when no completed periods exist
    - confirm no extra subtitle or spacer message appears below the filter row in that state
- Word cloud signal quality:
    - confirm obvious generic terms such as `faculty`, `department`, `teacher`, or `student` do not dominate the dashboard keyword cloud
- Sentiment follow-up:
    - if the realistic dataset unexpectedly collapses back to only positive and neutral response labels, record the printed `run_id` and `fallback_counts` values for that period and inspect the persisted `evaluation_analysis_responses` rows before concluding the pipeline is broken
    - the current smoke and realistic verification paths should surface negative response rows directly from the primary model without requiring Gemini fallback at the response-row level
    - Gemini quota or transient failures are non-fatal as long as the run completes and the printed `fallback_counts` shift into `response_primary_fallback` or `keyphrase_primary_fallback`

## Rerun Behavior

- the runner is designed to be rerunnable for the same seeded tenant and default profile
- existing seeded periods are rebuilt, re-submitted, ended, and re-analyzed
- unrelated tenants and unrelated evaluation data are not touched
