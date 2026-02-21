# Handover: 008 Registration Management (Access Codes)

This note is for continuing work in a later session. It summarizes the current decisions and the recommended next actions before implementation.

## Current decisions (source of truth)

For feature 008, the source of truth is:

- `specs/008-registration-management/spec.md`
- `specs/008-registration-management/contracts/access-codes.openapi.yaml`

Other documents (including `docs/feature-specs-temp/plans/*` and `specs/007-manual-university-signup/*`) are contextual references only and must not override 008 requirements/terminology when conflicts exist.

Key decisions locked in the 008 artifacts:

- **Legacy code values are grandfathered**: seeded/pre-feature `code_value` strings (e.g., `UCLM-STU-0001`) remain valid and manageable; strict FR-005 format rules apply to new admin-generated codes only.
- **Deterministic code generation**: `{UNIVERSITY_TOKEN}-{ROLE_TOKEN}-{RANDOM_TOKEN}` with the UNIVERSITY_TOKEN derived from `universities.acronym` (acronym-first, with deterministic fallback) and a CSPRNG-generated ambiguity-safe random token.
- **Derived status and derived audit events**: “log-once” system transition events are explicitly policy-bound (no derived events from public verify; `ACCESS_CODE_MAX_USAGE_REACHED` at manual-signup activation commit; `ACCESS_CODE_EXPIRED` only when admin endpoints enforce status/lifecycle).
- **Audit action taxonomy is explicit**: audit `action` values are enumerated in the contract and mirrored in the spec appendix.
- **FR-042 microcopy is canonical**: warning strings and the `Switch to Unlimited` CTA label are defined in `spec.md` and intended to be test-locked.
- **Doc quality gate is mapped**: the `T065` doc gate is explicitly tagged so strict traceability checks don’t flag it as “unmapped”.

## Next session focus

- Execute `specs/008-registration-management/tasks.md` in order (Phase 1 → Phase 2 foundation → US1 → US2 → US3 → polish → tests).
- Run the doc-quality gate (`T065`) and contract parse checks before writing implementation code so drift doesn’t reappear mid-stream.
- After doc/contract checks pass, proceed with backend + frontend work per tasks and keep tests as the merge gate (`make ci`).

## Quick verification commands

- Confirm tasks exist and feature dir is valid:
  - `.specify/scripts/bash/check-prerequisites.sh --json --require-tasks --include-tasks`
- Sanity-check the contract parses:
  - `python -c "import yaml; yaml.safe_load(open('specs/008-registration-management/contracts/access-codes.openapi.yaml','r',encoding='utf-8')); print('YAML OK')"`
