# Production Deployment on Hostinger VPS (KVM‑4) via Dokploy + Docker Compose — Plan & Task List

This document presents a complete, implementation‑ready plan to deploy the Proficiency platform to a Hostinger VPS (KVM‑4) using Dokploy as the platform/panel and Docker Compose for application orchestration. It doubles as a trackable checklist. No code or database changes will be made until you review and explicitly approve this plan.

Key assumptions (confirm and adjust as needed):

-   VPS: Hostinger KVM‑4 (Ubuntu 24.04 LTS, fresh install, root access available)
-   Domain: `proficiency-evaluations.online` (managed at Hostinger DNS)
-   Panel: Dokploy installed on the VPS (uses Traefik for routing/ACME TLS)
-   Deployment style: Docker Compose (Dokploy Compose App), leveraging repo’s existing infra definitions
-   TLS: Let’s Encrypt via Traefik (managed by Dokploy)
-   Routing decision (final): Remove Caddy entirely and route with Traefik (via Dokploy) — `PathPrefix("/api")` to backend:8000; all other paths to the frontend on the same host.
-   Environments: Production (`proficiency-evaluations.online`, apex canonical with `www` → apex 301) and Staging (`staging.proficiency-evaluations.online`).

References (repo):

-   Compose (prod): `infra/docker-compose.yml`
-   Compose (dev): `infra/docker-compose.dev.yml`
-   Reverse proxy (Caddy): `infra/caddy/Caddyfile`
-   MySQL TZ build: `infra/db/Dockerfile`
-   Backend Dockerfile: `backend/Dockerfile`
-   Frontend Dockerfile: `frontend/Dockerfile`
-   Backend settings: `backend/app/core/config.py:1`
-   API client base URL: `frontend/src/api/client.ts:1`

## 1) Current State and Deployment Approach (Final)

Repo infra summary and production approach:

-   Historic local/dev gateway is Caddy (see `infra/caddy/Caddyfile`), but for production we will not use Caddy.
-   Production uses Traefik provided by Dokploy as the sole edge proxy/terminator on ports 80/443.
-   Traefik will route `PathPrefix("/api")` to the backend (Gunicorn/Uvicorn on 8000) and catch‑all `PathPrefix("/")` to the frontend (Nginx on 80) on the same host.
-   We will implement Traefik routing via labels in the Dokploy Compose app (recommended for determinism), with a documented alternative using Dokploy’s domain/path routing UI if available.

## 2) Hostinger VPS Preparation (Once per server)

Objective: Secure, up‑to‑date host ready for Dokploy and TLS provisioning.

-   Choose OS: Ubuntu 24.04 LTS, amd64.
-   Create a non‑root sudo user; add SSH public key; disable password SSH and root login.
-   Update/upgrade packages; install baseline tools (git, make, ufw, fail2ban optional).
-   Configure UFW: allow `22/tcp`, `80/tcp`, `443/tcp` (Dokploy/Traefik needs 80/443).
-   Ensure no system service binds `80/443` (stop/disable any preinstalled Nginx/Apache).
-   Add a 2–4 GB swap file (Ubuntu 24.04; KVM‑4 with 16 GB RAM) to provide headroom during builds and spikes.

## 3) Dokploy Installation and Panel Domain

Objective: Install Dokploy, enable ACME TLS, and expose panel on a subdomain (move off apex if currently attached).

-   Install Dokploy (official one‑liner): `curl -sSL https://dokploy.com/install.sh | sh`.
-   Access the Dokploy dashboard on server’s IP (initially with self‑signed or via IP).
-   Configure global ACME email in Dokploy settings (required for Let’s Encrypt).
-   Create a subdomain for the panel: add DNS `A` `panel.proficiency-evaluations.online` → VPS IP (Hostinger panel).
-   In Dokploy, detach apex `proficiency-evaluations.online` from the panel (if currently attached), assign `panel.proficiency-evaluations.online`, enable Auto SSL, and verify HTTPS.

## 4) Domain and DNS (Application)

Objective: Point production, staging, and www to the VPS; set apex as canonical.

-   Production
    -   Create/confirm `A` record for apex `@` → VPS IP.
    -   Create `CNAME` record for `www` → `@`.
-   Staging
    -   Create `A` record for `staging` → VPS IP.
-   TTL: 300 seconds (or provider default). Wait for propagation.
-   In Dokploy, later attach each domain to its Compose app and enable Auto SSL.

## 5) Compose Strategy for Dokploy

Objective: Use a Dokploy‑friendly Compose (no Caddy) routable by Traefik.

-   Create `infra/docker-compose.dokploy.yml` (new file in later PR) that:
    -   Removes the `reverse-proxy` (Caddy) service entirely.
    -   Exposes only container ports (no host port bindings).
    -   Attaches all services to Dokploy’s external network (e.g., `dokploy-network`) so Traefik can reach them.
    -   Adds Traefik labels on backend and frontend:
        -   API router: `Host(`proficiency-evaluations.online`) && PathPrefix(`/api`)` → service port 8000; priority high (e.g., 100); entrypoint `websecure`; TLS on.
        -   Frontend router: `Host(`proficiency-evaluations.online`) && PathPrefix(`/`)` → service port 80; lower priority (e.g., 10); entrypoint `websecure`; TLS on.
        -   Canonicalization: add a middleware to redirect `www` → apex with 301; attach a `www` router if needed.
    -   Defines analogous routers for staging using `staging.proficiency-evaluations.online` and distinct router/service names.
    -   Avoids local‑only `env_file` paths; prefer Dokploy Secrets/Env or a colocated `.env` alongside the compose used by Dokploy.
    -   Adds a persistent volume for backend static uploads (e.g., `backend_static:/app/static/uploads`) and any other upload paths used.
    -   Keeps the custom MySQL build from `infra/db` to ensure timezone tables and `+08:00` default at runtime.

Alternative: If Dokploy UI supports per‑service path routing on a single domain, configure routes in the panel instead of labels. This plan defaults to labels for reproducibility.

## 6) Application Configuration (Env, Cookies, CORS, URLs)

Backend essentials (set via Dokploy Secrets/Env):

-   `database_url` and `alembic_database_url` for MySQL (PyMySQL for Alembic). Use the Compose service hostname (e.g., `db`) and credentials from Dokploy Secrets.
-   `redis_url` (format `redis://:password@redis:6379/0`), or set `redis_host/port/password/db`.
-   `frontend_base_url=https://proficiency-evaluations.online`
-   `cors_origins=["https://proficiency-evaluations.online","https://www.proficiency-evaluations.online"]`
-   `auth_cookie_domain=.proficiency-evaluations.online` and `auth_cookie_secure=true` (already default true).
-   Mail settings for production SMTP (Hostinger Email or third‑party provider): `mail_server`, `mail_port`, `mail_username`, `mail_password`, `mail_from`, `mail_tls` / `mail_ssl` as required.
-   Any rate‑limit overrides appropriate for production traffic.

Frontend essentials:

-   `VITE_API_BASE_URL=https://proficiency-evaluations.online` so the frontend calls the same host. Because the current Dockerfile does not declare `ARG/ENV` passthrough for Vite variables, the production build must receive this value at build time via env/.env.production or by modifying the Dockerfile to accept build args (see tasks below). Keeping API under the same host (`/api/...`) simplifies cookies and CORS.
-   For staging: `VITE_API_BASE_URL=https://staging.proficiency-evaluations.online`.

## 7) Database, Migrations, and Timezone Guarantees

-   The repo’s MySQL image seeds timezone tables and sets default time zone to `+08:00`. Keep using `infra/db/Dockerfile` in production.
-   Run Alembic migrations during first deployment and on schema changes. Options:
    -   One‑off `docker compose run --rm backend alembic upgrade head` executed via Dokploy’s "Run" or Commands UI.
    -   Add a short‑lived `migrate` service that depends on `db` and exits after applying migrations; triggered on each deploy.
-   Ensure `make alembic-check` is green in CI for single‑head graph before deploying.

## 8) Routing and TLS

## 8) Routing and TLS (Traefik‑only)

-   Remove Caddy from the stack. Traefik routes `/api/*` → backend:8000 and other paths → frontend:80 using labels or Dokploy UI routing.
-   Assign explicit router priorities so `/api` wins (e.g., API priority 100; frontend priority 10).

Forwarded headers and client IPs:

-   Ensure Gunicorn/Uvicorn trusts `X-Forwarded-*` from Traefik so `slowapi` uses real client IP and HTTPS scheme. Set `FORWARDED_ALLOW_IPS=*` and enable proxy headers.

Canonical host and redirects:

-   Production: apex is canonical. Redirect `www.proficiency-evaluations.online` → `proficiency-evaluations.online` with 301 (Traefik middleware or Dokploy UI).
-   Staging: only `staging.proficiency-evaluations.online` should serve; no redirects from other hosts.

## 9) CI/CD — Dokploy Git Auto‑Deploy with CI Gating

-   Dokploy auto‑deploys from the `main` branch for each environment (separate Dokploy apps for prod and staging can track the same branch).
-   Add a GitHub Actions workflow that runs `make ci` (backend/ frontend tests, lint, typecheck) on every PR to `main`.
-   Protect `main`: require the CI workflow to pass before merge; require at least one review. Only passing merges deploy.
-   Later optimization (optional): move to prebuilt images + Dokploy deploy webhook for faster redeploys.

## 10) Backups and Persistence

-   Persist MySQL data via a named volume (already in compose). Ensure Dokploy backups are configured to off‑site storage (S3, SFTP, etc.) with a nightly schedule and retention policy.
-   Persist backend user uploads (`backend/app/static/uploads`) via a named volume. Consider offloading to an object store if uploads grow (future enhancement).
-   Redis persistence is enabled with AOF in compose; acceptable for transient data. Backups are optional for Redis.

## 11) Monitoring, Logs, and Ops

-   Use Dokploy’s resource monitoring and container logs for day‑to‑day ops.
-   Add a basic health check monitor against `https://proficiency-evaluations.online/api/v1/healthz`.
-   Document one‑off operational commands in Dokploy (e.g., `rq` queue inspection, Alembic commands).
-   Add resource reservations/limits for DB/backend/worker; add a 2–4 GB swap file for headroom on Ubuntu 24.04.

## 12) Acceptance Criteria

-   Domain resolves with valid TLS on `https://proficiency-evaluations.online` and `https://staging.proficiency-evaluations.online`.
-   `https://www.proficiency-evaluations.online` redirects to apex with 301.
-   App serves frontend, and API responds under `/api/v1/...` via Traefik path routing (no Caddy in production stack).
-   Sessions and cookies work cross‑page; `auth_cookie_domain` is set and secure cookies are delivered.
-   Migrations applied without errors; time zone hooks effective in MySQL; timestamps align to Asia/Manila.
-   Background worker consumes jobs from Redis.
-   Backups configured and verifiably restorable for MySQL.
-   A merge to `main` (after CI passes) triggers Dokploy deployment for prod and staging apps.

---

# Task List (Granular, Checkable)

Each subsection maps back to the plan above. Mark checkboxes as you progress. Where applicable, include acceptance tests to verify each item.

Execution Roles Legend

-   [Manual: VPS Shell] — you perform these on the VPS terminal.
-   [Manual: Dokploy UI] — you perform these in the Dokploy dashboard.
-   [Manual: Hostinger DNS] — you perform these in Hostinger’s DNS manager.
-   [Manual: GitHub Settings] — you perform these in GitHub repository settings.
-   [Manual: Verification] — you verify via browser/curl or operational checks.
-   [Agent: Repo/Compose/CI] — I will implement these in the repository (compose, labels, CI) after your approval.

## A. VPS Preparation

-   [x] [Manual: VPS Shell] Create non‑root sudo user and SSH key login on VPS; disable root SSH.
-   [x] [Manual: VPS Shell] Update/upgrade packages; install git/make/ufw.
-   [x] [Manual: VPS Shell] Configure UFW to allow `22`, `80`, `443` and deny others by default.
-   [x] [Manual: VPS Shell] Verify no Nginx/Apache on host binds to `80/443` (stop/disable if present).
-   [x] [Manual: VPS Shell] Add a 2–4 GB swap file (create, enable at boot, verify).
-   [x] [Manual: VPS Shell] Document VPS IP, OS version, and initial login procedure.

Acceptance: `ssh` works with key; `curl -I http://<VPS-IP>` returns something only after Dokploy/Traefik starts; firewall rules persist across reboot.

## B. Dokploy Install and Panel Domain

-   [x] [Manual: VPS Shell] Install Dokploy using official script.
-   [x] [Manual: Dokploy UI] Set ACME email in Dokploy settings.
-   [x] [Manual: Hostinger DNS] Create DNS `A` record: `panel.proficiency-evaluations.online` → VPS IP.
-   [x] [Manual: Dokploy UI] Detach apex `proficiency-evaluations.online` from the panel (if currently attached), then assign `panel.proficiency-evaluations.online` and enable Auto SSL.

Acceptance: Dokploy panel reachable at `https://panel.proficiency-evaluations.online` with a valid certificate.

## C. Application Domain and DNS

-   [x] [Manual: Hostinger DNS] Create DNS `A` record: `@` → VPS IP.
-   [x] [Manual: Hostinger DNS] Create DNS `CNAME` record: `www` → `@`.
-   [x] [Manual: Hostinger DNS] Create DNS `A` record: `staging` → VPS IP.
-   [x] [Manual: Verification] Wait for propagation (dig/NSLookup return correct IP).

Acceptance: `dig +short proficiency-evaluations.online` shows VPS IP; same for `www` and `staging`.

## D. Compose for Dokploy (Traefik‑only; no Caddy)

-   [x] [Agent: Repo/Compose/CI] Add `infra/docker-compose.dokploy.yml` (production variant) in the repo that:
    -   [x] [Agent: Repo/Compose/CI] Removes the Caddy `reverse-proxy` service entirely.
    -   [x] [Agent: Repo/Compose/CI] Exposes only container ports; no host port bindings.
    -   [x] [Agent: Repo/Compose/CI] Adds an external network (e.g., `dokploy-network`) and attaches all services.
    -   [x] [Agent: Repo/Compose/CI] Adds Traefik labels for backend and frontend routing on the same host (API `/api` vs frontend catch‑all) with explicit priorities.
    -   [ ] [Manual: Dokploy UI] Adds a permanent redirect from `www` → apex using a Traefik middleware (or confirm Dokploy UI setting).
    -   [x] [Agent: Repo/Compose/CI] Adds a persistent volume for backend uploads (e.g., `backend_static` → `/app/static/uploads`) and any other upload paths.
    -   [x] [Agent: Repo/Compose/CI] Avoids local‑only `env_file` references; use Dokploy Secrets/Env or a colocated `.env`.
-   [x] [Agent: Repo/Compose/CI] Confirm MySQL build uses `infra/db/Dockerfile` with TZ tables and `+08:00` default.

Acceptance: `docker compose -f infra/docker-compose.dokploy.yml config` validates locally; services start without binding conflicts on ports `80/443`.

## E. Dokploy Project and Compose Apps (Prod + Staging)

-   [ ] [Manual: Dokploy UI] Create a Dokploy Project: `proficiency-evaluations` with environment `production`.
-   [ ] [Manual: Dokploy UI] Create a Compose Application pointing to `infra/docker-compose.dokploy.yml` on branch `main` (Git Auto‑Deploy enabled).
-   [ ] [Manual: Dokploy UI] Create a second Dokploy Project or Application for `staging` using the same compose file and repo branch (independent env/secrets and domain).
-   [ ] [Manual: Dokploy UI] Define named volumes as needed (e.g., `mysql_data`, `redis_data`, `backend_static`).
-   [ ] [Manual: Dokploy UI] Attach `proficiency-evaluations.online` domain to the production app; enable Auto SSL.
-   [ ] [Manual: Dokploy UI] Attach `staging.proficiency-evaluations.online` to the staging app; enable Auto SSL.
-   [ ] [Manual: Dokploy UI] Ensure a 301 redirect from `www.proficiency-evaluations.online` to apex (Traefik middleware or Dokploy UI setting).

Acceptance: Dokploy shows the application with domains attached and healthy status for services post‑deploy.

## F. Secrets and Environment Configuration

-   [ ] [Manual: Dokploy UI] In Dokploy, add Secrets/Env (Prod app and Staging app separately):
    -   [ ] [Manual: Dokploy UI] `MYSQL_ROOT_PASSWORD` (strong)
    -   [ ] [Manual: Dokploy UI] `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`
    -   [ ] [Manual: Dokploy UI] `REDIS_PASSWORD`
    -   [ ] [Manual: Dokploy UI] Backend settings (map to Pydantic Settings):
        -   [ ] `DATABASE_URL` and `ALEMBIC_DATABASE_URL` (using service hostnames)
        -   [ ] `REDIS_URL` (e.g., `redis://:${REDIS_PASSWORD}@redis:6379/0`)
        -   [ ] [Manual: Dokploy UI] `FRONTEND_BASE_URL=https://proficiency-evaluations.online` (prod); `https://staging.proficiency-evaluations.online` (staging)
        -   [ ] [Manual: Dokploy UI] `CORS_ORIGINS=["https://proficiency-evaluations.online","https://www.proficiency-evaluations.online","https://staging.proficiency-evaluations.online"]`
        -   [ ] [Manual: Dokploy UI] `AUTH_COOKIE_DOMAIN=.proficiency-evaluations.online`
        -   [ ] [Manual: Dokploy UI] Proxy trust: `FORWARDED_ALLOW_IPS=*` (and enable proxy headers if needed)
        -   [ ] Mail settings: `MAIL_*`
    -   [ ] [Manual: Dokploy UI] Frontend build setting: `VITE_API_BASE_URL=https://proficiency-evaluations.online` (prod); `https://staging.proficiency-evaluations.online` (staging)
    -   [ ] [Manual: Dokploy UI] Traefik/compose routing variables:
        -   [ ] `PRIMARY_DOMAIN` per environment (prod = `proficiency-evaluations.online`, staging = `staging.proficiency-evaluations.online`)
        -   [ ] (Optional) overrides for router/service names or entrypoints (`TRAEFIK_ENTRYPOINT`, `TRAEFIK_CERT_RESOLVER`, `TRAEFIK_FRONTEND_ROUTER`, etc.) if Dokploy uses custom naming
        -   [ ] `DOKPLOY_NETWORK` only if the shared network is not `dokploy-network`
-   [ ] [Manual: Dokploy UI] (If not prebuilt) ensure these envs are available at build time for frontend so Vite embeds the correct base URL.

Acceptance: Backend reports correct `frontend_base_url` and CORS origins; frontend API calls go to `https://proficiency-evaluations.online/api/v1/...` and succeed.

## G. Database Migrations and Bootstrap

-   [ ] [Manual: Dokploy UI] After first deploy, run Alembic migrations (one‑off command): `alembic upgrade head` inside the backend container.
-   [ ] [Manual: Verification] Verify DB time zone and `SET time_zone = '+08:00'` hook in SQLAlchemy connections.
-   [ ] [Manual: Verification] Seed any initial data if applicable.

Acceptance: `/api/v1/healthz` healthy; app can create/read core entities; timestamps reflect Asia/Manila.

## H. Routing, TLS, and Canonicalization Validation

-   [ ] [Manual: Verification] Verify Traefik issued certificates for `proficiency-evaluations.online` and `staging.proficiency-evaluations.online`.
-   [ ] [Manual: Verification] Confirm Traefik routes `/api/*` → backend and other paths to frontend (no Caddy).
-   [ ] [Manual: Verification] Confirm router priorities so `/api` traffic never falls through to frontend.
-   [ ] [Manual: Verification] Validate cookies and sessions (secure cookies, correct domain) and CORS.
-   [ ] [Manual: Verification] Check real client IP propagation in application logs (for rate limiting).
-   [ ] [Manual: Verification] Confirm `www` → apex 301 redirect works.

Acceptance: Full site reachable over HTTPS; authentication/session flows work end‑to‑end; rate limiting keyed on real client IP.

## I. CI/CD — Dokploy Git Auto‑Deploy with CI Gating

-   [ ] [Manual: Dokploy UI] Connect Dokploy to GitHub repo with a deploy key or token; set auto‑deploy for `main`.
-   [x] [Agent: Repo/Compose/CI] Add a GitHub Actions workflow that runs `make ci` (backend+frontend tests, lint, typecheck) on PRs to `main`. (`.github/workflows/ci.yml`)
-   [ ] [Manual: GitHub Settings] Protect the `main` branch: require the CI workflow (`CI` job) to pass before merge; require at least one review.
-   [ ] [Manual: Verification] Test: open a PR with a non‑functional change; after CI passes and merge occurs, verify Dokploy rebuilds and restarts only updated services.

Acceptance: A merge to `main` (after CI passes) triggers Dokploy deployment; broken PRs cannot merge and therefore cannot deploy.

## J. Backups and Persistence

-   [ ] [Manual: Dokploy UI] Configure Dokploy backups for the MySQL volume to S3/SFTP with nightly schedule and 7–30 day retention.
-   [ ] [Manual: Verification] Verify a full backup/restore cycle in a staging namespace or off‑hours.
-   [ ] [Agent: Repo/Compose/CI] Persist backend uploads via a named volume; document paths for restore.

Acceptance: At least one verified restore; uploads persist across deploys.

## K. Operational Runbook

-   [ ] [Agent: Repo/Compose/CI] Document common commands in Dokploy (one‑offs): Alembic upgrades, RQ worker management, log inspection.
-   [ ] [Manual: Verification] Add external uptime checks (health endpoint).
-   [ ] [Agent: Repo/Compose/CI] Define a rollback plan (revert to previous image tags/commit and redeploy).

Acceptance: On‑call or maintainers can resolve common incidents without guesswork.

## L. Staging Environment Parity

-   [ ] [Manual: Dokploy UI] Ensure staging uses its own DB/Redis volumes (separate from prod) to avoid data collisions.
-   [ ] [Manual: Dokploy UI] Use staging env vars and domain; consider robots/noindex on staging frontend.
-   [ ] [Manual: Verification] Confirm TLS works for `staging.proficiency-evaluations.online` and that API routing mirrors production.

---

# Follow‑Up Enhancements (Optional)

-   Add resource limits (`deploy.resources.limits`) for each service.
-   Switch to Path 2 CI/CD when you want faster, off‑server builds.
-   Offload uploads to object storage (S3/Backblaze) if/when needed.

---

# Notes and Rationale (Key Points)

-   Dokploy runs Traefik on ports 80/443 and manages ACME. To avoid conflicts, do not bind those ports inside your Compose app; let Dokploy handle TLS and domain routing directly to your backend/frontend services.
-   We use Traefik labels (or Dokploy UI routes) from day one to split `/api` and frontend traffic on the same host — no Caddy in production.
-   For the frontend Vite build, ensure `VITE_API_BASE_URL` is present at build time so the generated app targets the correct host. This can be done via `.env.production` or by declaring Dockerfile build args/ENV for `VITE_*` and passing them in Dokploy.
-   MySQL time zone setup and Asia/Manila enforcement are preserved using the existing `infra/db/Dockerfile` and SQLAlchemy hooks in the application.
