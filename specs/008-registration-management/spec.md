# Feature Specification: Registration Management (Access Codes)

**Feature Branch**: `008-registration-management`  
**Created**: 2026-02-20  
**Status**: Draft  
**Input**: Feature brief: `docs/feature-specs-temp/plans/registration-management-module-feature-brief.md` (frontend module exists; backend behavior + persistence needed)

## Authority & Supersession

This specification (`spec.md`) and its API contract (`contracts/access-codes.openapi.yaml`) are the source of truth for feature 008.

Other documents (including `docs/feature-specs-temp/plans/*` and `specs/007-manual-university-signup/*`) are contextual references only and MUST NOT override the requirements and terminology in this spec when conflicts exist.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Generate and Distribute Access Codes (Priority: P1)

A university admin can generate new system-created Access Codes for a specific role (Student, Faculty/Teacher, Department Head) and distribute them to intended registrants with confidence that only the correct university + role can onboard with the code.

**Why this priority**: This is the core operational need: admins must be able to create eligibility codes so manual registration can begin safely.

**Independent Test**: An admin can open Registration Management, generate a code, copy/reveal it, and see it in the list and KPI totals within the SC-002 target (≤10 seconds) for their university.

**Acceptance Scenarios**:

1. **US1-S1** — **Given** an admin belongs to a university with zero existing codes, **When** they open Registration Management, **Then** KPIs show zero and an empty state explains the module and offers “Generate Access Code.”
2. **US1-S2** — **Given** an admin is on “Generate Access Code,” **When** they select a role, set a usage limit (including “unlimited”), set an expiry (including “no expiry”), and confirm generation, **Then** a new code is created for that university + role, appears in the main table within the SC-002 target (≤10 seconds), KPIs update, and a success confirmation is shown.
3. **US1-S3** — **Given** a code is successfully generated, **When** the admin reveals and copies the code value, **Then** the copy succeeds and user feedback is shown, and no audit entry is created for reveal/copy actions.
4. **US1-S4** — **Given** an admin belongs to University A, **When** they open Registration Management, **Then** the list and KPIs show only University A’s codes and the admin cannot create, view, edit, or revoke codes for any other university.
5. **US1-S5** — **Given** an admin selects an expiry date/time in the past during code generation, **When** they attempt to proceed, **Then** the system blocks generation and clearly explains the expiry must be in the future (or “no expiry” must be selected).
6. **US1-S6** — **Given** a code is generated, **When** the system displays the literal code value, **Then** it matches the specified format and character rules (including correct `UNIVERSITY_TOKEN`/`ROLE_TOKEN` derivation and ambiguity-safe, CSPRNG-generated `RANDOM_TOKEN` generation) and is unique among all codes.
7. **US1-S7** — **Given** an admin configures a code in the Generate wizard, **When** they set a usage limit above guidance thresholds or adjust expiry, **Then** the UI shows non-blocking smart guidance (warning at `usesLimit > 100`, stronger warning at `usesLimit > 500`, and a one-click “Switch to Unlimited” suggestion) and offers quick expiry presets (`+7 days`, `+30 days`, `+90 days`) while still blocking only truly invalid inputs (for example, past expiry).

---

### User Story 2 - Manage Active Codes (Edit, Extend Expiry, Revoke) (Priority: P2)

A university admin can open Access Code details and safely manage Active codes by editing usage limits, extending expiry, or revoking a code, with strict safeguards to prevent creating misleading “Active but unusable” states or accidentally re-enabling terminal codes.

**Why this priority**: Admins must correct mistakes (limits/expiry) and respond to compromise (revocation) without breaking redemption correctness.

**Independent Test**: An admin can select an Active code, update its usage limit and expiry within allowed rules, or revoke it with confirmation; the code’s status and redemption eligibility remain consistent.

**Acceptance Scenarios**:

1. **US2-S1** — **Given** an admin opens Access Code details, **When** the details view loads, **Then** the literal code value is hidden by default, can be intentionally revealed and copied, and the view shows intended role, expiry information, usage statistics, and creation metadata (including creator identity and creation timestamp). If creator identity is missing for a legacy/pre-seeded code, the creator label is shown as `System (Legacy)`.
2. **US2-S2** — **Given** an Active code has current usage of 3, **When** an admin attempts to reduce the maximum usage limit to 2, **Then** the system blocks the change and explains the limit cannot be set below current usage.
3. **US2-S3** — **Given** an Active code has an expiry set, **When** an admin extends the expiry to a future date/time, **Then** the updated expiry is saved and reflected in the details and list views, and an audit entry records the change and the admin actor.
4. **US2-S4** — **Given** an Active code, **When** an admin attempts to set the expiry to a past date/time, **Then** the system blocks the change and clearly explains the expiry must be in the future (or “no expiry” must be selected).
5. **US2-S5** — **Given** an Active code, **When** an admin revokes it and confirms by typing the exact phrase “Revoke Access Code,” **Then** the code becomes Revoked, any redemption/activation attempt that begins after the revocation succeeds is rejected, and an audit entry records the revocation and the admin actor.
6. **US2-S6** — **Given** a terminal code (Used, Expired, or Revoked), **When** an admin attempts to edit limits, extend expiry, or otherwise change configuration, **Then** the system blocks the action, keeps the code non-redeemable, and offers archiving as the primary lifecycle action.

---

### User Story 3 - Operational Oversight (Search/Filter, Audit History, Archiving, Concurrency Safety) (Priority: P3)

A university admin can efficiently monitor and review codes through KPI summaries, searching/filtering, and audit history, and can archive terminal codes to keep the operational list clean—with a 7-day restoration window and automatic permanent deletion—while the system prevents silent overwrites under concurrent admin actions.

**Why this priority**: Day-to-day admin workflow depends on clarity (search/filter/status) and safety (auditability, concurrency handling, cleanup/archiving).

**Independent Test**: An admin can filter/search codes, open a code’s audit log, archive a terminal code, restore it within 7 days (still terminal), and observe that concurrent edits are blocked with an explicit refresh requirement.

**Acceptance Scenarios**:

1. **US3-S1** — **Given** an admin searches for “Faculty” or “Expired,” **When** they enter the term in smart search, **Then** matching codes appear based on code value, role terms, and status terms (and creator identity is not searchable from the list). If the normalized query is empty, the view behaves as “no search” (default list for the active tab, subject to explicit filters).
2. **US3-S2** — **Given** an admin applies a role filter and/or status filter, **When** the filters are applied and then reset, **Then** the list reflects the selected filters and the reset action returns the view to the default (unfiltered) state.
3. **US3-S3** — **Given** the operational list contains codes across multiple statuses, **When** the admin loads the default view, **Then** Active codes appear first, followed by Used, Expired, and Revoked.
4. **US3-S4** — **Given** an admin selects the terminal-codes-focused view/mode, **When** it is active, **Then** only Used, Expired, and Revoked codes are shown (and Active codes are excluded).
5. **US3-S5** — **Given** an Active code passes its configured expiry timestamp, **When** an admin views the list/details or a registrant attempts redemption, **Then** it is treated as Expired, redemption is blocked, KPIs shift, and an audit entry records the terminal transition.
6. **US3-S6** — **Given** an Active code with a maximum usage limit is used through successful activations until the limit is reached, **When** the next activation attempt occurs, **Then** the system rejects it, the code is treated as Used, KPIs shift, and an audit entry records the terminal transition.
7. **US3-S7** — **Given** a terminal code (Used, Expired, or Revoked), **When** an admin archives it, **Then** it no longer appears in the operational list, appears only in the Archived view, KPIs exclude it, and an audit entry records the archive event.
8. **US3-S8** — **Given** an archived code is within 7 days of being archived, **When** an admin restores it, **Then** it returns to non-archived views but retains its prior terminal status (still non-redeemable), and an audit entry records the restoration.
9. **US3-S9** — **Given** an archived code has been archived for more than 7 days, **When** an admin views Archived codes or attempts restoration, **Then** the code is permanently deleted, cannot be restored, cannot be found via admin search, and an audit entry exists for the deletion event.
10. **US3-S10** — **Given** two admins open the same code, **When** one admin saves an edit/revocation/archive first and the second admin attempts an action based on stale data, **Then** the system blocks the second action, clearly states the code was updated by another admin, and requires a refresh before any further changes.
11. **US3-S11** — **Given** an Active code has exactly one remaining allowed successful activation, **When** two registrants complete activation concurrently using the same code, **Then** at most one activation succeeds, the code does not exceed its maximum usage, and audit history reflects only the successful activation.
12. **US3-S12** — **Given** a registrant verifies an Active code but does not complete activation (or activation fails), **When** the attempt ends, **Then** the code’s usage count does not increment; usage increments only for successful activations.
13. **US3-S13** — **Given** lifecycle actions have occurred for a code (create/edit/extend expiry/revoke/archive/restore) and one or more activations succeeded, **When** an admin opens the code’s audit log view, **Then** the audit log lists those events with timestamps, admin actor identity for admin actions (`UserSummary`: `id`, `fullName`), activated user identity for activation events (`UserSummary`: `id`, `fullName`), and system-derived transition events (Expired/Max Usage Reached/Deleted) appear at most once per code per action.
14. **US3-S14** — **Given** a non-revoked code simultaneously meets both terminal conditions (expiry time has passed and successful activations have reached the configured usage limit), **When** status is derived for list/details/KPIs, **Then** the code is shown as Expired (not Used) so status rendering remains deterministic.

### Edge Cases

- A code has “unlimited uses”: it never transitions to Used due to usage, only due to expiry or revocation.
- A code has “no expiry”: it never transitions to Expired due to time, only due to usage (if limited) or revocation.
- A code reaches max usage at nearly the same time as expiry passes: the system treats it as terminal, and Expired takes precedence over Used for derived status if both conditions are true and the code is not revoked.
- An admin attempts to extend expiry to a past date/time: the system blocks the change with a clear message.
- An admin attempts to archive an Active code: the system blocks the action and explains only terminal codes can be archived.
- Archived codes are excluded from operational KPIs and the main list, even if their underlying status is terminal.
- A registrant repeatedly attempts redemption with an invalid/expired/revoked/exhausted code: attempts do not consume usage.
- Generate wizard guidance warnings (high usage thresholds + quick expiry presets) are advisory only and MUST remain non-blocking; only invalid values (such as past expiry) can block save.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST restrict Registration Management to university admins and scope all actions and data to the admin’s university.
- **FR-002**: The system MUST allow an admin to generate a new Access Code for a selected intended role (Student, Faculty/Teacher, Department Head).
- **FR-003**: The system MUST generate Access Codes automatically (admins MUST NOT be able to manually enter or override the code string).
- **FR-004**: Each Access Code MUST be uniquely associated with exactly one university and exactly one intended role.
- **FR-005**: The system MUST enforce a deterministic access-code string policy:
  - For access codes generated through Registration Management, the Access Code value MUST:
    - follow the format `[UNIVERSITY_TOKEN]-[ROLE_TOKEN]-[RANDOM_TOKEN]` with exactly two hyphen separators (`-`) (token segments MUST NOT include `-`)
    - use only uppercase letters (`A–Z`), digits (`0–9`), and hyphens (`-`) (no spaces or other symbols)
    - `UNIVERSITY_TOKEN` MUST be derived deterministically using this algorithm:
      - normalize the university acronym (`universities.acronym`) by uppercasing and stripping non-alphanumeric characters
      - if the normalized acronym is non-empty, use its first 12 characters
      - if the normalized acronym is empty, compute fallback token as:
        - first attempt: `UNIV` + university ID rendered as base-10 integer with no padding (for example, university ID `42` -> `UNIV42`)
        - if that first attempt exceeds 12 characters, second attempt: `U` + university ID rendered as uppercase base-36 with no padding
        - if the second attempt still exceeds 12 characters, keep the rightmost 12 characters
      - the final `UNIVERSITY_TOKEN` MUST be uppercase alphanumeric and at most 12 characters
    - `ROLE_TOKEN` MUST be derived from canonical role tokens and MUST be one of: `STUDENT` (from `student`), `FACULTY` (from `faculty`), `DEPARTMENTHEAD` (from `department_head`)
    - `RANDOM_TOKEN` MUST be at least 8 characters, MUST be generated using a cryptographically secure random generator (CSPRNG), and MUST use an ambiguity-safe alphabet excluding at minimum: `O`, `0`, `I`, `1`, `L`
    - be unique (no two codes share the same value)
    - be no longer than 64 characters
  - Legacy/pre-seeded `registration_codes.code_value` values that predate Registration Management MAY have different formats (for example `UCLM-STU-0001`). The system MUST continue to accept them for manual signup validation and MUST allow them to appear in admin list/details/audit views. They are treated as opaque strings for equality/search/masking and MUST still be normalized (trim + uppercase) on compare.
- **FR-006**: The system MUST support configuration of a usage limit per code, including an “unlimited uses” option.
- **FR-007**: The system MUST support configuration of expiry per code, including a “no expiry” option.
- **FR-008**: The system MUST prevent setting an expiry in the past during code generation and during expiry edits.
- **FR-009**: For access codes generated through Registration Management, the system MUST record the creating admin identity and creation timestamp. For legacy/pre-seeded codes that predate this metadata, the details view MUST still present creation metadata with a deterministic fallback creator label: `System (Legacy)`.
- **FR-010**: The system MUST show KPI summaries for the admin’s university, including total operational codes and counts by status: Active, Used, Expired, and Revoked.
- **FR-011**: All KPI counts (including “total”) MUST exclude Archived codes and Permanently Deleted codes.
- **FR-012**: The system MUST list Access Codes for the admin’s university in an operational table view, excluding Archived and Permanently Deleted codes.
- **FR-013**: The default ordering of the operational list MUST prioritize Active codes first, followed by Used, Expired, and Revoked.
  - Ordering MUST be deterministic for pagination stability: sort by `status_rank ASC`, then `createdAt DESC`, then `id DESC`.
  - Field naming boundary is normative: API/UI `createdAt` corresponds to DB/query-layer `created_at` for this ordering rule.
- **FR-014**: The system MUST provide smart search that matches (a) the literal Access Code value and (b) role and status terms, with deterministic semantics:
  - Normalize the query: trim, collapse internal whitespace, and compare case-insensitively.
  - If the normalized query is empty, treat it as “no search” and return the default list for the active tab (subject to any explicit filters).
  - Tokenize by whitespace; tokens are combined with AND semantics (all tokens MUST match).
  - For keyword matching, normalize each token by stripping non-alphanumeric characters (so `department-head`, `department_head`, `departmenthead` are equivalent).
  - Each token MUST match at least one of: (1) a case-insensitive substring of the code value; (2) a role keyword (`student`, `faculty`, `teacher`, `departmenthead`, `depthead`, `dept`); (3) a status keyword (`active`, `used`, `expired`, `revoked`, `inactive`, `deactivated`, where `inactive`/`deactivated` are treated as `revoked`).
  - Role/status keyword matches are evaluated against the code’s derived role/status; creator identity remains non-searchable (FR-015).
- **FR-015**: Smart search MUST NOT match by creator identity from the list view.
- **FR-016**: The system MUST provide explicit filters for role and status, and a reset action that returns to the default view.
- **FR-017**: The system MUST provide a dedicated view or filtering mode that allows admins to focus on terminal codes (Used, Expired, Revoked) without them dominating the operational list.
- **FR-018**: When an admin opens Access Code details, the literal code value MUST be hidden by default and revealable only by an intentional action; the code MUST be copyable when revealed.
- **FR-019**: Viewing, revealing, and copying an Access Code value MUST NOT create audit log entries.
  - Read-only view actions (list loads, detail loads, and audit-log view loads) MUST NOT create audit entries.
  - This forbids audit events whose cause is viewing/revealing/copying/read-only viewing. It does not forbid required system/lifecycle enforcement audit events (for example `ACCESS_CODE_EXPIRED`, `ACCESS_CODE_MAX_USAGE_REACHED`, `ACCESS_CODE_DELETED`) when those conditions are first observed.
  - Derived system events MUST follow a deterministic emission policy to avoid noisy writes:
    - `ACCESS_CODE_EXPIRED` MUST be logged at most once and is permitted only when admin endpoints enforce derived status (list/detail) or enforce lifecycle rules (archive/restore/purge). It MUST NOT be emitted by the public access-code verify endpoint.
    - `ACCESS_CODE_MAX_USAGE_REACHED` MUST be logged at most once and is permitted only at the manual-signup successful activation commit point (not at verify).
    - `ACCESS_CODE_DELETED` MUST be logged exactly once when permanent deletion is enforced after the restore window (system actor; no user).
- **FR-020**: Access Code details MUST include: intended role, expiry information, usage statistics, and creation metadata including creator identity.
- **FR-021**: The system MUST provide an audit log view per Access Code that records: creation, configuration edits, status changes, archiving/restoration, permanent deletion, and successful activations tied to that code.
  - Derived terminal transitions and purge deletion MUST be represented as system events (no actor user) and MUST appear at most once per code per action in the audit log view (de-duplicated).
  - De-duplication MUST be applied before pagination; pagination totals MUST reflect the de-duplicated set. If duplicates exist, the earliest timestamp entry MUST be kept.
  - Audit-log `title` and `description` fields MUST NOT include the literal access-code value (or a substring sufficient to reconstruct it).
- **FR-022**: Audit log entries MUST include event timestamp and the acting admin identity for admin-performed actions.
  - Audit persistence MUST always store an IP address: request-triggered events MUST use the request client IP, and system/job-derived events MUST use sentinel `0.0.0.0`.
  - Audit-log API responses MUST NOT expose `ip_address`.
- **FR-023**: Audit log entries for successful activations MUST include the activated user as `UserSummary` (exactly: `id`, `fullName`) and the activation timestamp. The audit log payload MUST NOT include the activated user’s email/phone or other PII beyond `UserSummary`.
- **FR-024**: The system MUST enforce a mutually exclusive status model: Active, Used, Expired, Revoked, with deterministic precedence when multiple terminal conditions are true at once: Revoked overrides Expired, and Expired overrides Used.
- **FR-025**: A code shown as Active MUST be redeemable (subject only to scope/role validation and remaining usage/expiry); the system MUST NOT present “Active but unusable” states.
- **FR-026**: When a code reaches its maximum successful activations, the system MUST treat it as Used (terminal) and block further successful activations.
- **FR-027**: When current server time passes a code’s expiry timestamp, the system MUST treat it as Expired (terminal) and block redemption.
- **FR-028**: Revocation MUST be available only for Active codes and MUST permanently block redemption.
  - “Immediately” means: once the revoke request succeeds, any redemption/activation attempt that begins afterwards MUST be rejected.
- **FR-029**: Revocation MUST require a hard-confirmation step where the admin types the exact phrase “Revoke Access Code.”
- **FR-030**: For Active codes, admins MUST be able to edit usage limits, extend expiry, or change both in a single save. “Single save” means a single API request that may update both fields together, with safeguards:
  - maximum usage MUST NOT be reducible below current usage
  - expiry MUST satisfy FR-008 (MUST NOT be set in the past)
- **FR-031**: For terminal codes (Used, Expired, Revoked), configuration MUST be read-only and MUST NOT be edited back into redeemability; the correct path to regain access is generating a new code.
- **FR-032**: Usage MUST increment only when a registrant successfully completes account activation using the code; redemption attempts and failed activations MUST NOT consume usage.
- **FR-033**: The system MUST prevent usage overflow under concurrent activations so a code cannot exceed its maximum usage.
- **FR-034**: The system MUST support archiving of terminal codes (Used, Expired, Revoked) as the primary lifecycle action for those codes.
- **FR-035**: Archived codes MUST be isolated from operational views and visible only in an Archived view/tab.
- **FR-036**: Archived codes MUST be restorable within 7 days of archiving.
  - “Within 7 days” means restore is allowed iff authoritative server time `now()` is `<= archivedAt + 7 days`. (The boundary at exactly 7 days is restorable.)
- **FR-037**: Restoring an archived code MUST return it to its prior terminal status and MUST NOT reactivate it.
- **FR-038**: The system MUST automatically enforce permanent deletion after 7 days from archiving so expired-restore-window codes are no longer restorable or discoverable without requiring manual admin cleanup actions.
  - “After 7 days” means authoritative server time `now()` is `> archivedAt + 7 days`. Once this is true, the code MUST be treated as permanently deleted: non-restorable, non-discoverable via list/search/detail (treated as not found), and exactly one deletion audit entry exists.
  - “Automatic enforcement” means the system enforces this rule on relevant operations (including list/detail/restore) and may additionally use background automation; correctness MUST NOT depend on a separate manual cleanup step.
- **FR-039**: Permanently deleted codes MUST NOT be restorable and MUST NOT appear in operational or archived views.
- **FR-040**: The system MUST prevent silent overwrites for admin actions by detecting stale data on save and blocking edits/revocations/archives when the code changed since it was opened, with a clear “updated by another admin” message and a required refresh.
- **FR-041**: Expiry evaluation MUST use authoritative server time consistently across admin list views, details views, and registration validation (see NFR-002).
- **FR-042**: The Generate Access Code wizard MUST provide non-blocking smart guidance:
  - no usage-limit warning when `usesLimit <= 100`
  - usage-limit warning when `usesLimit` is `101–500`
  - stronger usage-limit warning when `usesLimit > 500`
  - a one-click “Switch to Unlimited” suggestion when either warning state is shown (`usesLimit > 100`)
  - quick expiry presets: `+7 days`, `+30 days`, `+90 days`
  - guidance MUST remain advisory (non-blocking); only invalid inputs (for example, past expiry per FR-008) can block save
  - this requirement specifies behavior semantics; exact user-facing warning copy is normative per the “FR-042 Copy Contract” appendix and is enforced by frontend tests (see `tasks.md`)

### Non-Functional Requirements

- **NFR-001 (Quality Gate)**: Implementation MUST include automated backend and frontend tests for all new/changed behavior and MUST pass `make ci`.
- **NFR-002 (Timezone & Server Time)**: All expiry/status comparisons MUST use authoritative server time via `app.core.timezone` (`now()`, `ensure_timezone()`); client time MUST NOT be used for eligibility decisions.
- **NFR-003 (Performance & UX)**: List endpoints MUST be paginated; smart search MUST be debounced (~250–300ms) with a local input state to keep typing responsive and avoid UI “blink” refresh loops.
- **NFR-004 (Security & Error Handling)**: Tenant isolation is enforced server-side; user-safe errors MUST include a `requestId`; application/runtime logs MUST NOT include secrets or PII (including access-code values). This does not prohibit the product audit-history feature in FR-021–FR-023, which is intentionally limited to `UserSummary` (`id`, `fullName`) and MUST NOT expose email/phone/IP address in the audit-log API.

### Acceptance Criteria Traceability

Each functional requirement is validated by at least one acceptance scenario in the User Stories section.

- **FR-001**: US1-S4
- **FR-002**: US1-S2
- **FR-003**: US1-S2, US1-S6
- **FR-004**: US1-S2, US1-S4
- **FR-005**: US1-S6
- **FR-006**: US1-S2
- **FR-007**: US1-S2
- **FR-008**: US1-S5, US2-S4
- **FR-009**: US2-S1, US3-S13
- **FR-010**: US1-S1, US1-S2, US3-S5, US3-S6
- **FR-011**: US1-S1, US3-S7
- **FR-012**: US3-S7, US3-S9
- **FR-013**: US3-S3
- **FR-014**: US3-S1
- **FR-015**: US3-S1
- **FR-016**: US3-S2
- **FR-017**: US3-S4
- **FR-018**: US2-S1
- **FR-019**: US1-S3, US2-S1
- **FR-020**: US2-S1
- **FR-021**: US3-S13
- **FR-022**: US2-S3, US2-S5, US3-S13
- **FR-023**: US3-S13
- **FR-024**: US2-S5, US3-S5, US3-S6, US3-S14
- **FR-025**: US3-S5, US3-S6, US3-S11, US3-S12
- **FR-026**: US3-S6
- **FR-027**: US3-S5
- **FR-028**: US2-S5
- **FR-029**: US2-S5
- **FR-030**: US2-S2, US2-S3, US2-S4
- **FR-031**: US2-S6
- **FR-032**: US3-S12
- **FR-033**: US3-S11
- **FR-034**: US3-S7
- **FR-035**: US3-S7
- **FR-036**: US3-S8
- **FR-037**: US3-S8
- **FR-038**: US3-S9
- **FR-039**: US3-S9
- **FR-040**: US3-S10
- **FR-041**: US3-S5
- **FR-042**: US1-S7

### Key Entities *(include if feature involves data)*

- **Access Code**: A system-generated eligibility code that binds manual registration to a specific university and intended role, with usage and expiry constraints.
- **University Admin**: An authenticated user authorized to manage access codes only for their university.
- **Registrant**: A prospective end-user who redeems an access code as part of manual registration.
- **Intended Role**: The role embedded in an access code that determines what type of account can be created with it (Student, Faculty/Teacher, Department Head).
- **Usage Limit**: The maximum number of successful activations allowed for the code (or unlimited).
- **Expiry**: The date/time after which the code is no longer redeemable (or no expiry).
- **Status**: The code’s current usability state: Active (redeemable), Used/Expired/Revoked (terminal, non-redeemable).
- **Archive State**: A lifecycle state that removes terminal codes from operational views, allows restore for 7 days, then triggers permanent deletion.
- **Access Code Audit Event**: An immutable history record of lifecycle actions and successful activations tied to an access code.
- **UserSummary**: A minimal user identity representation used in audit log entries: `id` and `fullName` only (no email/phone or additional PII).
- **Canonical Role Tokens**: API tokens are `student`, `faculty`, and `department_head`; UI labels can remain human-friendly (for example, "Faculty/Teacher").
- **Status Terminology Mapping**: Product/API status uses `revoked`; legacy DB/internal terminology `inactive` maps to `revoked`, and UI actions use “Revoke” language.

### Assumptions

- The manual registration flow can validate access codes for university scope, intended role, expiry, usage availability, and revoked status, and can reliably determine “successful account activation” for usage counting.
- Admin identity and university association are securely available for authorization checks and for audit attribution.
- The system has a single authoritative “current server time” used for expiry comparisons and for consistent status rendering.
- If the admin UI uses a date-only picker for expiry, the chosen date is interpreted consistently (for example, expiring at the end of that date in the project’s standard timezone (Asia/Manila) via `app.core.timezone`).

### Dependencies

- Manual registration uses access codes and triggers usage increments only upon successful activation.
- The university-admin frontend screens remain aligned with the behaviors defined in this specification (minor UI alignment changes may be required).

### Out of Scope

- Bulk creation/import/upload of access codes.
- Admin-defined custom access code strings (codes are system-generated only).
- Cross-university access code management.
- Major UI redesign. The existing Registration Management UI/UX is the accepted baseline; implementation aligns behavior without redesign.
- Technical architecture decisions and implementation details (deferred to technical planning).

## Success Criteria *(mandatory)*

### Measurable Outcomes

These success criteria are measured outcomes used for validation and operational targets. They are not CI merge gates by themselves; the merge gate remains **NFR-001** (automated tests + `make ci`).

- **SC-001**: An admin can generate a new access code and reach a “ready to copy” success state in under 60 seconds (measured from initiating generation to seeing the success state, assuming no validation errors and excluding time spent reading help text).
- **SC-002**: A newly generated code appears in the admin’s operational list and is usable for manual registration within 10 seconds of generation confirmation.
- **SC-003**: Across defined concurrency tests, no access code ever results in more successful activations than its configured maximum usage (0 over-consumption incidents).
- **SC-004**: For 100% of confirmed revocations, any redemption/activation attempt that begins after the revoke request succeeds is rejected (no post-revoke successful activations).
- **SC-005**: For 100% of lifecycle actions (create, edit limit, extend expiry, revoke, archive, restore, permanent delete) and successful activations, an audit entry exists with event type, timestamp, actor identity (where applicable), and target code identifier.
- **SC-006**: Archived codes are restorable for up to 7 days; after the grace period, they are permanently deleted and cannot be restored or found via admin search (validated by automated tests and spot checks).

## Appendix: FR-042 Copy Contract *(normative)*

These strings are the canonical, test-locked microcopy for FR-042 smart guidance:

- Warning (101-500): `High usage limit. Consider switching to Unlimited if you expect many signups.`
- Warning (>500): `Very high usage limit. Consider switching to Unlimited to avoid frequent edits later.`
- CTA label: `Switch to Unlimited`
- Expiry presets: `+7 days`, `+30 days`, `+90 days`

## Appendix: Audit Action Taxonomy *(normative)*

Audit log entries for this feature MUST use one of the following canonical action values (also enumerated in the OpenAPI contract):

- `ACCESS_CODE_CREATED`
- `ACCESS_CODE_UPDATED`
- `ACCESS_CODE_REVOKED`
- `ACCESS_CODE_ARCHIVED`
- `ACCESS_CODE_RESTORED`
- `ACCESS_CODE_DELETED`
- `ACCESS_CODE_REDEEMED`
- `ACCESS_CODE_MAX_USAGE_REACHED`
- `ACCESS_CODE_EXPIRED`
