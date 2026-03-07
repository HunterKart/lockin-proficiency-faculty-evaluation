# Implementation Plan: Super Admin & University Registration

**Branch**: `005-super-admin-university-registration` | **Date**: 2025-11-02 | **Spec**: specs/005-super-admin-university-registration/spec.md
**Input**: Feature specification from `/specs/005-super-admin-university-registration/spec.md`

**Note**: This template is filled in by the `/speckit.plan` command. See `.specify/templates/commands/plan.md` for the execution workflow.

## Summary

Deliver a production-ready Super Admin workspace and public university intake flow. Scope covers dashboard telemetry with auto-refresh, triage workbench with claim lifecycle, user management and audit logging, ticket handling, and status-aware public registration that drives approval/activation loops. Implementation must align with existing FastAPI + React stacks, introduce minimal-but-functional polling-based in-app notifications, enforce attachment/retention limits, and uphold claim expiry and activation semantics defined in the feature spec.

## Technical Context

<!--
  ACTION REQUIRED: Replace the content in this section with the technical details
  for the project. The structure here is presented in advisory capacity to guide
  the iteration process.
-->

**Language/Version**: Backend Python 3.12.10 (async FastAPI); Frontend TypeScript (React 19) under Node 24.12.0+.  
**Primary Dependencies**: FastAPI, SQLAlchemy[asyncio], Alembic, Redis/RQ, slowapi, fastapi-users, Pydantic v2, fastapi-mail; React 19, Vite, Tailwind CSS v4, shadcn/ui, TanStack Router & Query, Axios, Zod, React Hook Form, date-fns.  
**Storage**: MySQL 8 for core data; Redis for transient state/notifications; existing file storage for attachments.  
**Testing**: Backend `pytest`, `pytest-asyncio`, `httpx`, `respx`; Frontend `vitest`, Testing Library, MSW; gated by `make ci`.  
**Target Platform**: FastAPI service on Linux containers; modern evergreen browsers for SPA.  
**Project Type**: Full-stack web (monorepo with backend + frontend).  
**Performance Goals**: Dashboard auto-refresh ≤15 s, workbench polling ≤30 s idle, claim expiry at 15 min, activation email delivery ≈2 min, attachments ≤10 MB per file/≤25 MB total.  
**Constraints**: Reuse existing auth shell/navigation, enforce Asia/Manila timestamps, maintain 30-day soft delete policy, implement polling-based in-app notifications, validate attachments/types, keep async I/O non-blocking.  
**Scale/Scope**: Super Admin team (3–5 users) coordinating triage with system poised for multi-tenant growth; expect moderate request bursts during enrollment periods.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **I. Simplicity & Maintainability — PASS**: Commit to reusing existing FastAPI service layers and frontend headless hooks/components; avoid introducing alternate frameworks or notification infra beyond scoped polling.  
- **II. Consistent UX — PASS**: UI work will leverage shadcn/ui primitives + Tailwind tokens, maintain accessible states, pointer cues, and muted placeholders per UI standards.  
- **III. Rigorous Testing — PASS (with action)**: Plan includes pytest suites for claim lifecycle, notifications, and activation plus Vitest/MSW coverage for frontend polling flows; all PRs must pass `make ci`.  
- **IV. Secure & Config-Driven — PASS**: Solutions will honor slowapi throttling, parameterized queries, requestId logging, env-configured URLs, and avoid exposing PII; email + notification secrets remain in environment vars.  
- **V. Async & Performant Backend — PASS**: Continue async endpoints, leverage background jobs for heavy work, and ensure polling intervals do not block the event loop.  
- **VI. Modular & Reusable Architecture — PASS**: Design shared services (registration requests, notifications, audit logging) for reuse by other admin roles; no role-specific forks of similar logic.

*Post-Phase-1 Re-evaluation*: Design artifacts (research, data model, contracts, quickstart) remain compliant with all gates above; no new violations introduced.

## Project Structure

### Documentation (this feature)

```text
specs/[###-feature]/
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
│   ├── api/v1/endpoints/
│   ├── api/v1/dependencies/
│   ├── core/
│   ├── db/
│   ├── schemas/
│   └── services/
├── alembic/
│   └── versions/
└── tests/
    ├── api/
    ├── integration/
    └── unit/

apps/frontend/
├── src/
│   ├── api/
│   ├── components/
│   ├── features/
│   ├── hooks/
│   ├── pages/
│   ├── routes/
│   └── styles/
└── test/
    ├── fixtures/
    ├── mocks/
    └── utils/

infra/
├── docker-compose.dev.yml
├── docker-compose.yml
└── db/
```

**Structure Decision**: Full-stack web monorepo—feature work touches both `apps/backend/app/...` (async FastAPI services, routers, Alembic migrations, tests) and `apps/frontend/src/...` (React 19 SPA). Supporting infra files live under `infra/`.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

No constitution violations identified at this stage; table intentionally left empty.

## Design Addenda (Gap Remediation Commitments)

- Emails — submission and decisions: Implement registrant confirmation emails on submission (with two‑business‑day expectation) and decision emails on approval/rejection that include the reason code, university name, and request ID. Email send is non‑blocking with user‑safe feedback on failures; all sends/failures are audited.
- Responsive data tables: Enforce FR‑026 responsive behavior (≈25 rows desktop / ≈15 tablet / ≈10 phone) and stacked layout for narrow screens on both the Requests workbench and Dashboard tables; include UI tests at multiple breakpoints.
- Audit coverage completeness: Extend audit logging to ticket replies, activation completion and resend, and email send failures to satisfy FR‑018.
- Polling config alignment: Centralize front‑end polling intervals (15s dashboard/notifications; 30s workbench idle) in a shared constant and align with back‑end defaults.
- Rate limiting on public endpoints: Apply `slowapi` throttling to public submission, status, and resend endpoints to protect availability per constitution guidelines; add throttling tests.
- Retention cleanup verification: Confirm (or implement) scheduled permanent deletion for archived users/logs after 30 days; document ops expectations and add a minimal verification test.
