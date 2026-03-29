# Implementation Plan: Minimal Public Landing Experience

**Branch**: `[001-add-public-landing]` | **Date**: 2025-10-22 | **Spec**: /home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/specs/001-add-public-landing/spec.md
**Input**: Feature specification from `/specs/001-add-public-landing/spec.md`

## Summary

Deliver a minimal, trustworthy public experience: a landing page with a hero (headline, value paragraph, decorative imagery drawn from supplied mockups), shared header/footer, concise About Us and Contact Us pages, subtle page transitions, and Terms & Conditions displayed in a modal triggered from the footer. Technical approach: implement public routes and shared layout on the frontend using existing patterns and shadcn/ui components; add a single backend public endpoint to accept Contact Us inquiries with input validation and rate limiting; include focused frontend and backend tests.

## Technical Context

**Language/Version**: Python 3.12.10 (backend), Node.js 24.12.0+ / TypeScript (frontend)  
**Primary Dependencies**: FastAPI (async), SQLAlchemy[asyncio], MySQL 8, Alembic; React 19, Vite, Tailwind CSS v4, shadcn/ui, TanStack Router/Query, Axios, Zod  
**Storage**: MySQL 8 for Contact Inquiry persistence  
**Testing**: Backend: pytest + pytest-asyncio; Frontend: Vitest + Testing Library + MSW  
**Target Platform**: Web (desktop/mobile), served via Nginx and reverse-proxied by Caddy  
**Project Type**: Web (frontend + backend)  
**Performance Goals**: Landing hero visually complete ≤ 2s on typical broadband; primary CTA usable ≤ 5s after load  
**Constraints**: No authentication required on public pages; public contact endpoint rate limited; do not log PII; accessible keyboard navigation and modal behavior  
**Scale/Scope**: Low-traffic public pages; single POST endpoint for inquiries

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Simplicity/Maintainability: Reuse existing project structure; minimal new endpoints/components. PASS
- UI Consistency: Use shadcn/ui components and Tailwind v4 for header, footer, buttons, modal. PASS
- Rigorous Testing: Add unit/integration tests; ensure `make ci` passes. PASS
- Security/Config: Validate inputs, rate limit public endpoint, include `requestId` in error responses, avoid logging PII, use `.env` for configuration. PASS
- Async Backend: Implement async route handlers and DB access. PASS
- Workflow: Place endpoints under `apps/backend/app/api/v1/endpoints/`, use Axios client on frontend, run Alembic migrations for schema changes. PASS

## Project Structure

### Documentation (this feature)

```text
specs/001-add-public-landing/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    └── public-landing.yaml
```

### Source Code (repository root)

```text
apps/backend/
├── app/
│   ├── api/
│   │   └── v1/
│   │       ├── endpoints/
│   │       │   └── public_contact.py        # POST /public/contact-inquiries
│   │       └── router.py                    # mount public routes
│   ├── models/
│   │   └── contact_inquiry.py               # SQLAlchemy model
│   ├── schemas/
│   │   └── contact_inquiry.py               # Request/response schemas
│   └── core/
│       └── config.py                        # env flags for rate limits, email (optional)
└── tests/
    └── api/
        └── test_public_contact.py           # endpoint contract + validation + rate limit

apps/frontend/
├── src/
│   ├── components/
│   │   ├── layout/
│   │   │   ├── PublicHeader.tsx
│   │   │   └── PublicFooter.tsx
│   │   └── legal/
│   │       └── TermsModal.tsx
│   ├── routes/
│   │   └── public/
│   │       ├── home.tsx                     # hero referencing supplied imagery
│   │       ├── about.tsx                    # mission + personas
│   │       └── contact.tsx                  # inquiry form
│   ├── routes/
│   │   └── router.tsx                       # public routes + links
│   └── api/
│       └── public.ts                        # contact form client
└── src/test/
    └── public/
        ├── landing.test.tsx                 # hero/header/footer/terms modal
        └── contact-form.test.tsx            # validation + submit success
```

**Structure Decision**: Web application structure using existing `apps/backend/app/*` and `apps/frontend/src/*` conventions. New code limited to public pages, shared layout, a single backend endpoint, and tests.

## Complexity Tracking

No constitution violations expected; no additional complexity to justify.

## Post-Design Constitution Recheck

Re-evaluated after Phase 1 design artifacts (research, data model, contracts, quickstart): All gates remain satisfied. No exceptions required.
