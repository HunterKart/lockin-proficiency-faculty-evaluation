# Evaluation Results — Module Specification

## Overview

Evaluation Results is the results-oriented evaluation module used to inspect finalized
analysis output for one selected analysis timeframe. A timeframe always includes an
academic year and may also include a term and assessment period. Dashboard remains
the high-level overview surface for live periods; Evaluation Results is the
faculty-level browsing and detail drilldown companion across both live and historical
analysis runs.

This module depends on the Analysis Pipeline for normalized scores, criterion
aggregates, sentiment labels, and keyword output. It should reuse the finalized
Dashboard filter pattern and visual language rather than inventing a separate control
system.

## Access & Role Scope

Accessible roles:

- Faculty
- Department Head
- University Admin

Permitted scope by role:

- Faculty: self only
- Department Head: self and department
- University Admin: university and department

Scope behavior should follow the same role boundaries established in Dashboard. Any
seed coverage required to prove Department Head self scope in Dashboard carries over
here as well.

## UI Structure & Screens

Screen 1:

- role-scoped results table for the selected timeframe
- one row per relevant result target for the active role and scope
- table-first navigation into a detailed faculty context

Screen 2:

- detailed result view for a selected faculty member
- uses the approved `da5e390ab3d5cf81e41458f51c0e975cbbb1acfc` reference as the UI
  baseline
- reuses the approved composite trend chart style and related breakdown panels

Navigation flow:

- user lands on Screen 1 with canonical filters already applied
- selecting a target row navigates to Screen 2 for that faculty member and timeframe
  context
- returning to Screen 1 should preserve the active filters and selection context

## Shared Component Rules

- Screen 1 must reuse the shared search and filter strip, including the existing
  toolbar-level reset-filters affordance used by other evaluation modules.
- KPI cards, score-comparison charts, criteria tables, feedback cards, and
  pagination must extend the shared Evaluation Results surface instead of adding
  role-specific hardcoded variants.
- University-admin, department-head, and faculty differences belong in
  configuration and state wiring, not forked component trees.

## Current Screen Behavior

Screen 1:

- the reset-filters button is always visible in the strip, disabled until search
  or any Screen 1 filter is dirty
- resetting clears search, academic year, semester, assessment period, and
  returns pagination to the first page
- returning from Screen 2 keeps the active filters and search value intact until
  the user resets them

Screen 2:

- the header area does not repeat academic year, term, or assessment period; that
  context lives in the Academic Term KPI card
- the Academic Term, Total Participants, and Overall Evaluation Score KPI cards
  use a balanced three-card grid; the Academic Term line renders the available
  timeframe fragments inline as one label
- comparison rows do not render redundant explicit score tiles beside the chart
- university-scope comparison charts support horizontal scrolling for large
  department sets
- Criteria Breakdown always renders the merged `Combined` view, sits in its own
  full-width row, and keeps template groups visually distinct without extra
  paging or source switching
- faculty and department-head self scope use separate `Student Feedback` and
  `Department Head Remark` cards when a non-self-authored department-head remark
  exists for the record
- department-head self scope suppresses remarks authored by the current
  department-head; if every visible remark is self-authored, the entire
  `Department Head Remark` card stays hidden
- department-scope department-head and university-admin views collapse feedback
  into one full-width `Overall Feedback` card
- all feedback cards use `All`, `Positive`, `Neutral`, and `Negative` tabs with a
  fixed two-items-per-page interaction model

Screen 3:

- the report header uses a two-line identity block with plain role or scope text
  above the entity name; the old subtitle is removed
- respondents metadata lives at the right edge of the header instead of inside
  the control row
- the rating-scale legend remains in the upper report layer as a dedicated
  collapsible section above the detailed report content; it is not embedded into
  the bottom score summary
- the controls row is a single centered inline surface for filters only
- Evaluation Source uses a dropdown, not tabs
- control order is fixed: `Evaluation Source` first, role-level `Scope` second
  when available, and scope or source dependent detail filters last
- faculty, department-head, and university-admin report tables standardize the
  `Type`, `Average`, and `Responses` columns
- template-group copy uses `Template` instead of `Section`
- all roles and scopes use one canonical `Open-Ended Questions` summary table
  with columns for question text, positive count, neutral count, negative count,
  qualitative score, and verdict, plus a bottom `Comment Rating Average` row
- `View Detailed Comments` uses the existing text-forward button pattern from the
  report surfaces and opens one shared modal for the current report view
- the modal uses the shared table and pagination controls plus question and
  sentiment filters without triggering another template-detail fetch, follows the
  larger management-modal width treatment used elsewhere in Evaluation
  Assignment, and exposes only one close affordance
- criterion scores render as `value / scale_max` using the template section’s
  backend-provided `scale_max`
- qualitative summaries render as `value / 1.0`
- overall quantitative and overall evaluation scores stay on the normalized
  `0-100` display scale
- verdict labels are applied dynamically from the shared rating-scale legend
- verdict colors are applied consistently to inline score indicators and the
  legend
- the footer uses one summary table rather than three standalone cards; it keeps
  the canonical `Overall Quantitative Score`, `Overall Qualitative Score`, and
  `Overall Evaluation Score` labels, renders the `60%` and `40%` weights inline
  with the first two titles, keeps only dominant sentiment as the supporting
  qualitative detail, and visually emphasizes the final weighted result row
  without duplicating the legend or extra explanatory copy

## University Admin Department Scope

- Screen 2 does not block `View Detailed Results` when `Department` scope is active
  without a preselected department
- Screen 3 owns the department selection fallback for university-admin
  department scope
- when no department is selected, Screen 3 shows the department filter plus a
  friendly inline prompt instead of forcing navigation back to Screen 2
- when a department was selected on Screen 2, that value carries into Screen 3
  and initializes the report filter state
- Screen 3 must not hide the department selector behind a disabled or idle
  template-detail query state

## Data Controls & Filter Layer

Reused from Dashboard:

- Current Period vs Select Period mode for live-period entry
- Academic Year selector
- optional Semester selector
- optional Assessment Period selector
- role-scoped scope selector where applicable

Likely module-specific additions:

- evaluator source filter where detailed results require it
- subject filter where a faculty-level detail view supports subject-level inspection
- department filter inside Screen 3 when university-admin is in department scope

The Dashboard module is the canonical source of truth for:

- disabled states
- empty states
- retained-data refetch behavior
- role-based control visibility
- timeframe-label normalization

## Data Sources & API Dependencies

Primary dependencies:

- shared analysis result contract family already used by Dashboard
- result list and detail payloads needed for faculty-level drilldown
- timeframe-aware result selectors keyed by `timeframe_id`
- Analysis Pipeline outputs:
  - normalized overall score
  - criterion averages
  - sentiment distributions
  - keyword summaries
  - evaluator-source-specific result slices where supported

## Key Implementation Notes

- Preserve the approved information architecture from `da5e390ab3d5cf81e41458f51c0e975cbbb1acfc`
  and the existing Evaluation Results plan.
- Reuse the finalized dashboard filter implementation pattern instead of duplicating
  local filter logic.
- Preserve score semantics:
  - backend normalized storage
  - frontend display on the approved `0-100` scale where applicable
- If the dashboard trend chart helper is reused, keep tooltip delta behavior aligned
  with the finalized dashboard tooltip rules.
- Self-scope correctness must be validated with realistic seeded data, especially for
  Department Head accounts.
- `AnalysisTextResponseItem.authored_by_current_user` is the contract field used to
  suppress self-authored department-head remarks on Screen 2 self scope.
- `AnalysisTemplateDetailSummary.numerical_weight` and
  `AnalysisTemplateDetailSummary.qualitative_weight` are the contract fields used
  to render the Screen 3 footer weights.

## Deferred Items & Open Questions

- Confirm whether exports or report-center handoff actions belong on Screen 1,
  Screen 2, or both.
