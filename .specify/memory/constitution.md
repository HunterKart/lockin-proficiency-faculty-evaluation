<!--
Sync Impact Report:
- Version change: 1.4.4 → 1.5.0 (minor: added token-efficient agent communication and governance-doc compression guidance)
- Modified principles: Prompt-Aware and Evidence-Based Planning
- Added principles: Token-Efficient Agent Communication
- Added sections: N/A
- Removed sections: N/A
- Templates requiring updates:
  - ✅ .specify/templates/plan-template.md (no changes needed)
  - ✅ .specify/templates/spec-template.md (no changes needed)
  - ✅ .specify/templates/tasks-template.md (no changes needed)
- Follow-up TODOs: None
-->

# Proficiency Constitution

## Core Principles

### I. Simplicity and Maintainability

Every feature and implementation must prioritize simplicity and maintainability. We favor lean, clear, and direct solutions over complex or over-engineered alternatives. Adherence to existing patterns, as found in `apps/backend/app/*` and `apps/frontend/src/*`, is mandatory to ensure consistency.

### II. Consistent and High-Quality User Experience

The user interface must be clean, intuitive, and consistent. This is enforced through the mandatory use of `shadcn/ui` for components and `Tailwind CSS` for styling. All data visualizations must use `ECharts`. Interactive controls must advertise availability with pointer cursors, while disabled states clearly communicate inoperability. Placeholder copy must use the muted foreground token from `apps/frontend/src/styles/globals.css` so hints stay supportive rather than competing with labels. Motion and transitions must be intentional, lightweight, and respectful of `prefers-reduced-motion`, avoiding patterns that trigger layout thrash or perceptible jank. UI work must also avoid ornamental or generic AI-style treatments that weaken hierarchy, readability, or fidelity to the product's existing visual language. Operational data tables and matrix-style views must follow one shared interaction model defined in `helpful-standards/ui-ux-principles.md` and the frontend guide, including explicit action-based record access as the default rather than row-wide click targets unless an approved exception is documented. User instructions, supplied mockups/reference screens, committed frontend patterns, and repo-defined tokens outrank skill defaults or improvised aesthetics. The goal is to provide a clear, data-first experience for all user roles, following the guidelines in `helpful-standards/ui-ux-principles.md`.

### III. Rigorous Testing and Quality Assurance

All new code and bug fixes must be accompanied by tests. The project enforces a strict quality gate through `make ci`, which includes formatting, linting, type-checking, and running the test suites for both frontend and backend. Backend testing uses `pytest` with `pytest-asyncio`, and frontend testing uses `Vitest` with `Testing Library`. The GitHub workflow in `.github/workflows/ci.yml` must stay aligned with the same lint, typecheck, and test surface even when CI adds environment-specific checks such as builds or migrations.

Frontend tests must be intentionally classified and written accordingly:

-   Unit tests: fast, focused, deterministic checks for a small module/component/hook, with minimal runtime dependencies and no full route/app-shell flows unless the subject itself is the route boundary.
-   Integration tests: multi-component or route-level flows (often with Router + React Query + MSW) that validate realistic behavior across boundaries; these may be slower than unit tests but must remain deterministic and state-driven.
-   Frontend suite shape and stability: choose the smallest tier that proves the behavior, keep integration suites behavior-scoped rather than growing catch-all files, extract repeated router/query/MSW bootstrapping into shared helpers, and treat file splitting or batched execution as the first-line fix for load-sensitive suites before widening global timeouts.
-   Timeout and flake fixes: treat timeouts as a debugging signal, not a first-line configuration problem. Identify which timeout fired (Vitest test timeout vs Testing Library async wait timeout), reproduce, and fix synchronization/race conditions before increasing time budgets.

Follow `helpful-standards/testing-guidelines.md`; prefer `httpx.ASGITransport` and `respx` for backend external HTTP, and MSW for frontend API mocks.

### IV. Secure and Configuration-Driven Development

Follow the 12-factor app methodology. Manage configuration via `.env` (never commit real secrets). Enforce rate limiting with `slowapi`. Validate inputs and use parameterized SQLAlchemy queries. Include a `requestId` in error responses and logs, and never log secrets or PII.

### V. Asynchronous and Performant Backend

The backend is built on FastAPI and must remain highly performant. All I/O-bound operations, especially database access and external API calls, must be asynchronous to avoid blocking the event loop. Long-running or computationally expensive tasks should be offloaded to background workers using RQ.

### VI. Modular and Reusable Architecture

Features must be designed as modular, role-agnostic building blocks to maximize reuse and speed of delivery.

-   Backend: implement shared domain services and utilities once; express role-specific behavior via configuration, policy/permissions, and adapters instead of forking per role. Keep services pure and testable; mount them behind slim API handlers.
-   Frontend: favor headless hooks and composition-friendly components (CVA/variants) derived from shadcn/ui primitives. Pass role capabilities and display rules via props/config rather than duplicating screens.
-   Cross-cutting features (e.g., evaluation forms, submissions, analytics): maintain a single canonical flow with role gates and presentation differences layered on top.
-   Testing: cover shared modules with role-variant scenarios to prevent drift while avoiding copy-pasted tests per role.

### VII. Prompt-Aware and Evidence-Based Planning

Plans and implementation decisions must start from the user's actual instructions, provided artifacts, and verified repository truth. Before building, fixing, adjusting, or polishing anything, human and AI contributors must inspect the relevant code, config, docs, and interfaces; research external behavior when needed; analyze likely causes and solution paths; and cross-verify findings before committing to a plan. Contributors should use the planning workflow appropriate to their active environment, but repository workflow must not depend on any single planning tool or assistant mode.

### VIII. Token-Efficient Agent Communication

AI contributors must keep repo-facing natural-language output terse, high-signal, and low-filler. When the active environment provides `Caveman` plugin capabilities, contributors must use `caveman:caveman` in `full` mode by default for status updates, plans, findings, summaries, reviews, and final handoff notes unless clarity or safety temporarily requires fuller wording. When maintaining authoritative natural-language governance or memory docs such as `AGENTS.md`, scoped guides, `.specify/memory/constitution.md`, `GEMINI.md`, or similar standards files, contributors should use `caveman:compress` when it is available and when compression can preserve headings, code blocks, inline code, URLs, commands, file paths, and policy meaning exactly. If those capabilities are unavailable, contributors must still follow the same concise communication standard manually rather than reverting to verbose assistant prose.

## Technology Stack

This project has a defined technology stack that must be adhered to. Additions or changes require justification and approval.

-   **Backend:** FastAPI (async), SQLAlchemy (asyncio), MySQL 8, Alembic, Redis, RQ, Pydantic v2.
-   **Frontend:** React 19, Vite, TypeScript, Tailwind CSS v4, shadcn/ui, TanStack Router, TanStack Query, ECharts.
-   **Infrastructure:** Docker Compose, Nginx, Caddy.

## Development Workflow

Development must follow the established workflows to ensure consistency and quality.

-   **Commands:** Use `Makefile` targets (`make setup`, `make dev-backend`, `make ci`, etc.) for all common development tasks.
-   **Frontend Components:** Use the `shadcn/ui` CLI to add new UI components. Do not manually copy or fork components.
-   **API Development:** Backend endpoints are added under `apps/backend/app/api/v1/endpoints/` and mounted in the main router. The frontend interacts with the API via the pre-configured Axios client in `apps/frontend/src/api/client.ts`.
-   **Database Migrations:** All schema changes must be managed through Alembic migrations.
-   **Environment and Docs:** Configure `VITE_API_BASE_URL` as the backend origin (example: `http://localhost:8000`, not `.../api`). Fetch dependency docs via Context7 and align with pinned versions.
-   **Linting:** Maintain Ruff’s import grouping (`stdlib → third-party → first-party`) so `ruff check --select I` and `make lint` stay clean.
-   **Frontend Tests:** Keep Vitest mocks aligned with runtime hooks—`@tanstack/react-router` mocks must expose `useNavigate` and `useRouterState` for login/signup flows.
-   **Frontend Test Workflow:** Maintain the unit/integration split in Vitest configs and scripts. `make test`/`make ci` are the canonical gates and must run both frontend tiers. `npm --prefix apps/frontend run test:integration` is the repo's full integration command and batches one file at a time by default for stability during whole-suite runs, with a single retry reserved for residual load-sensitive flakes, while explicit file targets remain the preferred direct path for focused debugging. Prefer explicit, state-based waits and controlled async gates in tests; do not simulate network slowness with real `setTimeout` sleeps when a deterministic deferred response can express the same behavior.
-   **Timezone Handling:** Persist and compare datetimes using the project helpers in `app.core.timezone`, which enforce Philippine Standard Time (Asia/Manila, UTC+08:00); never rely on naive `datetime.now()`.
-   **Agent Communication & Compression:** Keep authoritative agent-facing docs aligned on the `Caveman` communication/compression policy. When that policy changes, update this Constitution, `AGENTS.md`, scoped `AGENTS.md`, `docs/README.md`, `GEMINI.md`, and the relevant `helpful-standards/*` docs together.
-   **Planning Workflow Ownership:** This Constitution defines non-negotiable planning principles, not tool-specific command flow. Contributor workflow details live in `AGENTS.md`, while Speckit artifact generation and command sequencing live under `.specify/templates/` and `.specify/scripts/`.
-   **Documentation:** Keep core docs aligned with the repo and CI. See `docs/README.md` for which docs are authoritative and how to label planned vs current behavior. Agent-facing workflow docs must also keep frontend UI/UX guardrails and fallback behavior current when tool-specific skills or instructions change.

## Governance

This Constitution is the authoritative guide for the project. All development, reviews, and contributions must align with these principles.

-   **Compliance:** All pull requests must be reviewed for compliance with this constitution.
-   **Amendments:** Changes to this constitution require a pull request, discussion, and approval. Approved changes must be reflected in a version bump.
-   **Versioning:** MAJOR for incompatible governance/principle removals or redefinitions; MINOR for new sections or materially expanded guidance; PATCH for clarifications, wording, and non-semantic refinements.

**Version**: 1.5.0 | **Ratified**: 2025-10-23 | **Last Amended**: 2026-04-12
