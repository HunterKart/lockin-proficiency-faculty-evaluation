# Analysis Pipeline Admin Run Management Checklist

**Status:** Planned

Use this checklist when `IP-11` lands and the admin run-management UI is wired to real APIs.

## Purpose And Scope

- Validate the admin-facing run-management surface only.
- Confirm list, detail, rerun, escalation, and failure-state behavior.

## Before You Start

- `IP-9` and `IP-10` must already be complete.
- Ensure the local frontend is pointed at a backend with real analysis data.

## Fixture And Role Requirements

- Use a university-admin-capable account.
- Prepare at least one `FAILED`, one `COMPLETED`, and one `COMPLETED/PARTIAL` run.

## Checklist

- Confirm the admin run-management screen loads real run data.
- Confirm loading, empty, and request-failure states are explicit.
- Confirm run detail surfaces real metadata, counts, and warnings.
- Confirm rerun is visibly available only for `FAILED`.
- Confirm rerun of `COMPLETED` is visibly blocked with the expected message or state.
- Confirm the escalation flow for `COMPLETED/PARTIAL` is visible and auditable.
- Confirm inbox or email-linked follow-up actions remain aligned with backend behavior.

## Optional API Spot Checks

- Confirm the list view matches the admin list endpoint.
- Confirm the detail view matches the admin detail endpoint after refetch.

## Known Exclusions

- Results dashboards and insights pages
- AI Suggestions pages

## Evidence To Record

- Exact frontend integration test command and result
- Build command result
- Screens or routes verified manually
