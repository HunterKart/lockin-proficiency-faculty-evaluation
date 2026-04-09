# AI Suggestions — Module Specification

## Overview

AI Suggestions is an input-driven evaluation module that takes role-scoped filter
inputs and produces structured AI-generated guidance based on Analysis Pipeline
outputs. Unlike Dashboard or Evaluation Results, its primary output is not charts or
tables; it is structured recommendation content derived from already-processed
evaluation data.

The current codebase already contains routed placeholder or demo pages for Faculty and
Department Head.

## Access & Role Scope

Currently implemented routes:

- Faculty
- Department Head

Currently confirmed scope by role:

- Faculty: self
- Department Head: self and department

Current open question:

- University Admin access is not currently established in the routed AI Suggestions
  surface and should remain undecided until explicitly designed

## UI Structure & Screens

Current routed structure:

- filter and scope controls at the top
- generate or refresh action
- structured suggestion output below the controls

Current output sections in the placeholder or demo UI include:

- summary
- strengths
- growth areas
- actionable suggestions
- confidence messaging

The live implementation should preserve the same overall input-first flow rather than
turning the module into another dashboard.

## Data Controls & Filter Layer

Inherited from the Dashboard pattern:

- Current Period vs Select Scope mode
- canonical analysis scope selection via `scope_id`
- scope grains:
  - `period` = Academic Year + Semester + Assessment Period
  - `semester` = Academic Year + Semester
  - `academic_year` = Academic Year only

Role-specific additions already present in the current UI:

- Department Head scope toggle between self and department
- subject selection where the self-oriented flow needs it

The Dashboard module is the canonical reference for scope behavior and state
handling. AI Suggestions should reuse that pattern and extend it only where prompt
inputs genuinely require extra parameters.

## Data Sources & API Dependencies

Primary data dependency:

- Analysis Pipeline outputs and dashboard or results-ready aggregates

Primary generation dependency:

- Gemini structured output for recommendation generation

Expected live flow:

- user selects filters
- backend gathers scoped analysis data
- backend builds a structured prompt
- Gemini returns structured output
- frontend renders structured suggestion content

Current implementation state:

- routed placeholder or demo UI exists
- live Gemini-backed backend integration for this module is deferred
- a dedicated Gemini API-key pool is now reserved in backend configuration for this module, but no live consumer uses it yet

## Key Implementation Notes

- Keep AI Suggestions input-driven and structured-output-oriented.
- Reuse the dashboard control bar and role-specific scope conventions.
- Do not introduce chart-heavy presentation here.
- Prompt contracts and response schemas should be explicit and versioned before live
  wiring starts.
- The module should consume Analysis Pipeline output rather than re-deriving
  sentiment, keywords, or scoring in a separate path.
- Future request, cache, and stored-output contracts should carry `scope_id`,
  `scope_level`, and a scope snapshot rather than any period-only field such as a
  dedicated assessment-period context id.

## Deferred Items & Open Questions

- What exact structured output schema should Gemini return for each role and scope?
- Should prompt templates vary by role, scope, or both?
- Should the backend expose a synchronous generation endpoint, a queued generation
  workflow, or a cached result model?
- What fallback and error behavior is required when Gemini is unavailable or returns
  invalid structured output?
- Should University Admin eventually gain access, and if so, what scopes are
  appropriate?
