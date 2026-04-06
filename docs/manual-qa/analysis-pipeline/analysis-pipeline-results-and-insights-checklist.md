# Analysis Pipeline Results And Insights Checklist

**Status:** Ready for manual QA (`IP-11` landed on `2026-04-06`; automated validation passed, manual UI verification still required)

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

- `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-results-pages.test.tsx` passed on `2026-04-06`.
- `npm --prefix apps/frontend run build` passed on `2026-04-06`.

## Checklist

1. Sign in as a faculty user and open `/faculty/dashboard`.
Expected result: the home dashboard renders real faculty result data, uses the selected evaluator source to refetch backend data, shows normalized scores as percentages, and surfaces explicit loading, empty, failure, and partial-run warning states instead of placeholder charts or silent fallback arrays.
2. Still as faculty, open `/faculty/dashboard?view=evaluation_insights`.
Expected result: the insights page renders real detail rows, opens the Reports Center using the selected source and period context, and keeps a valid empty response distinct from a request failure.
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

## Optional API Spot Checks

- Confirm the faculty, department-head, and university summary surfaces match the corresponding `.../summary` endpoints after evaluator-source changes.
- Confirm the insights pages match the corresponding `.../detail` endpoints after scope changes or refetches.

## Known Exclusions

- AI Suggestions pages
- Backend contract redesign

## Evidence To Record

- Exact routes and roles verified.
- Which success, empty, failure, and partial-run cases were exercised per role.
- Whether evaluator-source and department filters mapped to the expected backend requests.
- Exact frontend integration test command and result.
- Build command result.
