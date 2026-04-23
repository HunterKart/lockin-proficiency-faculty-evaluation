# AI Suggestions — Module Specification

## Current Status

AI Suggestions is now live for Faculty and Department Head as a saved-runs workflow
backed by Analysis Pipeline results and Gemini-generated recommendation output.

The module no longer behaves like a placeholder generate-only screen. It now
persists successful runs, supports detail review and PDF export, and enforces
lightweight duplicate and rate-limit guardrails on generation.

Generation now supports:

- exact single-period selectors
- academic-year rollups
- academic-year plus semester rollups
- academic-year plus semester plus assessment-period rollups

Mixed-form rollups are allowed. When a rollup spans multiple template versions,
AI Suggestions still generates from the summary and qualitative evidence path
and surfaces an explicit rollup notice that detailed criterion sections are not
available.

University Admin access is still out of scope.

## Access And Scope

- Faculty:
  - self scope only
- Department Head:
  - self scope
  - faculty scope within the current department
- University Admin:
  - not implemented

## Screen Structure

AI Suggestions stays routed under the existing dashboard `view=ai_suggestions`
surface, but now uses three search-param modes:

- `list`
  - default mode
  - shows saved AI suggestion runs in a paginated table
  - exposes explicit action buttons for view, export, archive, and delete
- `generate`
  - reuses the existing role-scoped filter controls
  - submits a new AI Suggestions generation request
- `detail`
  - shows an immutable saved snapshot
  - supports export, archive, delete, and generate-another actions

The table interaction model follows the shared repo standard:

- `TablePagination` is the only pagination footer
- rows are not the primary interaction surface
- actions stay in explicit buttons

## Generation Flow

Successful generation follows this path:

1. user selects a valid role-scoped filter set
2. backend resolves the matching completed analysis selection and scoped evidence
3. Gemini returns structured coaching suggestions
4. backend saves an immutable snapshot of the successful run
5. frontend navigates directly to the saved detail view

Unsuccessful or empty runs do not create saved history entries.

## Guardrails

### Rate Limiting

- generate endpoints are protected by `slowapi`
- current backend setting:
  - `AI_SUGGESTIONS_GENERATE_RATE_LIMIT`
- default value:
  - `5/minute`

### Duplicate Filter Protection

Saved runs use a canonical filter fingerprint built from:

- acting role
- generating user
- target user
- scope mode
- exact selector values or rollup selector values
- canonical matched-run id set
- subject when applicable
- evaluator source

If the latest saved run already matches the same fingerprint, the backend returns:

- `409 AI_SUGGESTIONS_DUPLICATE_FILTER_EXISTS`

The frontend then offers:

- `View existing`
- `Generate new version`
- `Cancel`

Confirmed regeneration creates a new immutable saved run. Existing runs are not
overwritten.

## Saved Run Lifecycle

Each saved run stores:

- acting role
- generating user and target user
- scope mode
- period snapshot and anchor analysis-run reference
- subject when applicable
- evaluator source
- filter context label
- respondent count
- Gemini model name
- full structured suggestion snapshot
- rollup notice fields when present
- created and archived timestamps

Lifecycle rules:

- active runs can be archived
- archived runs remain viewable and exportable
- permanent delete is allowed only after archive
- delete is hard delete, not soft restore

## PDF Export

PDF export is generated on demand from the saved snapshot and currently includes:

- generated timestamp
- saved-run status
- actor role and scope
- target faculty label
- academic year plus any available term and assessment-period metadata from the
  selected analysis timeframe
- selection notice text when the saved run came from a rollup with partial or
  mixed-form detail availability
- evaluator source
- subject or overall label
- respondent count
- Gemini model
- summary
- key takeaway
- strengths
- growth areas
- actionable suggestions
- confidence percentage

The backend uses the existing WeasyPrint-based PDF path rather than a second PDF
stack.

## Backend Surface

### Faculty Endpoints

- `POST /api/v1/evaluations/ai-suggestions/faculty/generate`
- `GET /api/v1/evaluations/ai-suggestions/faculty/runs`
- `GET /api/v1/evaluations/ai-suggestions/faculty/runs/{id}`
- `POST /api/v1/evaluations/ai-suggestions/faculty/runs/{id}/archive`
- `DELETE /api/v1/evaluations/ai-suggestions/faculty/runs/{id}`
- `GET /api/v1/evaluations/ai-suggestions/faculty/runs/{id}/export/pdf`

### Department Head Endpoints

- `GET /api/v1/evaluations/ai-suggestions/department-head/faculty-options`
- `POST /api/v1/evaluations/ai-suggestions/department-head/generate`
- `GET /api/v1/evaluations/ai-suggestions/department-head/runs`
- `GET /api/v1/evaluations/ai-suggestions/department-head/runs/{id}`
- `POST /api/v1/evaluations/ai-suggestions/department-head/runs/{id}/archive`
- `DELETE /api/v1/evaluations/ai-suggestions/department-head/runs/{id}`
- `GET /api/v1/evaluations/ai-suggestions/department-head/runs/{id}/export/pdf`

## Current Non-Goals

- University Admin AI Suggestions access
- background queued generation
- cached replay of prior output without explicit saved-run history
- editing or mutating saved AI suggestion content after generation
