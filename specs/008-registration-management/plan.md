# Implementation Plan: Registration Management (Access Codes)

**Branch**: `008-registration-management` | **Date**: 2026-02-20 | **Spec**: `specs/008-registration-management/spec.md`  
**Input**: Feature specification from `specs/008-registration-management/spec.md`

**Note**: This plan is a Phase 0–2 design output. Implementation tasks live in `specs/008-registration-management/tasks.md` (created by `/speckit.tasks`, not by this phase).

## Summary

Implement backend behavior + persistence for the existing University Admin “Registration Management → Access Codes” module, and wire the frontend from mock data to real APIs.

Scope includes: KPI summaries, list/search/filter with correct derived statuses, secure details + audit log view, guided generation (system-generated codes only), active-code edits (limits + expiry), typed-confirmation revocation, terminal-code archiving with a 7-day restore window and automatic enforcement of permanent deletion after the window (opportunistic purge on list/detail/restore; optional background automation), and strict concurrency safeguards for both admin edits and registrant activations.

This plan intentionally reuses the existing manual signup access code foundations (`registration_codes`) and the existing audit log table (`audit_logs`) while aligning behaviors to `docs/planning/plans/registration-management-module-feature-brief.md` and the current mock UI (`apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`).

**Authority note**: For feature 008, the behavioral source of truth is `specs/008-registration-management/spec.md` and the API contract `specs/008-registration-management/contracts/access-codes.openapi.yaml`. Other documents are contextual references only and must not override 008 requirements/terminology when conflicts exist.

## Technical Context

**Language/Version**: Backend Python 3.12 (FastAPI); Frontend TypeScript 5.9 (React 19)  
**Primary Dependencies**: FastAPI (async), SQLAlchemy[asyncio], Alembic, MySQL 8, Redis, RQ; React 19, Vite, TanStack Router/Query, Axios, Zod, Tailwind CSS v4, shadcn/ui  
**Storage**: MySQL 8 (core data), Redis (rate limits + job queue)  
**Testing**: Backend pytest + pytest-asyncio + httpx.ASGITransport; Frontend Vitest + Testing Library + MSW  
**Target Platform**: Linux server runtime (Docker Compose dev stack)  
**Project Type**: Web application (separate `apps/backend/` + `apps/frontend/`)
**Performance Goals (Engineering Targets; not a merge gate)**: For a tenant with up to ~10,000 access codes (typical < ~2,000), paginated list/search responses target p95 ≤ 500ms for `page_size=25` (measured server-side); details/audit responses target p95 ≤ 300ms. Smart search keeps a local input state and debounces server fetch/router updates by ~250–300ms to avoid UI “blink” loops. Validate via `EXPLAIN`/index review and a dev spot-check (see `specs/008-registration-management/quickstart.md`).  
**Constraints**: Async-only I/O in FastAPI; strict tenant scoping; user-safe error responses with `requestId`; Philippine Standard Time (Asia/Manila, UTC+08:00) via `app.core.timezone`; do not log secrets/PII; preserve `audit_logs.ip_address` non-null writes (`0.0.0.0` sentinel for system/job events).  
**Scale/Scope**: Tenant-scoped code lists (university admins only) with low-to-moderate volumes; correctness under concurrent admin edits and concurrent signup activations is mandatory.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Passes the constitution gates with the following commitments:

- **Simplicity/Maintainability**: Reuse existing patterns (async SQLAlchemy sessions, standardized `error_response`, role guards via `require_session_user` + `fetch_role_names`, and the existing `AuditLog` model) and keep new logic in a focused service module.
- **Consistent UX**: Hard UI freeze for the existing Access Codes module UI/UX; do in-place API wiring and only requirement-driven UI edits (no redesign). Guardrails and a frontend file allowlist are defined in `specs/008-registration-management/tasks.md` ("Frontend UI Freeze").
- **Rigorous Testing**: Add backend integration tests for all new endpoints (including conflicts/concurrency) and frontend tests for primary flows using MSW.
- **Secure & Config-Driven**: Tenant isolation is enforced server-side; error responses include `requestId`; no audit logs for read-only access actions (list/detail/audit-log load, reveal/copy); archive restore window is explicit and enforced consistently; audit API responses never expose `ip_address`.
- **Async & Performant**: All DB access remains async; list endpoints are paginated; avoid N+1 lookups in list/details.
- **Modular & Reusable**: Access code status derivation and validation rules are encapsulated so manual signup and admin management stay consistent.

**Frontend guardrails**: The accepted design baseline is the current University Admin "Registration Management → Access Codes" screen. See `specs/008-registration-management/tasks.md` for the frontend allowlist and explicit "do-not-touch" list; feature 008 implementation must not modify global styles or shared UI component primitives.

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
apps/backend/app/
├── api/v1/endpoints/
│   ├── public_manual_signup.py            # Update: pass client IP to access-code audit logging
│   └── university_admin_access_codes.py   # New endpoints for Registration Management (Access Codes)
├── models/
│   └── registration_code.py               # Update: admin metadata, archiving fields, optimistic version
├── schemas/
│   └── access_codes.py                    # New request/response DTOs (admin access codes + audit entries)
└── services/
    ├── auth/
    │   └── manual_signup.py               # Update: emit access-code audit events on successful activation
    └── registration/
        └── access_codes.py                # New domain service (list/create/update/revoke/archive/restore/audit)

apps/backend/alembic/versions/
└── 0028_reg_codes_admin_fields.py         # New migration for registration_codes admin fields + indexes

apps/backend/tests/integration/
└── test_university_admin_access_codes.py  # New integration tests for all endpoints + concurrency safeguards

apps/frontend/src/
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

**Structure Decision**: Use the existing `apps/backend/app/*` and `apps/frontend/src/*` layout and add a thin API layer over a dedicated backend service module, plus a small frontend API client wrapper consumed by the existing Access Codes page.

## Proposed Defaults (Config-Driven Where Reasonable)

- **Archive restore window**: 7 days (per `spec.md` FR-036/FR-038)
- **Deletion enforcement**: enforce the 7-day rule via opportunistic purge on list/detail/restore (and optionally a background job); correctness MUST NOT depend on manual cleanup (per `spec.md` FR-038)
- **Code value policy**: follow `spec.md` FR-005 for `{UNIVERSITY_TOKEN}-{ROLE_TOKEN}-{RANDOM_TOKEN}` format, token derivation, uniqueness, and legacy/pre-seeded code tolerance
- **Random token length**: 8–10 chars from an ambiguity-safe alphabet (must satisfy `spec.md` FR-005 minimums)
- **Unlimited uses storage**: store as a sentinel `max_uses` value (see `research.md`)
- **Paging defaults**: `page_size=25`, `max page_size=100`
- **Stable default ordering**: per `spec.md` FR-013 (`status_rank ASC`, then `created_at DESC`, then `id DESC`; API/UI `createdAt` maps to DB/query `created_at`)
- **Audit IP persistence**: per `spec.md` FR-022 (request-triggered events use request IP; system/job events store `0.0.0.0`; API payload omits IP)
- **Derived audit events**: per `spec.md` FR-019/FR-021 and the “Audit Action Taxonomy” appendix (log-once emission rules; never emit derived events from public verify)
- **Generate wizard smart guidance**: per `spec.md` FR-042 + “FR-042 Copy Contract” appendix (expiry presets `+7 days`, `+30 days`, `+90 days`; microcopy is test-locked)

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

### Phase 2 — Implementation (driven by `specs/008-registration-management/tasks.md`)

- Backend: add endpoints + service, write migration(s), add audit logging, and add integration tests.
- Frontend: replace mock data with TanStack Query + real APIs, add archived tab and revoke confirmation, and add MSW-based tests.

## Doc-Quality Gate (2026-02-22)

Gate executed across `spec.md`, `plan.md`, `tasks.md`, and `contracts/access-codes.openapi.yaml`:

- **createdAt ↔ created_at parity**: PASS (ordering terminology is consistent and explicitly mapped across all four docs).
- **FR/NFR/SC support-tag completeness**: PASS (`tasks.md` contains complete traceability coverage for `FR-001..FR-042`, `NFR-001..NFR-004`, and `SC-001..SC-006`).
- **FR-042 copy parity**: PASS (the exact warning strings, CTA label, and expiry preset labels in the contract/quickstart match `spec.md` “FR-042 Copy Contract”).
