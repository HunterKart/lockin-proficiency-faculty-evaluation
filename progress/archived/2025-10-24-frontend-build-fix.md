# Build Failure Report — 2025-10-24

## Summary
- `npm run build` failed in CI because TypeScript caught cross-environment timer typings and missing navigation state definitions after recent TanStack Router upgrades.
- Several routes stored a `from` value in router history state without augmenting TanStack’s `HistoryState`, which caused the compiler to reject the build.
- Contact form feedback tracking accessed a discriminated-union property (`context`) that did not exist on every variant, exposing another strict typing gap.

## Root Causes
- **Timer storage assumed browser-only types**: `useComingSoon` and the signup tagline animation forced timer refs to `number` and invoked `window.setTimeout`. When Node typings participate (tsc build pipeline), the return type is `NodeJS.Timeout`, so the cast `as number` failed the build.
- **Incomplete FeedbackState modeling**: The union omitted `context` for non-error states, yet the code referenced `feedback.context` inside hook dependencies. TypeScript correctly surfaced the missing property.
- **Missing TanStack history augmentation**: Our login/signup navigation pushes `{ from: '/login' }` into the router state, but we never extended TanStack’s `HistoryState` interface. After router updates tightened typing, anything outside the intentionally empty interface is rejected.

## Resolutions
- Store timers as `ReturnType<typeof setTimeout>` and clear them with the universal `clearTimeout`, eliminating browser-specific assumptions and the need for unsafe casts.
- Introduced a dedicated `FeedbackContext` union while making `context` explicit (and undefined) on non-error states so the discriminated union remains type-safe.
- Added `src/types/tanstack-history.d.ts` to augment `HistoryState` with the `from?: string` key we use during navigation.

## Preventive Guidance
- Prefer `setTimeout` / `clearTimeout` from the ambient runtime instead of `window.*` when code may run during SSR or strict builds.
- Keep discriminated unions truly exhaustive—if a property is referenced outside a narrowed branch, surface it on every variant (even as `undefined`).
- Whenever we rely on framework “escape hatches” like TanStack history state, add module augmentations alongside the first use so type definitions stay synchronized with runtime expectations.
