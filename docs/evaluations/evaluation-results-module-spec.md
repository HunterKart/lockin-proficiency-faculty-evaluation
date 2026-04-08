# Evaluation Results — Module Specification

## Overview

Evaluation Results is the results-oriented evaluation module used to inspect finalized
analysis output for a selected academic term and assessment period. Dashboard remains
the high-level overview surface; Evaluation Results is the faculty-level browsing and
detail drilldown companion.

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

- role-scoped results table for the selected term and assessment period
- one row per relevant result target for the active role and scope
- table-first navigation into a detailed faculty context

Screen 2:

- detailed result view for a selected faculty member
- uses the approved `da5e390ab3d5cf81e41458f51c0e975cbbb1acfc` reference as the UI
  baseline
- reuses the approved composite trend chart style and related breakdown panels

Navigation flow:

- user lands on Screen 1 with canonical filters already applied
- selecting a target row navigates to Screen 2 for that faculty member and term
  context
- returning to Screen 1 should preserve the active filters and selection context

## Data Controls & Filter Layer

Reused from Dashboard:

- Current Period vs Select Period mode
- Academic Year selector
- Semester selector
- Assessment Period selector
- role-scoped scope selector where applicable

Likely module-specific additions:

- evaluator source filter where detailed results require it
- subject filter where a faculty-level detail view supports subject-level inspection

The Dashboard module is the canonical source of truth for:

- disabled states
- empty states
- retained-data refetch behavior
- role-based control visibility
- period-label normalization

## Data Sources & API Dependencies

Primary dependencies:

- shared analysis result contract family already used by Dashboard
- result list and detail payloads needed for faculty-level drilldown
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

## Deferred Items & Open Questions

- Confirm the final live endpoint set for the detailed faculty screen if any contract
  differences remain from the existing Evaluation Results plan.
- Confirm whether Screen 2 supports evaluator-source switching, subject switching, or
  both.
- Confirm whether exports or report-center handoff actions belong on Screen 1, Screen 2,
  or both.
- Confirm whether university-admin department scope defaults should preserve the same
  department-selection behavior as Dashboard.
