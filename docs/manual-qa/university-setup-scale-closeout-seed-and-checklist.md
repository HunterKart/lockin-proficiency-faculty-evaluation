# University Setup Scale Closeout Seed And Checklist

This guide seeds temporary University Setup closeout QA data for final repository-scale validation.

It covers:

- retained import-session history after TTL cleanup
- historical archive list and download flow
- Wave 4 enrollment lifecycle verification on closed vs current terms
- Subject Offerings live load on seeded tenant
- cleanup after manual QA

## What This Seed Does

Seed creates isolated manual-QA tenant: `University Setup Scale Closeout QA` (`USCQ`).

It creates:

- one closed academic term: `2024-2025 · 1st Semester`
- one current academic term: `2026-2027 · 1st Semester`
- current and closed enrollment rows for Wave 4 archive validation
- one completed historical import session retained in Overview after TTL cleanup
- one failed historical import session retained in Overview after TTL cleanup
- one historical evaluation archive with downloadable CSV data
- one university-admin account with PIN login

Seed is temporary. Run cleanup when manual QA ends.

## How To Run

Local:

```bash
cd apps/backend
./.venv/bin/python scripts/run_university_setup_scale_closeout_qa.py
```

Local smoke profile:

```bash
cd apps/backend
./.venv/bin/python scripts/run_university_setup_scale_closeout_qa.py --profile smoke
```

Docker realistic:

```bash
docker compose -f infra/docker-compose.dev.yml exec backend \
  /opt/venv/bin/python scripts/run_university_setup_scale_closeout_qa.py
```

Docker smoke:

```bash
docker compose -f infra/docker-compose.dev.yml exec backend \
  /opt/venv/bin/python scripts/run_university_setup_scale_closeout_qa.py --profile smoke
```

JSON summary:

```bash
docker compose -f infra/docker-compose.dev.yml exec backend \
  /opt/venv/bin/python scripts/run_university_setup_scale_closeout_qa.py --report-json
```

Cleanup:

```bash
docker compose -f infra/docker-compose.dev.yml exec backend \
  /opt/venv/bin/python scripts/run_university_setup_scale_closeout_qa.py --cleanup
```

## Seeded Account

- University admin: `uscq.admin` / `CloseoutQA7!`
- University admin PIN: `135790`

## Manual QA Checklist

Start with docker stack running:

```bash
make dc-start
```

Then log in as seeded university admin.

### University Setup Overview

- Open `/university-admin/dashboard?view=university_setup_overview`
- Treat this Overview table as repo-truth import-session surface; there is no standalone `Import Sessions` page
- Confirm completed historical import row exists
- Confirm failed historical import row exists
- Confirm both rows remain visible after TTL cleanup
- Confirm retained rows no longer expose staged-row state

### Historical Evaluations

- Open `/university-admin/dashboard?view=university_setup_historical_data`
- Confirm non-empty archive table renders
- Confirm archive row count matches seed summary
- Download archive CSV
- Confirm download succeeds and payload includes `evaluation_form_template_name`

### Enrollments

- Open `/university-admin/dashboard?view=university_setup_enrollments`
- Confirm top-level table shows academic-term summaries instead of individual enrollment rows
- Confirm both current and historical seeded terms appear by default
- Open one historical term
- Confirm detail view loads summary first and does not show raw rows until `View enrollment records`
- Open raw rows from detail view and confirm seeded historical record appears read-only
- Confirm page does not show `Add Enrollment`, `Archive Closed Terms`, or `Import History`
- Confirm import audit remains in `University Setup Overview`

### Subject Offerings

- Open `/university-admin/dashboard?view=university_setup_subject_offerings`
- Confirm page loads without error
- Confirm seeded current and historical offerings render

## Cleanup Rule

Run cleanup after QA:

```bash
docker compose -f infra/docker-compose.dev.yml exec backend \
  /opt/venv/bin/python scripts/run_university_setup_scale_closeout_qa.py --cleanup
```

Cleanup removes only temporary `USCQ` tenant plus staged import artifacts created by this seed.

If you use Playwright CLI for live QA, remove `output/playwright/repository-scale-closeout/` after validation.
