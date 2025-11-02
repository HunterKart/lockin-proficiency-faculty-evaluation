# Progress Log — 2025-10-24

## Feature Snapshot
- **Branch**: `002-login-signup-pages`
- **Spec**: `specs/002-login-signup-pages/spec.md`
- **Scope**: Public-facing login, sign-up, and related placeholder flows (frontend only; no auth integration yet).

## Specification Alignment
- **Routing (FR-001, FR-009)**: Added TanStack Router entries for `/login`, `/signup`, `/signup/register-university`, `/signup/university`, `/signup/university/missing`, `/signup/university/register`, and `/forgot-password` in `frontend/src/routes/router.tsx`. `publicPaths` now enumerates these constants for consistent linking.
- **Landing Page CTAs (FR-002, SC-001)**: Header (`PublicHeader.tsx`) and landing hero (`home.tsx`) CTAs now point to the new login/sign-up routes. Mobile header retains compact nav + auth CTAs.
- **Sign-Up Hub (FR-010, FR-024)**: `signup.tsx` renders the two primary actions with finalized copy, helper text, and branded right-column visuals (floating logo, animated tagline). Layout adapts to single-column on small screens.
- **University Flows (FR-011, FR-012, FR-023)**: Step 1 (`signup/university.tsx`) offers illustrative search/results and routes to Step 2 or the "missing" explanation. Step 2 (`signup/university-register.tsx`) presents a disabled form shell that triggers a reusable `useComingSoon` toast. The missing-page copy covers all required bullet points and links to Contact with `returnTo` query handling.
- **Institution Registration Placeholder (FR-011)**: `signup/register-university.tsx` communicates upcoming onboarding, offers contact CTA wired to `/contact?returnTo=/signup/university`.
- **Login Experience (FR-013 — FR-017, FR-020)**: `login.tsx` shows full placeholder form (now with password placeholder per `19198e3`) and "coming soon" submission state, remembers CTA. "Need an account?" sits outside the form and opens an eligibility dialog. Dialog respects skip preference (browser `localStorage`) and routes to Step 1. Forgot Password uses router navigation.
- **Forgot Password Placeholder (FR-014, FR-015)**: `/forgot-password` screen mirrors copy requirements and reuses `useComingSoon` with a "Check your inbox soon" message; Back link returns to login.
- **Back/Home Controls (FR-018, FR-019)**: New `AuthShell` wraps all auth routes, renders the floating home button (logo) and optional back link labels. Back configs applied on sign-up subpages and forgot-password to satisfy history fallback guidance.
- **Accessibility & Responsiveness (FR-021, FR-022)**: Focus styling handled by shared shadcn/ui primitives plus Tailwind utilities; all interactive elements use pointer cursor by default (reinforced via updated `ui-ux-principles.md` and `globals.css`). Layout grids collapse gracefully.
- **Non-destructive placeholders (FR-020, SC-002)**: `useComingSoon` hook centralizes benign feedback and is exercised by login submit + registration placeholders.

## Implementation Highlights
- **Shared Layout**: `AuthShell.tsx` introduced for standalone auth context, hiding global header/footer (toggled via `App.tsx`) and providing consistent padding, back-link slot, and home shortcut.
- **UI Primitives**: Added `components/ui/input.tsx` and `components/ui/checkbox.tsx` wrappers around native elements with focus rings, Tailwind tokens, and pointer cursors.
- **Feedback Hook**: `components/common/ComingSoon.tsx` returns `trigger/isVisible/message` to display temporary status text. Used by login, forgot-password, and Step 2 form.
- **Login Modal Enhancements**: Dialog integrates skip checkbox, respects Escape/outside click, manages focus restoration, and stores preference in `localStorage` when available.
- **Contact Return Workflow**: `contact.tsx` now reads `returnTo` from search params (router-aware fallback) and keeps success/validation UX improvements from prior phase while ensuring post-contact navigation can resume placeholder flows.
- **Styling Updates**: `frontend/src/styles/globals.css` gained cursor rules, hero/logo animations, a typewriter caret, and motion-reduced alternatives to support the sign-up hero visual direction.

## Test Coverage (Vitest)
- `frontend/src/test/login-page.test.tsx`: Verifies login form elements, forgot-password navigation, coming-soon behavior, modal gating, and localStorage opt-out.
- `frontend/src/test/login-signup-modal.test.tsx`: Asserts Escape dismissal and routing on confirmation.
- `frontend/src/test/signup-page.test.tsx`: Checks action ordering, helper copy, and logo presence.
- `frontend/src/test/signup-university-flow.test.tsx`: Ensures Step 1 routes correctly for continue/missing paths.
- `frontend/src/test/register-university.test.tsx`, `university-missing.test.tsx`: Cover placeholder copy and `returnTo` routing.
- `frontend/src/test/forgot-password.test.tsx`: Validates benign feedback and back-navigation to login.
- `frontend/src/test/placeholder-nondestructive.test.tsx`: Regression guard that primary buttons do not trigger navigation.
- Existing landing CTA tests (`hero-cta-routing`, `nav-cta-routing`) still pass with updated routes. `reload-stability` ensures router hydration stays intact after new entries.

## Documentation & Assets
- `specs/002-login-signup-pages/`: Added comprehensive plan, research, quickstart, data model, tasks list, and updated spec content (`056d5f5`).
- `.specify/memory/constitution.md` & `AGENTS.md`: Minor updates noting cursor behavior requirements and frontend stack context (`ce1547f`).
- `helpful-standards/ui-ux-principles.md`: Expanded interaction guidelines mandating pointer cursors on interactive controls and "light-touch" eligibility flows.
- `temp/` folder now stores reference screenshots for layout iterations (`552def7`).

## Commit Timeline (Latest → Earliest)
1. **19198e3** — Adds password placeholder text on login form for visual cue consistency.
2. **0020984** — Formatting cleanup via Ruff/Prettier; adjusts `login.tsx` and Step 1 search component spacing.
3. **552def7** — Drops design reference images into `temp/` for historical context while iterating on auth screens.
4. **1a7c352** — Refines sign-up hero animation pace and tagline presentation.
5. **ce1547f** — Major UX polish: revises AuthShell, tightens auth layouts, integrates animated logo + CSS tokens, updates standards, and expands test coverage.
6. **44af615** — Introduces AuthShell wrapper, restructures placeholders around new layout, and tunes login modal behavior.
7. **3df2ace** — Removes ad-hoc BackButton, updates AppShell to hide header/footer on auth routes, and aligns placeholder copy/layout.
8. **056d5f5** — Initial implementation: new routes, placeholder UIs, ComingSoon hook, UI primitives, router updates, and comprehensive Vitest suite. Also seeds supporting docs/contracts/tasks.
9. **11cc20d** — Seeds feature documentation stub (`specs/002-login-signup-pages/**/*`).

## Outstanding / Next Wave
- Auth backend integration, real form wiring, and data persistence remain out of scope per spec; future milestone to attach actual API calls, validation, and state.
- Consider persisting the Step 1 selection between placeholder steps once real data flows exist (current state purely illustrative).
- Monitor for redundant temp assets once designs stabilize; move finalized visuals into canonical static paths.

