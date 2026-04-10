# Analysis Pipeline Results And Insights Checklist

**Status:** Ready for manual QA (`IP-11` refinement pass updated on `2026-04-09`; targeted automated validation passed, manual seeded-data verification still required)

Use this checklist for the live `IP-11` results and insights wiring.

## Purpose And Scope

- Validate the faculty, department-head, and university-admin results or insights pages.
- Confirm explicit handling for success, empty, failure, and partial-result states.

## Before You Start

- `IP-9` and `IP-10` must already be complete.
- Seed and verify the shared analysis QA dataset first by following [analysis-pipeline-seed-and-checklist.md](/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/docs/manual-qa/analysis-pipeline/analysis-pipeline-seed-and-checklist.md).
- Use a backend environment with `analysis_pipeline_enabled = true`.
- Use backend responses that cover success, valid empty, request failure, and `COMPLETED/PARTIAL` warning cases.
- Start the frontend and authenticate as each required role before checking the corresponding route.

## Fixture Matrix

- At least one successful faculty result payload
- At least one successful department-head result payload
- At least one successful university-admin result payload
- At least one valid empty response
- At least one request-failure response
- At least one `COMPLETED/PARTIAL` warning response
- Faculty account: `uclm.luis.ramirez` / `Teach3rs!`
- Department-head account: `uclm.carmen.flores` / `LeadTeam6!`
- University-admin account: `uclm.helen.bautista` / `AdminWork7!` with pin `482915`

## Automated Validation Already Recorded

- `npm --prefix apps/frontend run test:unit -- --run src/features/evaluations/faculty/FacultyEvaluationInsightsPage.test.tsx src/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage.test.tsx src/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage.test.tsx` passed on `2026-04-09`.
- `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-results-records-overview-flow.test.tsx src/test/evaluations/analysis-results-template-detail-flow.test.tsx` passed on `2026-04-09`.
- `apps/backend/.venv/bin/python -m pytest -q apps/backend/tests/integration/test_evaluation_analysis_results_api.py` passed on `2026-04-09`.
- `npm --prefix apps/frontend run build` passed on `2026-04-09`.

## Checklist

1. Sign in as a faculty user and open `/faculty/dashboard`.
   Expected result: the home dashboard renders real faculty result data, uses the selected evaluator source to refetch backend data, shows normalized scores as percentages, and surfaces explicit loading, empty, failure, and partial-run warning states instead of placeholder charts or silent fallback arrays.
2. Still as faculty, open `/faculty/dashboard?view=evaluation_insights`.
   Expected result: the insights page renders real detail rows, opens the Reports Center using the selected source and timeframe context, and keeps a valid empty response distinct from a request failure.
3. Sign in as a department-head user and open `/department-head/dashboard`.
   Expected result: the home dashboard defaults to the department aggregate, allows switching between `Department` and `Self`, and each scope renders only the fields valid for that backend contract.
4. Still as department head, open `/department-head/dashboard?view=evaluation_insights`.
   Expected result: switching between `Department` and `Self` changes both summary and detail queries cleanly, self scope shows subject and qualitative rows, department scope shows faculty aggregate rows, and no stale data leaks between scopes.
5. Sign in as a university-admin user and open `/university-admin/dashboard`.
   Expected result: the home dashboard renders university aggregates plus department rollups, department filtering uses backend department ids directly, and selected department metrics update without relying on placeholder local keys.
6. Still as university admin, open `/university-admin/dashboard?view=evaluation_insights`.
   Expected result: the insights page stays at the department aggregate boundary, shows department detail rows only, and does not expose faculty-level qualitative or subject detail.
7. On each role-specific page, exercise one success case, one valid empty case, one request failure, and one `COMPLETED/PARTIAL` warning case if your environment can seed them.
   Expected result: empty responses show explicit empty-state messaging, failures show explicit request-failure messaging with any request id returned, and partial runs show the warning state without collapsing into generic success or failure UI.
8. Open the role menus while checking the pages above.
   Expected result: the university-admin menu exposes `Analysis Runs` under Evaluation Management, while AI Suggestions pages remain unchanged and out of scope for the analysis results wiring.
9. On Screen 1 for each role, type into `Search evaluation results`.
   Expected result: the shared `Reset filters` button is always present, stays disabled until search or any Screen 1 filter changes, clears search plus all active filters, resets pagination to page 1, and returning from Screen 2 preserves the prior Screen 1 state until the user resets it.
10. On Screen 2 for faculty, department head, and university admin, inspect the KPI row and comparison row.
    Expected result: the header does not repeat academic timeframe metadata, the Academic Term KPI renders the available timeframe fragments inline, redundant score tiles are gone from comparison rows, and any university-scope department chart scrolls horizontally instead of overflowing.
11. On Screen 2, verify feedback behavior for each applicable scope.
    Expected result: faculty and department-head self scope show `Student Feedback` plus `Department Head Remark` only when a non-self-authored department-head remark exists; department-head department scope and university-admin department scope show one `Overall Feedback` card; all feedback cards use `All`, `Positive`, `Neutral`, and `Negative` tabs with exactly two items per page.
12. On Screen 2, inspect `Criteria Breakdown`.
    Expected result: the old source switcher is gone, Criteria Breakdown sits in its own full-width row, and all grouped criteria render in one continuous combined view with visible group separation and no extra pager between the original template groups.
13. As university admin on Screen 2, switch to `Department` scope without picking a department and click `View Detailed Results`.
    Expected result: navigation to Screen 3 succeeds, Screen 3 shows the department selector inside the controls row, and the content area prompts the user to choose a department without sending them back to Screen 2.
14. Still as university admin on Screen 3, choose a department from the controls row.
    Expected result: the selected department loads in place, the selection persists in the Screen 3 filter state, and the resulting report reflects department-scoped data.
15. On Screen 3 for each role, inspect the header and controls row, then change `Evaluation Source` where applicable.
    Expected result: the role or scope label is plain text above the entity name, respondents appear at the upper-right of the header, the `Rating Scale Legend` remains in the upper layer, `Evaluation Source` is a dropdown, controls are centered, and the control order is `Evaluation Source`, then `Scope` when applicable, then any spawned `Subject` or `Department` selector on the same row.
16. On Screen 3 for any role, inspect one open-ended question and then open the detailed comments modal.
    Expected result: the base page shows the `Open-Ended Questions` summary table with question text, positive or neutral or negative counts, the qualitative score, the verdict, and the `Comment Rating Average` row instead of inline comment previews; `View Detailed Comments` opens a larger shared modal with shared table pagination, question and sentiment filters, and only one close control, and using the modal does not trigger another template-detail fetch.
17. On Screen 3 for every role, inspect criteria scores and the summary footer.
    Expected result: native template scores show `value / scale_max`, qualitative summaries show `value / 1.0`, the footer uses one table-style summary instead of three cards, keeps `Overall Quantitative Score`, `Overall Qualitative Score`, and `Overall Evaluation Score`, shows the `60%` and `40%` weights inline with the first two titles, keeps only the dominant sentiment as the qualitative supporting detail, removes redundant `Overall` or explanatory subtitle text from the footer rows, keeps verdict labels and legend colors aligned, and uses the `Template` label rather than `Section`.

## Optional API Spot Checks

- Confirm the faculty, department-head, and university summary surfaces match the corresponding `.../summary` endpoints after evaluator-source changes and timeframe selection changes.
- Confirm the insights pages match the corresponding `.../detail` endpoints after scope changes, timeframe changes, or refetches.

## Known Exclusions

- AI Suggestions pages
- Backend contract redesign

## Evidence To Record

- Exact routes and roles verified.
- Which success, empty, failure, and partial-run cases were exercised per role.
- Whether evaluator-source and department filters mapped to the expected backend requests.
- Whether the Screen 1 reset button, Screen 2 feedback tabs and self-remark
  suppression, Screen 3 upper legend placement, detailed-comments modal, and university-admin
  department-scope prompt behaved as specified.
- Exact frontend integration test command and result.
- Build command result.
