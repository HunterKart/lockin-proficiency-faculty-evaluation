# Data Model — Minimal Public Landing Experience

**Feature**: 001-add-public-landing  
**Date**: 2025-10-22

## Entities

### ContactInquiry
- Purpose: Stores inbound messages from the public Contact Us form to enable follow-up and simple analytics.
- Fields:
  - `id`: integer (auto-increment) or UUID — primary key
  - `name`: string, required, 1–100 chars
  - `email`: string, required, valid email format, ≤ 254 chars
  - `message`: string, required, 1–2000 chars
  - `created_at`: datetime (UTC), server-assigned
- Validation rules:
  - `name`: trim whitespace; reject empty or >100 chars
  - `email`: normalize (lowercase domain); RFC-consistent validation
  - `message`: trim; reject empty or >2000 chars
- Relationships: none
- State transitions: N/A (immutable after creation)

## Derived/Support
- `requestId` appears in error responses for traceability (generated per request; not stored within the entity itself).

## Notes
- Data retention policy to follow general project defaults; no additional PII beyond `name`, `email`, `message` is collected.
