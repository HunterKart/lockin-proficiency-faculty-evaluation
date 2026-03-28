# Research: Login & Sign‑Up Pages (Routing + Placeholder UX)

## Decisions & Rationale

### 1) Route Structure
- Decision: Use root-level public routes: `/login`, `/signup`, `/signup/register-university`, `/signup/university`, `/signup/university/missing`, `/signup/university/register`, `/forgot-password`.
- Rationale: Matches existing pattern of root-level public routes (see `apps/frontend/src/routes/router.tsx` which registers `/`, `/about`, `/contact`). Keeps paths clear and memorable.
- Alternatives considered:
  - Nested under `/auth/*`: Clear grouping but diverges from current public route conventions.
  - Single `/signup` with internal steps only: Harder to deep-link to Step 1/2 or the explanation page.

### 2) UI Components & Layout
- Decision: Use shadcn/ui primitives (`Card`, `Button`, `Input`, `Checkbox`, `Dialog`) with Tailwind CSS v4 for layout and spacing.
- Rationale: Constitution mandates shadcn/ui + Tailwind; keeps UX consistent and accessible.
- Alternatives: Custom components — rejected due to consistency/maintenance costs.

### 3) Logo Usage on Sign‑Up
- Decision: Use `/proficiency-logo.svg` (present in `apps/frontend/public`) with descriptive alt text; recommended width 120–160px; positioned to the right inside the card container for large screens; stack below content on small screens.
- Rationale: Asset exists; right-of-content aligns with spec; responsive fallback maintains readability.
- Alternatives: Header-only logo — rejected; spec explicitly requests logo near the card.

### 4) Back Control Behavior
- Decision: Attempt `history.back()` when a prior entry exists; otherwise navigate to Home (`/`). Provide a visible Back link or button.
- Rationale: Matches “return users to previous context without a full reload” with a sensible fallback.
- Alternatives: Always link to Home — rejected; loses context.

### 5) “Need an account? Sign up” Modal
- Decision: Non-blocking modal with concise copy reminding that account creation requires university participation. Dismiss via Escape or outside click; on close, route to `/signup/university` (Step 1).
- Rationale: Mirrors spec; ensures keyboard accessibility and clear dismissal paths.
- Alternatives: Inline notice — rejected; spec requests a modal.

### 6) “Your university isn’t here?” Explanation Page Copy
- Decision: Include all three points: (a) University may not be registered yet; (b) May be under setup/review; (c) If it should appear but doesn’t, the system may be experiencing an issue. Provide actions: Contact us (routes to `/contact?returnTo=/signup/university`), Return to Sign up (emphasized), Go to Home.
- Rationale: Aligns with spec; adds a simple return path mechanism via query param.
- Alternatives: Use router state — acceptable, but query param is simpler and explicit for bookmarking/share.

### 7) Placeholder Interaction Feedback
- Decision: Primary buttons show a toast or inline message “Coming soon” without navigation or submission.
- Rationale: Reinforces non-functional nature while giving users feedback.
- Alternatives: Disable buttons — rejected; spec says “shows a benign ‘Coming soon’ state”.

## Resolved Unknowns
- Logo asset sizing/placement: decided as above.
- Modal copy: concise, eligibility-focused reminder; dismissible; routes to Step 1 on close.
- Back behavior: history-first with Home fallback.
- Explanation page copy content and actions: as above.

## Open Items
- None. All NEEDS CLARIFICATION items resolved for this phase.
