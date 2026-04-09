# Analysis Scope Rollups And Historical Analysis Handoff

Date: 2026-04-10
Status: Partially implemented foundation on the active branch
Scope: Scope-aware historical archive metadata, overlap protection, background historical analysis queueing, relinking triggers, period-scope consumer compatibility, deferred-consumer contract prep, and phase-6 live execution deferral

## What Landed In Code

This tranche adds the foundation required to stop treating every analysis source as
strictly `academic_year + semester + assessment_period`.

Implemented pieces:

- canonical analysis-scope tables:
  - `evaluation_analysis_scopes`
  - `evaluation_analysis_scope_sources`
- historical archive metadata now stores:
  - `scope_level`
  - optional `assessment_period_label`
  - `analysis_status`
  - `linkage_status`
  - unmatched-link counters
  - `analysis_error_summary`
  - `analyzed_at`
- historical qualitative analysis artifacts now persist in dedicated tables:
  - `historical_evaluation_analysis_responses`
  - `historical_evaluation_analysis_keyphrases`
- Historical Evaluations apply flow now:
  - validates scope-aware metadata
  - blocks exact overlapping scope coverage
  - stores linkage counters and linkage status
  - registers archive-to-scope coverage
  - queues background historical analysis
- University Setup imports and the main create or update workflows for departments,
  programs, subjects, subject offerings, and enrollments now queue historical
  reconciliation so relinking can retry automatically after new reference data arrives
- Faculty Directory report-context tokens now carry canonical scope metadata alongside
  the legacy academic-year, semester, and period display fields
- Evaluation Analysis result payloads now expose canonical scope metadata on period
  responses, accept `scope_id` as a selector for period-backed reads, and return an
  explicit unmaterialized-state envelope when a non-period scope is requested before
  shared rollup reads exist
- Reports Center and AI Suggestions specs were updated so future work depends on
  canonical scope metadata instead of period-only assumptions

## What Did Not Land Yet

The shared scope-result consumer migration is not complete in this tranche.

Still deferred:

- semester and academic-year result reads in Dashboard, Evaluation Results, and Faculty
  Directory beyond the explicit unmaterialized-state compatibility envelope
- shared rollup aggregation from live retained intermediates plus historical records
- mixed-template detail availability gating for real rollup-backed detail views
- overlap conflict-resolution UI and persisted resolution decisions
- native live semester-only or academic-year execution

The main reason for that split is risk concentration:

- live result consumers are still deeply period-bound
- template-structured detail views need explicit compatibility rules
- native live multi-grain execution is a much larger rewrite than the historical
  archive and contract foundation

## Current Runtime Meaning

Historical imports are no longer storage-only.

What the system does now:

1. stores the archive with explicit scope metadata
2. records whether current users or offerings were linked cleanly
3. creates canonical scope coverage rows
4. queues background qualitative analysis for the imported open-ended responses
5. retries relinking later when more university setup data is imported

What the system still does not do yet:

- expose those historical archives as semester or academic-year result views in the
  live Dashboard or Evaluation Results APIs
- materialize shared semester or academic-year scope results from live and historical
  contributors

## Phase-6 Direction

Native live semester-only and academic-year execution is intentionally deferred.

Locked direction for later work:

- keep one live execution entity
- evolve `evaluation_periods` to a future multi-grain live model instead of creating a
  second competing root entity
- keep rollups and historical scope contracts stable so that later live execution can
  attach to the same `scope_id` model without another cross-module rewrite

## Recommended Next Implementation Slice

The next safe slice should focus on shared scope-result reads, not on live execution:

1. add scope-aware read services that aggregate live retained intermediates and
   historical records
2. expose `scope_id` in Dashboard, Evaluation Results, and Faculty Directory result
   queries
3. enforce the approved v1 rule that criterion or question or template-detail views are
   only available when all contributing sources share one compatible template chain
4. keep phase-6 live execution changes out of that slice
