# Implementation Plan: Faculty Evaluation Lifecycle

**Branch**: `006-faculty-evaluation-flow` | **Date**: 2025-11-15 | **Spec**: `/specs/006-faculty-evaluation-flow/spec.md`
**Input**: Feature specification from `/specs/006-faculty-evaluation-flow/spec.md`

**Note**: This template is filled in by the `/speckit.plan` command. See `.specify/templates/commands/plan.md` for the execution workflow.

## Summary

Deliver the evaluation lifecycle described in the spec by extending the FastAPI + React stack so University Admins can build multi-step templates, schedule evaluation periods, and manage lifecycle locking while Students and Department Heads complete one-time evaluations with nudges, privacy guarantees, and history views. Backend services will own template/period/submission domain logic plus anonymized integrity flags, while frontend flows reuse shadcn/ui primitives, TanStack Router/Query data hooks, and shared tables/forms to keep UX consistent across roles.

## Technical Context

<!--
  ACTION REQUIRED: Replace the content in this section with the technical details
  for the project. The structure here is presented in advisory capacity to guide
  the iteration process.
-->

**Language/Version**: Python 3.12 (FastAPI) & TypeScript 5.9 on Node >= 24.12.0 (React 19)  
**Primary Dependencies**: FastAPI, SQLAlchemy[asyncio], Alembic, Redis/RQ, slowapi, Pydantic v2, Axios, TanStack Router & Query, shadcn/ui, Tailwind CSS v4, Zod  
**Storage**: MySQL 8 for relational data (templates, criteria, assignments, submissions, flags); Redis for rate limits and RQ jobs; existing object storage for optional attachments  
**Testing**: Backend `pytest`, `pytest-asyncio`, `httpx.ASGITransport`, `respx`; Frontend `Vitest`, Testing Library, MSW; contract tests via generated OpenAPI schemas  
**Target Platform**: Dockerized FastAPI services + Vite-built SPA served via Nginx/Caddy (desktop/mobile browsers)  
**Project Type**: Web application with dedicated backend (`apps/backend/app`) and frontend (`apps/frontend/src`) projects inside a mono-repo
**Performance Goals**: Sustain ≥250 evaluation submissions per minute during peak reminders with backend p95 ≤ 1.2 s and end-to-end confirmation ≤ 2 s; admin template/assignment saves should remain ≤ 1 s p95  
**Constraints**: Limit templates to ≤3 concurrent assignments, keep evaluator tasks one per faculty/faculty-subject per period, retain submissions + flags ≥5 academic years while preserving anonymity; enforce PST timestamps and role-based access on every route  
**Scale/Scope**: Multi-tenant capable but initial focus on single university; expect thousands of concurrent student submissions per period, dozens of department heads, and 5–10 templates circulating each term

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **Principle I – Simplicity & Maintainability**: PASS. Implementation adheres to established FastAPI/React patterns, reuses shared services/hooks, and avoids introducing new frameworks.
- **Principle II – Consistent UX**: PASS. Frontend work stays within shadcn/ui, Tailwind tokens, TanStack Router/Query, and ECharts (for later analytics), ensuring consistent styling and interaction.
- **Principle III – Rigorous Testing**: PASS. Plan mandates pytest + Vitest coverage with MSW/respx mocks and `make ci` gating before merges.
- **Principle IV – Secure & Config-Driven**: PASS. Configuration remains via `.env`, rate limiting through slowapi, PST timezone helpers, and strict anonymity/requestId handling.
- **Principle V – Async & Performant Backend**: PASS. All DB/API access uses async SQLAlchemy, with longer analysis/deferred evaluation checks offloaded to Redis-backed RQ jobs.
- **Principle VI – Modular & Reusable Architecture**: PASS. Template/assignment/submission logic lives in reusable domain services + headless frontend hooks with role-specific presentation layered on top.

## Project Structure

### Documentation (this feature)

```text
specs/006-faculty-evaluation-flow/
├── plan.md              # This file (/speckit.plan command output)
├── research.md          # Phase 0 output (/speckit.plan command)
├── data-model.md        # Phase 1 output (/speckit.plan command)
├── quickstart.md        # Phase 1 output (/speckit.plan command)
├── contracts/           # Phase 1 output (/speckit.plan command)
└── tasks.md             # Phase 2 output (/speckit.tasks command - NOT created by /speckit.plan)
```

### Source Code (repository root)
<!--
  ACTION REQUIRED: Replace the placeholder tree below with the concrete layout
  for this feature. Delete unused options and expand the chosen structure with
  real paths (e.g., apps/admin, packages/something). The delivered plan must
  not include Option labels.
-->

```text
apps/backend/
├── app/
│   ├── api/
│   │   └── v1/endpoints/               # FastAPI routers (templates, assignments, submissions, history, nudges)
│   ├── core/                           # config, timezone helpers
│   ├── db/                             # base + session
│   ├── models/                         # SQLAlchemy tables (existing + new evaluation entities)
│   ├── schemas/                        # Pydantic DTOs shared with frontend contracts
│   ├── services/                       # domain logic for templates, periods, evaluator task derivation, integrity/nudge calculations
│   ├── repositories/                   # persistence helpers (if required)
│   ├── workers/                        # RQ tasks for notifications / integrity checks
│   └── tests/                          # pytest suites (api/, services/, factories/)

apps/frontend/
├── src/
│   ├── api/                            # Axios client + evaluation-specific SDK
│   ├── components/                     # shared shadcn/ui primitives (tables, dialogs, forms)
│   ├── features/evaluations/           # admin template wizard, assignment page, evaluator task flows, history views
│   ├── hooks/                          # TanStack Query hooks (useEvaluationTemplates, useAssignments, usePendingEvaluations)
│   ├── pages/                          # router-level entry points (admin/evaluations, dashboard, evaluate-faculty, evaluation-history)
│   └── test/                           # MSW handlers + utilities
└── tests/                              # optional workspace for higher-level Vitest specs
```

**Structure Decision**: Reuse the current apps/backend/app and apps/frontend/src organization, focusing backend additions in `app/services`, `app/models`, and `api/v1/endpoints`, and grouping frontend work under `src/features/evaluations` with shared hooks/components to keep student, department head, and admin experiences consistent without duplicating code.

## Requirement Coverage

The table below links the functional requirements (FR-001–FR-026) from the spec to user stories and phases so coverage stays explicit.

| FR Range / Key                          | User Story / Phase                                          |
|-----------------------------------------|-------------------------------------------------------------|
| FR-001–FR-008 (template page + lifecycle) | US1 – Admin templates (Phase 3)                            |
| FR-009–FR-013, FR-011a–FR-011c (assignments, usage) | US2 – Period assignments (Phase 4)                   |
| FR-014–FR-017 (pending, one-time, history linkage) | US3 – Student evaluations (Phase 5) and US4 – Department Head evaluations (Phase 6) |
| FR-018 (read-only detail view)         | US7 – Evaluation history browsing (Phase 9)                 |
| FR-019–FR-020 (role-based access, windows) | US6 – Access and windows (Phase 8)                        |
| FR-021–FR-023 (anonymity, nudges, flags) | US5 – Anonymity, nudges, integrity (Phase 7)              |
| FR-024 (connectivity resilience)       | US3 – Student evaluations (Phase 5) and US5 – Integrity (Phase 7) |
| FR-025 (conflict prevention)           | US1/US2 – Template and period updates (Phases 3–4)          |
| FR-026 (future admin views & aggregation rules) | Cross-cutting constraint for future reporting; enforced by data model and integrity services |

Non-functional Success Criteria (SC-001–SC-009) are exercised via story-specific tests plus dedicated validation tasks in the Polish phase.

## Terminology & Documentation Mapping

- “Evaluation Form page” (spec) → `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`.
- “Evaluation Assignment page” (spec) → `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`.
- “Student Dashboard pending evaluations” (spec) → `apps/frontend/src/features/evaluations/student/StudentDashboardEvaluations.tsx`.
- “Evaluate Faculty page” (spec, Department Heads) → `apps/frontend/src/features/evaluations/department-head/DepartmentHeadEvaluatePage.tsx`.
- “Evaluation History” views (spec) → shared components and pages in `apps/frontend/src/features/evaluations/shared/*History*.tsx`.
- Developer-facing evaluation documentation for this feature will live in `docs/evaluations/README.md`.
- Evaluation performance testing notes for this feature will live in `docs/evaluations/performance-testing.md`.
- Evaluation UX validation checklists will live in `docs/evaluations/ux-validation.md`.
- Evaluation support and operations runbook entries will live in `docs/runbooks/evaluations-support.md`.

Preview behavior for the admin template wizard is intentionally client-side only: the preview step renders the in-memory form configuration, and the confirmation step calls the same template save endpoint used for create/update. Reporting and analytics UIs for flagged or aggregated evaluations are out of scope for this feature; the plan focuses on storing data in a form that future specs can consume safely.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| [e.g., 4th project] | [current need] | [why 3 projects insufficient] |
| [e.g., Repository pattern] | [specific problem] | [why direct DB access insufficient] |

## Phase 0 – Outline & Research

### Research Focus (completed)

1. **Performance Goals**  
   - Investigate and decide on throughput and latency expectations for peak evaluation submissions in a mid-sized university context (see `research.md`).
2. **Operational Constraints**  
   - Determine safe limits for overlapping template assignments, evaluator task generation rules, and submission retention that respect anonymity requirements (see `research.md`).
3. **Primary Dependency Best Practices**  
   - Capture FastAPI + SQLAlchemy modeling patterns for templates/assignments/submissions, TanStack Query data fetching strategy, shadcn/ui wizard composition guidelines, and Redis/RQ usage for integrity checks (see `research.md`).

### Deliverables

- `/specs/006-faculty-evaluation-flow/research.md` summarizing each decision with rationale and alternatives.
- Updated Technical Context with no remaining `NEEDS CLARIFICATION` markers.

## Phase 1 – Design & Contracts

### Data Modeling

- Derive normalized entities from the feature spec (e.g., `evaluation_templates`, `template_criteria`, `template_questions`, `evaluation_periods`, `evaluation_period_templates`, `evaluator_tasks`, `evaluation_submissions`, `submission_flags`).
- Capture fields, relationships, and state transitions (draft → active → assigned → archived; scheduled → active → ended) in `/specs/006-faculty-evaluation-flow/data-model.md`.
- Reference `docs/database-schema.md` for naming conventions, PST timestamps, and existing tables (e.g., `users`, `faculty_assignments`, `subjects`) to ensure foreign keys align.

### API & Contracts

- Enumerate user-facing actions (template CRUD, assignment CRUD, evaluator pending list, submission POST, evaluation history list/detail, integrity flag fetch).
- Design RESTful endpoints under `/api/v1/evaluations/*` (e.g., `POST /templates`, `POST /periods`, `GET /me/evaluations/pending`, `POST /me/evaluations/{task_id}/submit`).
- Produce OpenAPI snippets (YAML/JSON) or JSON schema files inside `/specs/006-faculty-evaluation-flow/contracts/` grouped by domain (templates, assignments, submissions, history).
- Ensure contracts specify request/response DTOs, validation rules (weights must total 100, 2–10 criteria with per-criterion Likert limits, single submission per task), and error shapes referencing `requestId`.

### Quickstart & Agent Context

- Summarize setup + development steps in `/specs/006-faculty-evaluation-flow/quickstart.md` (Makefile commands, env vars, how to run apps/backend/frontend slices relevant to evaluations).
- Run `.specify/scripts/bash/update-agent-context.sh codex` to append any new stack considerations (e.g., evaluation-specific hooks or services) to the Codex agent context file without overwriting manual notes.

### Post-Design Constitution Check

- Re-evaluate gates using the finalized data model and contracts to confirm no new violations (e.g., verify new tables stay normalized, APIs keep role-based security, UI plans maintain shadcn/ui usage).

## Phase 2 – Implementation Outline (Planning Only)

- Break down backend work into domain service stories (template wizard endpoints, assignment scheduler, evaluator task derivation, submission handler with integrity flagging, anonymized aggregation service) plus migrations and tests.
- Break down frontend work into sub-features (admin template wizard UI, assignment management page, student dashboard table + modal, department head evaluate page, evaluation history view, shared nudges/alerts).
- Identify cross-cutting tasks: Alembic migration sequence, MSW handlers mirroring contracts, TanStack Query cache keys, testing strategy (pytest for services/routes, Vitest for UI states), and DevOps impacts (new env vars for evaluator thresholds, background worker jobs).
- Prepare to capture these tasks formally later in `/specs/006-faculty-evaluation-flow/tasks.md` during `/speckit.tasks`, ensuring each story ties back to data model entities and API contracts defined above.
