# Reports Center — Module Specification

## Overview

Reports Center is the report-generation and export workspace for evaluation results.
It is downstream of the Analysis Pipeline and closely related to both Dashboard and
Evaluation Results. Its job is to package already-materialized evaluation results into
consumable summary or export formats.

A routed UI already exists in the current codebase and is shared across Faculty,
Department Head, and University Admin through a role-aware shared page.

## Access & Role Scope

Accessible roles:

- Faculty
- Department Head
- University Admin

Permitted scope by role:

- Faculty: self
- Department Head: self and department
- University Admin: university and department

Additional note:

- the current Reports Center prefill flow also accepts a self-style report context
  when entered from Faculty Directory for University Admin
- that behavior belongs to Reports Center routing and prefill handling, not to the
  Dashboard scope model

## UI Structure & Screens

Current routed structure:

- a multi-step report workflow already exists in the shared Reports Center UI
- the flow includes:
  - report type selection
  - scope and filter selection
  - preview and output actions

Known report modes in the current UI:

- Summary Report
- Data Export

Known output modes in the current UI:

- CSV
- XLSX
- summary-style printable output

Navigation flow:

- user can enter Reports Center directly from dashboard navigation
- user can also be redirected here with prefilled filters from Evaluation Results or
  Faculty Directory

## Data Controls & Filter Layer

Inherited or aligned with Dashboard:

- canonical analysis scope selection via `scope_id`
- scope grains:
  - `period` = Academic Year + Semester + Assessment Period
  - `semester` = Academic Year + Semester
  - `academic_year` = Academic Year only
- Department selector where applicable
- role-based scope behavior

Module-specific controls already present in the current UI:

- report type
- evaluation source
- subject
- output format

The dashboard filter implementation is the canonical behavioral reference for scope
controls. Reports Center layers report-oriented controls on top of that pattern.

Compatibility note:

- until the shared scope rollup migration is fully consumed by Reports Center, existing
  prefill sources may still send `academic_year`, `semester`, and `period` display
  fields
- future-ready report contexts must also carry canonical `scope_id`, `scope_level`,
  and `scope_label`

## Data Sources & API Dependencies

Current implementation state:

- the UI exists with local or demo data and prefill handling
- the shared prefill contract lives in the report-center prefill helper
- faculty-directory report-context tokens are being extended to carry canonical scope
  metadata alongside the legacy display fields so this module can merge later without
  another contract break

Expected long-term dependencies:

- finalized analysis result endpoints
- export endpoints for CSV and XLSX
- printable summary generation
- Analysis Pipeline aggregates for scoped result summaries

## Key Implementation Notes

- Preserve the current shared Reports Center page and role-prop pattern instead of
  splitting it into three separate role pages unless a future requirement forces it.
- Keep prefill compatibility with:
  - Evaluation Results
  - Faculty Directory
- Treat the Dashboard filter pattern as the canonical behavioral reference for period
  and scope controls.
- Do not conflate Reports Center self-context support with Dashboard scope definitions.

## Deferred Items & Open Questions

- Which parts of the current report workflow are final UI versus placeholder or demo
  logic?
- What is the final backend contract for summary-print generation and spreadsheet
  exports?
- Should export jobs be synchronous for small payloads and queued for large ones?
- What audit logging is required for generated reports and downloads?
