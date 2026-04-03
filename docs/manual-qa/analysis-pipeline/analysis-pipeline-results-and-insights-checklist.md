# Analysis Pipeline Results And Insights Checklist

**Status:** Planned

Use this checklist when `IP-11` lands and the results or insights pages are wired to real APIs.

## Purpose And Scope

- Validate the faculty, department-head, and university-admin results or insights pages.
- Confirm explicit handling for success, empty, failure, and partial-result states.

## Before You Start

- `IP-9` and `IP-10` must already be complete.
- Use backend responses that cover success, valid empty, request failure, and `COMPLETED/PARTIAL` warning cases.

## Fixture Matrix

- At least one successful faculty result payload
- At least one successful department-head result payload
- At least one successful university-admin result payload
- At least one valid empty response
- At least one request-failure response
- At least one `COMPLETED/PARTIAL` warning response

## Checklist

- Confirm faculty, department-head, and university-admin results pages render real API data.
- Confirm the insights pages render real API data without silent fallback to placeholder arrays.
- Confirm loading, empty, request-failure, and `COMPLETED/PARTIAL` warning states are explicit.
- Confirm a valid empty response does not render a failure state.
- Confirm local identifier or nested-shape assumptions were replaced by explicit mapping code.
- Confirm AI Suggestions pages remain out of scope and untouched.

## Optional API Spot Checks

- Confirm frontend summary views match the scope summary endpoints.
- Confirm insights pages match the scope detail endpoints after refetch.

## Known Exclusions

- AI Suggestions pages
- Backend contract redesign

## Evidence To Record

- Exact frontend integration test command and result
- Build command result
- Screens or routes verified manually
