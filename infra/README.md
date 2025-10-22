# Infra Notes

## Environment files

Copy `infra/.env.example` to `infra/.env` and fill in:

- `MYSQL_ROOT_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`
- `REDIS_PASSWORD` (required; Redis will refuse connections without it)

These values are read automatically by both compose files. Never commit the real `.env`.

## Services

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

Update backend `.env` / `.env.docker` to keep `REDIS_PASSWORD` in sync, or set `REDIS_URL` directly.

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

## Deployment tips

- Use a separate `.env.prod` or secrets manager for production credentials.
- Rotate `REDIS_PASSWORD` and database credentials before going live.
- Adjust Caddy config (`infra/caddy/Caddyfile`) with your domain and TLS settings.
- Consider enabling Redis persistence/aof rewrite tuning for production workloads.
