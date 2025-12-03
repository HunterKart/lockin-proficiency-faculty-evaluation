# Quickstart: Login & Sign‑Up Pages (Placeholder UX)

## Prerequisites
- Node.js 24.11.1+
- Make installed

## Run Frontend
- Start dev server: `make dev-frontend`
- Navigate:
  - `/signup` – main sign‑up actions
  - `/signup/register-university` – institution placeholder
  - `/signup/university` – step 1 (select university)
  - `/signup/university/missing` – explanation page
  - `/signup/university/register` – step 2 (form shell)
  - `/login` – login form (non-functional)
  - `/forgot-password` – recovery placeholder

## Expected Behaviors
- Primary buttons show a benign “Coming soon” and do not submit.
- Back controls return to the previous context; if none, go Home.
- “Need an account? Sign up” on Login opens a non-blocking modal; dismiss routes to Step 1.
- “Your university isn’t here?” links to explanation with options to Contact, Return to Sign up (emphasized), and Home.
- “Contact us” from Register a University routes to `/contact?returnTo=/signup/university`; use the return link on Contact to jump back to Step 1.

## Tests
- Run all checks: `make ci`
- Frontend tests (Vitest + Testing Library) verify routing, copy, focus order, and benign feedback states.

## Notes
- No backend changes or data storage in this phase.
- Configure `VITE_API_BASE_URL` if needed for other areas; not used here.
