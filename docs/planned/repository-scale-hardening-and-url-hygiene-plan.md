# Repository Scale Hardening and URL Hygiene Plan

**Status:** In Progress
**Last Updated:** 2026-04-15
**Purpose:** Living checkpoint for repo-wide performance hardening, truthful pagination, URL/query-param cleanup, and phased recovery-safe execution.

## How to use this file

- Read this file first after any interruption.
- Treat repo-truth findings, status board, and validation ledger here as current checkpoint.
- Update `Progress Log`, `Validation Ledger`, and `Current Checkpoint` after each real milestone.
- Do not mark a wave complete without focused proof. Do not mark master plan complete without ready-to-merge gate.

## Status Board

| Wave | Focus | Status | Evidence summary | Next action |
| --- | --- | --- | --- | --- |
| Wave 0 | Baseline, observability, recovery doc | Complete and gate-validated | runbook added, proof commands verified, merge gate green | keep ledger current |
| Wave 1 | URL foundation + truthful pagination | Complete and gate-validated | focused/backend integration proof green, merge gate green | monitor only |
| Wave 1b | Open-ended payload split | Complete and gate-validated | backend/frontend contract migrated, lazy modal path green, merge gate green | monitor only |
| Wave 2 | University Setup lookup/cache + analysis-admin slimming | Complete and gate-validated | lookup endpoints, readiness cache, source-record counts, merge gate green | start Wave 3 |
| Wave 3 | Read models | Complete and gate-validated | `enrollment_listing` migration + sync hooks landed, enrollment hot path moved off heavy joins, before/after proof captured, merge gate green | monitor projection; Wave 4 unlocked |
| Wave 4 | Lifecycle / cold-path separation | Not started | waiting on a fresh start point after Wave 3 | start only when explicitly approved |

## Locked scope and decisions

- Scope strategy: **High-risk first**
- URL strategy: **Canonical only**
- One master plan, phased execution
- No one-shot rewrite
- No new dependency unless later explicitly approved
- Use supported TanStack Router search validation/middleware patterns instead of more ad hoc whole-search merging
- Preserve deep-link behavior only for shareable state; strip defaults, foreign keys, and transient UI state

## Repo-truth findings

### Pagination truth

Verified classes:

- true backend pagination
- fake backend pagination: API exposes `page/page_size`, service still paginates in memory
- frontend cap-fetch pagination: page fetches `page=1&page_size=100`, then filters/slices locally
- no backend pagination
- composite client pagination: many backend pages fetched, merged, filtered, then paginated locally

### Confirmed hotspot groups

#### `me/evaluations` pending/history

- endpoints exposed pagination
- service still loaded all tasks/submissions before pagination
- student and department-head screens fetched first 100 rows, then filtered locally
- risk:
  - slow response at scale
  - wrong UI after row 100

#### Analysis records pages

- faculty, department, and university records endpoints returned full arrays
- frontend records screen filtered/sliced locally
- risk:
  - unbounded payload growth
  - slow screen-1 loads
  - memory waste on client and server

#### Open-ended comments flow

- template-detail payload carried full nested response arrays
- modal flattened and paginated locally
- parent payload shape, not modal footer alone, was hotspot

#### Super-admin registration `in_review`

- backend list endpoint paginated
- frontend `in_review` flow fetched all pages for two statuses, merged/filtered/sorted locally
- missing backend composite filter shape caused client fan-out

#### University Setup remaining hotspots

Already improved before this plan, but still required follow-up:

- large option payloads embedded in list responses
- readiness computed live
- analysis-runs admin still did repeated page-read live count work
- no projection/read-model tables yet
- no hot/cold archival split yet

### URL/query-param findings

- dashboard route owned giant shared search object across unrelated views
- `validateSearch` cleaned known keys only; unrelated unknown keys survived
- many pages merged prior search params and preserved stale foreign keys
- view-local params leaked across screens
- cleanup behavior inconsistent

User-visible effect:

- noisy URLs
- default values stayed visible
- old params stacked across screens
- some links looked malformed/confusing even when app still worked

## Wave plan

### Wave 0: Baseline and proof

Goals:

- measure current hotspots before more mutation
- preserve recovery context
- ensure future changes are provable

Work:

- keep this living checkpoint doc updated
- capture baseline for target endpoints with seeded large data and `EXPLAIN ANALYZE`
- add minimal observability/logging instructions for target routes and queues

Target endpoints:

- `/api/v1/me/evaluations/pending`
- `/api/v1/me/evaluations/history`
- `/api/v1/evaluations/analysis/results/*/records`
- `/api/v1/evaluations/analysis/runs`
- `/api/v1/super-admin/requests`
- `/api/v1/university-admin/university-setup/enrollments`
- `/api/v1/university-admin/university-setup/subject-offerings`
- `/api/v1/university-admin/university-setup/import-sessions`

### Wave 1: URL foundation and truthful pagination

Goals:

- stop stale/junk query params from leaking across views
- fix highest-risk fake/unbounded pagination paths

Work:

- shrink dashboard URL to canonical shared keys only
- move page-local search ownership into per-view helpers/validators
- strip defaults, empty values, and foreign keys
- stop manual whole-search rewrites where possible

Targets:

- `me/evaluations` pending/history backend pagination in SQL
- student and department-head dashboard/history screens
- analysis records endpoints and screen-1 lists
- super-admin registration `in_review` backend composite filtering

### Wave 1b: Open-ended response payload split

Goals:

- remove full nested comment arrays from template-detail payload

Work:

- template-detail returns summary counts/metadata only
- new paginated detailed-comments endpoints per scope
- modal lazy-loads comments instead of receiving all comments up front

### Wave 2: Finish hot-path slimming already identified

Goals:

- complete unfinished University Setup and analysis-admin performance work

Work:

- dedicated lookup endpoints for large option sets
- backend readiness cache
- slimmer import overview paths
- reduced live-count work in analysis-runs admin

### Wave 3: Read models

Goals:

- move biggest search/list workloads off heavy join paths

Work:

- add `enrollment_listing` projection table
- move enrollment admin list/search/count to read model
- evaluate whether analysis-record history also needs read-model support after Wave 1 metrics

### Wave 4: Lifecycle and cold-path separation

Goals:

- keep hot operational data small
- move old/heavy data off default synchronous path

Work:

- explicit archival path for closed-term enrollments
- keep current/default operational views scoped to current data
- move heavy historical raw-detail/export to async artifact flow where needed
- continue retention/cleanup tightening for import and historical payloads

## Public API / contract changes

### Evaluation execution

- `GET /api/v1/me/evaluations/pending`
  - keep `page`, `page_size`
  - add server-side search param

- `GET /api/v1/me/evaluations/history`
  - keep `page`, `page_size`
  - add server-side search and term filters

### Analysis records

- `GET /api/v1/evaluations/analysis/results/{scope}/records`
  - add `page`, `page_size`, `search`, `school_year_label`, `semester`, `assessment_period`

- `GET /api/v1/evaluations/analysis/results/{scope}/open-ended-responses`
  - new paginated comments endpoint

### Registration workbench

- extend `/api/v1/super-admin/requests` to support `status=in_review`

### University Setup

- add lookup endpoints for large option sets
- keep lightweight list responses as canonical default

### URL contract

- keep only canonical shareable params in visible URL
- strip defaults and unknowns
- do not keep transient modal/form state in URL by default

## Progress Log

### 2026-04-15

- authority-doc sync updated to require `caveman:caveman` in `full` mode by default across root/scoped guides and matching principle/index docs
- Wave 0 documented and backed by `docs/runbooks/repository-scale-baseline-and-observability.md`
- Wave 1 completed in working tree:
  - `me/evaluations` pending/history pagination moved into backend contract
  - dashboard/history screens stopped local 100-row cap/slice path
  - analysis records screen-1 list pagination/filter contract moved into backend
  - super-admin registration `status=in_review` composite backend filtering added
  - canonical dashboard foreign-param stripping landed
- Wave 1 proof hardening:
  - shared dashboard-search helper unit coverage added
- Wave 1b completed in working tree:
  - template-detail open-ended questions summary-only
  - new paginated `/open-ended-responses` endpoints for faculty, department, university scopes
  - modal lazy-loads paginated comments
  - report-generation compatibility updated to use summary sentiment counts
- Wave 2 completed in working tree:
  - University Setup list endpoints default to lightweight records-only responses
  - dedicated lookup endpoints added for students / offerings / subjects / faculty option sets
  - University Setup pages now use async lookup flow
  - readiness response now uses short-TTL backend cache
  - import overview continues using stored staged-row counts
  - analysis-runs filter metadata now uses SQL `DISTINCT`
  - analysis-runs now persist `source_record_count` and use it in admin list/detail instead of recounting submissions or archive records on every page read
- ready-to-merge routine completed after stale integration expectations were corrected to match Wave 1 canonical URL behavior

### 2026-04-17

- Wave 3 completed in working tree:
  - added `enrollment_listing` projection table and Alembic backfill migration
  - switched enrollment admin list/search/count to the projection without changing response payload shape
  - kept transactional tables as source of truth and added projection refresh hooks for enrollment CRUD/import plus related display-field mutations across users, subjects, subject offerings, departments, programs, school years, and manual-signup detail updates
  - added regression coverage for projection rebuilds and cross-entity sync behavior
- performance proof captured on MySQL dev data with a dedicated Wave 3 tenant seeded to `4000` enrollments
- ready-to-merge routine re-run clean after Wave 3 changes

## Validation Ledger

### Focused proof already completed

- Wave 1 execution + registration + router search:
  - `REDIS_URL=memory:// apps/backend/.venv/bin/python -m pytest -q apps/backend/tests/api/test_me_evaluations.py apps/backend/tests/integration/super_admin/test_registration_requests.py apps/backend/tests/integration/test_evaluation_analysis_results_api.py`
    - `45 passed`
  - `npm --prefix apps/frontend run test:unit -- --run src/routes/dashboard-search.test.ts`
    - `5 passed`
  - `npm --prefix apps/frontend run test:integration -- --run src/test/role-menu-routing.test.tsx src/test/registration-management-guard.test.tsx src/test/features/super-admin/registration.requests.test.tsx`
    - `19 passed`
- Wave 1b:
  - `REDIS_URL=memory:// apps/backend/.venv/bin/python -m pytest -q apps/backend/tests/integration/test_evaluation_analysis_results_api.py`
    - `25 passed`
  - `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-results-template-detail-flow.test.tsx`
    - `4 passed`
  - `npm --prefix apps/frontend run test:unit -- --run src/features/evaluations/shared/ResultsOpenEndedResponsesModal.test.tsx`
    - `1 passed`
- Wave 2 University Setup + analysis-admin:
  - `REDIS_URL=memory:// apps/backend/.venv/bin/python -m pytest -q apps/backend/tests/api/test_university_setup_enrollments.py apps/backend/tests/api/test_university_setup_subject_offerings.py apps/backend/tests/api/test_university_setup.py`
    - `47 passed`
  - `REDIS_URL=memory:// apps/backend/.venv/bin/python -m pytest -q apps/backend/tests/integration/test_evaluation_analysis_admin_api.py apps/backend/tests/unit/test_evaluation_analysis_runs.py`
    - `21 passed`
  - `npm --prefix apps/frontend run test:unit -- --run src/features/university-setup/pages/EnrollmentsPage.test.tsx src/features/university-setup/pages/SubjectOfferingsPage.test.tsx`
    - `21 passed`
- Wave 3 enrollment read model:
  - `REDIS_URL=memory:// apps/backend/.venv/bin/python -m pytest -q apps/backend/tests/api/test_university_setup_enrollments.py`
    - `10 passed in 5.98s`
  - `REDIS_URL=memory:// apps/backend/.venv/bin/python -m pytest -q apps/backend/tests/api/test_university_setup_users.py apps/backend/tests/api/test_academic_references.py apps/backend/tests/api/test_university_setup_subject_offerings.py apps/backend/tests/integration/public/test_manual_signup.py`
    - `95 passed in 45.23s`
  - `make alembic-check`
    - passed
  - before/after proof on MySQL dev tenant `Wave3 Proof University` (`university_id=3`, `4000` enrollments):
    - old join count path: `actual time=10.8ms`
    - new projection count path: `actual time=1.11ms`
    - old join first-page list path: `actual time=17.3ms`
    - new projection first-page list path: `actual time=6.23ms`
    - serialized first-page payload bytes: old `10567`, new `10567`

### Broad gate history

- Earlier `make ci` run advanced through:
  - repo sanity
  - secret scan
  - backend format/check
  - frontend format/lint/typecheck
  - backend full suite: `809 passed`
  - frontend unit full suite: `227 passed`
- That run then failed in frontend integration on stale expectations in `src/test/evaluations/assignment-page.us1.navigation-recovery.test.tsx`
- Stale expectations were corrected to match Wave 1 canonical URL behavior
- Focused rerun after fix:
  - `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/assignment-page.us1.navigation-recovery.test.tsx`
    - `7 passed`
- `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/assignment-page.us1.workspace-kpi.test.tsx`
  - `2 passed`
- `make test-frontend-integration`
  - full 88-batch frontend integration suite passed after stale assignment KPI expectation fix
- final ready-to-merge rerun:
  - `make fmt` passed
  - `make ci` passed
    - backend full suite: `809 passed in 376.08s`
    - frontend unit suite: `227 passed`
    - frontend integration suite: full 88 batches passed
  - `npm --prefix apps/frontend run build` passed
- Wave 3 final ready-to-merge rerun:
  - `make fmt` passed
  - `make ci` passed
    - backend full suite: `810 passed in 373.41s`
    - frontend unit suite: `227 passed`
    - frontend integration suite: full `88/88` batches passed
  - `npm --prefix apps/frontend run build` passed
    - Vite production build finished in `6.02s`

### Tooling note

- `caveman:compress` was attempted for authority docs, but active environment had no `claude` CLI and no Anthropic fallback configured. Manual terse fallback was used instead for this checkpoint, while preserving the same policy meaning.

### Required merge gate

1. `make fmt`
2. `make ci`
3. `cd apps/frontend && npm run build`

### Required proof for performance waves

- before/after payload comparison
- before/after `EXPLAIN ANALYZE` on target endpoints
- evidence that fake/unbounded pagination path is removed, not only hidden

## Current Checkpoint

Current state:

- Wave 0 complete and gate-validated
- Wave 1 complete and gate-validated
- Wave 1b complete and gate-validated
- Wave 2 complete and gate-validated
- Wave 3 complete and gate-validated
- Wave 4 not started
- authority docs synced on strict caveman-full default
- ready-to-merge routine green after latest fixes
- continuation point moved to Wave 4 only

Immediate next step:

- hold Wave 4 until a new user-approved continuation starts

## Resume Here

If session interrupts:

1. Re-open this file first.
2. Confirm no newer user decision changed scope.
3. Treat Wave 3 as closed unless new edits change the `enrollment_listing` path.
4. Re-run focused validation for any new edits that touch projection sync, migrations, or enrollment list behavior.
5. Re-run merge gate if the next code change predates the last green checkpoint.
6. Start Wave 4 only after explicit approval and after this Wave 3 checkpoint still matches the worktree.

## Remaining work

### Before Wave 3

- complete

### Wave 3

- complete
- keep transactional tables as source of truth and monitor projection sync only if later Wave 4 work touches enrollment lifecycle

### Wave 4

- design hot/cold enrollment archival path
- keep current/default operational views scoped to hot data
- move heavier historical raw-detail/export to async artifact path where needed
- tighten retention/cleanup for import and historical payloads with measurable proof

## Risks and guardrails

- Broad repo-wide pagination rewrite in one pass is too risky
- Some screens need new backend shapes, not naive page params bolted onto old responses
- URL cleanup must not break valid deep links or back/forward behavior
- Large nested detail payloads must be split carefully to avoid regressing current report screens
- Read-model and archival work should follow measured proof, not guesswork
