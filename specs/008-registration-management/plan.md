# Implementation Plan: Registration Management (Access Codes)

**Branch**: `008-registration-management` | **Date**: 2026-02-20 | **Spec**: `specs/008-registration-management/spec.md`  
**Input**: Feature specification from `specs/008-registration-management/spec.md`

**Note**: This plan is a Phase 0–2 design output. Implementation tasks live in `specs/008-registration-management/tasks.md` (created by `/speckit.tasks`, not by this phase).

## Summary

Implement backend behavior + persistence for the existing University Admin “Registration Management → Access Codes” module, and wire the frontend from mock data to real APIs.

Scope includes: KPI summaries, list/search/filter with correct derived statuses, secure details + audit log view, guided generation (system-generated codes only), active-code edits (limits + expiry), typed-confirmation revocation, terminal-code archiving with 7-day restore window and automatic permanent deletion, and strict concurrency safeguards for both admin edits and registrant activations.

This plan intentionally reuses the existing manual signup access code foundations (`registration_codes`) and the existing audit log table (`audit_logs`) while aligning behaviors to `docs/feature-specs-temp/plans/registration-management-module-feature-brief.md` and the current mock UI (`frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`).

## Technical Context

**Language/Version**: Backend Python 3.12 (FastAPI); Frontend TypeScript 5.9 (React 19)  
**Primary Dependencies**: FastAPI (async), SQLAlchemy[asyncio], Alembic, MySQL 8, Redis, RQ; React 19, Vite, TanStack Router/Query, Axios, Zod, Tailwind CSS v4, shadcn/ui  
**Storage**: MySQL 8 (core data), Redis (rate limits + job queue)  
**Testing**: Backend pytest + pytest-asyncio + httpx.ASGITransport; Frontend Vitest + Testing Library + MSW  
**Target Platform**: Linux server runtime (Docker Compose dev stack)  
**Project Type**: Web application (separate `backend/` + `frontend/`)  
**Performance Goals**: Admin list/search feels “instant” for typical tenant sizes; search input remains responsive (debounced; no UI “blink” loops).  
**Constraints**: Async-only I/O in FastAPI; strict tenant scoping; user-safe error responses with `requestId`; Philippine Standard Time (Asia/Manila, UTC+08:00) via `app.core.timezone`; do not log secrets/PII.  
**Scale/Scope**: Tenant-scoped code lists (university admins only) with low-to-moderate volumes; correctness under concurrent admin edits and concurrent signup activations is mandatory.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Passes the constitution gates with the following commitments:

- **Simplicity/Maintainability**: Reuse existing patterns (async SQLAlchemy sessions, standardized `error_response`, role guards via `require_session_user` + `fetch_role_names`, and the existing `AuditLog` model) and keep new logic in a focused service module.
- **Consistent UX**: Keep the shadcn/ui-based UI consistent; add only the minimal UI changes required to match the accepted feature behaviors (revocation confirmation phrase, archived tab, system-generated-only codes).
- **Rigorous Testing**: Add backend integration tests for all new endpoints (including conflicts/concurrency) and frontend tests for primary flows using MSW.
- **Secure & Config-Driven**: Tenant isolation is enforced server-side; error responses include `requestId`; no audit logs for code reveal/copy/view actions; archive restore window is explicit and enforced consistently.
- **Async & Performant**: All DB access remains async; list endpoints are paginated; avoid N+1 lookups in list/details.
- **Modular & Reusable**: Access code status derivation and validation rules are encapsulated so manual signup and admin management stay consistent.

**Post-Phase-1 Re-check**: Still passes (design stays within existing stack/patterns; no new dependencies required).

## Project Structure

### Documentation (this feature)

```text
specs/008-registration-management/
├── spec.md
├── plan.md
├── checklists/
│   └── requirements.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
└── tasks.md
```

### Source Code (repository root)

```text
backend/app/
├── api/v1/endpoints/
│   └── university_admin_access_codes.py   # New endpoints for Registration Management (Access Codes)
├── models/
│   └── registration_code.py               # Update: admin metadata, archiving fields, optimistic version
├── schemas/
│   └── access_codes.py                    # New request/response DTOs (admin access codes + audit entries)
└── services/
    └── registration/
        └── access_codes.py                # New domain service (list/create/update/revoke/archive/restore/audit)

backend/alembic/versions/
└── 00xx_registration_codes_admin.py       # New migration for registration_codes admin fields + indexes

backend/tests/integration/
└── test_university_admin_access_codes.py  # New integration tests for all endpoints + concurrency safeguards

frontend/src/
├── api/
│   └── university-admin/
│       └── access-codes.ts                # New API client wrappers + DTOs
├── features/university-admin/registration/access-codes/
│   └── AccessCodesPage.tsx                # Update: TanStack Query integration + archived tab + revoke flow
└── test/
    ├── api/
    │   └── university-admin-access-codes.ts
    └── access-codes-management.test.tsx
```

**Structure Decision**: Use the existing `backend/app/*` and `frontend/src/*` layout and add a thin API layer over a dedicated backend service module, plus a small frontend API client wrapper consumed by the existing Access Codes page.

## Proposed Defaults (Config-Driven Where Reasonable)

- **Archive restore window**: 7 days (after which the code is permanently deleted and cannot be restored)
- **Code format**: `{UNIVERSITY_ACRONYM}-{ROLE_TOKEN}-{RANDOM}` (uppercase, hyphen-separated)
- **Random token**: 8–10 chars from a no-ambiguous-character alphabet
- **Unlimited uses storage**: store as a sentinel `max_uses` value (see `research.md`)
- **Paging defaults**: `page_size=25`, `max page_size=100`

## Phase Plan

### Phase 0 — Outline & Research (output: `specs/008-registration-management/research.md`)

- Resolve the remaining design choices surfaced by the analysis doc:
  - status derivation vs stored terminal states (and how to enforce “no reactivation”)
  - unlimited uses representation that preserves existing manual-signup behavior
  - archiving + 7-day restore + “automatic” permanent deletion approach within existing infra
  - audit log scope and action taxonomy aligned to UI expectations
  - timestamp formatting strategy (ISO vs display-ready) and minimal frontend alignment changes

### Phase 1 — Design & Contracts (outputs: `data-model.md`, `contracts/*`, `quickstart.md`)

- Define `registration_codes` schema updates, constraints, and indexes.
- Define API contracts for list/summary, generate, detail, update, revoke, archive/restore, and audit log views.
- Document a dev quickstart for running the stack, seeding data, and smoke-testing all flows.
- Update agent context via `.specify/scripts/bash/update-agent-context.sh codex`.

### Phase 2 — Implementation (output: `tasks.md`, created later)

- Backend: add endpoints + service, write migration(s), add audit logging, and add integration tests.
- Frontend: replace mock data with TanStack Query + real APIs, add archived tab and revoke confirmation, and add MSW-based tests.
