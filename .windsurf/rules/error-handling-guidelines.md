---
trigger: model_decision
description: When working on error handling, validation mechanisms and other-related concerns; this rule should be checked or looked into.
---

### **Guiding Principles**

-   **Never Leak Internal Details**: Raw exceptions or stack traces must never be exposed to the end-user.
-   **Provide User-Centric Feedback**: Users should receive clear, actionable feedback appropriate to the error context (e.g., "This field is required", "This content is out of date").
-   **Ensure Traceability**: Every server-side error must be logged with a unique, correlating `requestId` that is also sent to the client to enable precise correlation.
-   **Fail Predictably**: Responses to error classes (validation, auth, not found, conflict, server fault) must be consistent and predictable across the app.

### **Backend Conventions (FastAPI)**

-   Response structure: include a top-level `error` object and `requestId`.
    -   Example: `{ "error": { "code": "VALIDATION_ERROR", "message": "..." }, "requestId": "..." }`.
-   HTTP status mapping:
    -   400/422 validation errors
    -   401 unauthenticated, 403 unauthorized
    -   404 not found, 409 conflict
    -   429 rate limited
    -   500 unexpected server errors
-   Logging:
    -   Log errors with a `requestId`; exclude secrets/PII. Levels: warning for user errors, error for server faults.
-   Tasks & timeouts:
    -   For long/expensive operations, enqueue background tasks (RQ) and return job handles instead of blocking requests.

### **Frontend Conventions (React + Axios)**

-   Use `src/api/client.ts` interceptors to attach correlation data and normalize error handling.
-   Surface concise, role-appropriate error messages (toasts or inline form messages) without exposing internals.
-   Prefer retry with backoff only for idempotent operations and network timeouts; never auto-retry non-idempotent actions without confirmation.
-   Display error states in components (empty, error, loading) with clear recovery actions where applicable.

### **Testing & Verification**

-   Backend: assert correct status codes and response shapes; ensure sensitive details are absent; verify `requestId` presence.
-   Frontend: simulate error states with MSW; verify user-facing messages and that no internal details are rendered.
-   Add regression tests for any error previously encountered in production or during QA.
