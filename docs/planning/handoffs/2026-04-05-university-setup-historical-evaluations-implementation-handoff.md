# University Setup Historical Evaluations Implementation Handoff

Date: 2026-04-05
Status: Implemented on `university-setup`
Scope: Historical-evaluations contract alignment, template-driven validation, backend/frontend wiring, and supporting migration/tests/docs

Later follow-up:
`docs/planning/handoffs/2026-04-10-analysis-scope-rollups-and-historical-analysis-handoff.md`

Use that later handoff for the current scope-aware archive metadata, overlap blocking,
background historical-analysis queueing, relinking triggers, and phase-6 live execution
deferral notes. This April 5 companion still describes the earlier import/list/download
implementation accurately, but it is no longer the latest change in this area.

## Why This Companion Exists

The earlier April 5 handoff explained the storage foundation only.

This companion explains the full implementation that was actually added afterward so the branch
owner and any future agents can understand the current behavior without reverse-engineering the
diff.

This document is written in plain language on purpose. Use it as the first stop before changing
the historical-evaluations flow again.

## What Changed Overall

The historical-evaluations area now does four things that it did not do before:

1. It stores open-ended responses in their own dedicated table instead of collapsing them into one
   `eval_comments` column.
2. It uses the selected student evaluation form template and version to validate the imported file
   structure.
3. It distinguishes three file contracts clearly:
   - partner-source uploads accepted through broad aliases
   - a backend-generated canonical import template
   - a normalized archive export generated from stored historical data
4. The frontend page is now wired to the real backend instead of using local mock state.

## What Is Already Working Now

The current branch is no longer only a storage clarification.

For the manual historical-import scope, the implemented runtime flow now works end to end:

1. select the historical import metadata and the student evaluation template/version
2. download the backend-generated canonical import template
3. upload a `.csv` or `.xlsx` historical file
4. analyze the file against the selected template/version
5. block final import when analysis still has errors
6. apply the import into the historical archive/record/section/open-response tables
7. list the created historical archives in the UI
8. download the normalized archive CSV later

This is important for branch handoff:

- the codebase now contains actual historical-evaluations runtime behavior, not only planning notes
- anyone continuing this branch should test against the implemented import/list/download flow, not assume the page is still mock-only
- the broader historical-evaluations roadmap is still incomplete; the deferred items are listed later in this document

## Current Data Model

The historical storage now has four layers:

1. `historical_evaluation_archives`
   One imported batch or one future auto-archived batch.
2. `historical_evaluation_records`
   One historical evaluation row inside that batch.
3. `historical_evaluation_sections`
   The scored section blocks for that row.
4. `historical_evaluation_open_responses`
   The open-ended responses for that row.

Important rule:

- Open-ended responses are never tied to a scored section or criterion in storage.
- They stay separate because open-ended questions are template-level in this system.

## Schema And Naming Changes

To remove the old ambiguity, two names were changed:

- record `section_label` became `class_section_label`
- scored-section `answers_text` became `rating_values_csv`

Why:

- `section_label` in the imported university files means the class section, not an evaluation
  criterion group.
- `answers_text` was misleading because it stored comma-separated numeric rating values, not open
  text answers.

The old `eval_comments` column was removed after its contents were backfilled into
`historical_evaluation_open_responses`.

## Migration Summary

Follow-up Alembic revision:

- `apps/backend/alembic/versions/0037_hist_eval_contract_align.py`

What it does:

- renames `section_label` to `class_section_label`
- renames `answers_text` to `rating_values_csv`
- creates `historical_evaluation_open_responses`
- backfills old `eval_comments` into row-based open responses with `response_order = 1`
- drops `eval_comments`

Why it is a follow-up migration:

- existing migration history stays append-only
- nothing in `0036` was rewritten for this change

## Import Validation Rules

The selected template/version is now the interpretation contract for the import.

During analyze and apply, the backend derives from the template:

- the ordered scored criteria
- the number of Likert questions under each criterion
- the ordered template-level open-ended questions
- the Likert scale bounds

The import now rejects a row when:

- the number of scored sections in the row does not match the number of scored criteria in the
  selected template
- the section numbers do not line up with the expected template section order
- a section contains the wrong number of rating values for that criterion
- a rating value is outside the template’s Likert range
- a section score exists without rating values
- the open-response column count does not match the selected template’s open-ended question slots

Important detail:

- analyze and apply both run the same validation rules
- apply does not trust the client’s earlier analysis result

## Open-Ended Response Handling

The import file does not need to provide:

- prompt snapshots
- template question IDs
- extra metadata columns for open-ended questions

Instead, the backend derives those from the selected template/version during analyze/apply.

What the upload is allowed to provide:

- `open_response_1`, `open_response_2`, and so on
- legacy `eval_comments`, which is treated as `open_response_1`

What gets stored:

- `response_order`
- `response_text`
- `question_prompt_snapshot`
- nullable `template_question_id`

This keeps partner files simple while preserving enough structure for later qualitative analysis and
future auto-archived live submissions.

## Parser And File-Contract Behavior

The parser is intentionally broad for uploads.

It now accepts:

- `.csv`
- `.xlsx`

It does not support:

- `.xls`

Broad alias support now includes partner-style headers such as:

- `stud_id`
- `description`
- `sub_type`
- `instructor`
- `section`
- `section_1`
- `sec_1_score`
- `eval_comments`

The parser also now:

- accepts millisecond timestamps like `2024-06-23 23:56:42.000`
- normalizes sentinel `NULL` values to missing data
- discovers `section_<n>_values` / `section_<n>_score` pairs dynamically
- discovers `open_response_<n>` columns dynamically

## Canonical Template Vs Archive Export

These are intentionally different now.

### Canonical import template

Purpose:

- admin download used before preparing an import file

Headers are generated from the selected template/version and include:

- row snapshot fields like `student_school_id`, `major_department`, `class_section`,
  `registered_on`
- one `section_<n>_values` and `section_<n>_score` pair per scored criterion
- one `open_response_<n>` column per template-level open-ended question

This template is downloaded from:

- `GET /api/v1/university-admin/university-setup/historical-evaluations/import-template`

### Archive export

Purpose:

- normalized download of what is already stored in historical tables

It includes:

- archive metadata like academic year, semester, education level, template name/version
- stored record snapshot fields including department/program/class-section
- dynamic scored section columns
- dynamic open-response columns

This export is downloaded from:

- `GET /api/v1/university-admin/university-setup/historical-evaluations/archives/{archive_id}/download`

### Why these two files are similar but not identical

The canonical import template and the archive export intentionally share the same dynamic section and
open-response column pattern so they stay easy to compare.

They are still different contracts:

- the canonical import template is the clean admin-preparation file
- the archive export is the normalized record of what the system stored

That is why the archive export includes extra stored metadata such as academic year, semester,
education level, and template name/version, while the import template does not.

## Backend Code Surface

Main backend files touched:

- `apps/backend/app/models/historical_evaluations.py`
- `apps/backend/app/schemas/university_setup.py`
- `apps/backend/app/services/university_setup.py`
- `apps/backend/app/api/v1/endpoints/university_admin_university_setup.py`
- `apps/backend/alembic/versions/0037_hist_eval_contract_align.py`

What each file now owns:

- models: new open-response relationship and renamed fields
- schemas: `classSectionLabel`, `ratingValuesCsv`, `openResponses[]`
- service: parser aliases, template-context loading, validation, import apply, template download,
  export generation
- endpoint: template-download route
- migration: the storage alignment itself

## Frontend Code Surface

Main frontend files touched:

- `apps/frontend/src/api/university-admin/historical-evaluations.ts`
- `apps/frontend/src/features/university-setup/pages/HistoricalDataPage.tsx`

What changed in the page:

- archive list is loaded from the backend
- archive download calls the real backend endpoint
- import analysis uses the real backend analyze endpoint
- import apply uses the real backend apply endpoint
- import template download now calls the backend-generated template endpoint
- out-of-scope mock delete behavior was removed
- success copy now correctly states that the original spreadsheet file is not stored

## Tests Added Or Updated

Backend:

- `apps/backend/tests/api/test_university_setup_historical_evaluations.py`
- `apps/backend/tests/integration/test_historical_evaluations_migration.py`

Frontend:

- `apps/frontend/src/features/university-setup/pages/HistoricalDataPage.test.tsx`

The tests now cover:

- partner-style header aliases
- millisecond timestamp parsing
- template-download headers
- scored-section count mismatch
- per-section rating-count mismatch
- open-response slot mismatch
- apply re-validation
- archive export with the new normalized headers
- frontend list/download/analyze/apply flow

## What Is Still Deferred

These are still not part of the implemented scope:

- automatic creation of historical rows from ended live evaluation periods
- historical question-level row storage for every Likert question
- direct integration into the downstream quantitative/qualitative analysis pipeline tables
- original spreadsheet binary retention
- historical archive edit/delete lifecycle beyond import/list/download

## Change Rules For Future Work

If someone extends this feature later, keep these rules intact unless product direction changes
explicitly:

1. Open-ended questions stay template-level and never become criterion-owned.
2. The selected template/version remains the source of truth for historical import
   interpretation.
3. Partner uploads stay alias-tolerant, but the system-generated import template stays canonical.
4. Archive export remains a normalized download of stored historical data, not a replay of the
   original uploaded spreadsheet.
