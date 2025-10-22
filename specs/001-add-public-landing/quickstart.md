# Quickstart — Minimal Public Landing Experience

**Branch**: 001-add-public-landing  
**Spec**: /home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/specs/001-add-public-landing/spec.md

## 1) Setup
- Install toolchains (see README): Python 3.12.10, Node 22.20+
- Run: `make setup`

## 2) Dev servers
- Backend: `make dev-backend`
- Frontend: `make dev-frontend`
- Set `VITE_API_BASE_URL` for the frontend (see `frontend/.env.example` if present)

## 3) Where changes live
- Frontend public UI: `frontend/src/routes/public/*`
- Shared layout & modal: `frontend/src/components/layout/*`, `frontend/src/components/legal/TermsModal.tsx`
- Frontend API client: `frontend/src/api/public.ts`
- Legal content: `frontend/src/content/terms.ts`
- Backend model & endpoint: `backend/app/models/contact_inquiry.py`, `backend/app/schemas/contact_inquiry.py`, `backend/app/api/v1/endpoints/public_contact.py`
- Contracts: `specs/001-add-public-landing/contracts/public-landing.yaml`

## 4) UI components
- Use `shadcn/ui` for modal, buttons, inputs. To add a missing component, use the shadcn CLI per AGENTS.md docs.
- Styling via Tailwind CSS v4; follow `frontend/src/styles/globals.css` tokens.

## 5) Testing
- Full CI: `make ci`
- Backend: `make test` (pytest)
- Frontend: `make test` from `frontend/` (Vitest), or `npm run test -- --run` locally

## 6) Updating CTA targets
- Default links: `/signup`, `/login`. If your auth routes differ, update the constants in the public header/hero components.

## 7) Contracts and API
- Public endpoint contract at `specs/001-add-public-landing/contracts/public-landing.yaml`.
- Ensure Alembic migration `backend/alembic/versions/0002_create_contact_inquiry.py` is applied; run `make migrate` (local DB) or `make migrate-dc` (Docker).

## 9) Dev tooling
- Router and Query devtools are disabled by default via `VITE_ENABLE_ROUTER_DEVTOOLS=false` and `VITE_ENABLE_QUERY_DEVTOOLS=false`. Enable them only when debugging locally.

## 8) Accessibility checklist
- Modal focus trap; Esc and close button dismiss; focus returns to trigger.
- All CTAs and links reachable via keyboard; visible focus outlines.
- Decorative images marked `aria-hidden` and not announced.
