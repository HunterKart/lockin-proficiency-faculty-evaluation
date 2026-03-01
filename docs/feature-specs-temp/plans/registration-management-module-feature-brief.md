config: mode=standard; questions_first=no

## 1. Overview

Registration Management is a university-admin-only module that lets admins generate and manage access codes used as a prerequisite for the manual user registration flow. Each access code is uniquely tied to a single university and embeds the intended user role (Student, Faculty/Teacher, or Department Head), so the system can enforce correct onboarding and reduce unauthorized or incorrect registrations.

The frontend experience for this module is already integrated, but currently lacks real backend behavior and data persistence. This spec defines the intended end-to-end functional behavior so backend and data handling can synchronize cleanly with the existing frontend and avoid functional drift.

## 2. Goals and Value

This feature exists to provide controlled and auditable onboarding. University admins should be able to generate codes for specific roles, distribute them with confidence, and trust that usage limits, expiry, and admin interventions are strictly enforced. The system should prevent users from registering under the wrong university or role, and block invalid, expired, revoked, or exhausted codes without ambiguity.

It also exists to provide operational clarity and safety. Admins need fast visibility into the health of their current codes and the ability to correct mistakes early (editing limits or extending expiry for Active codes) or immediately kill a compromised code (revocation) without introducing confusing states or breaking redemption logic.

## 3. Users and Segments

Primary users are university admin users associated with a specific university. Multiple admins may exist for the same university and can simultaneously view and manage the same set of access codes.

Indirect users are registrants who redeem access codes during manual registration. Their experience relies on precise validation and usage counting that only occurs upon successful account activation, not on redemption attempts.

## 4. Scope and Non-Goals

In scope is the full lifecycle management of access codes within a single university. This includes KPI summaries and an operational dashboard view, smart searching and filtering, table views, access code details using progressive disclosure, audit logs, guided generation of new codes, editing usage limits and extending expiry for Active codes, explicit revocation of Active codes, and archiving of terminal codes with restoration within a 7-day grace period followed by automatic permanent deletion.

Out of scope are import-based creation or bulk uploads, manual/custom code string entry by admins (codes are system-generated only), and cross-university management. Detailed technical design and architectural decisions are intentionally excluded at this stage and will be handled in a subsequent technical planning phase once this feature brief has been accepted. Major UI redesigns are also out of scope beyond small alignment changes required to match the behaviors defined here.

## 5. Core Workflows

A university admin enters Registration Management and lands on the main operational view for their university. At the top, KPI cards summarize the current operational surface area by showing total generated codes and a breakdown by status: Active, Used, Expired, and Revoked. These KPIs intentionally exclude Archived and Permanently Deleted codes so the numbers reflect what the admin can actively manage today. Below the KPIs, a data table lists access codes scoped strictly to the admin’s university. The default ordering prioritizes usefulness: Active codes appear first, followed by Used, Expired, and Revoked. Archived codes never appear in this table and are segregated into a separate tab. If no codes exist, a clear empty state explains what the module is for and provides a primary action to generate a code.

From the main list, the admin can refine results using a smart search and explicit filters. The smart search matches the access code string and also matches role and status terms; it does not search by creator identity, since creator is intentionally hidden in the list for progressive disclosure. Separate dropdown filters allow narrowing by role and by status, and a reset action clears filters back to the default view. The module also supports a focused view for terminal codes (Used, Expired, and Revoked) so admins can review “no longer usable” codes without them dominating the operational list, while still keeping the main list as the primary workspace.

When the admin clicks a row, a details modal opens. The literal access code value is hidden by default, can be intentionally revealed, and can be copied. The modal shows the embedded role, expiry information, usage statistics, and creation metadata including creator identity, which is available only at this deeper level. The modal also provides access to a dedicated audit log view for the code that records creation, edits, status changes, and successful redemptions, including the identities of users who activated accounts using the code. The modal is where management actions happen: for Active codes, admins can edit usage limits, extend expiry, or revoke the code. For Used and Expired codes, configuration becomes read-only and the primary lifecycle action remains archiving. For Revoked and Archived codes, admins can also choose a guarded reactivation flow that confirms intent and offers a “Generate New Code” alternative before proceeding.

Generating a code is a guided, multi-step flow initiated by a “Generate Access Code” action. In the configuration step, the university association is shown as a non-editable confirmation, the admin selects the intended role, sets a usage limit (including an option for unlimited uses), and sets an expiry (including an option for no expiry). The flow should provide lightweight “smart” guidance, such as warning when a usage limit is unusually high and suggesting unlimited uses, preventing expiry dates in the past, and offering quick ways to extend expiry by common increments. In the review/preview step, the system shows the generated code and the full configuration summary and communicates that an audit log entry will be created. After confirmation, the admin returns to the main list where the code appears immediately, KPIs update, and a definitive success or failure toast notification is shown.

Archiving is the lifecycle path for terminal codes. Archiving moves a Used, Expired, or Revoked code out of operational views and into an “Archived” tab. Archived codes are not restored; revoked archived codes can still be reactivated when they remain eligible for redemption (for example, not expired and not exhausted), while used/expired archived codes remain terminal. After 7 days, the system permanently deletes the record automatically.

## 6. Behavior and Rules

Access codes are always scoped to a single university and a single intended role. Only admins belonging to that university can create, view, and manage those codes. Codes are system-generated using a consistent format that is meaningful but not guessable, following the pattern of university acronym, role token, and a random alphanumeric segment. The random segment must exclude confusing characters (such as O/0 and I/l) and avoid symbols to reduce copy/paste issues; it should also remain practically short for real-world use.

The status model is mutually exclusive: Active, Used, Expired, and Revoked. Active means intended to be redeemable. Used means the maximum allowed successful activations has been reached. Expired means the expiry timestamp has passed. Revoked means an admin manually killed the code prior to natural exhaustion or expiry. A core rule is that “Active” must never coexist with an unusable reality; when a code is Used or Expired, it remains terminal and should be replaced by generating a new code. Revoked (including archived-revoked) codes may be explicitly reactivated through a confirmation flow when they are still eligible for redemption.

Usage increments only when a registrant successfully activates and creates an account using the code. Redemption attempts do not consume usage. For Active codes, admins can edit limits and extend expiry with safeguards: maximum usage cannot be reduced below current usage, and expiry cannot be set in the past. Revocation is available only for Active codes and requires a hard-confirmation step where the admin must type the exact phrase “Revoke Access Code” to proceed; once revoked, redemption is blocked immediately and permanently.

Audit logging must immutably capture creation, configuration edits (including which admin performed them), revocations, status transitions, archiving, restoration, permanent deletion, and the user identities of successful activations tied to the code.

## 7. Edge Cases and Constraints

Multiple admins may view and act on the same code at the same time. The system must prevent silent overwrites by detecting conflicts at save time: if the code changed since the admin opened the modal, the attempted action (edit, revoke, archive) must be blocked with an explicit “updated by another admin” message and a required refresh to review the latest state.

Expiry must be evaluated reliably so a code never appears usable in the admin experience while being rejected during redemption. The source of truth for expiry is comparing the stored expiry timestamp against current server time at the moment of validation and when fetching lists/details. Usage must also remain correct under concurrent registrant activations so a code cannot exceed its maximum usage even under timing pressure; the system must treat usage availability as strictly enforced at activation time.

Backend implementation and behavior should align with existing project patterns and the established frontend. A codebase analysis document is available at docs/feature-specs-temp/plans/registration-management-module-analysis.md and should be referenced as needed during later specification and technical planning to reuse existing conventions (CRUD standards, soft deletion mechanics, audit log paradigms) and avoid drift or redundant work.

## 8. Acceptance Scenarios

Given an admin opens the module with zero codes, when the base screen loads, then an empty state is shown and KPIs are zero; when a code is generated, then it appears immediately in the table, KPIs increment, a success toast appears, and an audit entry is created.

Given an Active code with a max usage limit is redeemed through successful activations until the limit is reached, when the next activation attempt occurs, then the system rejects it, the code status reflects Used, KPIs shift, and an audit entry records the terminal transition.

Given an Active code passes its expiry timestamp, when an admin views the list or a registrant attempts redemption, then it is treated as Expired, redemption is blocked, KPIs shift, and an audit entry records the transition.

Given an Active code, when an admin revokes it and correctly types “Revoke Access Code,” then the system immediately treats the code as Revoked (terminal), blocks redemption, updates KPIs, and logs the revocation in audit history.

Given two admins open the same code and one saves an edit or revokes first, when the second admin attempts an action based on stale data, then the system blocks the action, explains another admin updated it, and requires refresh before proceeding.

## 9. Assumptions

The manual registration flow can validate a code against university scope, intended role, expiry, usage availability, and revoked status, and can accurately determine when an account activation is truly completed so usage counting is correct. Admin identity and university association are secure and reliably available for authorization and audit logging.

The frontend module is the primary reference for interaction patterns, but the accepted specification and API contract define the authoritative behavior for this feature.

## 10. Open Questions

The main functional model is resolved, and no critical ambiguities remain that would block implementation. Any remaining questions should be treated as refinement rather than foundational decisions, such as whether terminal codes should be visible in the main list by default or only through a dedicated terminal tab view, since this choice affects admin workflow but not core correctness.

## 11. Success Criteria

Admins can generate and manage codes without encountering states that contradict system behavior, particularly avoiding “Active but unusable.” Registrants are accepted or rejected consistently based on real-time rules for scope, role, expiry, usage, and revocation. Concurrent edits and concurrent activations do not create corruption, silent overwrites, or usage overflow.

Backend behavior matches the established frontend module closely, minimizing rework and delivering immediate functional parity without introducing parallel patterns that drift over time.

## 12. Glossary

Access Code is a system-generated string in the form [UNI]-[ROLE]-[RANDOM], used as a prerequisite for manual registration. Active indicates the code can be redeemed if other validations pass. Used indicates the code has reached its maximum successful activations. Expired indicates the current server time is past the code’s expiry timestamp. Revoked indicates an admin manually and permanently disabled the code. Archiving is a soft-deletion state that isolates terminal codes from operational views, with a 7-day restoration window before automatic permanent deletion. Progressive disclosure is the UI pattern of hiding sensitive or less-frequent information (like the literal code string) until intentionally revealed.
