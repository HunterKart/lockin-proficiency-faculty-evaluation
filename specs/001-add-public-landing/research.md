# Research and Decisions — Minimal Public Landing Experience

**Feature**: 001-add-public-landing  
**Date**: 2025-10-22

This document consolidates decisions for unknowns and best practices referenced in the plan. All items below are resolved; no outstanding NEEDS CLARIFICATION remain.

---

## CTA destinations (Sign Up / Login)
- Decision: Link hero/header CTAs to `/signup` and `/login` routes.
- Rationale: Clear, conventional URLs; easy to replace with actual auth routes when available.
- Alternatives considered: `/auth/register` and `/auth/login` (less concise); single `/auth` page with tabbed UI (introduces additional UI scope now).

## Contact form handling
- Decision: Provide a public POST endpoint that validates input and persists inquiries to the database; return a success confirmation. Outbound email is optional based on env configuration and not required for MVP.
- Rationale: Database persistence enables follow-up and metrics without requiring email infrastructure at launch.
- Alternatives considered: Email-only delivery (blocks on email setup); third-party form service (adds vendor dependency and privacy concerns); no persistence (loses inquiries).

## Rate limiting for contact endpoint
- Decision: 5 requests per minute per IP for the public contact endpoint.
- Rationale: Prevents abuse while remaining user-friendly for legitimate retries.
- Alternatives considered: 1/min (too strict); 10/min (looser protection).

## Validation rules (Contact form)
- Decision: `name` 1–100 chars; `email` RFC-consistent format; `message` 1–2000 chars. Server rejects invalid payloads with user-safe messages; no PII in logs.
- Rationale: Reasonable bounds to prevent abuse and accidental overlong submissions.
- Alternatives considered: Higher message limits (risk of spam/abuse); minimal validation (poor UX/security).

## Terms & Conditions delivery
- Decision: Use a modal with shadcn/ui Dialog component, labeled title, scrollable content, focus trap, Esc/close button dismissal, and focus return to trigger.
- Rationale: Meets accessibility expectations while keeping users on the current page.
- Alternatives considered: Separate page (more navigation friction); custom modal (risks accessibility regressions).

## Decorative image cards
- Decision: Use static assets under `apps/frontend/public/landing/` with `aria-hidden="true"` and empty alt text to avoid noise for screen readers.
- Rationale: Decorative content should not be announced; static assets are simple to manage.
- Alternatives considered: Remote images (network variability); CSS-only shapes (less faithful to mockups if images are provided).

## Header/Footer link set and placement
- Decision: Header and footer both include About Us, Terms & Conditions, Privacy Policy, Contact Us; header includes prominent Sign Up and Login CTAs.
- Rationale: Redundant placement improves discoverability and trust.
- Alternatives considered: Footer-only legal links (harder to find); header-only (misses convention for policy links in footer).

## Success messaging semantics
- Decision: On valid contact submission, show a generic success confirmation. Generate/propagate a `requestId` for errors; do not echo user content in logs.
- Rationale: Clear feedback without leaking PII; supports later tracing.
- Alternatives considered: Echoing submitted data (privacy risk); no success confirmation (poor UX).

## Assumptions acknowledged
- Sign Up/Login routes (`/signup`, `/login`) will either exist or be introduced by the authentication feature; links are configurable and trivial to update.
- Terms/Privacy content provided by product/legal; until finalized, placeholder compliant sections are acceptable for development and testing.

---

All above decisions align with the project Constitution and AGENTS.md. No further clarifications required.
