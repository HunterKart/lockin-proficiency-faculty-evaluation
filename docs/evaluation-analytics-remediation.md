# Evaluation Analytics Remediation Ledger

Status: Active remediation ledger. Update this document whenever findings change, code lands, validation finishes, or rollout notes change.

## Purpose

This document is the living source of truth for the April 2026 remediation of the results-oriented evaluation modules:

- `Dashboard`
- `Evaluation Results`
- `Faculty Directory`
- `Reports Center`
- `AI Suggestions`

Focus is root-cause remediation, not symptom patching. Every change should map to a confirmed finding, a validation step, or a rollout safeguard.

## Production Findings

Observed in production on April 21-22, 2026:

1. Archived subject-option queries failed with MySQL `3065` because `DISTINCT` was combined with `ORDER BY historical_evaluation_records.id`, which is not projected.
2. University Evaluation Results screen 2 could lose department choices because the overview response did not always hydrate `available_departments`.
3. University template-detail responses advertised invalid evaluator sources for university scope, which caused the frontend to auto-switch into a `422` request.
4. AI Suggestions pages used `useEffectEvent` in an effect dependency path that could trigger React error `#185` / max update depth failures.
5. Analytics, reports, and faculty-directory read paths retried expensive failing requests, amplifying latency and stale-state flicker.
6. The analysis results service recalculated the same aggregates and counts multiple times inside a single request.
7. Unhandled backend exceptions could escape as plain-text `Internal Server Error` instead of the repository-standard JSON envelope with `requestId`.

## Confirmed Root Causes And Decisions

| Status | Area | Root cause | Decision |
| --- | --- | --- | --- |
| Done in code | Archived subject options | Invalid MySQL query shape and brittle distinct-by-full-row behavior | Replace `DISTINCT` path with grouped subject query ordered only by projected/aggregated columns |
| Done in code | University overview | `available_departments` not hydrated consistently | Always resolve department options in university overview when caller does not provide them |
| Done in code | University template-detail | Backend contract drift: university scope is combined-only, but response advertised other sources | Advertise `available = ['combined']` for university template-detail |
| Done in code | AI Suggestions | `useEffectEvent` function used in effect dependency flow | Reset generate state directly inside `useEffect` and depend on `generateMutation.reset` |
| Done in code | Frontend request amplification | Blind retries on heavy interactive reads | Disable retries on analytics/results, reports, and faculty-directory interactive queries |
| Done in code | Backend request amplification | Same aggregates and scope counts recomputed inside one request | Add request-local memoization for aggregates, response counts, department faculty ids, historical faculty department lookups, available departments, and faculty maps |
| Done in code | Error contract | No global unexpected-exception handler | Add catch-all handler that logs and returns standard JSON error envelope with `requestId` |

## Implementation Ledger

### Phase 1: Correctness And Contract Repair

- [x] Fix archived subject-option query in `apps/backend/app/services/evaluations/analysis_results.py`
- [x] Hydrate university overview `available_departments`
- [x] Lock university template-detail evaluator-source contract to combined-only
- [x] Add regression coverage for university template-detail contract
- [x] Add regression coverage for historical reports/faculty-directory subject-option flows

### Phase 2: Load Amplification And Runtime Stability

- [x] Add request-local memoization inside `EvaluationAnalysisResultsService`
- [x] Disable retries for heavy interactive analytics/report/faculty-directory queries
- [x] Remove AI Suggestions `useEffectEvent` reset loop path
- [x] Add regression coverage for memoized backend helpers
- [x] Add regression coverage for frontend retry policy

### Phase 3: Error Safety And Operability

- [x] Add global backend unexpected-exception envelope with `requestId`
- [x] Add regression coverage for request-traced JSON error responses
- [ ] Deploy and capture before/after production timings for target endpoints
- [ ] Re-run live production verification after deployment

### Phase 4: Results-Flow Latency And Filter-Truth

Reproduced in local dev on April 23, 2026:

- University admin dashboard rendered live cards/charts while disabled term filters incorrectly showed `No Academic Years Available`, `No Semesters Available`, and `No Periods Available`.
- Dashboard term option builders were reading only the current paginated `records` page instead of backend `records.filters`.
- Results-oriented analytics, reports, and faculty-directory queries still kept prior payloads alive during query-key changes via `placeholderData: keepPreviousData`, which caused stale-result flashes.

Accepted decisions for this phase:

- Canonical dashboard term options come from backend `records.filters`.
- Refetch UX for results-oriented transitions is `Clear + skeleton`, not stale-content carryover.
- University-admin department options for summary/report flow come from canonical selector metadata only, not merged stale summary/report payloads.
- Notifications polling remains out of scope unless targeted timings prove contention.

Implementation checkpoints:

- [x] Remove `placeholderData: keepPreviousData` from results-oriented analytics queries (`records`, `dashboard`, `overview`, `template-detail`)
- [x] Remove `placeholderData: keepPreviousData` from results-oriented reports queries (`available-timeframes`, `available-sources`, `available-subjects`, `available-departments`, `summary-preview`)
- [x] Remove `placeholderData: keepPreviousData` from faculty-directory list query
- [x] Switch faculty, department-head, and university-admin dashboard term controls to canonical `records.filters`
- [x] Clear stale summary/report/detail surfaces during semantic refetches in evaluation results, Reports Center, and Faculty Directory
- [ ] Capture post-fix local timing evidence for hot analytics/report endpoints
- [ ] Record local-dev Playwright checkpoints for dashboard filter truth and stale-flash removal

## Validation Ledger

Current local validation completed in this remediation branch:

- `make fmt`
- `make ci`
  - `repo-sanity` passed
  - `secret-scan` passed
  - backend Ruff format/check passed
  - frontend Prettier check passed
  - frontend ESLint passed
  - frontend TypeScript build/check passed
  - backend test suite passed: `813 passed`
  - frontend unit suite passed
  - frontend integration suite passed through batched runner: `88/88` batches green
- `npm --prefix apps/frontend run build`
- Backend unit tests for request-local caching
- Backend integration tests for:
  - university overview department availability
  - university template-detail combined-only contract
  - historical faculty-directory subject loading
  - historical reports self-scope subject loading
  - unexpected error JSON envelope
- Frontend tests for:
  - university-admin evaluation insights combined-only university report source behavior
  - AI Suggestions non-loop reset behavior
  - retry-disabled query option contract for analytics/reports/faculty-directory reads

Add rollout evidence here after deployment:

- Before/after endpoint timings
- Production log excerpts
- Playwright live-flow checkpoints
- Remaining anomalies, if any

## Open Questions

1. Production latency after request-local caching is not yet measured in this branch.
Recommended option: deploy to staging or production canary, capture request durations for university dashboard/overview/template-detail, faculty-directory detail, and reports available-subjects before deciding on deeper read-model or index work.

2. Composite indexing for historical read paths is still evidence-gated.
Recommended option: run `EXPLAIN` on deployed hot queries after this code lands, then add only the indexes proven necessary by those plans.

3. AI Suggestions contract expansion is now implemented as the active follow-up.
Current state:
- requests now accept exact single-period selectors or rollup selectors rooted at `school_year_label`
- chosen selector policy: `AY or AY+Sem`
- chosen mixed-form policy: `Allow with notice`
- duplicate protection now keys on canonical selector values plus the matched-run id set
- saved run detail/export surfaces preserve rollup notice text when present

## Exit Criteria

This remediation is not complete until all of the following are true:

- No reproduced `500` or `422` remains in the target flows.
- University admin screen 2 always receives valid department options when data exists.
- University admin screen 3 never advertises or auto-selects invalid evaluator sources.
- Historical self-scope subject loading works in Reports Center and Faculty Directory.
- AI Suggestions pages are reachable without runtime crash.
- Unexpected backend failures return JSON with `requestId`.
- Post-deploy timing evidence shows material improvement or clearly justifies the next optimization step.
