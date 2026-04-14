---
description: UI/UX principles and constraints for Proficiency (React + Tailwind CSS + shadcn/ui).
---

# UI/UX Principles

The interface must feel clean, trustworthy, and represent a significant upgrade from typical university systems. **Clarity and intuitive data visualization are the primary goals**.

## Overall UX goals & principles

- **Target user personas:** The system is designed for five distinct roles, each with unique needs:
  - **Students:** The primary evaluators, who need a simple, clear, and efficient way to provide feedback.
  - **Faculty:** The evaluatees, who need to easily understand their performance data through clear visualizations and access AI-driven suggestions for growth.
  - **Department Heads:** Serving as both evaluators and managers, they require views of their own performance, individual faculty results, and aggregated department-level data.
  - **Admins (e.g., CADS, Research Office):** The operational managers who need to create and manage evaluation forms and periods, review flagged submissions, and view results at all levels. Crucially, they are also responsible for the initial and historical data onboarding of the university's academic structure, users, and past evaluation records via bulk import tools.
  - **Super Admins:** The platform-level administrators responsible for onboarding new universities and managing system-wide user accounts.
- **Usability goals**:
  - **Clarity:** The interface must present complex evaluation data in a simple, digestible manner, avoiding the cluttered, table-heavy feel of traditional portals.
  - **Efficiency:** Users should be able to complete their core tasks (submitting evaluations, viewing results, managing forms) with minimal friction.
  - **Trust:** The design must feel professional and secure, encouraging users to trust the data and the insights provided.
- **Design principles**:
  1.  **Clarity Over Cleverness:** Prioritize clear communication and intuitive navigation. The user should always know where they are and what they're looking at.
      - **_Developer Note:_** _This will be achieved by strictly using the components provided by 'shadcn/ui'. A custom, one-off component should only be created if a superior and strict need arises that cannot be met by the existing library. Otherwise, adherence to the 'shadcn/ui' primitives is mandatory to ensure clarity and maintainability._
  2.  **Data-First Dashboards:** Each user's journey begins with a dashboard that immediately surfaces the most relevant information and actions for their role.
      - **_Developer Note:_** _Dashboards will be powered by 'TanStack Query' for robust data fetching, caching, and background polling. All visualizations, including bar charts, line charts, and performance trends, will be implemented using 'ECharts' and 'echarts-wordcloud' to maintain a single, consistent charting library._
  3.  **Progressive Disclosure:** Show only what's needed for the current task. More advanced options or detailed data can be revealed upon user request.
      - **_Developer Note:_** _Implement this using 'shadcn/ui' components like 'Accordion', 'Dialog', and 'Sheet' and more to keep the initial UI clean and reveal complexity only when the user explicitly asks for it._
  4.  **Enforced Consistency:** Programmatically enforce a consistent visual language, component library, and interaction patterns (like sidebar navigation and card-based layouts) throughout the application to ensure a predictable user experience.
      - **_Developer Note:_** _Consistency will be enforced. All styling will use Tailwind CSS utility classes. All core UI elements (buttons, forms, cards, etc.) will be derived from 'shadcn/ui' primitives. When customization is needed, extend via composition (wrappers/variants) rather than forking library components._
  5.  **Reusable via Composition:** Favor role-agnostic primitives that can be composed into role-specific experiences without duplication.
      - **_Developer Note:_** _Extract headless hooks and composition-friendly components (CVA/variants) and pass role capabilities/config via props. Avoid separate Student/Head/Admin versions of the same component when the underlying concept is identical._

## Agent-facing UI guardrails

- Treat user instructions, supplied mockups/reference screens, committed frontend patterns, and tokens in `apps/frontend/src/styles/globals.css` as the primary design authority.
- For Codex sessions, use `uncodixfy` for UI/UX planning, mockup-following, visual design, and frontend UI code whenever the skill is available in that environment.
- Use `frontend-design` as a companion for UI build/design work when that skill is available and the task genuinely needs it.
- Follow the planning workflow required by the active environment and higher-priority contributor guide. Treat legacy helpers such as `create-plan` as optional rather than required repo dependencies.
- If `uncodixfy` is unavailable in the current Codex environment, this document is the mandatory fallback specification for avoiding generic AI UI output.
- Existing project rules outrank generic skill defaults. The tokens, typography, component primitives, and visual patterns already established in this repository are authoritative.

### Preferred baseline

- Match provided mockups and established product patterns before inventing new visual language.
- Use straightforward page structure, modest radii, subtle borders/shadows, and functional hierarchy. Panels, cards, and nav should look grounded rather than floating.
- Keep copy direct and product-relevant. Headings should explain the page or task, not sell the interface.
- Use charts, badges, tabs, right rails, hero sections, and progress visuals only when they carry product meaning for that screen.
- Prefer calm, repo-defined colors from `apps/frontend/src/styles/globals.css` over ad hoc gradients, glows, or accent-heavy themes.

### Patterns to avoid by default

- Floating detached shells, glassmorphism, blur haze, decorative background blobs, or other panel treatments that make layouts feel ornamental instead of functional.
- Oversized rounded corners, pill overload, or repeating the same rounded rectangle treatment across every surface and control.
- Gradient-heavy dashboards, glow-driven hierarchy, fake premium dark SaaS styling, or accent colors that fight the rest of the palette.
- Eyebrow labels, decorative microcopy, mini-notes, filler headers, or ornamental status captions that do not add task-critical information.
- KPI card grids, fake charts, donut summaries, right-rail schedule panels, progress bars, or other dashboard filler added only to make a page feel “designed.”
- Gratuitous badges, tags, status dots, trend labels, or chips when plain text or simpler hierarchy would communicate the state more clearly.
- Hover transforms, dramatic shadows, or animation used as decoration rather than feedback.

## Design tokens & theming

- Use the tokens defined in `apps/frontend/src/styles/globals.css` for colors, radii, and shadows.
- Support light/dark modes using the provided CSS variables; avoid hardcoded colors.
- Keep color-mode state on the shared frontend theme implementation in `apps/frontend/src/lib/theme.ts` and the shared toggle components; do not introduce page-local theme controllers or parallel theme-state libraries for the same behavior.
- Apply theme changes by updating the document root `.dark` class and `color-scheme`, and keep the first-paint bootstrap in `apps/frontend/index.html` aligned with that runtime contract so theme-sensitive surfaces do not flash on load.
- When animating a theme change, use the shared lightweight View Transition crossfade when the platform supports it and fall back to an immediate reduced-motion-safe swap otherwise. Do not add full-screen overlays, veils, circular mask reveals, or persistent page-level `*` transition rules for theme switching.
- Keep public and authenticated theme toggles behaviorally consistent by reusing the same transition policy, icon treatment, and persistence rules.
- Typography: Satoshi is the shared sans font. Self-host the font files under `apps/frontend/public/fonts/satoshi/`, declare the `@font-face` rules in `apps/frontend/src/styles/globals.css`, and expose it through `--font-sans`. Keep the existing mono contract on `Fira Code`, and leave serif/mono stacks alone unless there is a repo-backed reason to change them.

### Typography baseline

- Prefer the shared type owners before adding screen-level overrides: `PageSectionIntro` for page and section headers, the form primitives in `apps/frontend/src/components/ui`, the table/dialog/sheet primitives, `apps/frontend/src/components/common/TablePagination.tsx`, and the toast wrapper in `apps/frontend/src/components/ui/sonner.tsx`.
- Page titles and major section titles should stay sentence case, semibold, and clearly separated through size and spacing rather than decorative labels or heavy tracking.
- Body text, form labels, inputs, buttons, table cells, sidebar navigation, dialog descriptions, and helper text should default to the shared `text-sm` baseline, which is tuned to roughly 15px with comfortable line-height in `apps/frontend/src/styles/globals.css`.
- Secondary metadata such as table headers, captions, badge labels, and small status text should generally use the shared `text-xs` tier, which is tuned to roughly 14px with medium weight and sentence case. Avoid reintroducing tiny uppercase + letter-spaced labels unless the content has a real semantic reason to read that way.

## Layout & navigation

- Primary navigation is sidebar-based; prioritize dashboards as the first view per role.
- Use card-based layouts with clear headings and primary actions.
- Keep cards, panels, and nav treatments visually grounded. Avoid floating sidebars, decorative shell wrappers, or detached “control center” compositions unless the product genuinely requires them.
- Keep responsive behavior predictable across common breakpoints; avoid horizontal scrolling.

## Mobile-first & responsiveness

- Design mobile-first: build for small screens first, scale up using Tailwind responsive modifiers (`sm:`, `md:`, `lg:`, `xl:`, `2xl:`).
- Navigation: collapse the sidebar into a Drawer/Sheet on small screens; keep essential actions in a top bar.
- Layout: prefer single-column stacks on mobile; turn complex grids into vertical card lists.
- Forms: use single-column forms with clearly labeled inputs; apply appropriate `type`/`inputmode` (email, number) to trigger mobile keyboards.
- Tables: avoid horizontal scrolling; on small screens, render rows as stacked cards with key attributes visible and a “More details” affordance.
- Charts: size by container; simplify on small screens (fewer series, hidden legends, concise tooltips). Ensure touch-friendly tooltips and hit areas.
- Touch targets: minimum 44px height with ample spacing; never rely on hover-only interactions.
- Typography: base 16px; keep line lengths legible; avoid tiny text for labels or captions.

## Forms & validation

- Use shadcn/ui form primitives; align labels, help text, and errors consistently.
- Validate inputs with Zod on the client; mirror validation rules on the server.
- Provide inline, specific messages; do not display raw server errors.
- Render placeholder text with the muted palette (`placeholder:text-muted-foreground`) so hints remain secondary to labels.

## Data visualization (ECharts)

- Standardize on ECharts and `echarts-wordcloud` for all charts.
- Use a consistent color palette derived from theme tokens.
- Prefer readability: labeled axes, sensible tick density, legible tooltips.

## States & feedback

- Every async view must expose loading, empty, error, and success states.
- Use skeletons or spinners for loading; use toasts for transient success/errors and inline messages for forms.
- Treat action feedback as a core UX contract: every user-triggered mutation (create, update, resend, change, delete, retry, etc.) must visibly acknowledge result states:
  - **Success:** confirm that the action completed and what changed.
  - **Error:** explain that the action did not complete, using user-safe language.
  - **Warning/partial success (when applicable):** clarify what succeeded, what did not, and any required next step.
- Prefer inline messages for field-level/form-level issues and toasts for cross-screen/transient confirmation; for modal actions that close on success, emit a toast and keep a short on-page confirmation whenever practical.

## Interaction & cursor states

- All interactive elements (buttons, icon controls, links, checkboxes, toggles, select triggers, etc.) must signal clickability with the pointer cursor; reserve the default cursor for static content.
- Disabled controls must switch to a `not-allowed` cursor (or allow the browser default) and visually communicate inactivity; never leave an interactive cursor on disabled elements.
- When introducing new primitives, extend or compose existing shadcn/ui components so these cursor and focus behaviors stay consistent without per-screen overrides.
- Design interactive flows to reduce friction, not amplify it: provide light-touch affordances (e.g., “Do not show this again” for repeated warnings) and avoid over-engineering controls that slow users down.

## Search & filtering interactions

- Apply optimistic filtering only after short inactivity windows to avoid “blink” refreshes. Search bars must maintain a local input value and debounce network/filter updates by ~250–300 ms so each keystroke doesn’t hammer rerenders or requests.
- Keep input state synced with router/query params so deep links and back/forward navigation honor the last filter value; when the canonical value changes externally, mirror it back into the input without skipping the debounce.
- Pair search inputs with clear placeholders (“Search by name or code”) and always show the current filter criteria in accompanying chips/tabs so users know what’s applied.
- Avoid instantaneous navigation during typing—only commit filters on debounce, blur, or explicit action (e.g., pressing Enter). For very expensive searches, consider showing a subtle “Searching…” indicator after the debounce fires.

#### **Pagination & Data Tables**

- Data tables and matrix-style views must use server-backed pagination by default once records can exceed a single screen.
- All paginated tables/matrices must use the shared `apps/frontend/src/components/common/TablePagination.tsx` control instead of bespoke pagination UIs.
- Use shared pagination controls and keep behavior consistent: previous/next actions always visible, and first/last actions shown only when they are actionable.
- Use a default page size of **5 rows** unless a screen has a justified override.
- Include a shared page-size selector and page summary on every paginated table or matrix.
- When `TablePagination` is present, do not add a second footer-level range summary or extra pagination controls beside it.
- When a paginated table or matrix has zero visible rows, hide `TablePagination` and its footer shell entirely; do not leave behind an empty divider, padded footer strip, or placeholder pagination summary.
- Page-level paginated tables and matrices must keep a stable body footprint that matches the current page size. Empty, error, loading, and short-result states should reserve the same canvas as a normal page instead of collapsing or jumping in height.
- Use the shared page-table helper in `apps/frontend/src/components/common/page-table.tsx` for page-level table state rows/cards instead of screen-local `min-h-*`, `py-*`, ad hoc spacer rows, or fake blank data rows used only to pad partially filled pages.
- Reset pagination to page 1 when query-affecting inputs change (search, filter, tab, sort, or page size).
- Avoid relying on long-scroll lists for operational workflows with growing datasets.
- Treat rows and stacked cards as non-interactive containers by default. Do not rely on row-click or card-click as the primary path for opening records unless a documented exception is approved first.
- Desktop tables should expose primary record actions in an explicit action column. Use icon actions with accessible labels and tooltips for preview/details/edit flows instead of making the row itself the target. For primary view/preview/details actions, standardize on the shared eye glyph unless a documented exception is approved.
- Mobile card equivalents should expose the same primary actions through explicit labeled buttons sized for touch targets rather than whole-card taps.
- Selection checkboxes, inline toggles, overflow menus, reveal/hide controls, and other utility actions must never trigger preview/detail state indirectly.
- When a detail view includes audit history or other growing operational timelines, keep that content in a separate secondary surface such as a sheet, side card, or dedicated audit panel instead of inlining it into an already dense primary dialog body.

#### **Dropdown Selection Behavior**

- Single-select field dropdowns must use the shared shadcn/ui select primitives or a thin shared wrapper composed from them; avoid raw browser `<select>` controls unless there is a deliberate native-platform requirement.
- Plain single-select fields and custom picker triggers should share one visual field baseline: 44px default height, consistent padding, muted placeholder tone, and the shared focus/error treatment.
- Searchable comboboxes, country pickers, and other specialized dropdowns may keep their distinct interaction model when the use case requires it, but they should stay visually aligned with the shared field baseline rather than introducing a separate form style.
- Single-select dropdowns should close automatically once a choice is selected.
- Avoid `preventDefault()` in select handlers unless there is an intentional multi-select or custom interaction requirement.

## Accessibility

- Ensure semantic roles, labels, and keyboard navigation for all interactive elements.
- Favor Testing Library queries by role/name to enforce accessible markup in tests.

## Performance

- Use TanStack Query for caching and background refresh; avoid duplicate requests.
- Code-split heavy routes/components; lazy-load charts and large dependencies when possible.
- Craft visual transitions intentionally: scope animations to the elements and properties that need them, keep durations modest (≤ 400 ms), and ensure they do not introduce frame drops or block interactions. Avoid layout-thrashing selectors (e.g., `*`), prefer GPU-friendly transforms/opacities, and always respect `prefers-reduced-motion`.
- Theme-switch animations are part of that same rule: keep them opacity-based and short, and avoid long-running color or surface transitions on shells, nav, tables, or controls that create contrast flashes or software-rendering lag during a mode change.
