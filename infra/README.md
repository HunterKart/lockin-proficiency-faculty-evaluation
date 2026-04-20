# Infra Guide

This directory now supports two paths only:

- Local Docker development via `infra/docker-compose.dev.yml`
- Dokploy deployment via `infra/docker-compose.dokploy.yml`

Legacy manual-production compose files, duplicate Dokploy compose variants, and old
bind-mount placeholder directories were removed so the remaining files match the
current supported workflows.

## Supported Files

| File                                                   | Purpose                                                                                          |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `docker-compose.dev.yml`                               | Local Docker development stack.                                                                  |
| `docker-compose.dokploy.yml`                           | Supported Dokploy deployment stack.                                                              |
| `.env.example`                                         | Local Docker infra values.                                                                       |
| `dokploy-env-strat/project.env.example`                | Dokploy Project variable template.                                                               |
| `dokploy-env-strat/environment.production.env.example` | Dokploy Production variable template.                                                            |
| `dokploy-env-strat/environment.staging.env.example`    | Dokploy Staging variable template.                                                               |
| `dokploy-env-strat/service-vars.env.example`           | Dokploy service-variable worksheet for `${{project.KEY}}` and `${{environment.KEY}}` references. |
| `caddy/Caddyfile.dokploy`                              | Dokploy-facing reverse proxy config.                                                             |
| `db/Dockerfile`                                        | Custom MySQL image with timezone data baked in.                                                  |

## Investigation Baseline

The cleanup was done from the current repo and deployment shape, not by deleting files
blindly. The supported state is:

- `make build`, `make up`, `make down`, and `make migrate-dc` use `docker-compose.dev.yml`
- Dokploy deployment uses `docker-compose.dokploy.yml`
- Dokploy examples under `dokploy-env-strat/` are the tracked deployment source of truth
- The Dokploy env strategy is a four-file set: project defaults, production env values, staging env values, and the service-variable worksheet
- One-off Dokploy exports should stay untracked and should only be used for local comparison

## Local Docker Development

Use the local infra example for Docker-only values:

```bash
make env-bootstrap
make build
make up
make migrate-dc
```

Or use the one-command old-flow shortcut after `make bootstrap`:

```bash
make dc-start
```

Key notes:

- `infra/.env` only covers the Docker stack itself.
- Backend and frontend runtime values still come from `apps/backend/.env*` and `apps/frontend/.env*`.
- Redis uses both `REDIS_PASSWORD` and `REDIS_DB`.
- Local Docker development now builds one reusable backend image for `backend`, `worker`, `import-worker`, `analysis-worker`, and `analysis-ml-worker` instead of rebuilding the same backend image shape once per worker service.
- The default worker topology is split by responsibility:
  - `worker` serves `email default --with-scheduler` through `python scripts/run_rq_worker.py`
  - `import-worker` serves `imports --with-scheduler` for University Setup analyze/apply jobs and delayed cleanup through `python scripts/run_rq_worker.py`
  - `analysis-worker` serves `analysis --with-scheduler` through the same worker bootstrap path
  - `analysis-ml-worker` serves `analysis-ml --with-scheduler` and verifies staged sentiment plus local spaCy keyphrase-runtime assets through `python scripts/run_rq_worker.py --verify-analysis-ml-assets`
- `backend` and `import-worker` share the named `university_setup_import_staging` volume at `/app/var/university_setup_imports` so staged University Setup uploads can be analyzed and applied outside the request process.
- Worker-only Redis hardening lives in `RQ_WORKER_*` env vars so long-lived RQ worker connections can be tuned separately from app-side Redis usage.

## Dokploy Deployment

Use these tracked templates when preparing Dokploy:

- Project scope: `infra/dokploy-env-strat/project.env.example`
- Production scope: `infra/dokploy-env-strat/environment.production.env.example`
- Staging scope: `infra/dokploy-env-strat/environment.staging.env.example`
- Service/app variables: `infra/dokploy-env-strat/service-vars.env.example`

Important rules:

- `infra/docker-compose.dokploy.yml` uses normal `${VAR}` interpolation.
- Dokploy renders its Project and Environment variables into a `.env` before Compose runs.
- Dokploy-specific `${{project.KEY}}` and `${{environment.KEY}}` references belong in `dokploy-env-strat/service-vars.env.example`, not in the compose file.
- Dokploy keeps one shared backend image tag, `proficiency-backend-dokploy:local`, across `backend`, `worker`, `import-worker`, `analysis-worker`, and `analysis-ml-worker`.
- Each backend-based service declares the same local build context and `pull_policy: build` so Dokploy and Compose build that shared tag on-host instead of trying to pull it from a registry before it exists.
- The Dokploy backend image reuse is local to the deployment host and Compose project. It is not a registry-push workflow and does not assume Dokploy build servers or pre-published images.
- JSON-style values must stay valid JSON.
  Use `[]` for empty lists.
- The compose file keeps the current loopback MySQL binding for SSH-tunneled database access.
  If multiple Dokploy environments need to run on the same host at the same time, revisit or override that binding.

## Validation

Run the infra-specific checks before shipping compose or env changes:

```bash
make infra-check
```

That check verifies:

- Dokploy env examples still cover the tracked backend, frontend, and infra env surface
- The Dokploy service-variable worksheet uses valid scoped references and matches the compose file
- `docker-compose.dev.yml` still resolves and includes the required `worker`, `import-worker`, `analysis-worker`, and `analysis-ml-worker` topology
- `docker-compose.dokploy.yml` still resolves for both production and staging merged env inputs with the same worker split, shared import staging volume, backend upload and import mounts, shared local backend image tag/build wiring, and the `analysis-ml` asset self-check wiring

For a full handoff-quality validation, also run:

```bash
make fmt
make ci
cd apps/frontend && npm run build
```

## Operations Runbooks

The VPS hardening and maintenance material was moved out of `infra/` so this directory
stays focused on active infrastructure assets.

- VPS baseline: `docs/runbooks/hostinger-vps-baseline.md`
