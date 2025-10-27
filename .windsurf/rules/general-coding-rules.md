---
trigger: always_on
---

---

## description: Applies general coding rules across all file types to maintain quality, consistency, and prevent common errors.

-   Truthfulness & scope
    -   Verify information before presenting it; avoid speculation.
    -   Make focused, minimal changes per PR; do not alter unrelated code.
    -   Provide edits in a single atomic chunk per file when possible.
-   Problem solving
    -   Fix root causes, not symptoms. Enumerate plausible causes first, then implement targeted changes.
    -   Prefer small, testable steps; add or update tests alongside fixes.
-   Style & readability
    -   Favor descriptive names over abbreviations. Keep functions cohesive and modules focused.
    -   Follow existing style: Ruff for Python, ESLint/Prettier for frontend (configs in `pyproject.toml` and `frontend/eslint.config.js`).
    -   Avoid purely cosmetic changes (e.g., whitespace-only).
-   Modularity & reuse
    -   Design features as role-agnostic building blocks and reuse them across Students, Faculty, Department Heads, Admins, and Super Admins.
    -   Backend: centralize shared domain logic in services/utilities; express role differences via configuration, policy/permissions, and adapters—not per-role forks.
    -   Frontend: prefer headless hooks and composition-friendly components (CVA/variants) built on shadcn/ui; pass role capabilities via props/config.
    -   Avoid duplicating similar flows (e.g., forms, submissions, analytics); keep a single canonical implementation and layer presentation differences.
-   Safety & security
    -   Never commit secrets or real `.env` files. Use environment variables and `.env.example`.
    -   Validate inputs at boundaries; sanitize and escape data rendered to the UI.
    -   Use parameterized queries via SQLAlchemy; never build SQL strings manually.
    -   Honor rate limiting for public endpoints; avoid leaking internal details in responses.
-   Performance
    -   Prefer async I/O patterns in the backend; avoid blocking calls in request handlers.
    -   Avoid N+1 DB queries; paginate large result sets; cache where warranted.
    -   In the frontend, avoid unnecessary re-renders; prefer TanStack Query for caching and background refresh.
-   Logging & errors
    -   Log errors with a `requestId`; never log secrets. No complex tracing required.
    -   Return user-safe error messages; see `helpful-standards/error-handling-guidelines.md`.
-   Testing
    -   Write tests for new code and regressions. Keep them deterministic and isolated.
    -   Backend: pytest with async patterns and httpx; Frontend: Vitest + Testing Library.
    -   Avoid network and external services in unit tests; mock them.
-   Configuration & dependencies
    -   Respect toolchain versions (Python 3.12, Node >= 22.20). Use `Makefile` tasks for setup and checks.
    -   Pin and sync backend deps via `backend/requirements-*.txt`; manage frontend deps via `npm ci`.
-   UX & accessibility
    -   Favor clarity and consistency in UI; follow `helpful-standards/ui-ux-principles.md`.
    -   Ensure accessible labels, roles, and keyboard navigation.

For stack-specific practices, see `helpful-standards/development-guidelines.md` and `helpful-standards/testing-guidelines.md`.
