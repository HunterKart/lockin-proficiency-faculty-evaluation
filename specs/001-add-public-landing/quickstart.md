# Quickstart — Minimal Public Landing Experience

**Branch**: 001-add-public-landing  
**Spec**: /home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/specs/001-add-public-landing/spec.md

## 1) Setup

-   Install toolchains (see README): Python 3.12.10, Node 24.12.0+
-   Run: `make setup`

## 2) Dev servers

-   Backend: `make dev-backend`
-   Frontend: `make dev-frontend`
-   Set `VITE_API_BASE_URL` for the frontend (see `apps/frontend/.env.example` if present)

## 3) Where changes live

-   Frontend public UI: `apps/frontend/src/routes/public/*`
-   Shared layout & modal: `apps/frontend/src/components/layout/*`, `apps/frontend/src/components/legal/TermsModal.tsx`
-   Frontend API client: `apps/frontend/src/api/public.ts`
-   Legal content: `apps/frontend/src/content/terms.ts`
-   Backend model & endpoint: `apps/backend/app/models/contact_inquiry.py`, `apps/backend/app/schemas/contact_inquiry.py`, `apps/backend/app/api/v1/endpoints/public_contact.py`
-   Contracts: `specs/001-add-public-landing/contracts/public-landing.yaml`

## 4) UI components

-   Use `shadcn/ui` for modal, buttons, inputs. To add a missing component, use the shadcn CLI per AGENTS.md docs.
-   Styling via Tailwind CSS v4; follow `apps/frontend/src/styles/globals.css` tokens.

## 5) Testing

-   Full CI: `make ci`
-   Backend: `make test` (pytest)
-   Frontend: `make test` from `apps/frontend/` (Vitest)

## 6) Updating CTA targets

-   Default links: `/signup`, `/login`. If your auth routes differ, update the constants in the public header/hero components.

## 7) Contracts and API

-   Public endpoint contract at `specs/001-add-public-landing/contracts/public-landing.yaml`.
-   Ensure Alembic migration `apps/backend/alembic/versions/0002_create_contact_inquiry.py` is applied; run `make migrate` (local DB) or `make migrate-dc` (Docker).

## 8) Accessibility checklist

-   Modal focus trap; Esc and close button dismiss; focus returns to trigger.
-   All CTAs and links reachable via keyboard; visible focus outlines.
-   Decorative images marked `aria-hidden` and not announced.
