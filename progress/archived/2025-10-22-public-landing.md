# Progress Log — Minimal Public Landing Experience

**Date**: 2025-10-22  
**Branch**: 001-add-public-landing

## Highlights
- Implemented mockup-aligned landing hero with supplied imagery, responsive layout, and CTA flow.
- Built shared header/footer with Proficiency branding, Terms modal trigger, and streamlined navigation (home/about/contact + auth).
- Added About Us and Contact Us pages aligned with personas and mission; wired contact form to backend endpoint with validation, feedback, and rate limiting.
- Delivered Terms & Conditions modal styled per reference, simplified to single-column content, and ensured keyboard accessibility.
- Added subtle page transitions, responsive logo sizing, and removed devtool overlays by default (`VITE_ENABLE_*_DEVTOOLS=false`).
- Backend: created ContactInquiry entity, schemas, POST endpoint with standardized error responses, rate limiting, and Alembic migration.

## Tests & Quality Gates
- `make lint`
- `npm run test -- --run --passWithNoTests`

## Notes
- Devtools can be re-enabled locally by toggling `VITE_ENABLE_ROUTER_DEVTOOLS` or `VITE_ENABLE_QUERY_DEVTOOLS` to `true`.
- Terms modal content relies on `frontend/src/content/terms.ts` for easy future updates.
