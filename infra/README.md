# Infra Notes

## Environment files

Copy `infra/.env.example` to `infra/.env` and fill in:

- `MYSQL_ROOT_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`
- `REDIS_PASSWORD` (required; Redis will refuse connections without it)

These values are read automatically by both compose files. Never commit the real `.env`.

## Services

- Build images whenever dependencies change: `make build` (dev) / `make prod-build` (prod).
- Start the stack using the existing images: `make up` (dev) / `make prod-up` (prod).

- `db`: custom MySQL 8.4.6 image that installs `tzdata` and preloads timezone tables.
- `redis`: Redis 7.4.2 with append-only persistence and `requirepass` enforced.
- `backend`: FastAPI app running via Uvicorn (dev) / Gunicorn (prod).
- `worker`: RQ worker sharing the backend codebase and configuration.
- `frontend`: Vite dev server (dev) or static build served by Nginx (prod).
- `reverse-proxy`: Caddy (prod) for TLS termination and routing.

## Redis access

Authenticate with the password from `infra/.env`:

```bash
docker compose -f infra/docker-compose.dev.yml exec redis \
  redis-cli -a "$REDIS_PASSWORD"
```

Keep the same `REDIS_PASSWORD` in `backend/.env` / `.env.docker`. Docker Compose now derives a full `REDIS_URL` for the backend and worker services (`redis://:password@redis:6379/db`); if you run either service outside Compose, set the matching DSN manually.

## Workers

- Logs: `make logs-worker`
- Scale: `docker compose -f infra/docker-compose.dev.yml up -d --scale worker=2`
- Manual run: `docker compose ... exec worker rq worker default`

Define queues in application code (defaults to `default`).

Quick smoke test:

```bash
docker compose -f infra/docker-compose.dev.yml exec backend \
  bash -lc 'python - <<"PY"\nfrom rq import Queue\nfrom redis import Redis\nfrom app.core.config import settings\n\nredis = Redis.from_url(settings.redis_dsn)\nQueue().enqueue(lambda: "worker ok")\nprint("Enqueued job")\nPY'
```

Then watch `make logs-worker` for the job completion message.

## Production deployment (Hostinger VPS + Dokploy)

- VPS host: Hostinger KVM-4 (Ubuntu 24.04 LTS) — public IP `72.61.142.130`.
- SSH entrypoint: `ssh proficiency-deploy-marnie@72.61.142.130` (root SSH disabled; use `sudo`).
- Dokploy panel: `https://panel.proficiency-evaluations.online` (Traefik already bound to 80/443).
- Compose stack for Dokploy: `infra/docker-compose.dokploy.yml` (Traefik-only routing, backend/frontend/worker + custom MySQL + Redis).
- For the step-by-step deployment plan (DNS, secrets, CI gating, etc.), see `docs/feature-specs-temp/plans/plan-prod-deploy-dokploy-hostinger.md`.

## Deployment tips

- Use a separate `.env.prod` or secrets manager for production credentials.
- Rotate `REDIS_PASSWORD` and database credentials before going live.
- Adjust Caddy config (`infra/caddy/Caddyfile`) with your domain and TLS settings (for legacy stacks); Dokploy deployments use Traefik labels instead.
- Consider enabling Redis persistence/aof rewrite tuning for production workloads.
