## 2025-10-29 — Theme Transition Optimizations

### Summary
- Scoped theme transition handling to data attributes and added a fallback overlay fade to keep light/dark switching smooth across browsers without causing reflows.
- Replaced `transition-all` usage in shared components with property-specific transitions to eliminate layout thrash.
- Documented the new transition performance principle in `helpful-standards/ui-ux-principles.md`, `AGENTS.md`, and `.specify/memory/constitution.md`.

### Validation
- `pnpm vitest run src/test/theme-toggle.test.tsx`
