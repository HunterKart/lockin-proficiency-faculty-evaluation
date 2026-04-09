# Evaluation Results Module — Development Plan

**Phase:** IP-11 (Extended Scope)
**Module:** Evaluation Results — Faculty, Department Head, University Admin
**Status:** Completed
**Last Updated:** 2026-04-08
**Dependency:** Dashboard sign-off and explicit continuation for this Evaluation
Results tranche were supplied on `2026-04-08`, after which implementation,
validation, and documentation sync were completed in full.

---

## 1. Overview

This document is the authoritative source of truth for the full development of the
Evaluation Results module across all three roles: Faculty, Department Head, and
University Admin. It governs the audit, restoration, development, and validation of
the module under the extended scope of IP-11.

The Evaluation Results module was already implemented in the frontend across all
three screens and all three roles with client-approved designs and mock/static data.
IP-11 introduced severe regressions by replacing the approved UI/UX. This plan
corrects that regression by restoring the approved design from commit
`da5e390ab3d5cf81e41458f51c0e975cbbb1acfc` and properly developing the module to full
functionality, including the third screen which requires net-new frontend
implementation built on top of the restored mock scaffold.

This document is updated by the agent at the close of every execution session. No
phase transition occurs without a human review stop and explicit continuation
instruction. Commit `da5e390ab3d5cf81e41458f51c0e975cbbb1acfc` is the last known
frontend state containing the desired Dashboard and Evaluation Results UI/UX, flows,
and mock-backed structure. Commit `d2989c2802da6b3f62b9011d82c80ce85fd4507b`
represents the earlier IP-11 implementation-complete state that regressed these two
modules and must be treated as the regressed comparison point, not the visual source
of truth.

---

## 2. Locked Design Decisions

These decisions are frozen. No deviation is permitted during execution. Any required
change must be explicitly recorded here with rationale and date before being acted upon.

### 2.1 Module structure — three screens

The Evaluation Results module is a sequential drill-down across three screens:

- **Screen 1** — Evaluation period records table (base page)
- **Screen 2** — Period summary with visualizations (entered via eye icon on Screen 1)
- **Screen 3** — Detailed template-based results (entered via View Detailed Results
  on Screen 2)

### 2.2 Screen 1 — Search, filters, and data table

**Upper layer:** Search field keyed on academic year, semester, and assessment period.
Filter controls for academic year, semester, and assessment period as cascading-optional
(same behavior as Dashboard time controls — academic year alone or academic year +
semester are valid partial selections). Assessment period is constrained to the
system's locked values only: `Midterm` or `Finals`.

**Data table columns — Faculty:**
Academic Year | Semester | Assessment Period | Student Rating | Department Head Rating |
Overall Rating | Actions (eye icon)

**Data table columns — Department Head:**
Academic Year | Semester | Assessment Period | Overall Department Rating | Actions (eye icon)

**Data table columns — University Admin:**
Academic Year | Semester | Assessment Period | Overall University Rating | Actions (eye icon)

**Confirmed changes from current implementation:**

- "Term" column renamed to "Assessment Period"
- "View Details" button replaced with eye icon in the Actions column

For Faculty, the **Student Rating** and **Department Head Rating** columns always
remain visible. If one rating source has no available value for that record, render a
null placeholder (for example, `—`) in that cell rather than hiding the column.

Separate-form periods always mean that dedicated templates exist for **both**
evaluator types — students and department heads. "Separate" does **not** mean the
period is designed to allow only one evaluator type. A rating may still display as
null for a given record if that evaluator type produced no submitted/usable result for
that period.

Eye icon navigates to Screen 2, filtered immediately to that record's academic year,
semester, and assessment period.

### 2.3 Screen 2 — Period summary per role

Screen 2 is role-differentiated. Confirmed decisions per role follow.

**Confirmed changes applied to all roles:**

- Redundant academic year/semester/term text display removed from the upper area
- Redundant filter layer removed for Faculty (Faculty has no filter controls on
  this screen)
- "View Detailed Evaluation Results" button renamed to "View Detailed Results"

#### Faculty — Screen 2 layout (four layers)

**Layer 1 — Upper area:**
Back button (left) returns to Screen 1 using the repository's existing routing/state
conventions. "View Detailed Results" button (rightmost). No filter controls.

**Layer 2 — KPI Cards (three cards):**

- Academic Term (academic year, semester, and assessment period)
- Total Participants (total respondents across all evaluator sources)
- Overall Evaluation Score (composite score for that period)

**Layer 3 — Two cards:**

Left card: **Your Score vs Department Average**
Bar chart with two bars — faculty score (left) and department average (right). Direct
score values displayed. No dynamic verdict description text. If faculty is the only
evaluated member in their department for that period, both bars still render with a
concise explanatory note.

Right card: **Criteria Breakdown**
All evaluation criteria for that period with achieved criterion-level averages.
Filter control: combined (default), students only, department head only.
For shared-form periods: single criteria list, filter changes evaluator source scope.
For separate-form periods: separate paginated lists — student criteria as default
first page, department head criteria accessible on next page.
Filter not yet implemented in the restored frontend — this is net-new work to be
implemented in Phase 3.

**Layer 4 — Two equally-sized cards:**

Left card: **Student Feedback** — top 3 positive, neutral, and negative feedback items
from student responses. Paginated to maintain consistent card height. Shows what is
available when fewer than 3 exist in a sentiment category (no minimum enforced).
Text bodies use the original submission text stored on
`EvaluationSubmissionItem.text_value` after the repository's existing submit-time
trim behavior, rendered as escaped plain text with line breaks preserved.

Right card: **Department Head Remark** — department head remarks, paginated, not
categorized by sentiment. Supports multiple department heads if applicable. Text
bodies use the original submission text stored on
`EvaluationSubmissionItem.text_value` after the repository's existing submit-time
trim behavior, rendered as escaped plain text with line breaks preserved. Do not
display author names, initials, avatars, user ids, or equivalent identity fields.

#### Department Head — Screen 2 layout

Same as Faculty layout with the following differences:

**Added layer above KPI Cards:** Scope filter control — Department (default) or Self.
Self is disabled and muted if the department head has no evaluations as a faculty
member for that period.

**Layer 3 — left card behavior changes based on scope:**

- Department scope (default): card becomes **Department vs University Average** —
  same two-bar format, department score vs university average score
- Self scope: reverts to **Your Score vs Department Average** — same as Faculty

**Layer 3 — Criteria Breakdown:** Same as Faculty; scope filter affects which
criterion averages are displayed. Under department scope, separate-form periods follow
the same paginated behavior as Faculty/Self scope: student criteria on the first page
by default, department head criteria on the next page.

**Layer 4:** Same card structure as Faculty, with scope-driven data behavior.

- **Self scope:** same as Faculty — Student Feedback and Department Head Remark show
  the department head's own received feedback for that period.
- **Department scope:** keep the same two-card layout, pagination behavior, and
  top-3-per-sentiment logic, but change the data scope to the full department.
  Student Feedback aggregates student feedback across all faculty in the department
  for the selected period. Department Head Remark aggregates department-head remarks
  across all faculty in the department for the selected period. Only the data scope
  changes; the card structure and behavior remain the same. These aggregated text
  collections remain anonymous even when full original submission text is shown.

#### University Admin — Screen 2 layout

Same overall structure with the following differences:

**Added layer above KPI Cards:** Scope filter control — University (default) or
specific Department. Selecting specific Department reveals a department selector.

**When University scope is active:**
The three KPI cards remain present and display **university-level** values for the
selected period.
Layer 3 becomes a single full-width component — a bar chart comparing overall
evaluation scores of all available departments within the university. The two-card
layout does not apply at university scope.
Layer 4 becomes: left card shows top 3 positive, neutral, and negative feedback
aggregated across the institution **from both evaluator types combined**; right card
shows Criteria Breakdown at university-level aggregates with the same
evaluator-source filter options as other Criteria Breakdown views (Combined default,
Students only, Department Head only).
This evaluator-source availability on **Screen 2** is intentional and differs from
**Screen 3**, where university-scope evaluation source is locked to **Combined** by
product/UI decision.

**When specific Department scope is active:**
The three KPI cards remain present and display values for the **selected department**
and selected period.
Layout follows the same structure as Department Head's Department scope — Department
vs University Average comparison card on the left, Criteria Breakdown on the right,
and student/department head feedback cards in Layer 4. Criteria Breakdown keeps the
same evaluator-source filter behavior here as well.

### 2.4 Screen 3 — Detailed template-based results

Screen 3 is accessed from the View Detailed Results button on Screen 2. It renders
results structured around the evaluation form template(s) used for that period.
Third screen exists in the frontend for all three roles with mock data — this is
restoration + net-new development work.

**Upper area:**
University full name. Below that: academic year and semester. Below that: total
respondent count and filter/data controls (role-differentiated, see below).

**Filter controls per role:**

Faculty: Evaluation source filter (Combined / Students / Department Head). If
Combined or Students is selected, a subject filter appears (Overall or a specific
subject). The subject options are derived from the faculty member's existing
subject/assignment data for the active period, not from analysis intermediate records.

Department Head: Scope filter (Department / Self). Evaluation source filter (Combined
/ Students / Department Head). Subject filter appears only when Self scope is active
AND evaluation source is Combined or Students. Subject filter is not available under
Department scope. When shown, the subject options are derived from the department
head's faculty subject/assignment data for the active period, not from analysis
intermediate records.

University Admin: Scope filter (University / specific Department). University scope:
evaluation source is locked to **Combined** as a deliberate product/UI decision;
Students-only and Department-Head-only options are disabled in this screen for
presentation and interpretation consistency. This restriction does **not** imply that
the backend or underlying data model is incapable of deriving single-source views at
university scope. Specific Department scope: department selector + evaluation source
filter. No subject filter for university admin.

**Main body — template-based layout:**
Results are rendered following the structure of the linked evaluation form template(s).
Displays question-level averages/scores, criterion/section-level scores, and at the
bottom: overall numerical score, a qualitative summary, and overall evaluation score.

**Bottom aggregation display contract:**

- **Overall Numerical Score** — live numeric score for the active data scope. When a
  specific subject is selected under Faculty or Department Head Self scope, this may
  resolve to the subject-level quantitative score.
- **Qualitative Summary** — display the pipeline-backed qualitative outputs together:
  the numeric `qualitative_score`, the dominant sentiment label, and the sentiment
  distribution summary (positive / neutral / negative counts and percentages).
- **Overall Evaluation Score** — live composite overall score for the active data
  scope when that scope supports qualitative contribution.

**Subject-specific limitation:**
Open-ended responses are not subject-tied in the analysis pipeline. Therefore when a
specific subject is selected under Faculty or Department Head Self scope, the
question-level and criterion-level sections may narrow to subject-specific
quantitative data, but the **Qualitative Summary** and **Overall Evaluation Score**
remain visible in **overall-only context** and must be labeled compactly as
`Overall` to make clear that they are **not subject-specific**. Do not invent or
derive subject-level qualitative or composite scores.

**For periods using a shared form template:**
Single template structure rendered for all evaluator sources. Evaluator source filter
changes the data scope but not the structure.

**For periods using separate form templates (Combined view):**
Separate-form periods always contain dedicated templates for **both** evaluator types:
students and department heads. Composite overall scores are displayed at the top. Two
clearly labeled and independently paginated sections appear below — student
evaluation questions and scores first, department head evaluation questions and scores
second. This is the confirmed approach for the combined view of separate-form
periods.

**Evaluator source filter behavior (Students or Department Head selections):**
Renders only that evaluator type's template structure and scores.

**Scope behavior at department and university:**
Department scope renders department-level aggregates at question-level,
criterion-level, sentiment scores, and overall scores.
University scope renders university-level aggregates (derived from
department-level aggregates) across the same layers.
View Detailed Results button is present and valid at both department and university
scope.

**Status:** Third screen exists with mock data for all roles. Restoration recovers
the approved scaffold. Phase 3 development wires live data and implements the filter
controls that are not yet present.

### 2.5 Skills required throughout

`$intent-guard` must be used for the shared audit and artifact-review pass.
`$frontend-design` and `$uncodixfy` must be leveraged for all frontend work, code
quality assessment, and resolution of any issues found during development or
validation.

---

## 3. Scope Boundaries

### In scope

- Full restoration of the approved Evaluation Results UI/UX from commit `da5e390`
  for all three roles across all three screens
- Surgical re-application of safe IP-11 wiring changes identified in the audit
- Full live data wiring for all three screens across all three roles
- Net-new implementation of the Criteria Breakdown filter on Screen 2
- Net-new implementation of filter controls on Screen 3 (evaluation source, scope,
  subject, department selectors per role)
- Separate-form period combined view on Screen 3 (two-section paginated layout)
- Department and university scope rendering on Screen 3

### Deferred

- Reports Center — awaits dedicated backend report/export contracts
- AI Suggestions — awaits separate contract and implementation planning
- Cross-period aggregated scores (full academic year or semester rollups)
- Analysis-pipeline core runtime behavior changes from IP-1 through IP-10 remain out
  of scope, but the shared backend prerequisite tranche defined in Section 4.2 is
  required and must be completed before Screen 1 through Screen 3 live wiring begins

### Must not be touched

- Backend pipeline logic from IP-1 through IP-10
- Any prior phase's test suite
- Production activation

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
  shared Phase 1 audit authority for this plan and the paired Dashboard plan. It
  compares the approved frontend baseline against the regressed frontend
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
  adds this plan, the paired Dashboard plan, and package-lock churn on top of the
  regressed frontend implementation. Treat it as current branch truth, not as the
  regression comparison point.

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
- Screen 1 through Screen 3 development must not assume the current IP-10/IP-11
  contracts already provide period-record listings, original-submission-text-backed
  feedback and anonymous remark collections, or template-structured Screen 3 payloads
  unless that shared backend prerequisite tranche says they now exist.
- Screen 1 must wire against the shared `records` contract family, Screen 2 against
  the shared `overview` contract family, and Screen 3 against the shared
  `template-detail` contract family. Do not stretch the current IP-10 `summary` and
  `detail` endpoints to impersonate those newer contracts.

### 4.3 Original Submission Text Policy

- Any feedback or remark text rendered on Screen 2 or Screen 3 must source its body
  text from `EvaluationSubmissionItem.text_value` as persisted by the submission
  workflow after the repository's existing submit-time trim behavior.
- Render that text as escaped plain text and preserve author-entered line breaks.
- Do not source UI text bodies from analysis `raw_text`.
- Do not expose author names, initials, avatars, user ids, or equivalent identity
  fields in any feedback or remark surface.
- Department-scope and university-scope feedback/remark collections remain anonymous
  even when they display full original submission text.

---

## 5. Constraints

- **No subagents.** Execute entirely within the session.
- **Required skills:** `$intent-guard`, `$frontend-design`, and `$uncodixfy`
  throughout the full audit and delivery cycle.
- **Dashboard module must be complete and human-signed-off** before this plan begins.
- **Human-in-the-loop:** Hard stops are mandatory at every marked point. Do not
  proceed without explicit continuation instruction.
- **Read-only phases are strictly read-only.** No file changes during audit.
- **No live wiring before the shared backend prerequisite tranche is ready.**
  Restoration may proceed first, but Screen 1 through Screen 3 live implementation
  may not begin until that tranche is landed and validated.
- **Screen-by-screen development.** Each screen is completed, validated, and
  human-reviewed before the next screen begins.
- **Do not enable production** under any circumstance.

---

## 6. Phase 1 — Audit

### Objective

Produce a structured, read-only diff report comparing the Evaluation Results module
files at commit `da5e390ab3d5cf81e41458f51c0e975cbbb1acfc` against the regressed
frontend implementation commit
`d2989c2802da6b3f62b9011d82c80ce85fd4507b`, then interpret those findings against the
current branch head `a9d417aeb31376cf0f275c837a72944651aa2c0d` through the shared
codebase audit. Scope strictly to Evaluation Results frontend files across all three
roles and all three screens.

### What to audit

For each changed file, produce a structured finding covering:

1. **Destroyed or replaced** — components, layouts, screens, or interactions that
   existed in `da5e390` and were removed or fundamentally replaced
2. **Structurally changed** — components that still exist but were significantly
   altered in structure, props, or behavior
3. **Wiring added** — IP-11 data wiring changes safe to carry forward without
   altering UI/UX structure
4. **Wiring entangled** — IP-11 wiring changes coupled to structural changes that
   must be discarded or re-implemented cleanly

Additionally, for each of the three screens, note which role variants exist in the
current branch head versus `da5e390` and whether the third screen's mock scaffold is
intact per role.

### Output required

Structured audit report per file with all four finding categories. The shared audit
document at `docs/planning/plans/analysis-pipeline/analysis-pipeline-codebase-audit.md`
is the authoritative artifact. It concludes with:

- Complete list of files to restore from `da5e390`
- Complete list of IP-11 wiring changes confirmed safe to re-apply
- Complete list of IP-11 wiring changes to discard or re-implement
- Per-screen, per-role confirmation that the mock scaffold is recoverable

### Completion criteria

Audit report produced. No files changed.

> ⛔ **HARD STOP — Phase 1 complete.**
> Do not proceed to Phase 2 until human review and explicit continuation instruction.

---

## 7. Phase 2 — Restoration

### Objective

Restore all Evaluation Results frontend files to the approved design state from
`da5e390`, then surgically re-apply only the confirmed-safe IP-11 wiring changes.

### Execution steps

1. Restore all Evaluation Results files identified in the audit from `da5e390`
2. Confirm the restored state builds without errors
   (`npm --prefix apps/frontend run build`)
3. Confirm all three screens render correctly across all three roles — no broken
   imports, missing components, or runtime errors
4. Re-apply only the safe wiring changes from the audit report, one at a time,
   confirming the build passes after each
5. Apply `$frontend-design` and `$uncodixfy` to verify code quality of the
   restored state

### Completion criteria

- All Evaluation Results files restored from `da5e390`
- Confirmed-safe IP-11 wiring changes re-applied
- Frontend build passes
- All three screens render across all three roles without errors
- Code quality verified

> ⛔ **HARD STOP — Phase 2 complete.**
> Do not proceed to Phase 3 until human review and explicit continuation instruction.

---

## 8. Phase 3 — Development

Development proceeds screen by screen. Each screen has a hard stop before the next
begins. Within each screen, all three roles are completed together.

**Precondition:** The shared backend prerequisite tranche defined in Section 4.2 is
already implemented and validated. Screen 1 consumes the shared `records`
contracts, Screen 2 consumes the shared `overview` contracts, and Screen 3 consumes
the shared `template-detail` contracts.

### Screen 1 — Search, filters, and data table

**Objective:** Apply confirmed UI changes and wire the data table and filters to
live data.

**Confirmed UI changes to apply:**

- Rename "Term" column to "Assessment Period"
- Constrain assessment period values to `Midterm` and `Finals` only
- Replace "View Details" button with eye icon in Actions column

**Wiring tasks:**

- Populate the data table with live evaluation period records for each role from the
  shared `records` contract family
- Wire the search field to filter records by academic year, semester, and assessment
  period text
- Wire the assessment period filter control to the locked values `Midterm` and
  `Finals` only
- Wire the period filter controls as cascading-optional (academic year alone, or
  academic year + semester, or all three — all valid)
- For Faculty, keep Student Rating and Department Head Rating columns always visible;
  render a null placeholder when one source has no available value for a record
- Eye icon navigation to Screen 2 passes the selected record's period context using
  the repository's existing routing/state conventions

**Acceptance criteria:**

- Data table displays live period records per role with correct columns
- Column rename and eye icon applied across all three roles
- Assessment period filter only exposes `Midterm` and `Finals`
- Faculty table keeps both rating columns visible and renders null placeholders
  correctly when one value is unavailable
- Cascading-optional filters correctly narrow displayed records
- Eye icon correctly navigates to Screen 2 with period context
- Empty and error states render correctly

> ⛔ **HARD STOP — Screen 1 complete.**
> Do not proceed to Screen 2 until human review and explicit continuation.

---

### Screen 2 — Period summary

**Objective:** Apply confirmed UI changes and wire all components to live data.
Implement the Criteria Breakdown filter as net-new work. Screen 2 is also the first
period-specific result view, so it must render the incomplete-results warning
indicator whenever the selected period's `pipeline_run` is not `COMPLETED`. For
**University Admin** only, that indicator links to the pipeline run management page.
For **Faculty** and **Department Head**, show the generic advisory message without
the admin link.

**Confirmed UI changes to apply (all roles):**

- Remove redundant academic year/semester/term text from upper area
- Remove redundant filter layer for Faculty
- Rename "View Detailed Evaluation Results" to "View Detailed Results"

**Wiring and implementation tasks per role:**

**Faculty:**

- KPI Cards: academic term, total participants, overall evaluation score — all live
- Your Score vs Department Average: both bars live, explanatory note when faculty
  is sole evaluated member
- Criteria Breakdown: live criterion-level averages; implement filter control
  (combined / students / department head); separate paginated lists for
  separate-form periods (student default, department head second page)
- Student Feedback: top 3 per sentiment from live data, paginated, shows available
  items when fewer than 3; text bodies come from original submission
  `text_value`, rendered as escaped plain text with line breaks preserved
- Department Head Remark: live remarks, paginated, anonymous text only; text bodies
  come from original submission `text_value`, rendered as escaped plain text with
  line breaks preserved
- Render the incomplete-results warning indicator when the period's `pipeline_run`
  is not `COMPLETED`

**Department Head (additions to Faculty):**

- Scope filter control (Department / Self) wired and functional
- Self disabled and muted when no faculty evaluations exist for that period
- Layer 3 left card switches correctly between Department vs University Average
  (Department scope) and Your Score vs Department Average (Self scope)
- All data updates correctly on scope change

**University Admin (additions above):**

- Scope filter (University / specific Department) wired and functional
- Department selector populates from live department data
- University scope: KPI cards remain visible and show university-level values
- University scope: Layer 3 renders single department comparison bar chart
- University scope: Layer 4 shows institution-wide feedback and criteria breakdown
- University-scope Criteria Breakdown supports evaluator-source filtering
  (Combined / Students / Department Head)
- This Screen 2 evaluator-source availability at university scope is intentional and
  must remain even though Screen 3 locks university-scope evaluation source to
  Combined only by product/UI decision
- Specific Department scope: KPI cards remain visible for the selected department
- Specific Department scope: mirrors Department Head department scope layout
- Specific-department Criteria Breakdown supports evaluator-source filtering
  (Combined / Students / Department Head)
- All data updates correctly on scope change

**Acceptance criteria:**

- All confirmed UI changes applied across all three roles
- Incomplete-results warning indicator renders correctly whenever `pipeline_run` is
  not `COMPLETED`
- All components display live data at all scope levels
- Criteria Breakdown filter implemented and functional for shared and separate-form
  periods, including University Admin university and department scopes
- Student Feedback pagination works, shows available items when fewer than 3
- Student Feedback and Department Head Remark text uses original submission
  `text_value`, preserves line breaks, and exposes no author identity fields
- Role scope controls enforce correct data visibility
- View Detailed Results button navigates correctly to Screen 3
- Empty and error states render correctly

> ⛔ **HARD STOP — Screen 2 complete.**
> Do not proceed to Screen 3 until human review and explicit continuation.

---

### Screen 3 — Detailed template-based results

**Objective:** Wire the existing mock scaffold to live data and implement all filter
controls and template-based rendering as net-new work on top of the restored frontend.
Render the incomplete-results warning indicator here as well whenever the selected
period's `pipeline_run` is not `COMPLETED`. For **University Admin** only, that
indicator links to the pipeline run management page. For **Faculty** and
**Department Head**, show the generic advisory message without the admin link.

**Note:** This is the largest and most complex screen. The mock scaffold exists for
all three roles and is being wired and extended — not built from scratch. Before any
implementation begins, inspect the restored existing Screen 3 scaffold and follow the
repository's current component/routing conventions rather than inventing a new screen
architecture.

**Net-new filter control implementation per role:**

Faculty: Evaluation source filter (Combined / Students / Department Head). Subject
filter appears for Combined or Students selection (Overall or specific subject). Its
options must come from the faculty member's subject/assignment data for the active
period, not from analysis intermediate records.

Department Head: Scope filter (Department / Self). Evaluation source filter. Subject
filter only when Self scope + Combined or Students source. Subject unavailable under
Department scope. When shown, its options must come from the department head's
faculty subject/assignment data for the active period, not from analysis intermediate
records.

University Admin: Scope filter (University / specific Department). University scope:
evaluation source is locked to **Combined**; Students-only and Department-Head-only
options are disabled. Specific Department scope: department selector + evaluation
source filter. No subject filter.

**Template-based layout wiring:**

- Fetch the linked evaluation form template(s) for the active period
- Render question-level averages and criterion-level scores following template
  structure
- Render the incomplete-results warning indicator whenever the period's
  `pipeline_run` is not `COMPLETED`, with the admin link shown for **University
  Admin** only and the generic advisory shown for **Faculty** and **Department
  Head**
- Bottom aggregations: Overall Numerical Score, Qualitative Summary, and Overall
  Evaluation Score — all live, following the locked display contract in Section 2.4
- When a specific subject is selected under Faculty or Department Head Self scope,
  keep Qualitative Summary and Overall Evaluation Score visible in overall-only
  context with a compact `Overall` label; do not derive subject-level qualitative or
  composite scores
- Any text-bearing collections on this screen follow the original submission text
  policy in Section 4.3

**Shared-form periods:**
Single template structure, evaluator source filter changes data scope only.

**Separate-form periods (Combined view):**
Separate-form periods always contain dedicated templates for both evaluator types:
students and department heads. Composite overall scores at top. Two independently
paginated labeled sections below: student evaluation questions and scores first,
department head evaluation questions and scores second.

**Department and university scope rendering:**
Department scope: department-level aggregates at all levels.
University scope: university-level aggregates at all levels.
Context passed from Screen 2 to Screen 3 (period, scope, evaluator source, and when
applicable the selected department) must use the repository's existing routing/state
conventions rather than a new ad hoc transport pattern.
View Detailed Results button present and functional at both scopes.

**Acceptance criteria:**

- All filter controls implemented and functional per role
- Template structure renders correctly for shared and separate-form periods
- Separate-form Combined view shows two labeled paginated sections
- Question-level, criterion-level, and bottom aggregation outputs all live and
  formatted according to the locked display contract
- Department and university scope render correct aggregate data
- University Admin university scope keeps evaluator source locked to Combined
- Subject filters derive their option lists from subject/assignment data, not
  analysis intermediate records
- Evaluator source and subject filters correctly constrain displayed data
- When a specific subject is selected under Faculty or Department Head Self scope,
  subject-specific quantitative sections update correctly while Qualitative Summary
  and Overall Evaluation Score remain visible in overall-only context with compact
  `Overall` labeling
- Empty and error states render correctly
- Incomplete-results warning behavior remains correct when navigating from Screen 2
  into Screen 3 for the same period, including the University-Admin-only link
  behavior
- View Detailed Results button context (period, scope, evaluator source, and when
  applicable selected department) correctly carries through from Screen 2 using the
  existing repository routing/state conventions

> ⛔ **HARD STOP — Screen 3 complete.**
> Do not proceed to Phase 4 until human review and explicit continuation.

---

## 9. Phase 4 — Validation

### Objective

Conduct a rigorous, manual-equivalent QA validation of the fully developed Evaluation
Results module across all three roles and all three screens.

### Constraints

No subagents. Leverage `$frontend-design` and `$uncodixfy` throughout.

### What to validate

1. **Design fidelity** — confirm the restored and developed module matches the
   approved design from `da5e390` exactly. All confirmed net-new additions must be
   consistent with the existing design language.

2. **Screen 1 data correctness** — all period records display correctly per role,
   filters cascade correctly, UI changes applied.

3. **Screen 2 data correctness** — all components reflect correct live data at every
   scope level for every role. Criteria Breakdown filter works correctly for both
   shared and separate-form periods.

4. **Screen 3 data correctness** — template-based rendering is accurate, filter
   controls work correctly per role, separate-form combined view renders both sections
   correctly, department and university scope aggregates are correct, the Qualitative
   Summary format matches the locked display contract, and subject-specific selection
   does not incorrectly imply subject-level qualitative or composite scoring.

5. **Navigation and context integrity** — period context passes correctly from Screen
   1 to Screen 2 to Screen 3. Scope and filter state on Screen 2 correctly informs
   Screen 3's initial state.

6. **Role boundary integrity** — each role sees only the data and controls appropriate
   to their scope. No cross-role data leakage.

7. **Edge and error states** — loading, empty, error, incomplete-result warning, and
   "sole evaluated member" note all render correctly across all screens.

8. **End-to-end integration** — module correctly reflects analysis pipeline output
   from prior phases with no regressions introduced.

9. **Code quality** — apply `$frontend-design` and `$uncodixfy` for a final sweep.
   Resolve all issues inline.

### Verdict

Issue a structured PASS or FAIL per screen and per validation area. Fix all failures
inline before declaring the Evaluation Results module complete.

> ⛔ **HARD STOP — Phase 4 complete.**
> Evaluation Results module and IP-11 extended scope are not considered done until
> human has reviewed the validation verdict and issued explicit sign-off.

---

## 10. Progress Ledger

The agent updates this section at the close of every execution session. Each entry
records what was completed, exact commands run and their outcomes, files changed,
and the current stop point awaiting human review.

| Date | Phase / Screen | Status | Summary | Commands & Outcomes | Files Changed |
| ---- | -------------- | ------ | ------- | ------------------- | ------------- |
| 2026-04-08 | Phases 1-4 / Screens 1-3 | Completed | Restored the approved three-screen Evaluation Results flow for Faculty, Department Head, and University Admin; wired Screen 1 to `records`, Screen 2 to `overview`, Screen 3 to `template-detail`; preserved Screen 3 institution header with authenticated `university_name`; and replaced the regressed single-screen tests with focused unit and integration coverage. | `pytest -q apps/backend/tests/integration/auth/test_me.py apps/backend/tests/test_users_profile.py` -> passed (14 tests); `npm --prefix apps/frontend run test:unit -- --run src/features/evaluations/faculty/FacultyEvaluationInsightsPage.test.tsx src/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage.test.tsx src/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage.test.tsx` -> passed (4 tests); `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-results-records-overview-flow.test.tsx src/test/evaluations/analysis-results-template-detail-flow.test.tsx` -> passed (4 tests); `npm --prefix apps/frontend run typecheck -- --pretty false` -> passed; `npm --prefix apps/frontend run lint -- src/features/evaluations/faculty/FacultyEvaluationInsightsPage.tsx src/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage.tsx src/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage.tsx src/features/evaluations/shared/evaluation-results-components.tsx src/features/evaluations/shared/evaluation-results-utils.ts src/hooks/useEvaluationAnalysis.ts src/api/evaluations/analysis.ts src/api/auth.ts src/test/evaluations/analysis-pages.helpers.tsx src/test/api/evaluations.ts src/features/evaluations/faculty/FacultyEvaluationInsightsPage.test.tsx src/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage.test.tsx src/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage.test.tsx src/test/evaluations/analysis-results-records-overview-flow.test.tsx src/test/evaluations/analysis-results-template-detail-flow.test.tsx` -> passed; `npm --prefix apps/frontend run build` -> passed. | Backend auth schema/endpoint/tests; frontend analysis API/hooks/pages/shared components/test helpers; planning and AGENTS docs |

---

## 11. Deferred Items

| Item                           | Rationale                                            | Deferred To            |
| ------------------------------ | ---------------------------------------------------- | ---------------------- |
| Reports Center live wiring     | Awaits dedicated backend report/export contracts     | Dedicated future phase |
| AI Suggestions live wiring     | Awaits separate contract and implementation planning | Dedicated future phase |
| Cross-period aggregated scores | Adds backend complexity beyond current contracts     | Future planning phase  |
| Language detection             | Deferred in feature spec v2.1                        | Future version         |
| Partial-batch resume           | Deferred in feature spec                             | Future version         |

## 12. Execution Status — IP-11

- [done] Confirmed the approved baseline commit `da5e390ab3d5cf81e41458f51c0e975cbbb1acfc` is reachable in the repository.
- [done] Confirmed the shared backend prerequisite tranche is present, non-stubbed, and exposes the expected `records`, `overview`, and `template-detail` contract families.
- [done] Confirmed the Dashboard reference commits `32611b24c7bb4c2277ad9b5d6483d297424a5507` and `80de3690738d192cb670397b49c266e2272afa86` are reachable and reviewed them for reusable table, filter, and retained-query patterns.
- [done] Inspected the current Evaluation Results implementation, related routes, hooks, API clients, shared helpers, and tests.
- [done] Inspected the approved `da5e390` baseline for Screen 1, Screen 2, and Screen 3 behavior across all three roles.
- [done] Restored the approved Screen 1, Screen 2, and Screen 3 structures and replaced the regressed single-screen readers with the role-specific three-screen flow.
- [done] Reapplied only safe carry-forward IP-11 plumbing from the shared audit, keeping the analysis API and query layers while discarding the regressed page bodies and assertions.
- [done] Wired Screen 1 to `records`, Screen 2 to `overview`, and Screen 3 to `template-detail` for Faculty, Department Head, and University Admin.
- [done] Added and updated focused unit and integration tests for records behavior, overview feedback and anonymous remarks, template-detail rendering, locked text-source handling, and route/navigation behavior.
- [done] Ran targeted backend and frontend validation, including the focused test suites, typecheck, lint, and frontend build.
- [done] Reviewed the final diff for design drift, contract drift, broken navigation, and scope creep before documentation sync.
- [done] Updated the audit, this plan, the frontend AGENTS guide, and the tranche log to reflect the completed tranche.

## 13. Validation Verdict — IP-11

- PASS: Screen 1 record tables, search/filter behavior, pagination, and eye-icon drilldown are live and role-correct.
- PASS: Screen 2 overview cards, comparison states, criteria breakdown filters, student feedback, and anonymous department-head remarks are wired to `overview` and respect the locked text-display rules.
- PASS: Screen 3 template-based report rendering, role-aware filters, subject/scope constraints, and incomplete-result warning behavior are wired to `template-detail`.
- PASS: Locked text-source behavior is enforced in focused integration coverage: the UI renders contract `text`, preserves line breaks, and does not expose `raw_text` or author identity chrome.
- PASS: Route and state transitions preserve period context and screen-to-screen navigation without reintroducing the regressed single-screen flow.

## 14. Implementation Decisions — IP-11

- Screen 3 keeps the approved institution-name header, and the frontend sources it from authenticated `/api/v1/auth/me.university_name` so the header is reusable without widening analysis-result contracts or leaking cross-scope data.
- University-admin Screen 3 keeps evaluator source locked to `combined` at university scope because the shared `template-detail` contract family and the locked product rule both require that restriction.
- Department-head Screen 2 and Screen 3 scope selection stays frontend-owned because the current `overview` and `template-detail` response metadata is not sufficient to distinguish self views from department views reliably.
- University-admin Screen 2 issues a second university-scope `overview` query when needed so the department selector is driven by contract-owned `available_departments` metadata instead of a derived or duplicated frontend source.
- Screen 3 does not restore the baseline export and detailed-comments actions in IP-11 because those flows remain deferred until dedicated report/export contracts are planned and shipped.

## 15. Closing Commit — IP-11

- Closing implementation commit SHA: `e1194a80d9e6c0851d86b670a35463d5ea5e60b8`
