# Faculty Directory — Module Specification

## Overview

Faculty Directory is a role-restricted evaluation module for locating faculty records
by scope and opening a selected faculty member's evaluation context. It overlaps with
Evaluation Results but is narrower in purpose: it is a directory-and-selection
workspace, not the main multi-screen results-analysis experience.

Concrete routed UI already exists in the current codebase for Department Head and
University Admin.

## Access & Role Scope

Accessible roles:

- Department Head
- University Admin

Permitted scope by role:

- Department Head: faculty members within the head's department
- University Admin: faculty members across the university, including Department Heads
  when those users appear as evaluated faculty

Boundary rule:

- Department Head access is restricted to department-visible faculty results
- University Admin access may include Department Head accounts as faculty entries when
  seeded or materialized evaluation data exists for them

## UI Structure & Screens

Current structure:

- directory or list surface for selecting a faculty member
- per-faculty report-style detail view within the directory flow
- Reports Center handoff for prefilled summary generation

Explicit non-structure:

- this module does not require the dedicated Evaluation Results second-screen chart
  drilldown as part of its core flow
- it acts as a faculty selection and scoped inspection workspace, not as a dashboard

Navigation flow:

- user opens Faculty Directory
- user narrows the visible faculty list through directory filters and search
- user opens a faculty-specific result context
- user may redirect to Reports Center with the active faculty and term context prefilled

## Data Controls & Filter Layer

Inherited from the Dashboard pattern where applicable:

- Academic Year
- Semester
- Assessment Period
- Department selection for University Admin

Module-specific controls already present in the current UI:

- faculty search
- row and detail selection state
- report redirection context

The dashboard control bar is the reference for spacing, state handling, and role-aware
selector behavior. Directory-specific search and list interactions stay local to
Faculty Directory.

## Data Sources & API Dependencies

Current implementation state:

- routed UI exists with report-center prefill support
- some live backend integration may still be incomplete or partially mocked depending
  on the specific screen path

Expected dependencies:

- scoped faculty result listing
- selected faculty term records
- report-center prefill contract
- Analysis Pipeline result summaries already materialized for faculty-level viewing

## Key Implementation Notes

- Keep Department Head and University Admin access boundaries explicit and testable.
- Preserve the current Faculty Directory to Reports Center handoff contract.
- Department Heads seeded as evaluatees must also appear correctly in University Admin
  directory contexts when evaluation data exists.
- Do not collapse Faculty Directory into Evaluation Results; the modules overlap but
  are not identical in user flow.

## Deferred Items & Open Questions

- Confirm the exact final boundary between Faculty Directory detail view and Evaluation
  Results detail view.
- Confirm whether University Admin can filter specifically for Department Head accounts
  or whether role identity remains implicit.
- Confirm whether Faculty Directory should eventually expose exports directly or keep
  delegating that to Reports Center.
- Confirm which parts of the current per-faculty detail surface are final versus
  transitional.
