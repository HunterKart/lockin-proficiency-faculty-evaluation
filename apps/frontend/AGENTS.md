# AGENTS.md — Frontend Guide

This file applies to work inside `apps/frontend`. Read the root `AGENTS.md` first.

## Stack and entrypoints

- Stack: React 19, Vite, TypeScript, Tailwind CSS v4, shadcn/ui, Axios, Zod, TanStack Router, TanStack Query, ECharts
- API client: `src/api/client.ts`
- Auth session helpers: `src/api/auth.ts`, `src/lib/auth-cache.ts`
- Router: `src/routes/router.tsx`
- Features: `src/features/`
- Shared components: `src/components/`
- Hooks: `src/hooks/`
- Styles and tokens: `src/styles/globals.css`
- Tests: `src/test/`
- shadcn config: `components.json`

## Frontend commands

- Dev server: `make dev-frontend`
- Lint: `npm --prefix apps/frontend run lint`
- Typecheck: `npm --prefix apps/frontend run typecheck`
- Unit tests: `npm --prefix apps/frontend run test:unit -- --run`
- Integration tests: `npm --prefix apps/frontend run test:integration -- --run`
- Build: `npm --prefix apps/frontend run build`

## Working rules

- Use shadcn/ui through the CLI and compose from existing components; do not fork component source.
- Use `src/api/client.ts` for HTTP and keep `VITE_API_BASE_URL` environment-driven.
- Use TanStack Query for server state and TanStack Router for navigation.
- When touching auth flows, use `clearAuthSessionCache`, `resetAuthEnvironment`, `sessionQueryOptions`, and `ensureSession`; refetch session state before navigation.
- Use the headless logger in `src/lib/logger.ts`; do not call `console.*` directly in app code.
- Use the tokens in `src/styles/globals.css`; keep placeholder text on the muted-foreground token.
- Charts must use ECharts. Do not add a second charting library.
- Search inputs should debounce updates and keep a local input state.
- Reuse shared UI patterns when they fit, especially `src/components/common/StatusFilterDropdown.tsx` and `src/components/common/TablePagination.tsx`.
- Provide loading, empty, error, and success states, plus accessible labels, roles, and keyboard support.
- Interactive controls should show pointer cursors; disabled states should stay visually consistent.

## Tests

- Unit tier: colocated `src/**/*.test.*` outside `src/test/**`
- Integration tier: `src/test/**/*.test.*`
- Shared setup lives in `src/test/setup.shared.ts`, `src/test/setup.unit.ts`, and `src/test/setup.integration.ts`
- MSW runs with `onUnhandledRequest: 'error'`; every network call in a test needs a handler or explicit mock.
- Derive handler URLs from `getTestApiBase()` in `src/test/api.ts`.
- Do not use real `setTimeout` sleeps for async timing; use controlled deferred responses instead.
- If you manipulate theme state manually in a test, clear temporary theme-transition DOM state before asserting.
