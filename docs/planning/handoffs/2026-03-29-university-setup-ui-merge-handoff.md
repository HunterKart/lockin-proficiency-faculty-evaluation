# University Setup UI Merge Handoff

Date: 2026-03-29
Status: Merge conflicts resolved and feature ported on `university-setup-ui`; local verification complete except `repo-sanity`/`make ci` pre-commit layout check
Scope: Resolve the `main` merge for this branch, preserve the branch-only University Setup module, and converge the preserved frontend work to current `main` patterns

## Purpose

This document preserves the current merge context so a fresh session can continue safely without reconstructing prior chat history.

The branch is far behind `main`. `main` is the only authoritative source for:

- repo structure under `apps/`
- current `apps/frontend` routing and shell behavior
- shared frontend components and interaction patterns
- evaluation-assignment behavior and tests
- backend contracts, migrations, tooling, and docs

The only branch-specific feature intent that should be preserved is the partially implemented University Setup module for `university_admin`.

## Current Merge State

Direct unmerged paths originally identified:

- `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`
- `apps/frontend/src/hooks/use-page-bulk-selection.ts`
- `frontend/src/routes/app/dashboard-view-switch.tsx`

Relevant staged modern-path files already present in the index:

- `apps/frontend/src/components/layout/RoleSidebar.tsx`
- `apps/frontend/src/routes/app/dashboard-view-switch.tsx`
- `apps/frontend/src/routes/role-menu.ts`
- `apps/frontend/src/test/role-menu-routing.test.tsx`
- `apps/frontend/src/test/sidebar-collapsed-state.test.tsx`

Relevant legacy-path files still carrying branch-only University Setup implementation:

- `frontend/src/features/university-setup/index.tsx`
- `frontend/src/features/university-setup/pages/OverviewPage.tsx`
- `frontend/src/features/university-setup/pages/DepartmentsProgramsPage.tsx`
- `frontend/src/features/university-setup/pages/UsersPage.tsx`
- `frontend/src/features/university-setup/pages/SubjectsPage.tsx`
- `frontend/src/features/university-setup/pages/SubjectOfferingsPage.tsx`
- `frontend/src/features/university-setup/pages/HistoricalDataPage.tsx`
- `frontend/src/features/university-setup/components/OnboardingActivityHistoryModal.tsx`

Current direct merge state:

- `git diff --name-only --diff-filter=U` returns no files.
- No merge conflict markers remain in the scoped merge-resolution surfaces.
- The legacy route file `frontend/src/routes/app/dashboard-view-switch.tsx` stays deleted.
- The branch is still pre-commit from Git's perspective, so `HEAD` still points at the legacy-layout commit even though the index/worktree now reflect `apps/`.

## Locked Merge Decisions

- Keep `main` behavior for `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`, especially the newer Step 1 verification UI and assigned-template rules.
- Keep `apps/frontend/src/hooks/use-page-bulk-selection.ts` as the canonical reusable hook and remove the legacy-path duplicate.
- Keep `frontend/src/routes/app/dashboard-view-switch.tsx` deleted. Its useful University Setup routing intent must be moved into the modern `apps/frontend` dashboard switch.
- Do not revive legacy `frontend/` architecture. Port branch-only University Setup files into `apps/frontend/src/features/university-setup/`.
- Keep University Setup accessible only to `university_admin`.
- Keep the University Setup module frontend-only with local/mock state during this merge. Do not invent backend APIs or schema changes.

Implemented outcomes:

- `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx` follows `main` behavior, including the `isStep1Editable` import-state guard used by the newer Step 1 verification UI.
- `apps/frontend/src/hooks/use-page-bulk-selection.ts` remains the canonical hook.
- The University Setup feature now lives under `apps/frontend/src/features/university-setup/`.
- A modern wrapper entry was added at `apps/frontend/src/features/university-setup/UniversitySetupView.tsx`.
- The dashboard shell now routes `university_setup*` views through the modern `apps/frontend` switch and limits access to `university_admin`.
- View-local search cleanup now also removes the `onboardingHistory` param when switching views.

## Required Forward-Port Scope

The branch-only University Setup module to preserve includes:

- overview page
- Departments & Programs
- Users
- Subjects
- Subject Offerings
- Historical Data
- onboarding activity history modal
- reusable page bulk-selection hook

Modern `apps/frontend` routing must support:

- `university_setup`
- `university_setup_departments_programs`
- `university_setup_users`
- `university_setup_subjects`
- `university_setup_subject_offerings`
- `university_setup_historical_data`

## Required `main` Convergence Scope

After the merge is stable, the preserved University Setup module must be aligned to current `main` frontend patterns across the touched surfaces, not only tables.

Required convergence targets:

- `PageSectionIntro` and current page/section hierarchy where applicable
- `SelectField` instead of page-local raw single-select fields where the shared primitive fits
- `TablePagination` instead of bespoke pagination
- debounced search behavior and page reset on query-affecting changes
- explicit action controls instead of row-click/card-click
- non-clickable rows/cards by default
- current dialog, dropdown, tooltip, input, and button patterns
- current typography, spacing, and shell consistency from `apps/frontend`
- current route/search-param behavior and authorization guard behavior
- current loading, empty, error, and success state expectations

Convergence work completed:

- Replaced legacy header treatments with `PageSectionIntro` where applicable.
- Replaced bespoke pagination with `TablePagination`.
- Replaced page-local checkbox and select patterns with shared `Checkbox` and `SelectField` usage where the repo primitives fit.
- Added debounced search in the preserved setup list and history surfaces.
- Removed primary row-click behavior in preserved setup tables and kept explicit action controls.
- Preserved the branch-only setup flows and mock data while adapting them to current `main` shared frontend patterns.

Reference surfaces for the final convergence pass:

- `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`
- `apps/frontend/src/components/common/PageSectionIntro.tsx`
- `apps/frontend/src/components/common/TablePagination.tsx`
- `apps/frontend/src/components/common/StatusFilterDropdown.tsx`
- `apps/frontend/src/components/ui/select-field.tsx`

## Execution Order

1. Keep this handoff file updated.
2. Resolve the direct merge conflicts without reviving obsolete structure.
3. Forward-port the legacy University Setup module into `apps/frontend/src/features/university-setup/`.
4. Wire the modern dashboard/sidebar/menu/test surfaces to the new module.
5. Stabilize the branch until it is conflict-free and structurally correct.
6. Run the final `main`-convergence pass across the preserved University Setup module and touched frontend integrations.
7. Run targeted verification, then broader validation.

## Validation Targets

Focused checks expected during implementation:

- `npm --prefix apps/frontend run typecheck`
- `npm --prefix apps/frontend run lint`
- `npm --prefix apps/frontend run test:unit -- --run`
- `npm --prefix apps/frontend run test:integration -- --run`
- `npm --prefix apps/frontend run build`

Final gate expected before handoff:

- `make ci`

## Verification Completed

Completed successfully:

- `git diff --name-only --diff-filter=U`
- `python3 scripts/repo_sanity.py tracked-layout` confirmed the remaining blocker precisely
- `make secret-scan`
- `make lint`
- `make typecheck`
- `npm --prefix apps/frontend run typecheck`
- `npm --prefix apps/frontend run lint`
- `npm --prefix apps/frontend run test:unit -- --run`
- `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/template-wizard.test.tsx src/test/role-menu-routing.test.tsx`
- `npm --prefix apps/frontend run test:integration -- --run`
- `make test`
- `make fmt`
- `npm --prefix apps/frontend run build`

Blocked locally:

- `make ci`
- `python3 scripts/repo_sanity.py tracked-layout`

Reason for blocker:

- `scripts/repo_sanity.py tracked-layout` reads top-level roots from `git ls-tree --name-only HEAD`.
- `HEAD` still points to the pre-merge `backend/` and `frontend/` layout because the merge has not been committed yet.
- The index/worktree already reflect the modern `apps/` layout, so this is a pre-commit merge-state limitation rather than a failing application-level regression.
- Expected findings while pre-commit:
  - `Tracked layout must use apps/backend and apps/frontend only. Legacy backend/frontend branches must be rebased before merging.`
  - `Legacy tracked root is not allowed anymore: backend/`
  - `Legacy tracked root is not allowed anymore: frontend/`

## Notes to Carry Forward

- `main` already removed the legacy `frontend/` route file that conflicted; that deletion is correct.
- The staged `apps/frontend` menu/sidebar/dashboard files already include partial University Setup integration and should be treated as the modern target surface, not as disposable work.
- The legacy University Setup pages are large static prototypes with no live API wiring. Preserve their feature intent, but normalize their UI and interaction patterns to current `main`.
- The remaining path to a fully passing `make ci` is to finish the merge in Git so `HEAD` reflects the new `apps/` layout, then rerun `make ci`.
