# Dokploy Environment Strategy

This directory is the tracked source of truth for Dokploy variables. It mirrors the
currently supported deployment stack at `infra/docker-compose.dokploy.yml`.

## Files

| File | Scope |
| --- | --- |
| `project.env.example` | Shared defaults for Dokploy Project variables. |
| `environment.production.env.example` | Production-only variables and secrets placeholders. |
| `environment.staging.env.example` | Staging-only variables and secrets placeholders. |
| `service-vars.env.example` | Dokploy service-variable worksheet that maps each runtime key to `${{project.KEY}}` or `${{environment.KEY}}`. |

## How It Maps

- `infra/.env.example` documents local Docker-only infra values.
- `apps/backend/.env.example` documents backend runtime keys.
- `apps/frontend/.env.example` documents frontend build-time keys.
- This directory maps the deployment subset of those keys into Dokploy project and environment scopes.
- Shared runtime defaults such as `DB_POOL_*` belong in `project.env.example`.
- Environment-specific topology and secrets such as `RQ_WORKER_REDIS_URL`,
  `DATABASE_URL`, and `SECRET_KEY` belong in the matching environment example.
- Local-only development or test toggles do not belong here. Keep the Dokploy files limited to production or staging deployment inputs.

## Usage Rules

1. Add project-level defaults first from `project.env.example`.
2. Add environment-specific values from the matching production or staging example.
3. Paste `service-vars.env.example` into the Dokploy service/app variables editor so each runtime key points at the right `project` or `environment` source.
4. Keep list-style values as valid JSON.
   Use `[]` for empty lists.
   Do not use empty strings for list fields like `CORS_ORIGINS` or `AUTH_*_ALLOWLIST`.
5. Keep live Dokploy exports untracked.
   If you export Project or Environment values for comparison, do not commit those files.

## Compose Note

`infra/docker-compose.dokploy.yml` uses standard Docker Compose interpolation such as
`${DATABASE_URL}` and `${SECRET_KEY}`. Dokploy renders its variables into a `.env`
file before invoking Compose, so the compose file should not use Dokploy-specific
placeholder syntax.

`service-vars.env.example` is where Dokploy-specific references belong. It is the
tracked worksheet for `${{project.KEY}}` and `${{environment.KEY}}` mappings, while
the compose file stays portable and Compose-compatible.
