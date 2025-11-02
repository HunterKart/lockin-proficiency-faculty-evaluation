---
summary: Sidebar refactor + adjustments handoff
when: 2025-10-28
scope: frontend (React 19, Vite, Tailwind v4, shadcn/ui)
---

## What’s implemented

- Sidebar moved to true-left using shadcn/ui sidebar-07 primitives
  - Components used: `SidebarProvider`, `Sidebar`, `SidebarInset`, `SidebarRail`, `SidebarTrigger`, `SidebarHeader`, `SidebarContent`, `SidebarFooter`, `SidebarMenu*`.
  - Outside collapse handle preserved; added a centered rectangular handle on the rail.
- Role-aware menu now matches the product spec per role
  - Student: Dashboard, Evaluation History; footer: Contact Us, Log out
  - Faculty: Dashboard, Evaluation Insights, Performance Trends, AI Suggestions, Reports Center; footer: Contact Us, Log out
  - Department Head: Dashboard, Evaluate Faculty, Evaluation History, Evaluation Insights, Performance Trends, AI Suggestions, Reports Center; footer: Contact Us, Log out
  - University Admin: Dashboard; Evaluation Results (Insights, Trends, AI, Reports) and Evaluation Management (Form, Assignment, Flagged) as collapsible groups; University Setup; Registration Management; footer: Contact Us, Log out
  - Super Admin: Dashboard, University Registration Requests, User Management, System Logs, Tickets; footer: Log out only
- Footer reorganization
  - Header: brand row with logo + “Proficiency” routable to `?view=home`.
  - Footer: Contact Us (except super admin) and an Account block with dropdown (Account → `?view=profile`, Notifications → `?view=notifications`, Log out).
  - Logout removed from the top header and delegated to the Account dropdown.
- Visual improvements
  - Text uses sidebar tokens for contrast (e.g., `text-sidebar-foreground`).
  - Increased button size/spacing; Dashboard item sits closer to next items.
  - Collapsible groups use shadcn `Collapsible` (smooth animations; group opens if active child).
  - Active highlight updates immediately (uses `useRouterState`).
  - Collapsed avatar and icons no longer overflow; transitions avoid stutter.
  - Sidebar widened via CSS var to accommodate long role names.
- Views
  - Added `notifications` placeholder view.

## Key files

- frontend/src/components/layout/AppShellLayout.tsx
- frontend/src/components/layout/RoleSidebar.tsx
- frontend/src/components/ui/sidebar.tsx (primitives; not modified)
- frontend/src/routes/role-menu.ts
- frontend/src/routes/app/dashboard-view-switch.tsx
- frontend/src/test/role-menu-routing.test.tsx (updated)

## Known follow-ups (next session)

- Add a dedicated `sidebar-structure.test.tsx` to assert:
  - Sidebar true-left layout, rail toggle, and brand header behavior.
  - Collapsible groups open/close and default-open when active child.
  - Footer dropdown items (Account, Notifications, Logout) and Contact presence per role.
  - Collapsed visuals: avatar constrained; labels use opacity transition.
- Optional UX polish
  - Fine-tune rail handle size/hover states.
  - Verify extreme name/role overflow with the widened width; adjust truncation if needed.
- Docs sync PR
  - Update specs/004-auth-shell-foundation/spec.md, plan.md, and tasks.md to reflect final role menus, footer behavior, and `notifications` view.

## Sanity checklist

- Navigation strictly via `?view=`; routes unchanged.
- Logout triggers backend `/api/v1/auth/logout`, clears caches, and redirects to /login.
- Sidebar tokens used for text/hover/active styling.
- Devtools env toggles may be disabled (as per .env changes); tests shouldn’t rely on devtools.
