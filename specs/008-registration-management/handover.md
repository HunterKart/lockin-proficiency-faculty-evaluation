# Handover: 008 Registration Management (Access Codes)

This note is for continuing work in a later session. It summarizes what has already been clarified in the design docs, and what gaps still remain.

## What’s already been updated

- The feature spec, plan, tasks, and OpenAPI contract have been tightened to reduce ambiguity around:
  - Access code format and generation rules (including secure randomness).
  - Audit history actor identity rules (admin vs activated user vs system).
  - Archive/restore window boundaries (exact 7-day cutoff semantics).
  - “No audit entries” for view/reveal/copy actions.
  - De-duplication rules for system-derived audit events, including how it interacts with pagination.
  - Performance goals are explicitly labeled as engineering targets (not a merge gate), with a quickstart spot-check section.

## Remaining gaps to tackle (next session)

### 1) Deterministic `UNIVERSITY_TOKEN` fallback algorithm is not fully specified

- **Where**: `specs/008-registration-management/spec.md` (`FR-005`, `UNIVERSITY_TOKEN` bullet).
- **Problem**: The spec says the fallback is “derived from the university ID” and gives an example like `UNIV42`, but does not define the exact algorithm.
- **Why it matters**: Two implementations could make different choices (padding, hashing, separators), causing surprise and inconsistent code values.
- **Suggested fix** (spec-level): Define a single deterministic algorithm, for example:
  - `fallback = "UNIV" + <universityId as base-10 integer with no padding>`
  - then apply the same uppercase + length limits as other tokens.

### 2) Audit log text fields should be explicitly forbidden from containing the literal access-code value

- **Where**:
  - `specs/008-registration-management/spec.md` (`FR-018`, `FR-021`–`FR-023`)
  - `specs/008-registration-management/contracts/access-codes.openapi.yaml` (`AccessCodeAuditLogEntry.title` / `description`)
- **Problem**: The spec requires the code value to be hidden-by-default in the UI, but it does not explicitly forbid the audit log `title/description` strings from containing the literal access-code value.
- **Why it matters**: If a backend implementation includes the code value in these strings, it undermines the “hidden by default” behavior and could leak the code value into screens where it shouldn’t appear.
- **Suggested fix**:
  - Add a clear rule in the spec: audit log `title`/`description` MUST NOT include the literal access-code value.
  - Optionally reflect this in the OpenAPI schema descriptions for `title`/`description`.

### 3) Supporting tasks are still “unmapped” under strict traceability checks (optional cleanup)

- **Where**: `specs/008-registration-management/tasks.md` (Supporting Tasks section).
- **Problem**: Some tasks are intentionally “supporting” and not mapped to a single requirement, so strict reports will continue listing them as unmapped.
- **Why it matters**: It’s not a functional blocker, but it can keep review loops going.
- **Suggested fix** (optional): Add lightweight `(Supports: FR-…/NFR-…)` tags or a small mapping table for the supporting tasks so they stop showing up as unmapped.

## Quick verification commands

- Confirm tasks exist and feature dir is valid:
  - `.specify/scripts/bash/check-prerequisites.sh --json --require-tasks --include-tasks`
- Sanity-check the contract parses:
  - `python -c "import yaml; yaml.safe_load(open('specs/008-registration-management/contracts/access-codes.openapi.yaml','r',encoding='utf-8')); print('YAML OK')"`

