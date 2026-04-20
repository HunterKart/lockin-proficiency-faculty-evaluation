# AGENTS.md — Frontend Guide

This file applies to work inside `apps/frontend`. Read the root `AGENTS.md` first. The root file owns repo-wide rules and cross-app sharp edges; this file adds frontend-local details only.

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

- Follow the root `AGENTS.md` caveman communication/compression policy for frontend-scoped status notes, findings, summaries, and governance-doc maintenance. When `Caveman` plugin capabilities are available, use `caveman:caveman` in `full` mode by default for frontend repo-facing natural-language output. Use `caveman:compress` for frontend natural-language standards files when it is available and safe for the target file.
- For `intent-guard`, follow the root `AGENTS.md` rule and narrow scope to a concrete frontend artifact first: route, feature, component, auth/session flow, test, or mockup/planning artifact. Do not use it for broad visual critique, UI brainstorming, or design invention; use the existing UI/UX skill guidance instead when the task is generative rather than evaluative.
- For any Codex task involving frontend UI/UX planning, visual refinement, mockup-following, or frontend UI code, use `uncodixfy` when it is available in the current Codex environment.
- Caveman-style terseness applies to agent communication and safe governance-doc compression, not to end-user UI copy unless the task explicitly asks for that tone.
- Treat user instructions, provided mockups/reference screens, committed repo patterns, and tokens in `src/styles/globals.css` as the primary design authority before any skill guidance.
- Treat `uncodixfy` as a companion guardrail and pair it with `frontend-design` for UI build/design work when that skill is available and relevant. Prefer Plan Mode for planning; if a contributor still has `create-plan` installed, treat it as an optional legacy helper.
- If `uncodixfy` is unavailable, follow `helpful-standards/ui-ux-principles.md` as the mandatory fallback instead of inventing a new aesthetic.
- Match provided mockups and established product patterns before inventing layouts. Do not default to floating shells, glass panels, oversized radii, gradient-heavy dashboards, decorative eyebrow labels, filler copy, gratuitous badges, or similar AI-default UI patterns unless the product already uses them or the prompt explicitly asks for them.
- Use shadcn/ui through the CLI, keep `components.json` accurate, and compose from existing components instead of forking generated source.
- Use `src/api/client.ts` for HTTP and keep `VITE_API_BASE_URL` environment-driven.
- Use TanStack Query for server state and TanStack Router for navigation.
- Evaluation Results uses a locked three-screen query flow: Screen 1 `records`,
  Screen 2 `overview`, Screen 3 `template-detail`. Keep route, scope, and filter
  state in the role page controller and keep shared cards/report sections
  contract-agnostic. Canonical examples: `src/hooks/useEvaluationAnalysis.ts` and
  the three `*EvaluationInsightsPage.tsx` files.
- When touching auth flows, use `clearAuthSessionCache`, `resetAuthEnvironment`, `sessionQueryOptions`, and `ensureSession`; refetch session state before navigation.
- Public-route auth shells should only probe `["auth","session"]` when the route requires auth or browser-local hints suggest a session may still exist. Keep the remembered-session hint in sync with remember-me login success, logout, and session-expiry cleanup.
- Use the headless logger in `src/lib/logger.ts`; do not call `console.*` directly in app code.
- Use the tokens in `src/styles/globals.css`; keep placeholder text on the muted-foreground token. Project-defined tokens, typography, and visual language outrank generic skill defaults.
- Keep the shared sans font contract on Satoshi. It is self-hosted from `public/fonts/satoshi/`, declared with `@font-face` in `src/styles/globals.css`, and exposed through `--font-sans`; do not add page-local font loading, runtime CDN font CSS, or parallel sans stacks.
- Prefer the shared typography owners before screen-level overrides: `PageSectionIntro`, the form primitives in `src/components/ui`, the table/dialog/sheet primitives, `src/components/common/TablePagination.tsx`, and the toast wrapper in `src/components/ui/sonner.tsx`. Avoid reintroducing tiny uppercase + tracking metadata styles unless the content genuinely needs that treatment.
- Treat the shared text tiers as the default contract: `text-sm` is the main UI/body tier and is tuned to roughly 15px in `src/styles/globals.css`, while `text-xs` is the main metadata tier and is tuned to roughly 14px. Prefer those shared tiers over hardcoded arbitrary font sizes.
- Single-select field dropdowns should use the shared shadcn/Radix select primitives in `src/components/ui` instead of raw browser `<select>` controls unless a deliberate native-browser behavior is required for that screen.
- Keep single-select fields on the shared 44px form-field baseline. If a screen needs a searchable combobox, country picker, or other specialized trigger, preserve that behavior but align its size, padding, typography, placeholder tone, and focus/error treatment with the shared field styling instead of inventing a separate visual language.
- Theme mode is shared application behavior. Reuse `src/lib/theme.ts`, the shared toggle components, and the existing storage keys instead of adding page-local theme state or a second theme controller.
- Keep initial theme application aligned between `apps/frontend/index.html` and `src/App.tsx`: the supported document contract is the root `.dark` class plus `color-scheme`.
- Theme-switch motion should stay on the shared lightweight crossfade path with reduced-motion-safe fallback behavior. Do not reintroduce overlay or veil-based theme animations, circular mask reveals, persistent page-level theme-transition selectors, or conflicting page-local implementations.
- Charts must use ECharts. Do not add a second charting library.
- Respect `prefers-reduced-motion` and avoid layout-janky transitions when adding motion.
- Search inputs should debounce updates and keep a local input state.
- Reuse shared UI patterns when they fit, especially `src/components/common/StatusFilterDropdown.tsx` and `src/components/common/TablePagination.tsx`.
- When a table or matrix uses `src/components/common/TablePagination.tsx`, treat it as the only pagination footer surface; do not add sibling range summaries or bespoke pagination controls beside it.
- When a paginated table or matrix has zero visible rows, hide `src/components/common/TablePagination.tsx` and the surrounding footer shell entirely instead of leaving an empty divider or padded footer strip behind.
- Page-level paginated tables and matrices must keep a stable shell height for loading, empty, and error states. Use `src/components/common/page-table.tsx` for shared state rows/cards instead of ad hoc `min-h-*`, oversized padding, or fake blank rows that pad partially filled pages.
- Keep operational tables and matrix-style admin lists on the shared interaction model from `helpful-standards/ui-ux-principles.md`: rows/cards are non-clickable by default, desktop tables use explicit action-column icons for preview/details/edit, primary view actions use the shared eye glyph by default, and mobile card variants use explicit labeled buttons.
- Keep selection checkboxes, inline toggles, reveal/hide controls, and overflow menus isolated from primary preview/detail actions; interacting with a secondary control must never open the record indirectly.
- When detail views include audit logs or other timelines that can grow, keep them in a secondary surface such as a sheet or side panel instead of embedding the full feed inside an already dense primary dialog body.
- Provide loading, empty, error, and success states, plus accessible labels, roles, and keyboard support.
- Interactive controls should show pointer cursors; disabled states should stay visually consistent.
- `/api/v1/auth/me` and `/api/v1/users/me` may return `email: null` for username-only accounts; keep read models and UI resilient to missing email values.

## Tooling notes

- ESLint uses the flat `eslint.config.js`; maintain ignores with `globalIgnores` there because `.eslintignore` is not used.
- When mocking `@tanstack/react-router` in Vitest, expose both `useNavigate` and `useRouterState`.

## Tests

- Unit tier: colocated `src/**/*.test.*` outside `src/test/**`
- Integration tier: `src/test/**/*.test.*`
- Shared setup lives in `src/test/setup.shared.ts`, `src/test/setup.unit.ts`, and `src/test/setup.integration.ts`
- Choose the smallest tier that proves the behavior. Keep a case in integration only when route, query, MSW, or multi-component boundaries are part of what must be verified.
- Reuse the shared setup files instead of re-implementing jsdom polyfills or cleanup in individual tests.
- Keep integration suites behavior-scoped. Prefer several smaller files grouped by user flow or concern over one large catch-all route test file.
- Extract repeated route bootstrapping, React Query wiring, MSW defaults, fixtures, and common readiness waits into nearby `*.helpers.ts` or `*.helpers.tsx` modules instead of duplicating large setup blocks across files.
- For Evaluation Results contract tests, extend
  `src/test/evaluations/analysis-pages.helpers.tsx` and
  `src/test/api/evaluations.ts` with shared `overview` and `template-detail`
  fixtures or handlers instead of inlining ad hoc response payloads in each test.
- Use the shared setup to clear browser storage, auth hints, timers, query clients, and global stubs between tests; do not rely on file order or residue from earlier cases.
- `npm --prefix apps/frontend run test:integration -- --run` goes through the batched integration runner for whole-suite execution, with one file per batch by default to reduce cross-file load pressure and one retry in the integration config for load-sensitive flakes. If you pass explicit file targets, the runner preserves direct execution for focused debugging.
- If an integration file becomes a repeat timeout hotspot or starts mixing unrelated behaviors, split it before adding more cases. Prefer behavior-based slices and shared helpers over global timeout increases.
- MSW runs with `onUnhandledRequest: 'error'`; every network call in a test needs a handler or explicit mock.
- Derive handler URLs from `getTestApiBase()` in `src/test/api.ts`.
- Do not use real `setTimeout` sleeps for async timing; use controlled deferred responses instead.
- If you manipulate theme state manually in a test, clear temporary theme-transition DOM state, including any injected disable-style artifact or `document.startViewTransition` stub, before asserting.
