# AGENTS.md — Proficiency Repository Guide

This file contains repo-wide instructions for contributors and coding agents.

Scope policy:
- This root file applies everywhere in the repository.
- If you are working inside `apps/backend` or `apps/frontend`, read this file first and then the nearest scoped `AGENTS.md`.
- App-specific guidance lives in `apps/backend/AGENTS.md` and `apps/frontend/AGENTS.md`.

## Authority order

If guidance conflicts, follow this order:

1. `.specify/memory/constitution.md`
2. This root `AGENTS.md`
3. The nearest scoped `AGENTS.md`
4. `helpful-standards/*`
5. `README.md` and `DEVELOPER-SETUP.md`
6. `docs/*`
7. `specs/*` and planning notes

Use `docs/README.md` as the quick map for where those documents live.

## Stable commands

- Setup: `make bootstrap`, `make setup`, `make env-bootstrap`
- Dev servers: `make dev-backend`, `make dev-frontend`
- Docker dev stack: `make dc-start`, `make build`, `make up`, `make down`, `make clean`, `make migrate-dc`
- Checks: `make fmt-check`, `make lint`, `make typecheck`, `make test`, `make ci`
- Alembic graph: `make alembic-check`
- Frontend build: `npm --prefix apps/frontend run build`

## Validation gate

Treat this as the local ready-to-merge routine:

1. `make fmt`
2. `make ci`
3. `cd apps/frontend && npm run build`

Run the full gate before handing work off or marking it ready when you change:
- build, lint, typecheck, test, or compose tooling
- auth, session, routing, or shared client behavior
- database schema, Alembic config, or migration history
- broad cross-repo refactors like layout or path changes

If you skip a gate step, say what you skipped and why.

## Research and change discipline

- Read the relevant code before editing; do not rely on guesses.
- Use Context7 when library or framework behavior matters and the local code is not enough.
- Prefer existing repo patterns over introducing new abstractions.
- Triage failures before changing code: capture the exact error, reproduce the smallest case, and decide whether it is a regression or local WIP.
- Keep active "how to run it" docs current. Put future ideas in `specs/` or planning docs and label them clearly as `Planned` or `Direction`.

## Cross-cutting rules

- Never commit real secrets or real `.env` files. Update the relevant `.env.example` files when settings change.
- Errors must stay user-safe and traceable with a `requestId`.
- Long-running or heavy work should go through RQ rather than blocking request handlers or ad hoc background work.
- Keep tests deterministic and fast; add regression coverage for bug fixes.
- Update documentation when commands, paths, CI behavior, environment variables, or runtime behavior change.

## Scoped guides

- `apps/backend/AGENTS.md` covers FastAPI, SQLAlchemy, Alembic, backend tests, and backend file locations.
- `apps/frontend/AGENTS.md` covers React, TanStack Router/Query, shadcn/ui, frontend tests, auth-cache rules, and UI guardrails.
