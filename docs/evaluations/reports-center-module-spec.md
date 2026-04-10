# Reports Center - Module Specification

## Overview

Reports Center is the report-generation workspace for evaluation results. It packages
materialized analysis data into either a live summary preview plus PDF output, or an
XLSX data export.

The routed UI is shared across Faculty, Department Head, and University Admin
through a single role-aware page controller.

## Access And Scope

Accessible roles:

- Faculty
- Department Head
- University Admin

Permitted scope by role:

- Faculty: self
- Department Head: self and department
- University Admin: university and department

Additional routing support:

- University Admin can still enter Reports Center in hidden self scope when the flow
  is prefilled from Faculty Directory.
- That handoff is a Reports Center routing behavior, not a Dashboard scope rule.

## Report Modes

Reports Center supports two report modes:

- Summary Report
- Data Export

The modes intentionally diverge at step 3:

- Summary Report: renders a live evaluation-report preview and generates a PDF.
- Data Export: keeps the review-and-generate flow and produces an XLSX file.

## Wizard Flow

The shared UI keeps a three-step workflow:

1. Choose report type.
2. Configure scope and timeframe filters.
3. Review or preview the output and generate the file.

Step 2 remains the source of truth for:

- scope
- department
- academic year
- optional term
- optional assessment period

Step 3 behavior:

- Summary Report keeps `evaluation source` editable.
- Summary Report keeps `subject` editable only when self-scope rules allow subject
  filtering.
- Data Export stays on the static review rows.

## Summary Preview

Summary step 3 is a live report preview that matches the established evaluation
report surfaces. The preview includes:

- institution header
- identity block
- report controls for evaluation source and optional subject
- rating scale legend
- template sections
- open-ended question summary table
- evaluation result footer
- Generate Report action

Preview data comes from the backend `POST /api/v1/reports/summary-preview`
endpoint. The generated PDF uses the same summary-preview view model so the UI and
PDF stay aligned.

If the selected filters match multiple timeframes:

- the preview shows one timeframe bundle at a time
- timeframes are paged newest to oldest in the UI
- the generated PDF still includes every matched timeframe in the same order

Open-ended handling for this module:

- show the aggregated open-ended summary table in preview and PDF
- do not append raw comment-text pages to the generated PDF

## Data Export Review

Data Export keeps the current step-3 review surface. It shows the chosen filters as
review rows and then generates an XLSX file.

There is no CSV mode in the current implementation.

## Prefill And Navigation

Reports Center accepts prefilled entry from:

- Evaluation Results
- Faculty Directory

Faculty Directory handoff behavior:

- resolves a report-context token
- lands directly on step 3
- opens the live summary preview instead of the older text-only review screen
- keeps self scope hidden for the University Admin handoff case

## API Dependencies

Current backend contracts used by the module:

- `GET /api/v1/reports/available-timeframes`
- `GET /api/v1/reports/available-sources`
- `GET /api/v1/reports/available-subjects`
- `GET /api/v1/reports/available-departments`
- `POST /api/v1/reports/summary-preview`
- `POST /api/v1/reports/generate`

Summary preview and summary PDF generation both depend on the existing analysis
template-detail data model for section and footer content.
The report APIs treat academic year as required and term or assessment period as
optional so both live-period and historical-archive timeframes can be queried
without fabricating missing schedule metadata.

## Implementation Notes

- Preserve the shared Reports Center page and role-prop pattern instead of splitting
  the module into role-specific pages.
- Keep the Dashboard period and scope selector behavior as the canonical reference
  for step-2 filter controls, while allowing Reports Center to resolve historical
  timeframes that only provide academic year or academic year plus term.
- Keep prefill compatibility with Evaluation Results and Faculty Directory.
- Do not conflate Reports Center self-context support with Dashboard scope
  definitions.
