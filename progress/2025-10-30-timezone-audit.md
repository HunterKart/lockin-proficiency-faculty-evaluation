## 2025-10-30 — Timezone Audit and Alignment

### Summary
- Added `app.core.timezone` helpers and refactored backend services to issue and compare timestamps in Philippine Standard Time (UTC+08:00).
- Updated MySQL images and Compose stacks to run with `--default-time-zone=+08:00`, propagating `TZ=Asia/Manila` to backend services.
- Documented the timezone policy in `helpful-standards/development-guidelines.md`, `AGENTS.md`, and `.specify/memory/constitution.md`.

### Validation
- `backend/.venv/bin/ruff check backend`
