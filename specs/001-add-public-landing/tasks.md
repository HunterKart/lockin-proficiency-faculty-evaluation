---

description: "Task list for implementing the Minimal Public Landing Experience"
---

# Tasks: Minimal Public Landing Experience

**Input**: Design documents from `/specs/001-add-public-landing/`
**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, contracts/

**Tests**: Per template guidance, tests are optional in this task list. The feature spec does not explicitly request TDD tasks; governance requires tests and they will be added during implementation as appropriate.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Prepare structure and assets used across public pages

- [X] T001 [P] Create public header skeleton in apps/frontend/src/components/layout/PublicHeader.tsx
- [X] T002 [P] Create public footer skeleton in apps/frontend/src/components/layout/PublicFooter.tsx
- [X] T003 [P] Create legal modal skeleton in apps/frontend/src/components/legal/TermsModal.tsx
- [X] T004 [P] Add placeholder image card-1.png in apps/frontend/public/landing/card-1.png
- [X] T005 [P] Add placeholder image card-2.png in apps/frontend/public/landing/card-2.png
- [X] T006 [P] Add placeholder image card-3.png in apps/frontend/public/landing/card-3.png

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core routing/layout used by all public user stories

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [X] T007 Update root routing to use public routes in apps/frontend/src/routes/router.tsx
- [X] T008 [P] Create route stub for home in apps/frontend/src/routes/public/home.tsx
- [X] T009 [P] Create route stub for About Us in apps/frontend/src/routes/public/about.tsx
- [X] T010 [P] Create route stub for Privacy Policy in apps/frontend/src/routes/public/privacy.tsx
- [X] T011 [P] Create route stub for Contact Us in apps/frontend/src/routes/public/contact.tsx
- [X] T012 Integrate PublicHeader and PublicFooter in apps/frontend/src/App.tsx

**Checkpoint**: Foundation ready - user story implementation can now begin in parallel

---

## Phase 3: User Story 1 - Understand value and act (Priority: P1) 🎯 MVP

**Goal**: Show a clear hero with headline, value paragraph, and three decorative image cards; ensure Sign Up and Login actions are visible and usable.

**Independent Test**: Load `/` and verify headline “Smarter Evaluations. Stronger Education.”, value text, and Sign Up/Login CTAs are visible above the fold with no extra content beyond header, hero, and footer.

### Implementation for User Story 1

- [X] T013 [US1] Implement hero section with headline, value, and three cards in apps/frontend/src/routes/public/home.tsx
- [X] T014 [US1] Add Sign Up and Login CTAs in hero linking to /signup and /login in apps/frontend/src/routes/public/home.tsx
- [X] T015 [US1] Ensure home contains no content beyond hero and footer in apps/frontend/src/routes/public/home.tsx
- [X] T016 [US1] Ensure header shows About, Terms, Privacy, Contact, Sign Up, Login in apps/frontend/src/components/layout/PublicHeader.tsx

**Checkpoint**: User Story 1 should be fully functional and independently testable

---

## Phase 4: User Story 2 - Access essential information (Priority: P2)

**Goal**: Provide concise About Us, Privacy Policy, and a working Contact Us form with confirmation.

**Independent Test**: Navigate from header/footer to About, Privacy, and Contact pages; submit a valid contact inquiry and see success confirmation.

### Implementation for User Story 2

- [X] T017 [P] [US2] Implement About Us content (mission, who we serve) in apps/frontend/src/routes/public/about.tsx
- [X] T018 [P] [US2] Implement Privacy Policy content (plain-language outline) in apps/frontend/src/routes/public/privacy.tsx
- [X] T019 [US2] Implement Contact Us form UI (name, email, message) in apps/frontend/src/routes/public/contact.tsx
- [X] T020 [P] [US2] Create public API client with submitContactInquiry() in apps/frontend/src/api/public.ts
- [X] T021 [P] [US2] Create ContactInquiry model in apps/backend/app/models/contact_inquiry.py
- [X] T022 [P] [US2] Create ContactInquiry schemas (request/response) in apps/backend/app/schemas/contact_inquiry.py
- [X] T023 [US2] Implement POST /public/contact-inquiries endpoint in apps/backend/app/api/v1/endpoints/public_contact.py
- [X] T024 [US2] Mount public contact router in apps/backend/app/api/v1/router.py
- [X] T025 [US2] Create Alembic migration for ContactInquiry in apps/backend/alembic/versions/0002_create_contact_inquiry.py
- [X] T026 [US2] Wire form submission to API and show success confirmation in apps/frontend/src/routes/public/contact.tsx

**Checkpoint**: User Stories 1 and 2 should both work independently

---

## Phase 5: User Story 3 - Review Terms & Conditions (Priority: P3)

**Goal**: Deliver Terms & Conditions in an accessible modal with clearly labeled sections and easy dismissal.

**Independent Test**: Click Terms link to open modal; content is scrollable, has a visible title and section headings; Esc/Close dismisses and returns focus to trigger.

### Implementation for User Story 3

- [X] T027 [US3] Implement accessible TermsModal with focus trap and scrolling in apps/frontend/src/components/legal/TermsModal.tsx
- [X] T028 [US3] Add Terms content sections and title in apps/frontend/src/content/terms.ts
- [X] T029 [US3] Wire Terms links in header/footer to open/close modal with focus return in apps/frontend/src/components/layout/PublicHeader.tsx
- [X] T030 [US3] Ensure Esc key and Close button dismiss modal in apps/frontend/src/components/legal/TermsModal.tsx

**Checkpoint**: All user stories should now be independently functional

---

## Phase N: Polish & Cross-Cutting Concerns

**Purpose**: Final refinements across stories

- [X] T031 [P] Add aria-hidden and empty alt for decorative images in apps/frontend/src/routes/public/home.tsx
- [X] T032 Accessibility pass for keyboard navigation and labels in apps/frontend/src/components/layout/PublicHeader.tsx
- [X] T033 Update quickstart with any adjusted steps in specs/001-add-public-landing/quickstart.md
- [X] T034 Retire Privacy page and adjust navigation in apps/frontend/src/routes/router.tsx & components/layout
- [X] T035 Align landing hero with supplied imagery and personas in apps/frontend/src/routes/public/home.tsx
- [X] T036 Style Terms modal per mockup and ensure footer-only access in apps/frontend/src/components/legal/TermsModal.tsx
- [X] T037 Switch frontend documentation references from pnpm to npm in specs/001-add-public-landing/quickstart.md
- [X] T038 Implement subtle page transition wrapper in apps/frontend/src/App.tsx and styles/globals.css

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately
- **Foundational (Phase 2)**: Depends on Setup completion - BLOCKS all user stories
- **User Stories (Phase 3+)**: All depend on Foundational phase completion
  - User stories can proceed in parallel if team capacity allows
  - Or sequentially in priority order (P1 → P2 → P3)
- **Polish (Final Phase)**: Depends on all desired user stories being complete

### User Story Dependencies

- **User Story 1 (P1)**: Starts after Foundational; no dependency on other stories
- **User Story 2 (P2)**: Starts after Foundational; independent of US1 (shared header/footer already provided)
- **User Story 3 (P3)**: Starts after Foundational; independent of US1/US2 (modal behavior only)

### Within Each User Story

- Models/services before endpoints; endpoints before UI integration
- Core implementation before polish
- Story complete before moving to next priority

### Parallel Opportunities

- Setup: T001–T006 can run in parallel
- Foundational: T008–T011 can run in parallel after T007; T012 can run in parallel after T001–T003
- US2: T017–T022 can run in parallel (frontend content and backend artifacts)

---

## Parallel Example: User Story 1

```bash
# Parallelizable tasks across different files
Task: "Implement hero section in apps/frontend/src/routes/public/home.tsx" (T013)
Task: "Ensure header links (About/Privacy/Contact/CTAs) in apps/frontend/src/components/layout/PublicHeader.tsx" (T016)
```

---

## Parallel Example: User Story 2

```bash
# Parallelizable backend tasks
Task: "Create ContactInquiry model in apps/backend/app/models/contact_inquiry.py" (T021)
Task: "Create ContactInquiry schemas in apps/backend/app/schemas/contact_inquiry.py" (T022)

# Parallelizable frontend tasks
Task: "Implement About Us content in apps/frontend/src/routes/public/about.tsx" (T017)
Task: "Implement Privacy Policy content in apps/frontend/src/routes/public/privacy.tsx" (T018)
```

---

## Parallel Example: User Story 3

```bash
# Parallelizable tasks across different files
Task: "Implement accessible TermsModal in apps/frontend/src/components/legal/TermsModal.tsx" (T027)
Task: "Add Terms content sections in apps/frontend/src/content/terms.ts" (T028)
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (blocks stories)
3. Complete Phase 3: User Story 1
4. Validate against spec acceptance criteria and success criteria
5. Proceed to US2 and US3, then Polish
