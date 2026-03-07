# Implementation Plan: Manual University User Signup (End-to-End)

**Branch**: `007-manual-university-signup` | **Date**: 2026-01-16 | **Spec**: `specs/007-manual-university-signup/spec.md`  
**Input**: Feature specification from `specs/007-manual-university-signup/spec.md`

**Note**: This plan is a Phase 0–2 design output. Implementation tasks live in `specs/007-manual-university-signup/tasks.md` (created by `/speckit.tasks`, not by this phase).

## Summary

Deliver a working, abuse-resistant “manual university signup” flow that matches the existing frontend screens:
Access Code verification → account details → password creation → 6-digit email OTP verification → account activation → redirect to login.

This phase defines the technical design, data model, and API contracts needed to implement backend functionality and wire the existing frontend UI to it.

## Technical Context

**Language/Version**: Backend Python 3.12 (FastAPI); Frontend TypeScript 5.9 (React 19)  
**Primary Dependencies**: FastAPI (async), SQLAlchemy[asyncio], Alembic, MySQL 8, Redis (throttling), RQ (jobs); React 19, Vite, TanStack Router/Query, Axios, Zod, Tailwind CSS v4, shadcn/ui, `@marsidev/react-turnstile`  
**Storage**: MySQL 8 (core data), Redis (SlowAPI rate limiting storage; existing auth throttling)  
**Testing**: Backend pytest + pytest-asyncio + httpx.ASGITransport; Frontend Vitest + Testing Library + MSW  
**Target Platform**: Linux server runtime (Docker Compose dev stack)  
**Project Type**: Web application (separate `apps/backend/` + `apps/frontend/`)
**Performance Goals**: Signup endpoints feel “instant” in normal conditions; countdowns and local typing remain responsive (no UI “blink” loops).  
**Constraints**: Async-only I/O in FastAPI; never leak tenant details on public failures; include `requestId` in error responses; config-driven verification/rate limits; Philippine Standard Time (Asia/Manila, UTC+08:00) timestamps via `app.core.timezone`.  
**Scale/Scope**: Low-to-moderate signup volume, but public endpoints must be hardened against brute-force and spam (access code probing, OTP resend floods).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Passes the constitution gates with the following commitments:

- **Simplicity/Maintainability**: Reuse existing patterns (`error_response`, `slowapi` limiter, async SQLAlchemy session, Turnstile verification service, existing mail sender patterns) and keep the manual-signup logic inside one dedicated domain service.
- **Consistent UX**: Frontend uses existing shadcn/ui components and patterns; all states (loading/empty/error/success) are explicit; verification countdown UX matches the product brief.
- **Rigorous Testing**: Add backend integration tests per public endpoint and frontend MSW-based tests for the signup flow (including throttling/error states).
- **Secure & Config-Driven**: Turnstile gating and rate limits are driven by settings; failures do not reveal internal tenant/role info; all errors include `requestId`.
- **Async & Performant**: DB + outbound HTTP (Turnstile verify, email send) are async; email dispatch uses FastAPI background tasks where appropriate.
- **Modular & Reusable**: The same verification/throttling approach can be reused for other public auth flows without duplicating logic.

**Post-Phase-1 Re-check**: Still passes (design stays within existing stack/patterns; no new dependencies required).

## Project Structure

### Documentation (this feature)

```text
specs/007-manual-university-signup/
├── plan.md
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
│   └── public_manual_signup.py          # New public endpoints for manual signup
├── models/
│   ├── registration_code.py             # New access code model (seeded + future admin-issued)
│   ├── department.py                    # New academic structure model (tenant-scoped)
│   ├── program.py                       # New academic structure model (tenant-scoped)
│   └── signup_email_otp.py              # New OTP challenge model for signup verification
├── schemas/
│   └── manual_signup.py                 # Request/response DTOs for the flow
└── services/
    ├── auth/
    │   └── manual_signup.py             # Domain service for the end-to-end signup flow
    └── security/
        └── verification_provider.py     # Existing Turnstile validator (reused)

apps/backend/alembic/versions/
└── 00xx_manual_signup_*.py              # New migrations for required tables/constraints

apps/backend/tests/
└── test_public_manual_signup_*.py       # Integration tests for new endpoints

apps/frontend/src/
├── api/
│   └── manual-signup.ts                 # New API client wrappers + DTOs
├── routes/public/signup/                # Existing UI screens (wired to real endpoints)
└── test/
    └── signup-university-flow.*.test.tsx

```

**Note**: This tree is illustrative, not exhaustive. The implementation may add small helper modules (e.g., token helpers, OTP helpers, draft-store utilities) while keeping the overall structure and boundaries.

**Structure Decision**: Use the existing `apps/backend/app/*` and `apps/frontend/src/*` layout and add the feature as a thin public API layer over a dedicated backend domain service, plus a small frontend API client wrapper consumed by the existing signup routes.

## Key Design Updates (based on review)

- **Password policy alignment**: Update backend + frontend to match the feature brief: 8–25 chars and must include at least one letter, number, and symbol/special character.
- **Username support**: Add a username field in Step 2 that is auto-filled from `{university_acronym}-{school_id}` (editable) and enforce uniqueness within the university tenant.
- **Username rules (final)**: 3–50 chars; lowercase letters (`a–z`), numbers (`0–9`), dots (`.`), hyphens (`-`) only; cannot begin or end with dot/hyphen. Normalize by lowercasing, trimming, turning spaces into hyphens, and removing unsupported characters.
- **Frontend Step 2 username UX (reuse proven rules)**: Use the same username sanitizing + validation approach already used in `/signup/register-university`:
  - Suggestion + normalization helpers: `generateUsernameSuggestion()` and `sanitizeUsernameInput()` from `apps/frontend/src/lib/strings/acronym.ts`.
  - Validation pattern: the same rule as university registration (3–50, lowercase letters/numbers/dot/hyphen only, no dot/hyphen at the ends).
- **Department storage**: Add `users.department_id` as a “home department” field (simple and broadly useful), while still validating student `program_id` belongs to that department and university.
- **Programs loading**: Do not return all programs on Step 1; load programs for the selected department via a small endpoint/query to avoid large payloads as universities grow.
- **Programs endpoint**: Add a dedicated Step 2 helper endpoint (example: `GET /api/v1/public/manual-signup/programs?ticket=...&departmentId=...`).
- **Step 4 refresh safety**: Specify cookie details (name, expiry, and flags) so Step 4 can resume after refresh without leaking sensitive info.
- **Step 4 recovery (cookie loss)**: Add a pending-signup resume endpoint that verifies identifier (email/username) + password and re-issues the pending cookie, without issuing a normal login session. If the OTP is expired/missing, the resume flow attempts to issue a new OTP using the same resend cooldown/lock semantics; if blocked, it returns pending timestamps without sending a new OTP.
- **Pending password reset (pre-activation)**: Add a manual-signup-specific password reset request/confirm flow for pending accounts (unverified + inactive) so users can recover if they forgot the Step 3 password before completing OTP verification. Reuse the existing reset token/email patterns (no second token system; `RESET_PASSWORD` intent) and ensure confirm does not activate the account. UI reuse convention: `/forgot-password?flow=manual-signup-pending` and `/reset-password?token=<token>&flow=manual-signup-pending` (reset emails link to the latter).
- **Activation gating (login safety)**: Create the user as pending/inactive at Step 3, and only mark the account active (`status=active`, `is_verified=true`, `is_active=true`) after OTP verification completes to satisfy the “no login before activation” requirement.
- **Access Code normalization**: Match codes case-insensitively and after trimming whitespace (recommended storage: uppercase).
- **Access Code consumption concurrency**: Consume codes only at Step 3 and enforce `current_uses < max_uses` via an atomic DB update so single-use codes cannot be over-consumed.
  - **Production (MySQL)**: additionally lock the `registration_codes` row (`SELECT ... FOR UPDATE`) in the create-account transaction before consuming it to tighten parity under concurrency.
  - **Tests (SQLite)**: a per-access-code lock may be used to keep the in-memory test database deterministic under concurrent requests.
- **OTP wrong-code lockout (final)**: Allow 3 wrong attempts, then lock progressively: 30s, 60s, 5m, 15m, then 60m for attempts 8+; attempts during lock do not increment counts.

## Proposed Defaults (Config-Driven)

These are implementation defaults (all must remain configurable via settings/env):

- **Access Code ticket TTL**: 15 minutes
- **Pending signup token/cookie TTL**: 2 hours
- **OTP expiry**: 5 minutes
- **Resend cooldown schedule**: 30s → 60s → 90s → 120s; on 5th resend attempt, lock resends for 5 minutes
- **Change-email throttling**: allow 3 consecutive changes per signup session; after 3, lock for 5 minutes (attempts during lock restart the 5-minute timer)
- **Wrong-OTP lockout**: allow 3 wrong attempts, then lock 30s/60s/5m/15m/60m (attempts during lock do not increment)
- **Pending resume rate limit**: 5/minute (public endpoint; adjust per environment)
- **Pending password reset request rate limit**: 3/minute (public endpoint; adjust per environment)

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

No constitution violations identified for this feature.

## Phase Plan

### Phase 0 — Outline & Research (output: `specs/007-manual-university-signup/research.md`)

- Confirm existing patterns for: request IDs, public error responses, Turnstile verification, email delivery, and throttling.
- Decide how to model: access codes, department/program lookup, OTP issuance/verification, resend/change-email throttles, and activation gating in login.

### Phase 1 — Design & Contracts (outputs: `data-model.md`, `contracts/*`, `quickstart.md`)

- Define data model changes needed to support manual signup end-to-end.
- Define API contracts for every frontend action in the 4-step flow, including refresh-safe status reads.
- Document a dev quickstart for seeding Access Codes and testing the flow locally.

### Phase 2 — Implementation (output: `tasks.md`, created later)

- Backend: add models + migrations, implement endpoints and domain service, and add integration tests.
- Frontend: wire existing signup routes to new API endpoints, implement durable step-4 state, and add MSW tests for the flow.
