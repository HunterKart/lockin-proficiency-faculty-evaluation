# Tasks: Login & Sign‑Up Pages (Routing + Placeholder UX)

**Input**: Design documents from `/specs/002-login-signup-pages/`
**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Included to satisfy constitution gates (frontend tests for routing, copy, and accessibility).

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Ensure base folders and utilities exist

- [X] T001 [P] Create route folder structure in apps/frontend/src/routes/public/signup/
- [X] T002 [P] Create common BackButton component in apps/frontend/src/components/navigation/BackButton.tsx
- [X] T003 [P] Create ComingSoon helper in apps/frontend/src/components/common/ComingSoon.tsx
- [X] T004 [P] Create route path constants in apps/frontend/src/routes/paths.ts

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Router wiring and shared behaviors used by all stories

- [X] T005 Update router to register new public routes in apps/frontend/src/routes/router.tsx
- [X] T006 Verify AppShell renders header/footer consistently across new routes in apps/frontend/src/App.tsx
- [X] T007 [P] Ensure /proficiency-logo.svg available and referenced for Sign‑Up layout in apps/frontend/public/proficiency-logo.svg
- [X] T008 Add history-first Back behavior with Home fallback in apps/frontend/src/components/navigation/BackButton.tsx
- [X] T040 Implement `returnTo` support in Contact route to return to Step 1 in apps/frontend/src/routes/public/contact.tsx

**Checkpoint**: Foundation ready — user story implementation can now begin in parallel

---

## Phase 3: User Story 1 - Navigate from Landing to Login/Sign‑Up (Priority: P1) 🎯 MVP

**Goal**: Consistent “Log in” and “Sign up” CTAs navigate to the correct pages from navbar and hero.

**Independent Test**: From landing, use both CTAs in all placements to reach Login or Sign‑Up.

### Tests for User Story 1

- [X] T009 [P] [US1] Add routing test for navbar CTAs in apps/frontend/src/test/nav-cta-routing.test.tsx
- [X] T010 [P] [US1] Add routing test for hero CTAs in apps/frontend/src/test/hero-cta-routing.test.tsx

### Implementation for User Story 1

- [X] T011 [US1] Ensure PublicHeader CTA links point to `/login` and `/signup` in apps/frontend/src/components/layout/PublicHeader.tsx
- [X] T012 [US1] Ensure home hero CTA links point to `/signup` and `/login` in apps/frontend/src/routes/public/home.tsx

**Checkpoint**: User Story 1 independently testable via routing tests.

---

## Phase 4: User Story 2 - Sign‑Up Page with Two Primary Actions (Priority: P2)

**Goal**: Centered card with copy, logo on right, two actions with helper lines, and link to Login.

**Independent Test**: Load `/signup`, verify layout, copy, button order, helpers, and Login link.

### Tests for User Story 2

- [X] T013 [P] [US2] Add sign‑up page render test for content and order in apps/frontend/src/test/signup-page.test.tsx

### Implementation for User Story 2

- [X] T014 [P] [US2] Create Sign‑Up route component in apps/frontend/src/routes/public/signup.tsx
- [X] T015 [US2] Add right‑aligned logo within the card (responsive fallback) in apps/frontend/src/routes/public/signup.tsx
- [X] T016 [US2] Add actions with helper lines + “Already have an account?” link to `/login` in apps/frontend/src/routes/public/signup.tsx
- [X] T041 [US2] Add BackButton to Sign‑Up page in apps/frontend/src/routes/public/signup.tsx
- [X] T052 [US2] Implement the two-column sign-up layout from the approved planning mockup (stack on small screens) in apps/frontend/src/routes/public/signup.tsx

**Checkpoint**: User Story 2 independently testable via render test.

---

## Phase 5: User Story 3 - “Register a University” Placeholder (Priority: P3)

**Goal**: Placeholder page confirms institutional onboarding intent, mentions next release, links to Contact.

**Independent Test**: From `/signup`, click “Register a University” and verify copy + Contact link.

### Tests for User Story 3

- [X] T017 [P] [US3] Add placeholder render test with expected copy in apps/frontend/src/test/register-university.test.tsx

### Implementation for User Story 3

- [X] T018 [P] [US3] Create route component in apps/frontend/src/routes/public/signup/register-university.tsx
- [X] T019 [US3] Add link to Contact (`/contact`) with `returnTo=/signup/university` query in apps/frontend/src/routes/public/signup/register-university.tsx
- [X] T042 [US3] Add BackButton to Register a University page in apps/frontend/src/routes/public/signup/register-university.tsx

**Checkpoint**: User Story 3 independently testable via placeholder test.

---

## Phase 6: User Story 4 - “Sign up with Your University” Two‑Step Placeholder (Priority: P2)

**Goal**: Step 1 selection UI (illustrative) + link to explanation; Step 2 form shell with benign primary action; back returns to Step 1.

**Independent Test**: Navigate to Step 1, open explanation, return, select option, proceed to Step 2; verify “Coming soon”.

### Tests for User Story 4

- [X] T020 [P] [US4] Add step navigation test (Step 1 → Step 2) in apps/frontend/src/test/signup-university-flow.test.tsx
- [X] T021 [P] [US4] Add explanation page copy test in apps/frontend/src/test/university-missing.test.tsx

### Implementation for User Story 4

- [X] T022 [P] [US4] Create Step 1 route (illustrative selection + missing link) in apps/frontend/src/routes/public/signup/university.tsx
- [X] T023 [P] [US4] Create explanation route with required copy and actions in apps/frontend/src/routes/public/signup/university-missing.tsx
- [X] T024 [P] [US4] Create Step 2 route (form shell + ComingSoon) in apps/frontend/src/routes/public/signup/university-register.tsx
- [X] T025 [US4] Wire BackButton to return to Step 1 with history fallback in apps/frontend/src/routes/public/signup/university-register.tsx
- [X] T043 [US4] Add BackButton to Step 1 page in apps/frontend/src/routes/public/signup/university.tsx
- [X] T044 [US4] Add BackButton to explanation page in apps/frontend/src/routes/public/signup/university-missing.tsx

**Checkpoint**: User Story 4 independently testable via flow and copy tests.

---

## Phase 7: User Story 5 - Login and Forgot Password Placeholders (Priority: P2)

**Goal**: Login form (non‑functional) with fields and checkbox; Forgot Password placeholder with single field and benign submit; Back to Login link.

**Independent Test**: Load `/login` and `/forgot-password` and verify fields, links, and benign feedback.

### Tests for User Story 5

- [X] T026 [P] [US5] Add login page render test for fields/checkbox/links in apps/frontend/src/test/login-page.test.tsx
- [X] T027 [P] [US5] Add forgot password submit feedback test in apps/frontend/src/test/forgot-password.test.tsx

### Implementation for User Story 5

- [X] T028 [P] [US5] Create Login route component in apps/frontend/src/routes/public/login.tsx
- [X] T029 [US5] Add “Forgot Password?” link to `/forgot-password` in apps/frontend/src/routes/public/login.tsx
- [X] T030 [US5] Create Forgot Password route component in apps/frontend/src/routes/public/forgot-password.tsx
- [X] T031 [US5] Implement benign submit feedback “Check your inbox soon” in apps/frontend/src/routes/public/forgot-password.tsx
- [X] T032 [US5] Add “Back to Log in” link to `/login` in apps/frontend/src/routes/public/forgot-password.tsx
- [X] T045 [US5] Add BackButton to Login page in apps/frontend/src/routes/public/login.tsx
- [X] T046 [US5] Add BackButton to Forgot Password page in apps/frontend/src/routes/public/forgot-password.tsx
- [X] T047 [US5] Implement Login primary button benign “Coming soon” action in apps/frontend/src/routes/public/login.tsx
- [X] T053 [US5] Align the Login layout to the approved planning mockup using shadcn/ui primitives; use the paired login reference component from that design pass as structural guidance in apps/frontend/src/routes/public/login.tsx

### Additional Tests for User Story 5

- [X] T048 [US5] Assert “Need an account? Sign up” link is outside the `<form>` in apps/frontend/src/test/login-page.test.tsx

**Checkpoint**: User Story 5 independently testable via page-specific tests.

---

## Phase 8: User Story 6 - Sign‑Up Prompt Modal from Login (Priority: P3)

**Goal**: From Login, clicking “Need an account? Sign up” opens a non‑blocking modal; dismiss via Escape/outside, then route to Step 1.

**Independent Test**: On `/login`, trigger modal, dismiss via keyboard/mouse, verify route to `/signup/university`.

### Tests for User Story 6

- [X] T033 [P] [US6] Add modal accessibility + routing test in apps/frontend/src/test/login-signup-modal.test.tsx

### Implementation for User Story 6

- [X] T034 [P] [US6] Add non‑blocking eligibility Dialog to login in apps/frontend/src/routes/public/login.tsx
- [X] T035 [US6] Wire dismiss handlers to route to `/signup/university` in apps/frontend/src/routes/public/login.tsx

**Checkpoint**: User Story 6 independently testable via modal test.

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: Accessibility, responsiveness, and consistency polish

- [X] T036 [P] Verify focus order and visible focus states across new routes in apps/frontend/src/routes/public/
- [X] T037 [P] Verify responsive behavior on small screens across new routes in apps/frontend/src/routes/public/
- [X] T038 Update quickstart usage steps based on implemented routes in specs/002-login-signup-pages/quickstart.md
- [X] T039 Run `make ci` and address lint/type/test issues at repo root
- [X] T049 Add non-destructive placeholder interactions test across new routes in apps/frontend/src/test/placeholder-nondestructive.test.tsx
- [X] T050 Add reload-stability test to ensure route remains after remount in apps/frontend/src/test/reload-stability.test.tsx
- [X] T051 Document route constants usage in plan.md under Project Structure in specs/002-login-signup-pages/plan.md
- [X] T054 Visual parity check: compare `/signup` and `/login` to the approved planning mockups and adjust spacing/typography within Tailwind tokens

---

## Dependencies & Execution Order

### Phase Dependencies

- Setup (Phase 1): none
- Foundational (Phase 2): depends on Setup (Phase 1)
- User Stories (Phases 3–8): depend on Foundational; each story independently testable
- Polish (Phase 9): depends on targeted stories completion

### User Story Completion Order

- US1 (P1) → US2 (P2) → US4 (P2) → US5 (P2) → US3 (P3) → US6 (P3)

### Parallel Opportunities

- [P] tasks in Setup and Foundational can run concurrently
- Within each story, [P] tasks can run in parallel (different files)
- Different stories can proceed in parallel after Foundational if staffing allows

---

## Implementation Strategy

### MVP First (User Story 1)
- Complete Setup + Foundational
- Implement US1 and validate via tests

### Incremental Delivery
 - US2 (Sign‑Up page)
 - US4 (Sign‑Up two‑step flow)
 - US5 (Login + Forgot Password)
 - US3 (Register a University placeholder)
 - US6 (Eligibility modal)

---

## Parallel Execution Examples

### User Story 1 (US1)

```text
[P] Run tests in parallel:
- T009 nav-cta-routing.test.tsx
- T010 hero-cta-routing.test.tsx

Implement concurrently:
- T011 PublicHeader CTA links
- T012 Home hero CTA links
```

### User Story 2 (US2)

```text
[P] Run tests in parallel:
- T013 signup-page.test.tsx

Implement concurrently:
- T014 Sign‑Up route shell
- T015 Right‑aligned logo
- T016 Actions + helpers + Login link
```

### User Story 3 (US3)

```text
[P] Run tests in parallel:
- T017 register-university.test.tsx

Implement concurrently:
- T018 Placeholder route
- T019 Contact link with returnTo
```

### User Story 4 (US4)

```text
[P] Run tests in parallel:
- T020 signup-university-flow.test.tsx
- T021 university-missing.test.tsx

Implement concurrently:
- T022 Step 1 route
- T023 Explanation route
- T024 Step 2 route
Then:
- T025 BackButton wiring
```

### User Story 5 (US5)

```text
[P] Run tests in parallel:
- T026 login-page.test.tsx
- T027 forgot-password.test.tsx

Implement concurrently:
- T028 Login route
- T030 Forgot Password route
Then:
- T029 Link to Forgot Password
- T031 Benign submit feedback
- T032 Back to Log in link
```

### User Story 6 (US6)

```text
[P] Run tests in parallel:
- T033 login-signup-modal.test.tsx

Implement concurrently:
- T034 Eligibility Dialog
Then:
- T035 Dismiss handlers route to Step 1
```
