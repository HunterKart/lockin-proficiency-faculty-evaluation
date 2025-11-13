# Dokploy Environment Strategy

This directory captures how we split configuration between Dokploy **Project** variables (shared defaults) and per-environment secrets for **Production** and **Staging**. Use it alongside `infra/docker-compose.dokploy.yml`, which already references these scopes via `${{project.*}}` and `${{environment.*}}`.

## Files

| File | Purpose |
| --- | --- |
| `project.env.example` | Baseline values to place under Dokploy ➜ Project ➜ Variables (rate limits, throttling knobs, shared model paths, frontend devtool flags, etc.). You can override any of these per environment directly in Dokploy if needed. |
| `environment.production.env.example` | Secrets and URLs specific to the production environment (database credentials, SMTP info, Turnstile keys, registration URLs, frontend API base URL). Copy these into the Production Environment ➜ Variables page. |
| `environment.staging.env.example` | Same as above but tuned for staging domains/credentials. |

## Usage Tips

1. **Create project-level vars first**, using `project.env.example` as the source of truth. Dokploy will inject them into every Compose deployment unless an environment overrides a key.
2. **Populate each environment** (Production, Staging, …) with the matching example file, customizing secrets per environment.
3. When you add new backend `.env` keys, decide whether the value should be universal (project scope) or per environment, then update this directory so Dokploy config stays discoverable.

> **Compose interpolation note:** Dokploy resolves `${{project.*}}` / `${{environment.*}}` before handing the rendered file to `docker compose`, so use the single-dollar form (`${{...}}`). Adding an extra `$` prevents Dokploy from substituting the secrets and causes the containers to boot without their environment. When you introduce new variables, stick to `${{...}}` and ensure the same keys exist in the Project and/or Environment variable sets.
