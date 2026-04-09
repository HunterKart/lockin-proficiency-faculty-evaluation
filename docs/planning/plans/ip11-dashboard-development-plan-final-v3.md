# Dashboard Module — Development Plan

**Phase:** IP-11 (Extended Scope)
**Module:** Evaluation Analysis Dashboard — Faculty, Department Head, University Admin
**Status:** Completed
**Last Updated:** 2026-04-08

---

## 1. Overview

This document is the authoritative source of truth for the full development of the
Dashboard module across all three roles: Faculty, Department Head, and University
Admin. It governs the audit, restoration, development, and validation of the module
under the extended scope of IP-11.

The Dashboard was already implemented in the frontend with client-approved designs,
working visualizations, and mock/static data. IP-11 introduced severe regressions by
replacing the approved UI/UX entirely while wiring live data. This plan corrects that
regression by restoring the approved design from commit `da5e390ab3d5cf81e41458f51c0e975cbbb1acfc`
and then properly wiring live data from the analysis pipeline into the preserved
implementation. Commit `da5e390ab3d5cf81e41458f51c0e975cbbb1acfc` is the last
known frontend state containing the desired Dashboard and Evaluation Results UI/UX,
flows, and mock-backed structure. Commit `d2989c2802da6b3f62b9011d82c80ce85fd4507b`
represents the IP-11 implementation-complete state that caused the major frontend
regressions for these two modules and must be treated as the regressed comparison
point, not the visual source of truth.

This document is updated by the agent at the close of every execution session. It is
also the checkpoint record — no phase transition occurs without a human review stop
and explicit continuation instruction.

Current execution note:

- The restoration and live-wiring tranche was completed on `2026-04-07`.
- Regression hardening for KPI scaling, retained filter loading, trend chart completion,
  low-signal keyword filtering, Gemini fallback observability, and documentation sync
  was completed on `2026-04-08`.
- Final dashboard polish and automated manual-QA extensions were completed on `2026-04-08`:
  the redundant empty-state subtitle was removed, seeded period-label integrity was
  restored for Select Period filters, filter widths were widened to prevent clipped
  values, the one-point trend notice became dismissible, and the dashboard QA runner
  now emits period labels and response sentiment counts in both human-readable and
  JSON report modes.
- The dashboard manual-QA seed follow-up completed on `2026-04-08`: the response-level
  sentiment skew was caused by overly mild low-score seed text and high floor Likert
  baselines, not by a broken primary sentiment model. The seed corpus now exercises
  positive, neutral, and negative response labels directly, and the realistic Docker
  verification path now persists all three labels through the primary model as expected.
- Final dashboard closure work completed on `2026-04-08`: the trend tooltip now
  distinguishes first-recorded history from hidden prior history outside the
  visible chart window, Department Head self scope is now covered by the realistic
  manual-QA seed through department heads who also carry faculty evaluatee data,
  and the dashboard docs plus deferred-module scaffolds were finalized.
- Human sign-off is still pending even though implementation and validation for this
  module are complete.

---

## 2. Locked Design Decisions

These decisions are frozen. No deviation is permitted during execution. Any required
change must be explicitly recorded here with rationale and date before being acted upon.

### 2.1 Dashboard structure — four layers, all roles

All three roles share the same four-layer structure. Differences between roles are
confined to data controls and data scope, not layout or component composition.

- **Layer 1 — Data controls**
- **Layer 2 — KPI Cards**
- **Layer 3 — Graphical center (tabbed)**
- **Layer 4 — Strengths & Concerns + Sentiment Word Cloud**

### 2.2 Layer 1 — Data controls per role

**Faculty:** No scope controls. Time controls only — current/latest period (default)
or select period (unlocks academic year, semester, and assessment period filters
as cascading-optional; academic year alone or academic year + semester are valid
selections without requiring all three). Assessment period is constrained to the
system's locked values only: `Midterm` or `Finals`.

**Department Head:** Scope controls for Self or Department. Time controls same as
Faculty. Self scope shows the department head's own faculty-level results. Department
scope shows department-level aggregated results. Assessment period is constrained to
`Midterm` or `Finals`.

**University Admin:** Scope controls for University or specific Department. Selecting
specific Department reveals an additional department selector showing all available
departments within the university. Time controls same as above. Assessment period is
constrained to `Midterm` or `Finals`.

### 2.3 Layer 2 — KPI Cards (all roles, four cards)

All four cards are present for all roles. Data values depend on active scope and time
controls.

**(a) Overall Evaluation Score**
Normalized composite score on a 0–100 scale. Not a percentage. Displays the combined
quantitative and qualitative score for the active scope and period.

**(b) Change from Previous Term**
Displays the absolute score difference against the previous academic year + semester.
Format: `+10` or `−8` as a raw numeric delta against the same 0–100 scale. Never
displayed as a percentage. If no prior term exists: display "No prior term" as a
placeholder. The comparison anchors on academic year + semester, not individual
assessment period. In select-period mode, "previous" is relative to the selected
period's immediate predecessor academic year + semester, not to the current active
term. This card does **not** compute a semester rollup. For each academic year +
semester point, it uses the score for the active or selected assessment period within
that term. If no assessment period is explicitly selected, it uses the latest
completed assessment period available for that term — `Finals` if present; otherwise
`Midterm`. The same resolution rule applies to both the current point and the
comparison point.

**(c) Feedback Tone**
Derived from the sentiment distribution (positive, neutral, negative response counts)
using the following confirmed thresholds:

- **Dominantly Positive** — positive share ≥ 65%
- **Mixed, leaning positive** — positive is the largest group and positive share ≥ 50%
  but < 65%
- **Mostly Neutral** — neutral is the largest group, or no single sentiment reaches 50%
- **Mixed, leaning negative** — negative is the largest group and negative share ≥ 50%
  but < 65%
- **Mostly Negative** — negative share ≥ 65%

This verdict is computed on the frontend from sentiment counts returned by the API.
Not pre-computed by the pipeline.

**(d) Response Count**
Total number of evaluation responses received for the active scope and period. At
department scope this means all responses across all faculty in that department for
the selected period. At university scope this means all responses institution-wide
for the selected period.

### 2.4 Layer 3 — Graphical center (tabbed, all roles)

Two tabs. Default is Performance Trends.

**Performance Trends (line chart)**

- X-axis: academic year + semester combinations (each unique pairing = one data point)
- Y-axis: overall evaluation score (0–100 scale)
- Window: minimum valid trend = 2, maximum 8 academic year + semester data points
- Single data point: still renders, with a subtle inline message stating insufficient
  history makes the trend unreliable at this time
- Two or more data points: render the trend line normally and remove the insufficient
  history note
- If a user selects a specific past period, that selected academic year + semester is
  the anchor/latest point of the chart window rather than always using the
  chronologically latest available term
- The chart does **not** compute semester rollups. For each academic year + semester
  point, it uses the score for the active or selected assessment period within that
  term. If no assessment period is explicitly selected, it uses the latest completed
  assessment period available for that term — `Finals` if present; otherwise
  `Midterm`
- Affected by active scope and time controls

**Sentiment Breakdown (bar chart)**

- Three bars only: Positive, Neutral, Negative — in that order left to right
- X-axis: sentiment category labels
- Y-axis: number of responses
- At department scope, counts are aggregated across all faculty in the department for
  the active period. At university scope, counts are aggregated across all departments
  in the institution for the active period
- Affected by active scope and time controls

### 2.5 Layer 4 — Strengths & Concerns and Sentiment Word Cloud

**Strengths & Concerns card (left)**
Two sections within the card: top section shows top 3 highest-scoring criteria
(Strengths), bottom section shows top 3 lowest-scoring criteria (Concerns).
Criterion averages are sourced from:

- Faculty/Department Head Self scope: faculty-level criterion averages
- Department Head Department scope: department-level criterion averages
- University Admin University scope: university-level criterion averages
- University Admin specific Department scope: that department's criterion averages

Form builder enforces a minimum of 3 criteria. If exactly 3 criteria exist, overlap
between Strengths and Concerns is permitted; no deduplication or artificial spread
rule is applied.

**Sentiment Word Cloud card (right)**
Word cloud of extracted keywords and keyphrases labeled by sentiment. Display cap:
20–40 keywords per filter selection. Ranking: KeyBERT relevance score as primary
signal, frequency across responses as secondary signal.

Filter control within the card:

- Overall (default) — top keywords/keyphrases selected from a combined pool across
  all sentiment categories, ranked without enforcing per-sentiment quotas
- Positive only
- Neutral only
- Negative only

At department and university scope, keywords are aggregated from all faculty within
that scope. In Overall view, the returned keywords retain their underlying sentiment
labels for display.

### 2.6 University Admin specific department scope

When a university admin selects a specific department, the dashboard mirrors the
department head's Department scope layout and behavior exactly. Only the data
differs — the scope is the selected department, not the university admin's own
department.

### 2.7 Skills required throughout

`$intent-guard` must be used for the shared audit and artifact-review pass.
`$frontend-design` and `$uncodixfy` must be leveraged for all frontend work,
code quality assessment, and resolution of any issues found during development
or validation.

---

## 3. Scope Boundaries

### In scope

- Full restoration of the approved Dashboard UI/UX from commit `da5e390` for all
  three roles
- Surgical re-application of safe IP-11 wiring changes identified in the audit
- Full live data wiring for all four layers across all three roles
- Feedback Tone threshold logic implementation on the frontend
- Change from Previous Term absolute delta implementation
- Word cloud keyword ranking logic
- Cascading-optional time filter behavior

### Deferred

- Reports Center — awaits dedicated backend report/export contracts
- AI Suggestions — awaits separate contract and implementation planning
- Cross-period aggregated scores (full academic year or semester rollups)
- Performance Trends historical data beyond 8 academic year + semester points

### Must not be touched

- Backend pipeline logic from IP-1 through IP-10
- Any prior phase's test suite
- Production activation — remains disabled pending CP-12 resolution

---

## 4. Repository Authorities

The agent must read these files before taking any action in any phase:

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `apps/frontend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-codebase-audit.md`
- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`
- `docs/planning/plans/analysis_pipeline_feature_spec.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- `docs/manual-qa/analysis-pipeline/analysis-pipeline-results-and-insights-checklist.md`

### 4.1 Source hierarchy and commit anchors

- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md` is the **authoritative**
  analysis-pipeline feature specification and the primary functional source of truth
  for pipeline behavior, result semantics, warning behavior, and supported data
  granularity.
- `docs/planning/plans/analysis_pipeline_feature_spec.md` is the **older** feature
  specification. It must be read only for contextual background and historical
  rationale. It must **not** be treated as the latest or controlling source wherever
  it differs from v2.
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
  provides the broader analysis-pipeline development plan and the implementation
  context for why these dashboard-facing modules re-enter IP-11 work after the
  regression.
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-codebase-audit.md` is the
  shared Phase 1 audit authority for this plan and the paired Evaluation Results
  plan. It compares the approved frontend baseline against the regressed frontend
  implementation commit and reconciles those findings against the current branch
  head.
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
  provides the current execution/progress context for the analysis pipeline and must
  be checked before making assumptions about completed or pending work.
- Commit `da5e390ab3d5cf81e41458f51c0e975cbbb1acfc` is the last known frontend state
  containing the desired Dashboard and Evaluation Results implementations, UI/UX,
  flows, and mock-backed baseline. Restore from this commit first and preserve its
  structure unless this plan explicitly states otherwise.
- Commit `d2989c2802da6b3f62b9011d82c80ce85fd4507b` is the commit that completed the
  earlier IP-11 implementation pass but also caused the major regressions by deleting
  or replacing the approved frontend implementations for these two modules. Audit it
  as the regressed comparison point, not as the visual or interaction baseline.
- Commit `a9d417aeb31376cf0f275c837a72944651aa2c0d` is the current branch head. It
  adds this plan, the paired Evaluation Results plan, and package-lock churn on top
  of the regressed frontend implementation. Treat it as current branch truth, not as
  the regression comparison point.

### 4.2 Shared audit and contract dependency note

- Phase 1 for this plan consumes the shared audit in
  `docs/planning/plans/analysis-pipeline/analysis-pipeline-codebase-audit.md`.
  Do not recreate a conflicting standalone audit.
- The shared audit is authoritative on which IP-11 wiring changes are safe to carry
  forward, which are entangled with the regressed UI, and which backend contracts are
  still missing.
- The shared backend prerequisite tranche is mandatory before any Phase 3 live wiring
  begins. It adds additive `records`, `dashboard`, `overview`, and `template-detail`
  contracts under the existing analysis-results route family while keeping the
  current `summary` and `detail` endpoints stable.
- Layer 2 through Layer 4 must not assume the current IP-10/IP-11 contracts already
  provide multi-period trend history, previous-term deltas, response-count KPIs, or
  department/university sentiment and keyword collections unless that shared backend
  prerequisite tranche says they now exist.
- Dashboard live wiring must use the shared `dashboard` contract family for the
  resolved scope/filter state rather than stretching the current `summary` or
  `detail` endpoints to cover missing trend, delta, response-count, or non-faculty
  sentiment and keyword behavior.

---

## 5. Constraints

- **No subagents.** Execute entirely within the session.
- **Required skills:** `$intent-guard`, `$frontend-design`, and `$uncodixfy`
  throughout the full audit and delivery cycle.
- **Human-in-the-loop:** Hard stops are mandatory. Do not proceed past a stop point
  without explicit continuation instruction from the human.
- **Read-only phases are strictly read-only.** The audit phase produces a report only.
  No file changes of any kind during audit.
- **Restoration before wiring.** No live data wiring begins until the restoration is
  confirmed stable and human-reviewed, and the shared backend prerequisite tranche is
  landed and validated.
- **Layer-by-layer development.** Each layer is completed, validated, and
  human-reviewed before the next layer begins.
- **Do not enable production** under any circumstance during this work.

---

## 6. Phase 1 — Audit

### Objective

Produce a structured, read-only diff report comparing the Dashboard module files at
commit `da5e390ab3d5cf81e41458f51c0e975cbbb1acfc` (approved design, mock data) against
the regressed frontend implementation commit
`d2989c2802da6b3f62b9011d82c80ce85fd4507b`, then interpret those findings against the
current branch head `a9d417aeb31376cf0f275c837a72944651aa2c0d` through the shared
codebase audit.

### What to audit

Scope the diff strictly to Dashboard-related frontend files across all three roles.
Do not inspect Evaluation Results, Reports Center, AI Suggestions, or any backend
files during this phase.

For each changed file, produce a structured finding covering:

1. **Destroyed or replaced** — components, visualizations, layouts, or interactions
   that existed in `da5e390` and were removed or fundamentally replaced in `d2989c2`
2. **Structurally changed** — components that still exist but were significantly
   altered in structure, props, or behavior
3. **Wiring added** — IP-11 data wiring changes that are safe to carry forward because
   they do not alter the UI/UX structure
4. **Wiring entangled** — IP-11 data wiring changes that are coupled to structural
   changes and cannot be carried forward without untangling

### Output required

A structured audit report covering all four finding categories per file. The shared
audit document at `docs/planning/plans/analysis-pipeline/analysis-pipeline-codebase-audit.md`
is the authoritative artifact. The report
must conclude with:

- A complete list of files to be restored from `da5e390`
- A complete list of IP-11 wiring changes confirmed safe to re-apply after restoration
- A complete list of IP-11 wiring changes that must be discarded or re-implemented
  cleanly against the restored UI

### Completion criteria

Audit report is produced. No files have been changed.

> ⛔ **HARD STOP — Phase 1 complete.**
> Do not proceed to Phase 2 until the human has reviewed the audit report and issued
> an explicit continuation instruction.

---

## 7. Phase 2 — Restoration

### Objective

Restore the Dashboard module's frontend files to the approved design state from
`da5e390`, then surgically re-apply only the IP-11 wiring changes confirmed safe in
the Phase 1 audit report.

### Execution steps

1. Restore all Dashboard-related files identified in the audit from commit `da5e390`
2. Confirm the restored state builds without errors (`npm --prefix apps/frontend run build`)
3. Confirm the restored state renders correctly — no broken imports, missing
   components, or runtime errors
4. Re-apply only the safe wiring changes from the confirmed list in the audit report,
   one change at a time
5. After each safe wiring change is re-applied, confirm the build still passes
6. Apply `$frontend-design` and `$uncodixfy` to confirm code quality of the
   restored + re-applied state

### Completion criteria

- All Dashboard files restored from `da5e390`
- All confirmed-safe IP-11 wiring changes re-applied
- Frontend build passes
- No broken imports, missing components, or runtime errors
- Code quality verified

> ⛔ **HARD STOP — Phase 2 complete.**
> Do not proceed to Phase 3 until the human has reviewed the restoration and issued
> an explicit continuation instruction.

---

## 8. Phase 3 — Development

Development proceeds layer by layer. Each layer has a hard stop before the next
begins. Within each layer, all three roles are wired together before the stop.

**Precondition:** The shared backend prerequisite tranche defined in Section 4.2 is
already implemented and validated. Dashboard live work in this phase consumes that
shared `dashboard` contract family plus any associated selector data it exposes.

### Layer 1 — Data controls

**Objective:** Wire all scope and time filter controls to the shared backend
prerequisite tranche and ensure filter state correctly propagates to all downstream
components in the dashboard.

**Cross-cutting requirement for all roles:** If the selected/displayed period's
`pipeline_run` state is anything other than `COMPLETED`, render the visible
incomplete-results warning indicator required by the analysis pipeline spec. For
**University Admin** only, the indicator links to the pipeline run management page.
For **Faculty** and **Department Head**, show the generic advisory message without
the admin link.

**Faculty:**

- Time controls (current/latest default, select period mode) connected to live
  period data from the API
- Assessment period values are constrained to `Midterm` and `Finals` only
- Cascading-optional filter behavior: academic year alone is a valid selection;
  academic year + semester is a valid selection; all three (+ assessment period)
  is a valid selection
- Filter state drives all subsequent layer data fetches

**Department Head:**

- Scope control (Self / Department) connected and functional
- Time controls same as Faculty
- Assessment period values are constrained to `Midterm` and `Finals` only
- Scope state and time state combined drive all downstream data fetches

**University Admin:**

- Scope control (University / specific Department) connected and functional
- Specific Department selection reveals department selector populated from live
  department data
- Time controls same as above
- Assessment period values are constrained to `Midterm` and `Finals` only
- All combined drive downstream data fetches

**Acceptance criteria:**

- All filter controls reflect live data (period list, department list)
- Assessment period controls only expose `Midterm` and `Finals`
- Incomplete-results warning indicator renders correctly whenever `pipeline_run` is
  not `COMPLETED`
- Changing any filter updates all four layers correctly
- Cascading-optional time filters work — partial selections are valid
- No filter change causes an unhandled error state
- Frontend build passes (`npm --prefix apps/frontend run build`) at the end of this
  layer before the hard stop

> ⛔ **HARD STOP — Layer 1 complete.**
> Do not proceed to Layer 2 until human review and explicit continuation.

---

### Layer 2 — KPI Cards

**Objective:** Wire all four KPI cards to live API data. Implement Feedback Tone
threshold logic and Change from Previous Term absolute delta on the frontend.

**Overall Evaluation Score:**

- Connected to live composite score from the shared dashboard contract for the active
  scope and filter state
- Displays on 0–100 scale, never as a percentage

**Change from Previous Term:**

- Computes absolute delta: current point score minus previous academic year +
  semester point score
- In select-period mode, compares against that selected period's immediate
  predecessor academic year + semester
- Does **not** compute semester rollups
- For each academic year + semester point, uses the score for the active or
  selected assessment period within that term
- If no assessment period is explicitly selected, uses the latest completed
  assessment period available for that term — `Finals` if present; otherwise
  `Midterm`
- Applies the same assessment-period resolution rule to both the current point and
  the comparison point
- Displays as `+N` or `−N` on the same 0–100 scale
- Displays "No prior term" placeholder when no prior academic year + semester
  result exists
- Never displays a percentage

**Feedback Tone:**

- Computed on the frontend from sentiment distribution counts returned by the API
- Applies confirmed thresholds (Section 2.3c) to derive the five-verdict label
- Logic is encapsulated in a shared utility function usable across all roles

**Response Count:**

- Connected to live response count from the shared dashboard contract for the active
  scope and filter state
- Department scope = total responses across all faculty in the department for the
  selected period
- University scope = total responses across all departments in the institution for
  the selected period
- Reflects active scope and time filter state

**Acceptance criteria:**

- All four KPI cards display live data
- Feedback Tone verdict is correctly derived from thresholds for all five cases
- Change from Previous Term shows absolute delta, never a percentage
- "No prior term" renders correctly when applicable
- All cards update correctly when scope or time filters change
- Frontend build passes (`npm --prefix apps/frontend run build`) at the end of this
  layer before the hard stop

> ⛔ **HARD STOP — Layer 2 complete.**
> Do not proceed to Layer 3 until human review and explicit continuation.

---

### Layer 3 — Graphical center

**Objective:** Wire both tabbed charts to live data. Implement Performance Trends
time window logic and single-point insufficient history message.

**Performance Trends (line chart):**

- Connected to live historical score data per academic year + semester combination
- Window: fetch up to 8 academic year + semester data points, with 2 as the minimum
  valid trend-line threshold
- Each data point represents one academic year + semester, not individual
  assessment periods
- Does **not** compute semester rollups
- For each academic year + semester point, uses the score for the active or
  selected assessment period within that term
- If no assessment period is explicitly selected, uses the latest completed
  assessment period available for that term — `Finals` if present; otherwise
  `Midterm`
- If only one data point is available: chart still renders with a subtle inline
  message — "Not enough history to show a reliable trend yet"
- If 2 or more data points are available: render the trend line normally and remove
  the insufficient-history message
- In select-period mode, the chosen academic year + semester is the anchor/latest
  point of the returned chart window
- Chart updates when scope or time filter changes

**Sentiment Breakdown (bar chart):**

- Three bars: Positive, Neutral, Negative — in fixed left-to-right order
- Y-axis shows response counts
- Connected to live sentiment distribution from the shared dashboard contract for the
  active scope and filter state
- Department scope aggregates counts across all faculty in the department
- University scope aggregates counts across all departments in the institution
- Updates when scope or time filters change

**Acceptance criteria:**

- Both charts display live data
- Performance Trends renders correctly for 1 through 8 data points
- Insufficient history message appears correctly for the single-point case only
- Trend line appears normally once at least 2 data points are available
- Select-period mode correctly anchors the chart window to the chosen period
- Sentiment Breakdown shows exactly three bars in the correct order
- Both charts update correctly on filter change
- Frontend build passes (`npm --prefix apps/frontend run build`) at the end of this
  layer before the hard stop

> ⛔ **HARD STOP — Layer 3 complete.**
> Do not proceed to Layer 4 until human review and explicit continuation.

---

### Layer 4 — Strengths & Concerns and Sentiment Word Cloud

**Objective:** Wire both bottom-layer components to live data. Implement word cloud
keyword ranking and filter logic.

**Strengths & Concerns:**

- Top 3 highest-scoring criteria and top 3 lowest-scoring criteria sourced from live
  criterion-level averages at the appropriate scope
- Faculty and Self scope: faculty-level criterion averages
- Department Head Department scope: department-level criterion averages
- University Admin University scope: university-level criterion averages
- University Admin specific Department scope: selected department's criterion averages
- If exactly 3 criteria exist, overlap between the top-3 and bottom-3 lists is
  permitted; do not artificially deduplicate
- Updates correctly on scope and time filter change

**Sentiment Word Cloud:**

- Keywords sourced from live extracted keyphrase data at the appropriate scope
- Ranking: KeyBERT relevance score primary, frequency secondary
- Display cap: 20–40 keywords per filter selection
- Four filter states: Overall (default), Positive only, Neutral only, Negative only
- Overall view selects the top keywords/keyphrases from one combined pool across all
  sentiment categories, with no enforced per-sentiment quota
- At department and university scope: keywords are aggregated from all faculty
  within that scope
- Overall view retains each keyword's underlying sentiment label for display
- Updates correctly on scope, time, and word cloud filter change

**Acceptance criteria:**

- Both components display live data
- Strengths & Concerns shows correct top 3 and bottom 3 at all scope levels
- Overlap is handled as specified when only 3 criteria exist
- Word cloud respects 20–40 keyword cap
- Word cloud filter correctly switches between overall and sentiment-specific views
- Overall word-cloud mode uses a single combined ranked pool across sentiments
- Both components update correctly on filter change
- Frontend build passes (`npm --prefix apps/frontend run build`) at the end of this
  layer before the hard stop

> ⛔ **HARD STOP — Layer 4 complete.**
> Do not proceed to Phase 4 until human review and explicit continuation.

---

## 9. Phase 4 — Validation

### Objective

Conduct a rigorous, manual-equivalent QA validation of the fully wired Dashboard
module across all three roles.

### Constraints

No subagents. Leverage `$frontend-design` and `$uncodixfy` throughout.

### What to validate

1. **Design fidelity** — confirm the restored and wired Dashboard matches the
   approved design from `da5e390` exactly. No component, visualization, layout, or
   interaction from the approved design may be missing or altered.

2. **Data correctness** — confirm all live data is accurate relative to the active
   scope, time, and filter state at each layer for each role.

3. **Filter behavior** — confirm all filter controls correctly constrain data fetches
   and that cascading-optional time filters behave correctly for all valid partial
   selections.

4. **Feedback Tone logic** — confirm all five verdict cases produce the correct label
   against the confirmed thresholds.

5. **Change from Previous Term** — confirm the absolute delta displays correctly,
   the "No prior term" placeholder renders when applicable, and no percentage value
   appears anywhere.

6. **Role boundary integrity** — confirm each role sees only the data they are
   scoped to and that scope controls enforce the correct data visibility.

7. **Edge and error states** — confirm loading, empty, error, and incomplete-result
   warning states all render correctly with live data.

8. **End-to-end integration** — confirm the Dashboard correctly reflects analysis
   pipeline output from prior phases with no regression introduced by this work.

9. **Code quality** — apply `$frontend-design` and `$uncodixfy` for a final sweep.
   Resolve any issue found — do not defer.

### Verdict

Issue a structured PASS or FAIL per validation area. Fix all failures inline before
declaring the Dashboard module complete.

> ⛔ **HARD STOP — Phase 4 complete.**
> Dashboard module is not considered done until human has reviewed the validation
> verdict and issued explicit sign-off.

---

## 10. Progress Ledger

The agent updates this section at the close of every execution session. Each entry
records what was completed, exact commands run and their outcomes, files changed,
and the current stop point awaiting human review.

| Date         | Phase                                                  | Status      | Summary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Commands & Outcomes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Files Changed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------ | ------------------------------------------------------ | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `2026-04-07` | `Phase 2 -> Phase 4 execution tranche`                 | `Completed` | `Restored the approved dashboard IA from `da5e390`, rewired all three dashboard roles to the shared backend dashboard contract family, and validated the restored role-specific flows with focused frontend tests plus build and type safety checks.`                                                                                                                                                                                                                                                                                                                                                                         | `npm --prefix apps/frontend run build` passed; `npm --prefix apps/frontend run typecheck` passed; `npm --prefix apps/frontend run test:unit -- --run src/features/evaluations/faculty/FacultyEvaluationResultsDashboard.test.tsx src/features/evaluations/department-head/DepartmentHeadEvaluationResultsDashboard.test.tsx src/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard.test.tsx` passed; `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-dashboard-pages.test.tsx src/test/evaluations/analysis-results-pages.test.tsx` passed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `apps/frontend/src/api/evaluations/analysis.ts`, `apps/frontend/src/hooks/useEvaluationAnalysis.ts`, `apps/frontend/src/features/evaluations/shared/AnalysisDashboard.tsx`, `apps/frontend/src/features/evaluations/shared/analysis-dashboard-periods.ts`, role dashboard wrappers, focused dashboard tests, and shared analysis test helpers.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `2026-04-08` | `Post-implementation regression hardening + docs sync` | `Completed` | `Fixed the remaining dashboard regressions without widening scope: dashboard KPI and trend displays now rescale normalized scores to the approved 0–100 display, dashboard period changes retain the previous snapshot during refetch, the university department picker has an explicit no-options state, the trend chart now renders the approved bar + line behavior including the one-point case, the backend keyword pipeline filters low-signal generic terms, Gemini fallback logs now expose success vs failure in Docker-visible message text, and the manual-QA dashboard runner reports persisted fallback counts.` | `npm --prefix apps/frontend run test:unit -- --run src/features/evaluations/faculty/FacultyEvaluationResultsDashboard.test.tsx src/features/evaluations/department-head/DepartmentHeadEvaluationResultsDashboard.test.tsx src/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard.test.tsx` passed; `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-dashboard-pages.test.tsx src/test/evaluations/analysis-results-pages.test.tsx` passed; `npm --prefix apps/frontend run typecheck` passed; `npm --prefix apps/frontend exec eslint src/features/evaluations/shared/AnalysisDashboard.tsx src/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard.tsx src/features/evaluations/faculty/FacultyEvaluationResultsDashboard.test.tsx src/features/evaluations/department-head/DepartmentHeadEvaluationResultsDashboard.test.tsx src/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard.test.tsx src/test/evaluations/analysis-pages.helpers.tsx src/test/evaluations/analysis-dashboard-pages.test.tsx` passed; `npm --prefix apps/frontend run build` passed; `apps/backend/.venv/bin/pytest -q apps/backend/tests/unit/test_analysis_keyphrases.py apps/backend/tests/unit/test_analysis_aggregation.py apps/backend/tests/unit/test_analysis_sentiment.py apps/backend/tests/integration/test_evaluation_analysis_keyphrases.py apps/backend/tests/integration/test_dashboard_manual_qa.py` passed (`42 passed`); `apps/backend/.venv/bin/ruff check apps/backend/app/services/evaluations/analysis_keyphrases.py apps/backend/app/services/evaluations/analysis_aggregation.py apps/backend/app/services/evaluations/analysis_sentiment.py apps/backend/app/services/evaluations/dashboard_manual_qa.py apps/backend/scripts/run_dashboard_manual_qa.py apps/backend/tests/unit/test_analysis_keyphrases.py apps/backend/tests/unit/test_analysis_aggregation.py apps/backend/tests/unit/test_analysis_sentiment.py apps/backend/tests/integration/test_evaluation_analysis_keyphrases.py apps/backend/tests/integration/test_dashboard_manual_qa.py` passed. | `apps/frontend/src/features/evaluations/shared/AnalysisDashboard.tsx`, `apps/frontend/src/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard.tsx`, `apps/frontend/src/features/evaluations/*Dashboard.test.tsx`, `apps/frontend/src/test/evaluations/analysis-pages.helpers.tsx`, `apps/frontend/src/test/evaluations/analysis-dashboard-pages.test.tsx`, `apps/backend/app/services/evaluations/analysis_keyphrases.py`, `apps/backend/app/services/evaluations/analysis_aggregation.py`, `apps/backend/app/services/evaluations/analysis_sentiment.py`, `apps/backend/app/services/evaluations/dashboard_manual_qa.py`, `apps/backend/scripts/run_dashboard_manual_qa.py`, backend keyphrase or aggregation or sentiment or manual-QA tests, this plan, the cross-phase progress ledger, `docs/evaluations/README.md`, `docs/manual-qa/dashboard-end-to-end-seed-and-checklist.md`, and the paired Evaluation Results plan dependency note.` |
| `2026-04-08` | `Final dashboard polish + automated QA extension`     | `Completed` | `Finished the approved end-stage dashboard polish without changing the locked information architecture: removed the redundant Select Period empty-state subtitle, restored seeded Academic Year and Semester metadata so realistic dashboard filters populate consistently, aligned the trend bars to the `da5e390` university-admin Evaluation Results reference, made the one-point trend notice dismissible, widened the filter controls to prevent clipped values, and extended the dashboard manual-QA runner with period-label, response-sentiment, and JSON-report coverage for automated verification.` | `npm --prefix apps/frontend run test:unit -- --run src/features/evaluations/shared/AnalysisDashboard.test.tsx src/features/evaluations/faculty/FacultyEvaluationResultsDashboard.test.tsx` passed (`9 passed`); `apps/backend/.venv/bin/pytest -q apps/backend/tests/unit/test_evaluation_analysis_runs.py apps/backend/tests/unit/test_analysis_sentiment.py apps/backend/tests/integration/test_dashboard_manual_qa.py` passed (`40 passed`); additional validation for this execution session is recorded in the final handoff and ready-to-merge routine.` | `apps/frontend/src/features/evaluations/shared/AnalysisDashboard.tsx`, `apps/frontend/src/features/evaluations/shared/AnalysisDashboard.test.tsx`, `apps/frontend/src/features/evaluations/faculty/FacultyEvaluationResultsDashboard.test.tsx`, `apps/frontend/src/features/evaluations/shared/dashboard-control-bar.ts`, `apps/backend/app/services/evaluations/analysis_runs.py`, `apps/backend/app/services/evaluations/analysis_sentiment.py`, `apps/backend/app/services/evaluations/dashboard_manual_qa.py`, `apps/backend/scripts/run_dashboard_manual_qa.py`, `apps/backend/tests/unit/test_evaluation_analysis_runs.py`, `apps/backend/tests/unit/test_analysis_sentiment.py`, `apps/backend/tests/integration/test_dashboard_manual_qa.py`, `docs/manual-qa/dashboard-end-to-end-seed-and-checklist.md`, `docs/evaluations/README.md`, and this plan.` |
| `2026-04-08` | `Tooltip delta + Department Head self coverage + docs finalization` | `Completed` | `Closed the remaining approved dashboard scope without widening the module: the Performance Trend tooltip now shows first-recorded, hidden-prior-history, or signed percentage-point delta states using additive trend metadata from the existing dashboard contract; the realistic dashboard seed now includes Department Head evaluatees by assigning seeded heads both department-head and faculty roles; the dashboard QA runner verifies Department Head self scope explicitly and reports evaluatee coverage plus scope-verification results; and the dashboard docs were finalized alongside four scaffold specs for Evaluation Results, Reports Center, Faculty Directory, and AI Suggestions.` | `apps/backend/.venv/bin/pytest -q apps/backend/tests/unit/test_evaluation_analysis_results.py apps/backend/tests/unit/test_dashboard_manual_qa.py apps/backend/tests/integration/test_dashboard_manual_qa.py` passed (`7 passed`); `npm --prefix apps/frontend run test:unit -- --run src/features/evaluations/shared/AnalysisDashboard.test.tsx src/features/evaluations/faculty/FacultyEvaluationResultsDashboard.test.tsx` passed (`12 passed`); full repo validation for this closure tranche is recorded in the final handoff.` | `apps/backend/app/schemas/evaluations/analysis_results.py`, `apps/backend/app/services/evaluations/analysis_results.py`, `apps/backend/app/services/evaluations/dashboard_manual_qa.py`, `apps/backend/scripts/run_dashboard_manual_qa.py`, `apps/backend/tests/unit/test_evaluation_analysis_results.py`, `apps/backend/tests/unit/test_dashboard_manual_qa.py`, `apps/backend/tests/integration/test_dashboard_manual_qa.py`, `apps/frontend/src/api/evaluations/analysis.ts`, `apps/frontend/src/features/evaluations/shared/AnalysisDashboard.tsx`, `apps/frontend/src/features/evaluations/shared/analysis-dashboard-visuals.ts`, `apps/frontend/src/features/evaluations/shared/AnalysisDashboard.test.tsx`, `apps/frontend/src/test/evaluations/analysis-pages.helpers.tsx`, `apps/frontend/src/test/api/evaluations.ts`, `docs/evaluations/README.md`, `docs/manual-qa/dashboard-end-to-end-seed-and-checklist.md`, `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`, `docs/README.md`, `docs/evaluations/evaluation-results-module-spec.md`, `docs/evaluations/reports-center-module-spec.md`, `docs/evaluations/faculty-directory-module-spec.md`, `docs/evaluations/ai-suggestions-module-spec.md`, and this plan.` |

---

## 11. Deferred Items

| Item                                    | Rationale                                            | Deferred To               |
| --------------------------------------- | ---------------------------------------------------- | ------------------------- |
| Reports Center live wiring              | Awaits dedicated backend report/export contracts     | Dedicated future phase    |
| AI Suggestions live wiring              | Awaits separate contract and implementation planning | Dedicated future phase    |
| Cross-period aggregated scores          | Adds backend complexity not in current contracts     | Future planning phase     |
| Performance Trends beyond 8 data points | Outside confirmed window                             | Future revision if needed |
| University Admin self dashboard scope   | Not part of the approved dashboard contract          | Future planning only      |
