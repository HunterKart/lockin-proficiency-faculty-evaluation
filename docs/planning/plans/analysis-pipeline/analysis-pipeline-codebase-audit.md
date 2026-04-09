# Analysis Pipeline Codebase Audit

## 1. Audit posture and evidence base

This document is now an implementation-review audit, not an implementation-readiness
snapshot.

It is grounded in the current repository state:

- Current branch head: `a9d417aeb31376cf0f275c837a72944651aa2c0d`
- Approved frontend baseline for the dashboard and evaluation results modules:
  `da5e390ab3d5cf81e41458f51c0e975cbbb1acfc`
- Regressed frontend implementation commit:
  `d2989c2802da6b3f62b9011d82c80ce85fd4507b`
- Governance docs: `.specify/memory/constitution.md`, `AGENTS.md`,
  `apps/frontend/AGENTS.md`, `apps/backend/AGENTS.md`
- Current planning artifacts:
  `analysis-pipeline-development-plan.md`,
  `analysis-pipeline-implementation-progress.md`,
  `analysis_pipeline_feature_spec_v2.md`,
  `ip11-dashboard-development-plan-final-v3.md`, and
  `ip11-evaluation-results-development-plan-final-v3.md`
- Current backend and frontend code plus the current unit and integration tests

Use this audit as the shared Phase 1 authority for both:

- `docs/planning/plans/ip11-dashboard-development-plan-final-v3.md`
- `docs/planning/plans/ip11-evaluation-results-development-plan-final-v3.md`

This refresh was completed through an `intent-guard` style implementation review.
No Context7 or web lookup was required because the repository itself resolved the
material claims.

## 2. Executive summary

The backend analysis pipeline is no longer a planned gap. It is implemented across
schema, jobs, reconciliation, admin APIs, result-query APIs, frontend contract
plumbing, and automated validation. The previous version of this audit is therefore
materially stale on core repo facts.

The main remaining problem on this branch is not pipeline absence. It is frontend
regression and planning drift:

- The six role-facing dashboard and evaluation results screens were largely replaced
  in `d2989c2` by normalized-contract readers that no longer preserve the approved
  `da5e390` UI, flows, drilldowns, and page-level tests.
- The two new v3 recovery plans are directionally correct about restoring
  `da5e390`, but they currently need explicit linkage to this audit, corrected commit
  anchors, and explicit treatment of backend contracts that do not exist yet.

The recovery work should therefore be treated as two coordinated tracks:

1. Restore the approved frontend structure from `da5e390`
2. Add or revise only the backend contracts that are actually missing for that
   restored UX, instead of assuming IP-10/IP-11 already shipped them

## 3. Current branch snapshot

| Concern | Repo truth | Evidence |
| --- | --- | --- |
| Approved frontend baseline | `da5e390` is the last known commit with the desired dashboard and evaluation results UI/UX | frontend page files in that commit |
| Regressed implementation commit | `d2989c2` is the commit that rewired the six pages to normalized analysis contracts and removed their dedicated page tests | `git show --stat d2989c2` |
| Current branch head | `a9d417a` is current truth; compared to `d2989c2` it adds the two new v3 plans and a package-lock change only | `git diff --stat d2989c2 a9d417a` |
| Analysis pipeline status | IP-1 through IP-11 are marked `Completed`; IP-12 remains `Planned` | `analysis-pipeline-implementation-progress.md` |
| Frontend recovery planning status | The new dashboard and evaluation-results v3 plans were added after `d2989c2` and therefore must not describe that commit as current HEAD | `a9d417a` diff |

Practical implication:

- Use `da5e390` vs `d2989c2` as the audit diff basis for the frontend regression
- Use `a9d417a` as the current branch truth for all planning statements and links

## 4. Implemented analysis pipeline surfaces

The following pipeline surfaces are already real on this branch and must not be
described as missing:

- Persistence and schema:
  `apps/backend/app/models/evaluations_analysis.py` defines analysis runs, batches,
  quantitative accumulators, qualitative response rows, keyphrase rows, and the
  materialized faculty/subject/department/university result tables. The persisted
  qualitative row model includes `raw_text`, dual sentiment storage, fallback source
  tracking, truncation, and skip metadata.
- Migrations:
  the analysis pipeline schema is backed by checked-in Alembic revisions including
  `0035_analysis_pipeline_foundation.py`,
  `0036_analysis_quantitative_ingestion.py`, and
  `0037_analysis_subject_quantitative_intermediates.py`.
- Runtime configuration:
  `apps/backend/app/core/config.py` already carries the analysis flag, queue names,
  batch size, retry limit, primary confidence threshold, model release name,
  KeyBERT/spaCy settings, Gemini toggle, and reconciliation settings.
- Orchestration and recovery:
  `apps/backend/app/jobs/evaluations.py` creates and enqueues period-end analysis
  runs, `apps/backend/app/jobs/evaluation_analysis.py` owns run and batch execution,
  and `apps/backend/app/main.py` calls `reconcile_analysis_runs_on_startup(...)`
  during FastAPI startup.
- Admin run management:
  `apps/backend/app/api/v1/endpoints/evaluations_analysis.py` ships list/detail,
  rerun, and explicit escalation endpoints for analysis runs.
- Result-query APIs:
  `apps/backend/app/api/v1/endpoints/evaluations_analysis_results.py` ships six
  normalized result endpoints: `summary` and `detail` for `faculty`, `department`,
  and `university` scopes.
- Frontend contract plumbing:
  `apps/frontend/src/api/evaluations/analysis.ts` and
  `apps/frontend/src/hooks/useEvaluationAnalysis.ts` already wrap the current run and
  result APIs, and
  `apps/frontend/src/features/evaluations/admin/AnalysisRunManagementPage.tsx`
  already consumes the admin run-management contract.
- Test coverage:
  backend analysis tests exist under
  `apps/backend/tests/unit/test_analysis_*.py`,
  `apps/backend/tests/unit/test_evaluation_analysis_runs.py`, and the integration
  suite under `apps/backend/tests/integration/test_evaluation_analysis_*.py`.
  Frontend contract-consumption coverage exists under
  `apps/frontend/src/test/evaluations/analysis-results-pages.test.tsx` and
  `apps/frontend/src/test/evaluations/analysis-admin-run-management.test.tsx`.

This section supersedes the older audit claims that no analysis schema, jobs,
reconciliation, admin APIs, result APIs, or frontend wiring existed.

## 5. Frontend regression evidence on the current branch

The current branch content for the six affected role screens still matches the
regressed `d2989c2` implementation. The recovery plans added in `a9d417a` did not
change those six files.

### 5.1 Quantitative evidence

| Surface | `da5e390` LOC | current LOC | Primary finding |
| --- | ---: | ---: | --- |
| `FacultyEvaluationResultsDashboard.tsx` | 1099 | 145 | Bespoke dashboard replaced by generic summary cards, criterion table, sentiment list, and keyword list |
| `DepartmentHeadEvaluationResultsDashboard.tsx` | 1357 | 252 | Role-specific dashboard replaced by self/department contract reader |
| `UniversityAdminEvaluationResultsDashboard.tsx` | 1618 | 204 | University dashboard replaced by generic summary plus department rollups |
| `FacultyEvaluationInsightsPage.tsx` | 2412 | 190 | Three-step results workflow collapsed into one detail reader |
| `DepartmentHeadEvaluationInsightsPage.tsx` | 2639 | 289 | Department/self drilldown workflow collapsed into contract-based detail views |
| `UniversityAdminEvaluationInsightsPage.tsx` | 2672 | 248 | University/department results workflow collapsed into aggregate department rows |

Across those six files, the approved baseline contained 11,797 lines of role-specific
screen logic. The current branch contains 1,328 lines across the same six files.

### 5.2 Test regression evidence

`d2989c2` deleted the dedicated page tests for all six restored surfaces:

- `FacultyEvaluationResultsDashboard.test.tsx`
- `FacultyEvaluationInsightsPage.test.tsx`
- `DepartmentHeadEvaluationResultsDashboard.test.tsx`
- `DepartmentHeadEvaluationInsightsPage.test.tsx`
- `UniversityAdminEvaluationResultsDashboard.test.tsx`
- `UniversityAdminEvaluationInsightsPage.test.tsx`

The new integration tests verify API-state handling, evaluator-source mapping,
partial-run warnings, and admin run-management behavior. They do not preserve the
approved dashboard/results UI structure as the acceptance source of truth.

## 6. Module-specific regression audit

### 6.1 Dashboard module

Destroyed or replaced:

- Layer 1 role-specific control bars were removed or reduced to generic selectors.
  The approved current/select period flow, cascading time filters, and richer scope
  controls are not preserved in the current pages.
- Layer 2 KPI semantics were replaced. The current pages show overall,
  quantitative, qualitative, and low-confidence cards instead of:
  overall score, change from previous term, feedback tone, and response count.
- Layer 3 chart surfaces were removed. The approved `Performance Trends` and
  `Sentiment Breakdown` tabbed chart center built on ECharts is gone.
- Layer 4 bottom surfaces were removed. The approved `Strengths & Concerns` card and
  `Sentiment Word Cloud` no longer exist on the current pages.

Structurally changed:

- The current pages are built around generic `AnalysisMetricGrid`,
  `AnalysisSectionCard`, table/list sections, and one resolved-period envelope per
  scope. That is a different information architecture from the approved dashboards.
- `formatAnalysisNormalizedScore(...)` in
  `apps/frontend/src/features/evaluations/shared/analysis-contract.ts` currently
  renders normalized scores as percentages, which conflicts with the new dashboard
  plan's required 0-100 numeric display contract.
- Department-head and university-admin dashboards now mirror the backend envelope
  shape instead of preserving the approved role-specific layout.

Wiring added and safe to carry forward:

- `apps/frontend/src/api/evaluations/analysis.ts`
- `apps/frontend/src/hooks/useEvaluationAnalysis.ts`
- evaluator-source token mapping, request-error parsing, and run-status helpers in
  `apps/frontend/src/features/evaluations/shared/analysis-contract.ts`
- explicit loading, empty, error, and partial-run state handling patterns

Wiring entangled with the regressed UI:

- `apps/frontend/src/features/evaluations/shared/AnalysisResultSections.tsx`
- page-level direct rendering of the current summary/detail envelopes
- current percentage-based score formatting helpers and current placeholder copy
- the current simplified page-level acceptance logic in
  `apps/frontend/src/test/evaluations/analysis-results-pages.test.tsx`

### 6.2 Evaluation Results module

Destroyed or replaced:

- Screen 1 period-record tables were removed from all three roles.
- Screen 2 period-summary drilldowns were removed from all three roles.
- Screen 3 template-based detailed results/report views were removed from all three
  roles.
- Search, pagination, comments modal, export/report scaffolds, and the period-driven
  drilldown flow were removed.

Structurally changed:

- The current "insights" pages are single-screen contract readers, not the approved
  three-screen workflow.
- Faculty, department-head, and university-admin pages now expose backend-native
  subject/faculty/department rows instead of the approved template-structured result
  presentation.
- Reports Center prefill on the current pages is driven by the simplified envelope
  flow, not by the approved multi-screen navigation model.

Wiring added and safe to carry forward:

- the same API client and query-hook layer identified above
- the explicit loading/empty/error/partial-run state pattern
- `apps/frontend/src/test/evaluations/analysis-pages.helpers.tsx` for MSW fixtures
  and current-contract response builders

Wiring entangled with the regressed UI:

- all three current `*EvaluationInsightsPage.tsx` bodies
- the current `analysis-results-pages.test.tsx` assumptions for those pages
- current report-center prefill behavior as the accepted navigation model

## 7. Safe carry-forward inventory

### 7.1 Keep and reuse

- `apps/frontend/src/api/evaluations/analysis.ts`
  Keep as the current API client and type surface for shipped run/result endpoints.
- `apps/frontend/src/hooks/useEvaluationAnalysis.ts`
  Keep as the React Query wrapper layer for those endpoints.
- `apps/frontend/src/features/evaluations/admin/AnalysisRunManagementPage.tsx`
  Keep. It is a real admin surface and is outside the dashboard/results visual
  regression itself.
- `apps/frontend/src/routes/role-menu.ts`,
  `apps/frontend/src/routes/app/dashboard-view-switch.tsx`, and
  `apps/frontend/src/components/layout/RoleSidebar.tsx`
  Keep the `analysis_runs` integration and any unrelated menu plumbing.
- `apps/frontend/src/test/evaluations/analysis-pages.helpers.tsx` and
  `apps/frontend/src/test/evaluations/analysis-admin-run-management.test.tsx`
  Reuse selectively for MSW scaffolding and run-management validation.

### 7.2 Reuse selectively

- `apps/frontend/src/features/evaluations/shared/analysis-contract.ts`
  Reuse mapping and error helpers, but do not blindly keep the current score-format
  helpers or current user-facing copy.
- `apps/frontend/src/features/evaluations/shared/AnalysisSurfaceState.tsx`
  The explicit state-handling pattern is useful, but the restored screens should not
  treat this component as the layout source of truth.

### 7.3 Reimplement cleanly after restoration

- `apps/frontend/src/features/evaluations/shared/AnalysisResultSections.tsx`
- the six current role screen bodies
- the current percentage-based score display helpers
- the current simplified page-level assertions in
  `apps/frontend/src/test/evaluations/analysis-results-pages.test.tsx`

## 8. Current stable result contracts

The current IP-10 result-query layer is stable, but intentionally narrower than the
new v3 recovery plans.

- Faculty `summary`
  - one resolved-period envelope
  - summary: overall, quantitative, qualitative, score composition, dominant
    sentiment, low-confidence response count, partial fallback
  - collections: `criterion_scores`, `sentiment_distribution`, `keyword_summary`
- Faculty `detail`
  - one resolved-period envelope
  - collections: `subject_results`, `qualitative_responses`
  - qualitative rows expose analysis metadata and keyphrases, but neither original
    submission `text_value` nor analysis `raw_text`
- Department `summary`
  - one resolved-period envelope
  - summary: overall score, faculty counts, dominant sentiment, score composition
  - collections: `criterion_scores`, `faculty_results_preview`
- Department `detail`
  - one resolved-period envelope
  - collections: `faculty_results`
- University `summary`
  - one resolved-period envelope
  - summary: university score, department counts, faculty evaluated count,
    dominant sentiment, score composition
  - collections: `criterion_scores`, `department_results_preview`
- University `detail`
  - one resolved-period envelope
  - collections: `department_results`

Important boundary:

- All six current result endpoints resolve one latest-or-selected completed run via
  `period_id`.
- None of them is a multi-period list endpoint, a trend-history endpoint, or a
  template-structured report endpoint.

## 9. Contract gaps versus the new v3 recovery plans

### 9.1 Dashboard plan: already supportable

- Top/bottom criterion ranking for `Strengths & Concerns` is supportable from
  `criterion_scores` once a target period is resolved.
- Faculty-scope `Feedback Tone` is derivable from the faculty summary
  `sentiment_distribution`.
- University-scope department comparison charts are partially supportable from the
  current university detail `department_results` rows.

### 9.2 Dashboard plan: missing or partial contracts

- No multi-period history/list contract for the approved current/select period flow
  or the 2-to-8-point performance trend window
- No previous-term delta contract
- No response-count KPI contract
- No department-level or university-level `sentiment_distribution` collection
- No department-level or university-level keyword summary / word-cloud source
- No current API that supplies all dashboard layers from one resolved filter state;
  the restored dashboard will need either composed queries or follow-on contracts

### 9.3 Evaluation Results plan: already supportable in part

- Some Screen 2 comparative cards can be built by composing the current summary
  endpoints:
  faculty plus department, or department plus university.
- Faculty subject-level quantitative slices can be derived from current
  `subject_results` for one resolved period.

### 9.4 Evaluation Results plan: missing or partial contracts

- No Screen 1 results-period listing endpoint per role
- No Screen 1 contract for academic-year/semester/assessment-period record browsing
- No current result contract that exposes original submission text from
  `EvaluationSubmissionItem.text_value` for feedback or remark surfaces
- No dedicated text-bearing feedback / remark collections for Screen 2 or Screen 3
- No template-structured question/section payload for Screen 3
- No question-level aggregate or report-section contract for shared vs separate
  forms
- No current result contract that directly exposes the approved Screen 2 Student
  Feedback / Department Head Remark cards
- Subject filter options for one resolved faculty period can be approximated from
  `subject_results`, but not from the approved Screen 1 -> Screen 2 -> Screen 3
  workflow because the period-record listing contract does not exist yet

## 10. Locked follow-up decisions

### 10.1 Original submission text exposure

Current repo truth:

- original submission text is persisted on `EvaluationSubmissionItem.text_value`
  after the repository's existing submit-time trim behavior
- analysis rows persist a separate derived `raw_text` copy after preprocessing for
  sentiment and keyphrase work
- the shipped result APIs intentionally expose neither text body today
- the evaluation-results plan assumes visible student feedback and department-head
  remarks

Locked decision:

- Student Feedback, Department Head Remark, Department Remarks, and any later
  text-bearing Evaluation Results surfaces must source their body text from
  `EvaluationSubmissionItem.text_value` as persisted by the submission workflow.
- Render that text as escaped plain text and preserve author-entered line breaks.
- Do not source UI text bodies from analysis `raw_text`.
- Do not expose author names, initials, avatars, user ids, or equivalent identity
  fields. Department-level and university-level remarks remain anonymous text
  collections even when full text is shown.
- Accept that displayed original submission text can differ from the text variant
  used during sentiment analysis because the analysis pipeline preprocesses its own
  copy independently.

### 10.2 Shared backend prerequisite tranche

Locked decision:

- Add the missing dashboard and evaluation-results contracts in one shared backend
  prerequisite tranche before Layer 2-4 or Screen 1-3 live implementation proceeds.
- Keep the current `summary` and `detail` endpoints stable; add the new capability as
  additive contract groups under the existing analysis-results route family:
  `records`, `dashboard`, `overview`, and `template-detail`.
- Dashboard work must wire against the shared `dashboard` contract family rather than
  stretching the current `summary`/`detail` endpoints to cover history, deltas,
  response counts, or non-faculty sentiment and keyword gaps.
- Evaluation Results work must wire Screen 1 against `records`, Screen 2 against
  `overview`, and Screen 3 against `template-detail`.
- Text-bearing collections inside `overview` and `template-detail` must carry
  original submission text plus the analysis metadata needed by the UI, without any
  author identity fields.
- Do not solve these gaps as ad hoc one-screen exceptions; that would recreate the
  same UI/backend drift this audit is trying to eliminate.

## 11. Restoration inventories for the two v3 plans

### 11.1 Restore from `da5e390`

Dashboard module:

- `apps/frontend/src/features/evaluations/faculty/FacultyEvaluationResultsDashboard.tsx`
- `apps/frontend/src/features/evaluations/department-head/DepartmentHeadEvaluationResultsDashboard.tsx`
- `apps/frontend/src/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard.tsx`
- `apps/frontend/src/features/evaluations/faculty/FacultyEvaluationResultsDashboard.test.tsx`
- `apps/frontend/src/features/evaluations/department-head/DepartmentHeadEvaluationResultsDashboard.test.tsx`
- `apps/frontend/src/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard.test.tsx`

Evaluation Results module:

- `apps/frontend/src/features/evaluations/faculty/FacultyEvaluationInsightsPage.tsx`
- `apps/frontend/src/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage.tsx`
- `apps/frontend/src/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage.tsx`
- `apps/frontend/src/features/evaluations/faculty/FacultyEvaluationInsightsPage.test.tsx`
- `apps/frontend/src/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage.test.tsx`
- `apps/frontend/src/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage.test.tsx`

### 11.2 Keep after restoration

- `apps/frontend/src/api/evaluations/analysis.ts`
- `apps/frontend/src/hooks/useEvaluationAnalysis.ts`
- `apps/frontend/src/features/evaluations/admin/AnalysisRunManagementPage.tsx`
- analysis-run route/menu integration
- selected non-visual helpers and MSW scaffolding from the current branch

### 11.3 Reimplement cleanly against the restored UI

- the six current role screen bodies
- `apps/frontend/src/features/evaluations/shared/AnalysisResultSections.tsx`
- current percentage-based score display assumptions
- current simplified page-level test expectations for the replaced screens

## 12. Required corrections to the two v3 recovery plans

- Add explicit links to this audit and name it as the shared Phase 1 authority
- Refer to `d2989c2` as the regressed comparison commit, not as current HEAD
- Refer to `a9d417a` as the current branch head while those plans remain current
- Add `intent-guard` alongside `frontend-design` and `uncodixfy` for the shared
  audit pass
- Update the dashboard plan so Layer 2-4 work does not assume trend, response-count,
  or non-faculty sentiment/keyword contracts already exist
- Update the evaluation-results plan so it locks original submission text to
  `EvaluationSubmissionItem.text_value`, forbids UI fallback to analysis `raw_text`,
  and routes live work through the shared backend prerequisite tranche instead of the
  current IP-10 endpoints alone

## 13. Post-Implementation State — IP-11 (2026-04-08)

This section supersedes the branch-head-specific statements above for the completed
Evaluation Results tranche.

### 13.1 Final screen wiring

| Role | Screen 1 | Screen 2 | Screen 3 |
| --- | --- | --- | --- |
| Faculty | `useFacultyAnalysisRecords(...)` -> `GET /api/v1/evaluations/analysis-results/faculty/records` -> `records` | `facultyAnalysisOverviewQueryOptions(...)` -> `GET /api/v1/evaluations/analysis-results/faculty/overview` -> `overview` | `facultyAnalysisTemplateDetailQueryOptions(...)` -> `GET /api/v1/evaluations/analysis-results/faculty/template-detail` -> `template-detail` |
| Department Head | `useDepartmentAnalysisRecords(...)` -> `GET /api/v1/evaluations/analysis-results/department/records` -> `records` | `departmentAnalysisOverviewQueryOptions(...)` -> `GET /api/v1/evaluations/analysis-results/department/overview` -> `overview` | `departmentAnalysisTemplateDetailQueryOptions(...)` -> `GET /api/v1/evaluations/analysis-results/department/template-detail` -> `template-detail` |
| University Admin | `useUniversityAnalysisRecords(...)` -> `GET /api/v1/evaluations/analysis-results/university/records` -> `records` | `universityAnalysisOverviewQueryOptions(...)` -> `GET /api/v1/evaluations/analysis-results/university/overview` -> `overview` | `universityAnalysisTemplateDetailQueryOptions(...)` -> `GET /api/v1/evaluations/analysis-results/university/template-detail` -> `template-detail` |

Shared implementation result:

- Screen 2 feedback and remark surfaces now render only contract `text` fields from
  `overview`, which the backend supplies from `EvaluationSubmissionItem.text_value`.
- Screen 3 template sections and summary render only `template-detail` content; no
  Evaluation Results surface reads analysis `raw_text`.
- Feedback and remark collections remain anonymous in the frontend even when the
  backend response carries non-display metadata.

### 13.2 Necessary deviations from the pre-implementation audit

- The restored Screen 3 header keeps the approved university-name line, but it is
  sourced from authenticated `/api/v1/auth/me` profile data via a new optional
  `university_name` field instead of analysis-result payloads so the header stays
  reusable and does not widen the result contracts.
- University-admin Screen 2 composes a university-scope `overview` request alongside
  the active summary request when needed so the department selector is driven by the
  contract-owned `available_departments` metadata instead of a frontend-derived list.
- Department-head self versus department display state is preserved in the page
  controller because the current `overview` and `template-detail` scope metadata does
  not distinguish self views cleanly enough to drive the UI by itself.

### 13.3 Remaining future-tranche items

- Reports Center export wiring and the baseline detailed-comments action remain
  deferred because dedicated report/export contracts are still out of scope.
- The later `Faculty Directory` module remains a separate tranche; it can reuse the
  secured institution header pattern and the explicit contract-family wiring, but it
  was not implemented here.
