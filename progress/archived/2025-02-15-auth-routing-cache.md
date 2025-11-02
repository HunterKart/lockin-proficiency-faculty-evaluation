# Auth Routing Cache Fix — 2025‑02‑15

## Context
- Users reported that immediately switching roles (logout → login) left the browser URL stuck on the previous role’s dashboard, even though the placeholder content updated.
- TanStack Query Devtools showed the `["auth","session"]` query sticking around in a stale state for ~60s, and TanStack Router Devtools showed cached `/dashboard` matches keeping the old loader data.

## Root Cause
- The frontend never removed the cached `["auth","session"]` query or the router’s cached `/dashboard` matches when a user logged out.
- A subsequent login reused the stale query/match data until the cache expired or the user refreshed manually, so redirects relied on the prior role’s `redirectPath`.

## Fix
1. Added `frontend/src/lib/auth-cache.ts` with `clearAuthSessionCache` and `resetAuthEnvironment` helpers to cancel/remove the session query and wipe the router cache.
2. Updated the login + PIN flows to clear caches before fetching the fresh session and navigating, so the redirect path always comes from the latest session.
3. Updated logout to call `resetAuthEnvironment` before navigating back to `/login`.
4. Set the session query and dashboard routes to `gcTime: 0`, preventing cross-user cache reuse entirely.
5. Adjusted integration tests to exercise the new behavior and prevent regressions.

## Verification
- `npm run lint`
- `npm run test -- auth-role-switch-routing.test.tsx auth-login.integration.test.tsx auth-pin.integration.test.tsx`
- Manual login/logout role switching confirmed by QA.
