# Implementation Plan: Login & Sign‑Up Pages (Routing + Placeholder UX)

**Branch**: `002-login-signup-pages` | **Date**: 2025-10-23 | **Spec**: /home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/specs/002-login-signup-pages/spec.md
**Input**: Feature specification from /home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/specs/002-login-signup-pages/spec.md

## Summary

- Goal: Add non‑functional but realistic Login, Sign‑Up, Forgot Password, and Sign‑Up sub‑flows with consistent navigation from the public landing page.
- Scope: Frontend routes and placeholder UIs only; no backend changes, no persistence, no emails, no authentication.
- Approach: Use TanStack Router for routes under the public shell; build UIs with shadcn/ui + Tailwind v4; show benign “Coming soon” on primary actions; ensure accessibility and responsive layouts.

## Technical Context

**Language/Version**: Frontend: TypeScript (React 19, Node.js 24.12.0+); Backend: Python 3.12.10 (no changes this phase)  
**Primary Dependencies**: Frontend: TanStack Router, shadcn/ui, Tailwind CSS v4, Testing Library + Vitest; Backend stack present but unused here (FastAPI, SQLAlchemy, MySQL, Alembic, Redis, RQ)  
**Storage**: N/A for this phase (no data persisted)  
**Testing**: Frontend: Vitest + Testing Library + MSW (MSW likely unused this phase); Backend: pytest available but unused  
**Target Platform**: Web app (desktop and mobile web)  
**Project Type**: Web application (frontend + backend monorepo)  
**Performance Goals**: UI navigations under 100ms perceived on dev; “Coming soon” feedback rendered within 0.5s  
**Constraints**: No DB/API calls in this phase; adhere to shadcn/ui + Tailwind; maintain accessibility and consistent header/footer  
**Scale/Scope**: New public routes: `/login`, `/signup`, `/signup/register-university`, `/signup/university`, `/signup/university/missing`, `/signup/university/register`, `/forgot-password`

Resolved unknowns (see research.md for details):
- Logo usage on Sign‑Up (asset, sizing, placement, alt text)
- Modal copy for eligibility reminder (non‑blocking, dismissible)
- Back control behavior (history‑first, Home fallback)
- Explanation page copy points and actions (Contact with `returnTo`, Return to Sign up emphasized, Home)

## Constitution Check

Gates derived from project constitution (/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/.specify/memory/constitution.md):
- Use shadcn/ui components and Tailwind CSS v4 for UI. Status: Pass (planned)
- Use TanStack Router and existing Axios client for API. Status: Pass (no API used this phase)
- Tests required for new code; `make ci` must pass. Status: Pass (planned frontend tests)
- Accessibility and consistent UX patterns; ECharts standardization. Status: Pass (charts N/A in this phase)
- Configuration via env vars; no secrets committed. Status: Pass (no new envs required)

Result: No violations identified pre‑design.

## Project Structure

### Documentation (this feature)

```text
specs/002-login-signup-pages/
├── plan.md              # This file (/speckit.plan output)
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
└── contracts/           # Phase 1 output (openapi.yaml)
```

### Source Code (repository root)

```text
apps/backend/
├── app/
│   ├── api/
│   ├── core/
│   ├── db/
│   └── main.py
└── tests/

apps/frontend/
├── src/
│   ├── components/
│   ├── content/
│   ├── routes/
│   │   ├── router.tsx
│   │   ├── paths.ts
│   │   └── public/
│   │       ├── home.tsx
│   │       ├── about.tsx
│   │       ├── contact.tsx
│   │       ├── login.tsx                      # new
│   │       ├── signup.tsx                     # new
│   │       ├── signup/
│   │       │   ├── register-university.tsx    # new
│   │       │   ├── university.tsx             # step 1 (new)
│   │       │   ├── university-missing.tsx     # explanation (new)
│   │       │   └── university-register.tsx    # step 2 (new)
│   │       └── forgot-password.tsx            # new
│   └── test/
└── tests/
```

**Structure Decision**: Extend existing TanStack Router public routes with new public auth-related pages; no backend changes; maintain shared header/footer layout via `AppShell`.

## Complexity Tracking

No constitution violations; tracking not required.

## Phase 0: Outline & Research

### Unknowns extracted from Technical Context
- Logo asset usage specifics on Sign‑Up (use `/proficiency-logo.svg`; recommended width 120–160px; right-aligned within the card area; ensure alt text).
- Eligibility modal copy on Login → Sign‑Up prompt (brief reminder that accounts require university participation; include dismissibility hint; no blocking).
- Back control behavior (prefer history back with fallback to Home `/`).
- Explanation page copy tone and exact text (concise, three points listed in spec; include links: Contact, Return to Sign up [emphasized], Go to Home).

### Research tasks
- Research logo usage and layout within shadcn/ui Card patterns for responsive placement.
- Find best practices for non-blocking dialogs and keyboard accessibility in web UIs.
- Determine navigation patterns for “back” behavior in single-page apps (history vs. fallback).
- Draft concise copy for the explanation page following UX and accessibility guidelines.

### Consolidated Findings (see research.md for details)
- Decision: Adopt root-level public routes listed above; keep consistent with existing public route organization under `apps/frontend/src/routes/public`.
- Decision: Use shadcn/ui Card, Button, Input, Checkbox, Dialog; Tailwind utility for layout; toast for “Coming soon”.
- Decision: Back uses `history.back()` when previous exists; fallback link to Home.
- Decision: Use query param `returnTo` when navigating to Contact from explanation page; on Contact completion, route back to `returnTo` if present.

## Phase 1: Design & Contracts

### Data Model (conceptual)
- Visitor: unauthenticated user exploring public pages.
- UniversityOption (conceptual): non-persistent list item used to illustrate selection.

### API Contracts
- No backend endpoints are introduced in this phase. Provide `contracts/openapi.yaml` with empty `paths: {}` and project metadata.

### Quickstart
- Start frontend: `make dev-frontend`. Navigate to `/signup` and `/login` to explore flows.
- Run CI: `make ci` (should pass with added frontend route tests).

### Agent Context Update
- Run `.specify/scripts/bash/update-agent-context.sh codex` to record newly planned technologies/components (no new libs beyond existing stack).

## Constitution Check (Post-Design)
- All gates remain satisfied: shadcn/ui + Tailwind, TanStack Router, tests planned, no backend changes, no secrets or persistence.
