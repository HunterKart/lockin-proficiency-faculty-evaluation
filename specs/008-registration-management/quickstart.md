# Quickstart: Registration Management (Access Codes) (Dev)

**Feature**: `specs/008-registration-management/spec.md`  
**Plan**: `specs/008-registration-management/plan.md`  
**Contracts**: `specs/008-registration-management/contracts/access-codes.openapi.yaml`  
**Date**: 2026-02-22

This quickstart describes how to run and smoke-test the Registration Management (University Admin → Access Codes) module once the implementation is merged.

## Prerequisites

- Dev environment set up (see `DEVELOPER-SETUP.md`)
- MySQL + Redis available (Docker recommended)
- A university admin account to authenticate and a university tenant to scope data

## Start the dev stack

```bash
make up
make migrate-dc
make dev-backend
make dev-frontend
```

Ensure `VITE_API_BASE_URL` points to the backend (see `apps/frontend/src/api/client.ts`; defaults to `http://localhost:8000` in dev).

## Smoke-test via curl (requires an authenticated admin session cookie)

The endpoints are session-based. The easiest dev flow is:

1. Login via the UI as a university admin (so cookies are set)
2. Reuse those cookies in curl (export from browser devtools) or use an API login helper if available

### 1) List operational codes (default view)

```bash
curl -sS 'http://localhost:8000/api/v1/university-admin/registration/access-codes?tab=operational&page=1&pageSize=25' \
  -b cookies.txt | jq .
```

### 2) Verify tab views and smart-search behavior

Terminal tab (Active excluded):

```bash
curl -sS 'http://localhost:8000/api/v1/university-admin/registration/access-codes?tab=terminal&page=1&pageSize=25' \
  -b cookies.txt | jq .
```

Archived tab:

```bash
curl -sS 'http://localhost:8000/api/v1/university-admin/registration/access-codes?tab=archived&page=1&pageSize=25' \
  -b cookies.txt | jq .
```

Smart search token semantics (AND across tokens, role/status keywords supported):

```bash
curl -sS 'http://localhost:8000/api/v1/university-admin/registration/access-codes?tab=operational&q=faculty%20expired&page=1&pageSize=25' \
  -b cookies.txt | jq .
```

### 3) Generate preview + confirm (Step 1 → Step 2 behavior)

Create a temporary reservation (this returns the real code to display in Step 2, but does not persist yet):

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/university-admin/registration/access-codes/preview' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "role":"student",
    "usesLimit": 25,
    "expiresAt": "2026-03-01T00:00:00+08:00"
  }' | jq .
```

Confirm using `reservationId` from preview to persist the same code value:

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/university-admin/registration/access-codes/confirm' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "reservationId": "preview-example-id"
  }' | jq .
```

Discard an unconfirmed preview reservation:

```bash
curl -i -X DELETE 'http://localhost:8000/api/v1/university-admin/registration/access-codes/preview/preview-example-id' \
  -b cookies.txt
```

Legacy direct-create endpoint remains available for compatibility:

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/university-admin/registration/access-codes' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "role":"faculty",
    "usesLimit": null,
    "expiresAt": null
  }' | jq .
```

### 4) Fetch details (for modal)

```bash
curl -sS 'http://localhost:8000/api/v1/university-admin/registration/access-codes/123' \
  -b cookies.txt | jq .
```

### 5) Update limits/expiry (Active-only, optimistic locking)

The update endpoint supports patch-style edits: send `version` plus either `usesLimit`, `expiresAt`, or both.

```bash
curl -sS -X PATCH 'http://localhost:8000/api/v1/university-admin/registration/access-codes/123' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "version": 1,
    "expiresAt": "2026-06-01T00:00:00+08:00"
  }' | jq .
```

Stale-version conflict sample (`409 ACCESS_CODE_VERSION_CONFLICT`):

```bash
curl -sS -X PATCH 'http://localhost:8000/api/v1/university-admin/registration/access-codes/123' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "version": 1,
    "usesLimit": 50
  }' | jq .
```

### 6) Revoke (Active-only, typed confirmation)

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/university-admin/registration/access-codes/123/revoke' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{
    "version": 2,
    "confirmationPhrase": "Revoke Access Code"
  }' | jq .
```

### 7) Archive + restore (terminal-only)

Archive:

```bash
curl -i -X POST 'http://localhost:8000/api/v1/university-admin/registration/access-codes/123/archive' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{ "version": 3 }'
```

Restore (only within 7 days):

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/university-admin/registration/access-codes/123/restore' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{ "version": 4 }' | jq .
```

### 8) View audit log

```bash
curl -sS 'http://localhost:8000/api/v1/university-admin/registration/access-codes/123/audit-log?page=1&pageSize=50' \
  -b cookies.txt | jq .
```

## Smoke-test via UI

1. Login as a university admin.
2. Navigate to “Registration Management” / “Access Codes” in the dashboard.
3. Confirm:
   - Empty state appears when there are no codes.
   - Generate flow Step 2 shows a real reserved code value immediately, and the hide/reveal toggle still works.
   - Confirming Step 2 stores that same reserved code and shows it in the success state/list/KPIs.
   - FR-042 guidance copy is exact:
     - `High usage limit. Consider switching to Unlimited if you expect many signups.`
     - `Very high usage limit. Consider switching to Unlimited to avoid frequent edits later.`
     - CTA label is `Switch to Unlimited`, and expiry dates are chosen through the date picker.
   - Statuses reflect real server truth (Active/Used/Expired/Revoked).
   - Edit limits/extend expiry works only for Active codes.
   - Stale saves show a conflict message and refresh list/detail data (optimistic concurrency).
   - Revoke requires typing “Revoke Access Code” and blocks redemption immediately.
   - Terminal codes can be archived and restored within 7 days (restored codes remain terminal).
   - Audit log shows lifecycle actions and successful activations; reveal/copy/view are not logged.

## Optional: Performance spot-check (Dev)

These are quick sanity checks (not a CI/merge gate). Use them to detect obvious query/index regressions after implementation:

### 1) List endpoint response time (rough)

```bash
curl -sS -o /dev/null -w 'total=%{time_total}s\n' \
  'http://localhost:8000/api/v1/university-admin/registration/access-codes?tab=operational&page=1&pageSize=25' \
  -b cookies.txt
```

### 2) Search endpoint response time (rough)

```bash
curl -sS -o /dev/null -w 'total=%{time_total}s\n' \
  'http://localhost:8000/api/v1/university-admin/registration/access-codes?tab=operational&q=faculty&page=1&pageSize=25' \
  -b cookies.txt
```

If times are unexpectedly high, inspect the MySQL query plan (`EXPLAIN`) and confirm the intended tenant-scoped indexes are being used (see `specs/008-registration-management/data-model.md`).
