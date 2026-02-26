# Near-Zero Reopen Loading Plan (Authenticated Users)

## Goal
Make tab/browser reopen for authenticated users feel immediate (near-zero visible loading), especially when opening `/`.

## Why this is needed
Current behavior is already improved (no disruptive landing-page flash), but there is still a visible temporary loading state. We want behavior similar to common production sites where remembered users are routed to their authenticated page immediately.

## Target behavior
1. User is already authenticated (remembered session).
2. User closes tab/browser and reopens the app.
3. User is routed immediately to dashboard path.
4. Session is still verified in the background.
5. If session is invalid, app safely falls back to login.

## Scope
In scope:
- Reopen-at-home (`/`) flow for remembered authenticated users.
- App shell transition behavior for that flow.
- Frontend auth resume hints/cache.
- Regression tests.

Out of scope:
- Backend auth API changes.
- Public-page UX redesign.
- General routing redesign.

## Proposed approach

### 1) Add optimistic auth resume snapshot
Store a lightweight client snapshot when session is successful:
- `userId`
- `role`
- `tenantId`
- `redirectPath`
- `savedAt`

Suggested key:
- `proficiency:authResumeSnapshot`

Suggested max age:
- 6 hours (`MAX_RESUME_SNAPSHOT_AGE_MS = 6 * 60 * 60 * 1000`)

### 2) Use snapshot only as UX hint (not source of truth)
On app boot at `/`:
- If auth is `checking` and a fresh snapshot exists, navigate immediately to snapshot `redirectPath`.
- Keep normal `/api/v1/auth/session` verification running.
- If verification fails, clear snapshot and send user to login.

### 3) Keep shell stable during transition
- Avoid blank/full-shell swap.
- Keep a stable in-content placeholder only when needed.
- Do not show public header/footer during optimistic authenticated resume on `/`.

### 4) Cleanup rules
Clear snapshot and markers when:
- Session becomes unauthenticated.
- User logs out.
- Snapshot is stale/invalid.

## Files likely to change later
- `frontend/src/App.tsx`
- `frontend/src/lib/auth-cache.ts`
- `frontend/src/api/auth.ts` (only if query policy tuning is needed)
- `frontend/src/test/auth-protected-dashboard.test.tsx`
- `frontend/src/test/app-shell-transition.test.tsx`

## Test scenarios
1. Remembered session + reopen at `/`:
- No landing-page flash.
- Immediate route to dashboard.

2. Slow network session check:
- Still appears immediate (no disruptive blank state).
- Background verification completes without visual jank.

3. Expired session with stale optimistic hint:
- Fallback to `/login`.
- Snapshot is cleared.

4. Public/unauthenticated user opens `/`:
- Public landing behavior remains correct.

5. Snapshot expired by TTL:
- No optimistic redirect.
- Standard auth check behavior applies.

## Acceptance criteria
- Reopen flow for remembered users feels immediate.
- No visible landing-page/header/footer flash before dashboard.
- No stuck loading states.
- Security behavior remains unchanged (server session check remains authoritative).
