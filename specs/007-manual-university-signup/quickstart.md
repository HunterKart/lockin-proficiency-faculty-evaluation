# Quickstart: Manual University User Signup (Dev)

**Feature**: `specs/007-manual-university-signup/spec.md`  
**Plan**: `specs/007-manual-university-signup/plan.md`  
**Contracts**: `specs/007-manual-university-signup/contracts/manual-signup.openapi.yaml`  
**Date**: 2026-01-16

This quickstart describes how to run and manually test the manual university signup flow once the implementation is merged.

## Prerequisites

- Backend and frontend dev environment set up (see `DEVELOPER-SETUP.md`)
- MySQL + Redis available (Docker recommended)
- Optional but recommended: an SMTP server for receiving OTP emails (local Mailpit/Mailhog or real SMTP)

## Start the dev stack

```bash
make up
make migrate-dc
make dev-backend
make dev-frontend
```

Ensure `VITE_API_BASE_URL` points to the backend (see `apps/frontend/src/api/client.ts` default is `http://localhost:8000`).

## Configure mail (OTP delivery)

Set these env vars (examples shown; values depend on your SMTP provider):

```bash
export MAIL_SERVER=localhost
export MAIL_PORT=1025
export MAIL_FROM=no-reply@proficiency.local
export MAIL_FROM_NAME=Proficiency
```

If you use a local SMTP sink (example with Mailpit):

```bash
docker run --rm -p 1025:1025 -p 8025:8025 axllent/mailpit
```

Then open the Mailpit UI at `http://localhost:8025` to view OTP emails.

## Optional: Turnstile (bot protection)

Turnstile validation is configuration-driven:

```bash
export TURNSTILE_ENABLED=true
export TURNSTILE_SECRET_KEY=your_secret_key
```

Frontend uses `VITE_TURNSTILE_SITE_KEY` to render the challenge.

## Seed minimal tenant data

The flow requires:

- A university tenant
- Roles seeded (already part of existing seed/migrations)
- Departments + programs for that university
- Registration (Access) Codes bound to that university and a role

After the migrations exist for this feature, prefer seeding via the provided Alembic seed revision(s).

## Smoke-test via curl (happy path)

The contract uses a short-lived Access Code ticket for Steps 2–3 and a durable cookie/token for Step 4.

1) Verify Access Code (Step 1):

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/public/manual-signup/access-code/verify' \
  -H 'content-type: application/json' \
  -d '{"accessCode":"CODE0000"}' | jq .
```

Optional) Fetch programs for a selected department (Step 2 helper):

```bash
curl -sS 'http://localhost:8000/api/v1/public/manual-signup/programs?ticket=<PASTE_TICKET>&departmentId=1' | jq .
```

2) Confirm details (Step 2):

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/public/manual-signup/details/confirm' \
  -H 'content-type: application/json' \
  -d '{
    "ticket":"<PASTE_TICKET>",
    "details":{
      "schoolId":"23210792",
      "username":"uclm-23210792",
      "email":"account@gmail.com",
      "firstName":"John",
      "lastName":"Doe",
      "departmentId":1,
      "programId":1
    }
  }' | jq .
```

3) Create account (Step 3) and persist cookies for Step 4:

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/public/manual-signup/create-account' \
  -H 'content-type: application/json' \
  -c cookies.txt \
  -d '{
    "ticket":"<PASTE_TICKET>",
    "details":{
      "schoolId":"23210792",
      "username":"uclm-23210792",
      "email":"account@gmail.com",
      "firstName":"John",
      "lastName":"Doe",
      "departmentId":1,
      "programId":1
    },
    "password":"Passw0rd!@",
    "confirmPassword":"Passw0rd!@"
  }' | jq .
```

4) Fetch pending status (refresh-safe Step 4):

```bash
curl -sS 'http://localhost:8000/api/v1/public/manual-signup/pending' \
  -b cookies.txt | jq .
```

If you lose `cookies.txt` (or the pending cookie expires), the **pending resume** and **pending password reset** endpoints are planned but not implemented yet. For now, restart from Step 1 and create a new pending signup.

5) Verify OTP (Step 4):

```bash
curl -sS -X POST 'http://localhost:8000/api/v1/public/manual-signup/otp/verify' \
  -H 'content-type: application/json' \
  -b cookies.txt \
  -d '{"code":"123456"}' | jq .
```

At this point the account should be active and the user can login.

## Smoke-test via UI

1. Go to `/signup` and choose “Create University Account”.
2. Complete Steps 1–4.
3. Confirm the success screen, then login using the created account.

## Expected failure tests (quick)

- Invalid Access Code should fail with a neutral message and no tenant/role disclosure.
- Access Code matching should be case-insensitive and whitespace-trimmed (user input like ` code0000 ` should be treated the same as `CODE0000`).
- Username must follow the same rule used in university registration: 3–50 chars; lowercase letters, numbers, dots, hyphens only; cannot start/end with dot/hyphen.
- Resend, change-email, wrong-OTP lockouts, Turnstile gating, pending resume, and pending password reset are **planned** hardening items (US2 / remaining US1 tasks) and may be unavailable depending on the current branch state; see `tasks.md`.
