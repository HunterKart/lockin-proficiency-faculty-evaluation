# Registration Management Spec Validation Report

**Feature**: `specs/008-registration-management/`  
**Date**: 2026-02-20  
**Validation sources**:
- `docs/planning/plans/registration-management-module-feature-brief.md`
- `docs/planning/plans/registration-management-module-analysis.md`
- `apps/backend/app/models/registration_code.py`
- `apps/backend/app/models/audit_log.py`
- `apps/backend/app/services/auth/manual_signup.py`
- `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`

## Summary

This review validated the 008 spec artifacts for accuracy, precision, ambiguity, and cross-artifact consistency. High-impact ambiguities were remediated in-place in `spec.md`, `data-model.md`, `research.md`, `contracts/access-codes.openapi.yaml`, and `quickstart.md`.

## Findings Register (Ordered by Severity)

1. **High** — Creator metadata requirement conflicted with known legacy rows
- **Issue**: `spec.md` required creator identity for every code, while the data model and existing seeded records can lack `created_by_user_id`.
- **Risk**: Contract/runtime mismatch and brittle implementation assumptions.
- **Mitigation applied**:
  - Refined requirement scope in `spec.md` (newly generated codes must record creator; legacy rows must render fallback metadata).
  - Made `AccessCodeDetail.createdBy` nullable with explicit fallback guidance in `contracts/access-codes.openapi.yaml`.
  - Documented compatibility decision in `research.md` and `data-model.md`.

2. **High** — Update payload semantics were over-constrained
- **Issue**: OpenAPI required both `usesLimit` and `expiresAt` in every PATCH request.
- **Risk**: Conflicts with workflow that edits only one field (limit-only or expiry-only).
- **Mitigation applied**:
  - Updated `AccessCodeUpdateRequest` to require `version` + at least one editable field (`usesLimit` or `expiresAt`) via `anyOf`.
  - Clarified patch behavior and examples in `quickstart.md`.

3. **High** — Terminal status precedence was under-specified
- **Issue**: Specs required mutually exclusive statuses but did not fully codify precedence when multiple terminal conditions are true.
- **Risk**: Inconsistent list/detail/KPI rendering and inconsistent tests.
- **Mitigation applied**:
  - Added explicit precedence rule (Revoked > Expired > Used) in `spec.md`, `data-model.md`, `research.md`, and OpenAPI schema description.
  - Added dedicated acceptance scenario `US3-S14` and traceability mapping.

4. **Medium** — “Automatic permanent deletion” behavior was ambiguous
- **Issue**: “Automatic” could be interpreted as strictly scheduled hard-delete only.
- **Risk**: Divergent implementation strategies and review disputes.
- **Mitigation applied**:
  - Clarified user-facing requirement in `spec.md` (no manual cleanup action required).
  - Clarified implementation semantics in `research.md` (idempotent opportunistic purge, optional scheduler upgrade).
  - Clarified logical tombstone behavior in `data-model.md`.

5. **Medium** — “Log once” audit events lacked idempotency detail
- **Issue**: `ACCESS_CODE_EXPIRED` and `ACCESS_CODE_MAX_USAGE_REACHED` were listed as one-time events without enforcement detail.
- **Risk**: Duplicate audit entries and flaky acceptance checks.
- **Mitigation applied**:
  - Added explicit idempotency guard guidance in `research.md` and `data-model.md`.

6. **Low** — API role-token vs UI-label naming could be misread
- **Issue**: Human labels (“Faculty/Teacher”) and API tokens (`faculty`) were not explicitly tied in all artifacts.
- **Risk**: Minor front/back naming drift.
- **Mitigation applied**:
  - Added canonical token note in `spec.md` key entities.

## Post-Remediation Consistency Check

- Status model is now explicitly deterministic across spec, research, data model, and OpenAPI.
- Legacy creator metadata behavior is now aligned across spec, data model, and OpenAPI.
- PATCH contract now matches intended admin editing flows.
- Quickstart examples now match contract behavior (partial PATCH, `204` archive response handling).

## Residual Risks / Follow-up Validation

- Verify during implementation that one-time audit events are truly idempotent at DB transaction boundaries.
- Verify purge trigger points are sufficient for expected tenant usage patterns (opportunistic purge vs scheduler).
- Ensure frontend detail views render a consistent fallback label when `createdBy` is null.
