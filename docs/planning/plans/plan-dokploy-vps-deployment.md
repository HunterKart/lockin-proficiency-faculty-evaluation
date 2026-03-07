# Dokploy Deployment: Hostinger VPS Rollout Plan & Checklist

This document is the implementation-ready plan for deploying Proficiency to the Hostinger KVM-4 VPS that runs Ubuntu 24.04 LTS and Dokploy, following the original deployment research prompt from the planning session (not retained in the repository). It consolidates the research phase, codifies the production/staging strategy, and exposes a task list that will be updated as work progresses. No code or database changes will occur until this plan is approved.

References and entry points (clickable):

-   Production compose stack: `infra/docker-compose.dokploy.yml`
-   Registry compose stack (GHCR images, Dokploy-managed): `infra/docker-compose.dokploy.registry.yml`
-   Dev compose stack: `infra/docker-compose.dev.yml`
-   Reverse proxy rules: `infra/caddy/Caddyfile`
-   Backend image: `apps/backend/Dockerfile`
-   Frontend image: `apps/frontend/Dockerfile`
-   CI workflow baseline: `.github/workflows/ci.yml`
-   Infra notes: `infra/README.md`
-   Schema reference (update once prod DB is live): `docs/database-schema.md`
-   Hostinger VPS security guidance: [“16 VPS security tips to prevent attacks on your server”](https://www.hostinger.com/tutorials/vps-security) (Hostinger Tutorials)
-   Dokploy documentation (core, Docker Compose, domains, registries, automation, backups): [docs.dokploy.com/docs/core/](https://docs.dokploy.com/docs/core/)

## 1) Research Highlights & Deployment Requirements

### Hostinger VPS security takeaways

-   Hostinger’s VPS hardening guide emphasizes changing the default SSH port, disabling direct root login, enforcing SSH keys, and rotating strong passwords to block brute-force attacks ([Hostinger VPS security tips](https://www.hostinger.com/tutorials/vps-security), tips 2–5).
-   The same guide requires enabling iptables/UFW rules plus Fail2Ban to suppress repeated login attempts, preferring SFTP over FTP, deploying antivirus/malware scanners, optionally routing admin access through a VPN, reviewing user rights regularly, disabling IPv6 if unused, tracking server logs, and keeping all packages updated (tips 6–16). These become the baseline controls for the VPS before any Dokploy deployments.

### Dokploy deployment capabilities we must align with

-   Docker Compose apps must join the shared `dokploy-network`, avoid host port bindings, and keep persistent data inside `../files/<volume>` so Dokploy’s volume backup system can track it ([Docker Compose network & volume guidance](https://docs.dokploy.com/docs/core/docker-compose/domains) and [volume persistence notes](https://docs.dokploy.com/docs/core/docker-compose)).
-   Domains are mapped inside the Dokploy panel by specifying Host, Path `/`, and the container port that actually serves traffic; Dokploy’s integrated Traefik + Let’s Encrypt stack then handles TLS certificates ([domain creation flow](https://docs.dokploy.com/docs/core/domains/others), [port configuration guidance](https://docs.dokploy.com/docs/core/troubleshooting)).
-   Private repositories are connected through SSH providers, and Docker registries such as GHCR require explicit credentials so Dokploy can pull the images that CI publishes ([providers SSH setup](https://docs.dokploy.com/docs/core/providers), [GHCR configuration](https://docs.dokploy.com/docs/core/Docker)).
-   Automatic deployments rely on Dokploy-issued webhook URLs that we configure in GitHub for push events, or we can trigger redeploys manually when new images land ([deployment webhooks](https://docs.dokploy.com/docs/core/gitlab) — same flow for GitHub/Bitbucket/Gitea).
-   CI-friendly Docker image builds are already described in Dokploy’s GitHub Actions example; we just need to adapt the workflow to this repository and publish apps/backend/frontend images for both staging and production ([sample workflow](https://docs.dokploy.com/docs/core/applications/going-production)).
-   Dokploy can snapshot named volumes or run scheduled backup jobs that execute `mysqldump`/`mariadb-dump`/`pg_dump` commands and push the encrypted artifacts to any S3-compatible destination such as Cloudflare R2 (see [database backup commands](https://docs.dokploy.com/docs/core/databases/restore), [volume backup expectations](https://docs.dokploy.com/docs/core/volume-backups), and [custom job example](https://docs.dokploy.com/docs/core/schedule-jobs)).

## 2) Target Environment & Architecture

-   Host hardware: Hostinger KVM-4 VPS (Ubuntu 24.04 LTS + Dokploy pre-installed). Dokploy’s Traefik ingress listens on ports 80/443; only SSH (custom port) and Dokploy should be directly exposed to the Internet.
-   Domain plan (Hostinger DNS Manager; create A/CNAME records pointing to the VPS public IP; no proxy/CDN layer is assumed so Traefik can complete ACME challenges):
    -   `proficiency-evaluations.online` (apex) — serves the production UI (frontend) and proxies `/api/*` to the backend through the internal Caddy layer.
    -   `www.proficiency-evaluations.online` — CNAME/ANAME pointing to the apex with Dokploy handling the redirect.
    -   `staging.proficiency-evaluations.online` — full staging environment with its own database, Redis, uploads, and secrets.
    -   `admin.proficiency-evaluations.online` — Dokploy dashboard over HTTPS; initially public behind Dokploy auth, with VPN/IP allowlists planned as phase-2 hardening.
-   Application topology per environment:
    -   **MySQL 8.4** (custom image from `infra/db`) with timezone data baked in and persistent volume `mysql_data`.
    -   **Redis 7.4** with append-only persistence and password enforcement.
    -   **Backend (FastAPI + Gunicorn)** plus **RQ worker** sharing the same image.
    -   **Frontend (Vite build + Nginx)**.
    -   **Caddy-based edge** container that still handles `/` vs `/api/*` routing but now listens on an internal port (8080) while Dokploy/Traefik provides TLS at the edge.
    -   Optional auxiliary services (e.g., cron/backup jobs) that run as Dokploy scheduled tasks.
-   Separate Dokploy Docker Compose apps will be created for production and staging, each sourcing the same compose template but with environment-specific `.env` files (database names, secrets, API URLs, TURNSTILE keys, etc.). Staging must use distinct Docker volume names (`mysql_data_staging`, `redis_data_staging`, `uploads_staging`, etc.), a different MySQL schema and credentials, its own Redis DB/password, sandboxed mail/TURNSTILE keys, and optional basic auth to keep traffic internal. Shared infrastructure (like the base system packages or Traefik) remains on the VPS; everything else should be encapsulated in containers with persistent named volumes.

## 3) Server Hardening & Access Control (Pre-Deployment)

1. **User & SSH hygiene**
    - Create a non-root `proficiency-deploy` user with sudo, copy the trusted SSH key, disable password authentication, and lock root login in `/etc/ssh/sshd_config`.
    - Change SSH to a high, documented port; update Hostinger console firewall rules accordingly (Hostinger guide tips 2–5).
2. **Firewall + intrusion prevention**
    - Mirror allowlists on both the Hostinger control-panel firewall and on-box `ufw`: permit only the custom SSH port plus Dokploy’s Traefik listeners (80/443); deny all other inbound ports. Any future port change must be recorded and updated in both places.
    - Layer iptables rate limits if needed and install Fail2Ban to watch SSH/Dokploy logs as suggested in Hostinger tip 9; verify from an external host that only the expected ports respond.
3. **Secure transfer & jump access**
    - Enforce SFTP for manual uploads and disable legacy FTP daemons (Hostinger tip 8).
    - Optionally set up WireGuard/OpenVPN to gate Dokploy/admin traffic (tip 12), keeping `admin.proficiency-evaluations.online` behind VPN + HTTP auth.
4. **System integrity**
    - Install and schedule automatic security updates (`unattended-upgrades`), ClamAV or Maldet scans, and log rotation per Hostinger tips 10–16.
    - Disable IPv6 if not routing through it to prevent unused attack surface (tip 14).
5. **Baseline validation**
    - Document the hardened SSH, dual-layer firewall rules, and monitoring configuration so the DevOps checklists can be replayed on rebuilds; include a recurring external port-scan check.

## 4) Repository & Container Adjustments for Dokploy

1. **Compose template for Dokploy**
    - Derive `infra/docker-compose.dokploy.yml` from the production compose file but remove host port bindings (Dokploy’s domain UI + Traefik handle exposure) and explicitly join all services to `dokploy-network` per [Dokploy’s compose example](https://docs.dokploy.com/docs/core/docker-compose/example). No manual Traefik labels are required at this stage because all routing will be configured through the Dokploy UI.
    - Update volumes to use the `../files/<name>` convention recommended by Dokploy so the panel can snapshot data (`mysql_data`, `redis_data`, `uploads_data`, `caddy_data`). This mirrors the persistence guidance in [their volume docs](https://docs.dokploy.com/docs/core/docker-compose).
    - Ensure every service defines a healthcheck (backend can call `/healthz`, frontend can hit `/`, worker can ping Redis) so Dokploy knows when deployments are healthy.
2. **Reverse proxy alignment**
    - Reconfigure `infra/caddy/Caddyfile` to listen on `:8080`, keep `handle_path /api/*` vs `handle {}` routing, and avoid the TLS directives because Dokploy/Traefik will serve HTTPS. Dokploy will map the apex/staging domains to this Caddy service’s internal port following the [domain creation instructions](https://docs.dokploy.com/docs/core/domains/others).
3. **Environment segregation**
    - Add `.env.production` and `.env.staging` files (not committed) for both `infra/` and `apps/backend/` so we can load secrets through Dokploy’s UI or Git-integrated `.env`. Sensitive values (DB credentials, Redis passwords, FastAPI `SECRET_KEY`, mail credentials, TURNSTILE keys, AI tokens) must move out of version control to comply with the helpful standards (12-factor config).
    - Update `frontend` build scripts to read `VITE_API_BASE_URL` from Dokploy-supplied env vars (`https://proficiency-evaluations.online` for prod, `https://staging.proficiency-evaluations.online` for staging). Build-time vars will be injected through Dokploy deploy variables.
    - Explicitly document that staging uses separate DSNs, credentials, Redis DB numbers, mailboxes, and TURNSTILE/site keys so no staging component ever talks to production data or services.
4. **Image strategy**
    - Keep `apps/backend/Dockerfile` and `apps/frontend/Dockerfile` as-is but stop building them on the VPS. GitHub Actions will produce GHCR images tagged with both the commit SHA and a branch alias (`staging`, `main`) so deployments stay traceable and deterministic.
    - Adjust the compose template to pull `ghcr.io/<org>/proficiency-backend:<commit-sha>` and `ghcr.io/<org>/proficiency-frontend:<commit-sha>` rather than building locally. Dokploy will authenticate to GHCR via the registry credentials described in [their Docker registry guide](https://docs.dokploy.com/docs/core/Docker).
5. **Config touchpoints**
    - Document the environment variables each service needs (database URLs, Redis DSN, mail settings, TURNSTILE, AI models, `REGISTRATION_UPLOAD_DIR`). Align with `apps/backend/app/core/config.py` defaults and `apps/frontend/src/api/client.ts`.
    - Update `infra/README.md` and `docs/database-schema.md` once the deployment prep finishes so new contributors know how production/staging differ.

## 5) Dokploy Configuration & Domain Wiring

1. **Connect Git + registry providers**
    - In Dokploy, add the GitHub provider using the repository’s SSH URL following [the providers doc](https://docs.dokploy.com/docs/core/providers). Store the generated public key in GitHub so Dokploy can clone `main` and `staging`.
    - Add GHCR credentials (username = GitHub handle, password = PAT with `read:packages`/`write:packages`) per [GHCR instructions](https://docs.dokploy.com/docs/core/Docker).
    - Create a dedicated Cloudflare R2 bucket (e.g., `proficiency-evals-backups`) and scoped API token; store its access key, secret, bucket name, and S3-compatible endpoint as Dokploy secrets for use in scheduled backup jobs.
2. **Create Docker Compose apps**
    - Production compose app: points to `infra/docker-compose.dokploy.yml`, branch `main`, context root `/infra`. Deploy variables map to `.env.production`.
    - Staging compose app: same file but branch `staging`, `.env.staging`, and database name `proficiency_staging`.
    - Add named volumes in the Compose definition so Dokploy’s [volume backup tooling](https://docs.dokploy.com/docs/core/volume-backups) can snapshot `mysql_data`, `redis_data`, `uploads_data`, and `caddy_data` (plus the staging equivalents with `_staging` suffixes).
3. **Secrets & environment variables**
    - Use Dokploy’s environment editor (supports multiline secrets per [docs](https://docs.dokploy.com/docs/core/applications)) to set sensitive values that are not shipped via `.env`. Group secrets per environment.
    - Document which secrets must be rotated during incident response (DB, Redis, `SECRET_KEY`, mail credentials).
4. **Domains & TLS**
    - Before binding any domain in Dokploy, verify via `dig` that Cloudflare serves a DNS-only A record pointing directly to the VPS IP. Then, in the Dokploy Domains UI, map:
        - `proficiency-evaluations.online` (host) → Caddy service port 8080 with HTTPS + Let’s Encrypt, and set `www.proficiency-evaluations.online` as a redirect alias.
        - `staging.proficiency-evaluations.online` → staging Compose app, also at container port 8080 (optionally protected with HTTP basic auth).
        - `admin.proficiency-evaluations.online` → Dokploy dashboard itself; confirm Traefik issues and renews a valid certificate while Dokploy authentication guards access. Plan a phase-two enhancement to restrict this host to VPN/IP allowlists.
5. **Deployments & webhooks**
    - Disable generic repo-push auto-deploys in Dokploy. Instead, have the GitHub Actions `docker-build` workflow call the Dokploy deployment webhook only after new GHCR images are built and pushed successfully. Dokploy’s Git integration still provides the compose configuration, while the webhook signal from CI ensures deployments only occur after artifacts exist.
6. **Backups & jobs**
    - Enable per-volume snapshots (daily for production DB/Redis/uploads, weekly for staging). Retain daily snapshots for 14 days and weekly snapshots for 30 days; export them to Cloudflare R2 using the bucket + credentials created above.
    - Add Dokploy scheduled jobs that run encrypted `mysqldump` commands (based on [Dokploy’s MySQL backup command](https://docs.dokploy.com/docs/core/databases/restore)), pipe through `gzip` + `age`/`gpg`, and upload the artifacts to the R2 bucket using its S3-compatible endpoint. Maintain separate prefixes (`prod/`, `staging/`) and document quarterly restore drills that pull backups from R2 into staging before declaring backups production-ready.

## 6) Branching, CI/CD, and Release Flow

1. **Branch strategy**
    - Create a long-lived `staging` branch. Feature branches merge into `staging` via PR; once staging is validated on Dokploy, fast-forward/merge `staging` into `main` for production releases.
    - Enforce branch protection on both `staging` and `main` (required reviews, successful CI, status checks).
2. **CI enhancements**
    - Update `.github/workflows/ci.yml` so it runs on both `staging` and `main` pushes and on PRs targeting either branch. Keep the existing apps/backend/frontend lint/test/build steps.
    - Add a new workflow `docker-build.yml` inspired by [Dokploy’s example](https://docs.dokploy.com/docs/core/applications/going-production) that:
        1. Logs into GHCR.
        2. Builds backend and frontend images in parallel.
        3. Pushes tags `ghcr.io/<org>/proficiency-backend:${{ github.sha }}` (plus branch alias like `staging` or `latest`) and similarly for the frontend.
        4. Optionally builds the worker image if we split it later (or reuse backend image with different command).
3. **Deployment triggers**
    - After images are pushed, the workflow can `curl` the Dokploy webhook to start the redeploy immediately or rely on the GitHub repository webhook configured in Section 5. Either way, deployments must be traceable to CI runs.
4. **Release checklist**
    - Document a release checklist that covers: CI green, database migrations reviewed, `make alembic-check` run locally, GHCR images published, Dokploy deployment succeeded, smoke tests executed (`/healthz`, login, evaluation workflow), and DNS TTLs lowered ahead of cutover.
    - Cutover procedure (maintenance window acceptable):
        1. Place the existing production system in read-only/maintenance mode.
        2. Take a final database dump and copy it to secure storage + Cloudflare R2.
        3. Restore that dump into the new production MySQL container; run Alembic migrations.
        4. Run smoke tests against the new stack (login, evaluation wizard, background jobs).
        5. Update apex + `www` A records to the VPS IP (ensure DNS-only); monitor until TTL expires.
    - Rollback steps: keep the two most recent GHCR tags + database dumps. To roll back, redeploy the previous image tag in Dokploy, restore the pre-cutover database snapshot/dump, and flip DNS back if necessary. Document this flow in the runbook.

## 7) Operations, Monitoring & Disaster Recovery

1. **Health checks & uptime**
    - Use FastAPI’s `/healthz` (already exposed in `apps/backend/app/api/v1/endpoints/health.py`) as the Dokploy service healthcheck for backend and worker containers (worker can hit Redis + `/healthz` via `curl`).
    - Configure Dokploy alerts (email or webhook) for failed deployments/healthchecks, so we know when Traefik cannot reach the services.
2. **Logging & observability**
    - Centralize container logs through Dokploy’s log viewer initially; plan for forwarders (e.g., Loki, Elastic, or a lightweight syslog) once production traffic increases.
    - Ensure request IDs already emitted by the backend remain visible in logs; this helps tie FastAPI responses to Traefik requests.
3. **Backups & restores**
    - Daily encrypted MySQL dumps via Dokploy scheduled jobs + weekly volume snapshots exported to Cloudflare R2 (14-day retention for dumps, 30-day retention for weekly snapshots, optional 90-day monthly archive). Use the scoped R2 API token and verify uploaded objects match expected sizes/checksums.
    - Redis snapshots are smaller; rely on the volume snapshot plus weekly `redis-cli --rdb` exports also pushed to R2.
    - Perform at least one restore drill per quarter by retrieving an R2 backup, restoring it into staging, running migrations, and documenting the outcome/time-to-recover.
4. **Operational runbooks**
    - Produce short runbooks for: scaling RQ workers, rotating secrets, clearing stuck jobs, rebuilding indexes, and handling domain certificate renewals (Dokploy automates Let’s Encrypt, but copying the steps keeps operations transparent).
    - Track metrics such as MySQL disk growth, CPU/memory for apps/backend/worker, and queue depth using Dokploy dashboard and host-level tools (`htop`, `docker stats`).
5. **Cutover & rollback readiness**
    - Maintain a living checklist for deployment cutovers (maintenance mode, final dump, restore, migrations, DNS flip) and for rollback scenarios (previous GHCR tag + dump restore).
    - Store the last two production database dumps plus config snapshots locally and in R2 so rollback decisions can be executed quickly even if the latest release is faulty.

## 8) Acceptance Criteria

-   **Security baseline** — SSH hardened (key-only, non-standard port, root disabled), Hostinger firewall + `ufw`/iptables aligned to only SSH + 80/443, Fail2Ban active, antivirus/malware scanner scheduled, unattended upgrades enabled, IPv6 disabled or justified.
-   **Repository readiness** — A Dokploy-aligned compose file exists with `dokploy-network`, persistent volumes under `../files`, healthchecks per service, and environment files (.env.production/.env.staging) documented (but not committed). Caddy listens on 8080 with HTTP-only routing.
-   **Staging isolation** — Staging compose app uses distinct volume names, MySQL schema/credentials, Redis DB/password, mail + TURNSTILE credentials, and optional HTTP basic auth so no staging component hits production data.
-   **CI/CD flows** — `staging` branch created and protected, CI runs on `staging` + `main`, GHCR build workflow publishes apps/backend/frontend images with deterministic tags (branch aliases + commit SHA), and deployments are triggered after CI (recommended: Dokploy API trigger from CI; alternative: Dokploy Git auto-deploy on push with `pull_policy: always`).
-   **Dokploy configuration** — Production and staging compose apps created, secrets stored via Dokploy, GHCR credentials tested, and all domains (`proficiency-evaluations.online`, `www`, `staging`, `admin`) serve via HTTPS with valid Let’s Encrypt certs using Hostinger DNS A/CNAME records.
-   **Backups & recovery** — Dokploy Volume Backups enabled for database and uploads with documented retention (e.g., prod daily 14 days; staging weekly 30 days) and at least one successful restore drill on staging; plus a minimal weekly offsite DB dump to Cloudflare R2 (optional but recommended).
-   **Operations** — Healthchecks monitored, cutover + rollback runbooks published, and runbooks exist for scaling workers, rotating secrets, and handling certificates.

## 9) Task Checklist (sequential, with manual vs agent ownership)

### Phase 1 — VPS Security Baseline (Manual prerequisites before any code changes)

1. [x] **[Manual] Harden SSH access**
    1. Log in to the Hostinger VPS console as `root` (via the Hostinger panel → VPS → “Console”).
    2. Create a dedicated sudoer: `adduser proficiency-deploy` (follow the prompts) then `usermod -aG sudo proficiency-deploy`.
    3. As root, create `.ssh` for the new user: `runuser -l proficiency-deploy -c "mkdir -p ~/.ssh && chmod 700 ~/.ssh"`.
    4. Paste your public key (from WSL) into `/home/proficiency-deploy/.ssh/authorized_keys` using `nano` or `cat >>`; set `chmod 600 /home/proficiency-deploy/.ssh/authorized_keys` and `chown -R proficiency-deploy:proficiency-deploy /home/proficiency-deploy/.ssh`.
    5. Edit `/etc/ssh/sshd_config`: set `Port 22222` (or chosen high port), `PermitRootLogin no`, `PasswordAuthentication no`, and ensure `AllowUsers proficiency-deploy`.
    6. Run `systemctl restart sshd`; from another terminal, test `ssh -p 22222 proficiency-deploy@<vps-ip>` before exiting the root console to avoid lockout.
2. [x] **[Manual] Synchronize Hostinger firewall and UFW**
    1. In Hostinger → VPS → Firewall, remove default rules and add explicit allows for `TCP <ssh-port>`, `TCP 80`, `TCP 443`; set the policy for other ports to “deny”.
    2. On the VPS, execute: `ufw --force reset`, `ufw default deny incoming`, `ufw default allow outgoing`, `ufw allow <ssh-port>`, `ufw allow 80`, `ufw allow 443`, then `ufw enable`. Confirm with `ufw status numbered`.
    3. Install Fail2Ban: `apt install fail2ban`; copy `/etc/fail2ban/jail.conf` to `jail.local`, set `[sshd] port = <ssh-port>`, and add a Traefik jail pointing at `/var/log/syslog` with appropriate regex.
    4. From an external machine, run `nmap -Pn -p- <vps-ip>`; screenshot or log the output showing only ports `<ssh-port>`, 80, 443 are open and store it under `docs/operations/firewall.md`.
3. [x] **[Manual] Install monitoring & integrity tooling (defer VPN/IPv6)**
    1. Run `apt install unattended-upgrades logrotate clamav clamav-daemon`; enable auto-updates via `dpkg-reconfigure --priority=low unattended-upgrades`.
    2. Update virus definitions (`freshclam`) and add `/etc/cron.weekly/clamav-scan` script that runs `clamscan -r / --log=/var/log/clamav/weekly.log` (or target the uploads volume once Dokploy volumes are in place).
    3. [Deferred until post-launch] IPv6 changes. Document current state and rationale; revisit after cutover if required.
    4. [Deferred until post-launch] VPN enforcement (WireGuard/OpenVPN). Keep as an ops backlog item; not required for demo readiness.

### Phase 2 — Repository & Compose Alignment (Agent tasks; depends on Phase 1 completion)

4. [x] **[Agent] Add Dokploy-specific compose file**
    - Create `infra/docker-compose.dokploy.yml` derived from the production compose stack with:
        - All current runtime services: `db`, `redis`, `backend`, `worker`, `frontend`, and `reverse-proxy` (Caddy). No extra metrics/log shippers in Phase 2.
        - External Dokploy network: attach all services to an external network named `dokploy-network`; avoid host `ports:` bindings and prefer internal-only traffic. Use `expose` for internal ports as needed (e.g., Caddy on `8080`).
        - Healthchecks and startup order: keep MySQL/Redis healthchecks; add a backend `/healthz` healthcheck; wire long-form `depends_on` with `condition: service_healthy` where appropriate.
        - Persistent data: use named volumes for DB/Redis and add `uploads_data` mounted at `/app/app/static/uploads` so user uploads survive redeploys.
        - Parity: ensure parity with prod and double-check dev compose for any services that represent true runtime dependencies; only include the prod set above.
        - Environment: consume envs via `env_file` similarly to prod. Staging vs production isolation will happen by creating two Dokploy “Compose apps” that both use this same file; Docker/Dokploy project names will isolate volumes/secrets per environment. Do not add staging-specific volume suffixes to the file.
        - Validation: use Context7 to confirm Compose best practices (healthchecks, `depends_on` conditions, `networks` external use) align with current recommendations and our pinned toolchain.
5. [x] **[Agent] Add Dokploy-specific Caddyfile (port 8080)**
    - Do not modify the existing `infra/caddy/Caddyfile` (kept for non-Dokploy compose).
    - Add `infra/caddy/Caddyfile.dokploy` that listens on `:8080` HTTP-only (no TLS), retains `/api/*` → `backend:8000`, and defaults to `frontend:80`. Add comments noting TLS is terminated by Dokploy’s Traefik.
    - Wire this file into `infra/docker-compose.dokploy.yml` for the `reverse-proxy` service.
6. [x] **[Agent] Prepare environment scaffolding**
    - Add documented templates `infra/.env.production.template` and `infra/.env.staging.template` (kept out of git once populated) covering DB/Redis/Mail/Turnstile, CORS origins, cookie domain/security, and base URLs.
    - Defaults should point to in-compose hosts (`db`, `redis`), set `AUTH_COOKIE_SECURE=true` for production, and reflect the planned domains (`proficiency-evaluations.online`, `staging.proficiency-evaluations.online`).
    - Ensure frontend `VITE_API_BASE_URL` and backend CORS/UI URLs are consistent per environment.
7. [x] **[Agent] Update infra documentation**
    - Refresh `infra/README.md` to document:
        - The new `infra/docker-compose.dokploy.yml` and how to deploy it via Dokploy (no host ports; attach to `dokploy-network`).
        - Usage of `infra/caddy/Caddyfile.dokploy` and Traefik TLS termination.
        - Two Dokploy apps (production and staging) using the same compose file; isolation via project/app names for volumes/secrets.
        - The `uploads_data` volume persistence for `/app/app/static/uploads`.
        - Environment templates and recommended values per environment.
    - Update `docs/database-schema.md` only if schema commentary requires environment-specific notes (not expected for Phase 2).

### Phase 3 — CI/CD, GHCR, and Cloudflare R2 (Mixed ownership; run after Phase 2)

8. [ ] **[Agent] Align Git branching & CI (staging-first, production-frozen)**
    - Create/protect the `staging` branch; run CI on `staging` + `main` for checks only. Initial deploy automation must target `staging` only.
    - Tagging convention for images: use stable branch aliases (`staging`, `prod`) and an immutable `${{ github.sha }}` tag for each push.
    - Guardrail: protect `main` and keep production deploy jobs disabled (commented or gated) until explicit sign-off.
9. [ ] **[Agent] Implement GHCR build workflow (safe defaults)**
    - Add a workflow that logs into GHCR and builds/pushes images:
        - Backend: `ghcr.io/<owner>/<repo>-backend:{staging|prod|<sha>}`
        - Frontend: `ghcr.io/<owner>/<repo>-frontend:{staging|prod|<sha>}` with correct Vite build args per branch (`VITE_API_BASE_URL`, keys).
    - Use `docker/metadata-action` to generate tags and `docker/build-push-action` to build/push. Cache is optional.
    - Guardrail: enable push + deploy steps for `staging` only; for `main`, allow build/push but keep deploy disabled (no API call, no webhook) until approved.
10. [ ] **[Agent] Trigger Dokploy deploys from CI (staging-only)**
    - After images push, call Dokploy’s deploy API for the staging app so Dokploy pulls fresh tags deterministically.
    - Keep production deploy API step commented/disabled; switch it on only after a separate approval window.
    - Alternative: use Dokploy Git auto-deploy “on push” for `staging` and set `pull_policy: always` on image-based services to force pulls. Keep `main` auto-deploy off.
11. [ ] **[Manual] Provision Cloudflare R2 (uploads + backups)**
    1. In Cloudflare → R2, create buckets for uploads (e.g., `proficiency-uploads`) and backups (e.g., `proficiency-evals-backups`).
    2. Under “Manage R2 API Tokens”, create an API token with “Edit” limited to those buckets; note Access Key ID, Secret, Account ID.
    3. Endpoint URL: `https://<accountid>.r2.cloudflarestorage.com`. Store values in a password manager and ops secrets vault.
    4. Env keys to use later: `R2_ENDPOINT`, `R2_REGION=auto`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_UPLOADS`, `R2_BUCKET_BACKUPS`, `R2_PRESIGN_TTL`.
    5. App integration plan (production only, lean): backend writes to R2 and returns pre‑signed GET URLs for reads; dev/minimal staging remain on local volume storage to keep tests and DX unchanged.

### Phase 4 — Dokploy Configuration, DNS, and Backups (Manual with agent follow-up; depends on Phases 1–3)

Status summary: Production apex domain is live and healthy; Hostinger DNS is in use. Provider/registry wiring, staging app, and backups are pending per the tasks below.

Safety guardrails (do not break production):

-   Do not modify the production compose app or switch its compose file until staging has been validated end-to-end and a separate approval is granted.
-   Do not enable production auto-deploy in CI; keep all deploy steps staging-only.
-   Do not change existing production domains or certificates; only add staging/admin entries.
-   Perform new backup jobs in staging first; apply to production during off-peak hours once verified.

12. [ ] **[Manual] Ensure Hostinger DNS readiness**
    1. In Hostinger → “Domains” → select `proficiency-evaluations.online` → “DNS / Manage DNS”, create/adjust the following records:
        - `@` (A) → `<VPS-IP>`
        - `www` (CNAME) → `proficiency-evaluations.online`
        - `staging` (A) → `<VPS-IP>`
        - `admin` (A) → `<VPS-IP>`
        - Set TTL to 300 seconds where supported; no proxy/CDN required.
          Status: Production apex and `www` are already configured and serving; `staging` and `admin` will be added when those apps are created.
    2. From a local shell, run `dig +short proficiency-evaluations.online`, `dig +short www.proficiency-evaluations.online`, etc., ensuring they resolve to the VPS IP. Save the outputs (or screenshots) in `docs/operations/dns-checks.md`.
13. [ ] **[Manual] Configure Dokploy providers**
    1. Sign in at `https://admin.proficiency-evaluations.online` (Dokploy). Navigate to “Settings” → “Providers” → “GitHub” → “Configure”. Copy the provided public key, add it as a “Deploy Key” with write access in GitHub (`Settings` → `Deploy keys`), then click “Verify connection” in Dokploy.
    2. Under “Registries” → “Add Registry”, choose Docker → enter `ghcr.io`, your GitHub username, and a PAT with `read:packages`. Use “Test connection” to ensure Dokploy can pull from GHCR.
    3. Under “Secrets” → “Add Secret”, create entries for `R2_ENDPOINT`, `R2_REGION`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_UPLOADS`, `R2_BUCKET_BACKUPS`, and `R2_PRESIGN_TTL`. Mark them available to both production and staging apps.
14. [ ] **[Manual] Create Dokploy compose apps**
    1. Production (keep current flow): In Dokploy → “Projects” → “New Docker Compose”, set Name = `proficiency-prod`, Git = GitHub provider, Repository = this repo, Branch = `main`, Path = `/infra`, Compose File = `docker-compose.dokploy.yml`. In “Environment variables”, paste values matching `.env.production` (DATABASE_URL, ALEMBIC_DATABASE_URL, REDIS_URL, SECRET_KEY, MAIL settings, TURNSTILE keys, etc.). Confirm volumes map to `../files/mysql_data` etc. Status: Production app exists and is serving traffic.
    2. Staging (registry mode): Create `proficiency-staging` using the same repo and Branch = `staging`, but set Compose File = `docker-compose.dokploy.registry.yml` (image-based; no host port bindings). Use staging secrets (different DB name/user/pass, Redis DB, mail sandbox credentials, TURNSTILE test keys). Ensure no `ports:` are declared to avoid collisions; use `expose:` where necessary and attach to `dokploy-network`.
15. [ ] **[Manual] Wire domains & TLS**
    1. Under the production compose app → “Domains” → “Add Domain”, set Host = `proficiency-evaluations.online`, Scheme = HTTPS, Container Port = `8080`, Enable Let’s Encrypt, Certificate Resolver = `letsencrypt`. Add a redirect domain for `www.proficiency-evaluations.online` pointing to the same router. Watch Dokploy → “Logs” → “Traefik” to ensure ACME succeeds (look for `Server responded with a certificate`). Status: Production apex (`proficiency-evaluations.online`) is already live and healthy.
    2. In the staging compose app, add Host = `staging.proficiency-evaluations.online`, Container Port = `8080`, HTTPS enabled. Under “Middlewares”, optionally add HTTP Basic Auth with credentials stored as Dokploy secrets so only testers can access.
    3. Confirm `admin.proficiency-evaluations.online` remains configured in Dokploy’s global settings (Settings → General → Domain). Visit each domain in a browser to confirm valid certificates and content routing.
16. [ ] **[Manual] Configure backups & schedules (staging-first)**
    1. In each compose app → “Backups”, enable Volume Backups for `mysql_data*` and `uploads*` (optionally `redis_data*`). Set production frequency to daily with 14‑day retention; staging weekly with 30‑day retention. If Dokploy supports S3 destinations for volume backups, select the R2 destination configured earlier; otherwise keep on‑server snapshots.
    2. Optional offsite logical dump (lean): in “Scheduled Jobs” add a weekly job that creates a gzipped dump and uploads to R2 using AWS CLI. Test this first in staging.
       Example steps (adjust paths/secrets):
        - Dump: `mysqldump --single-transaction --no-tablespaces -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE" | gzip > /tmp/db-$(date +%F).sql.gz`
        - Upload: `aws --endpoint-url "$R2_ENDPOINT" --region auto s3 cp /tmp/db-$(date +%F).sql.gz s3://$R2_BUCKET_BACKUPS/prod/mysql/`
          Ensure the job environment includes `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET_BACKUPS`.
    3. Record each job’s schedule/command in `docs/operations/backups.md`; include quick restore instructions for staging. For production, schedule during off‑peak and monitor load.

### Phase 5 — Verification, Restore Drills, and Runbooks (Agent + Manual; final sign-off)

17. [ ] **[Agent] Validate staging deployment**
    -   After Dokploy deploys staging, run `make ci`, apply migrations, and execute smoke tests (login, evaluation flow, background tasks) using the staging domain/API.
18. [ ] **[Manual] Perform backup + restore drill**
    1. Use `rclone copy r2:proficiency-evals-backups/prod/mysql/<latest-file>.sql.gz.age /tmp/` (or Cloudflare dashboard “Download”) to fetch the most recent prod dump.
    2. Decrypt with `age -d -i ~/.config/age/keys.txt /tmp/<file>.age | gunzip > /tmp/restored.sql`; if `age` is not available, follow the documented GPG fallback.
    3. In staging, run `docker compose -f infra/docker-compose.dokploy.yml exec db mysql -uroot -p"$MYSQL_ROOT_PASSWORD" < /tmp/restored.sql`; then `docker compose ... exec backend alembic upgrade head`.
    4. Hit `https://staging.proficiency-evaluations.online/healthz`, log in with test credentials, and verify key flows. Capture the start/end timestamps and any deviations in `docs/operations/restore-drills.md`.
19. [ ] **[Agent] Publish operational runbooks**
    -   Document the DNS/cutover procedure, rollback steps (including GHCR tag reversion + DB restore), worker-scaling instructions, and secret-rotation playbooks; store them under `docs/operations/**`.
20. [ ] **[Manual] Execute production cutover (when approved)**
    1. Announce downtime and place the existing production environment into maintenance/read-only (e.g., disable new evaluations, display banner).
    2. Run `mysqldump --single-transaction --no-tablespaces -u root -p <prod-db> | gzip > prod-final-$(date +%F-%H%M).sql.gz`, encrypt it (age/gpg), and upload to Cloudflare R2 + local secure storage.
    3. On the Dokploy production stack, restore this dump (`gunzip -c ... | mysql -uroot -p`) and execute `alembic upgrade head`.
    4. Perform smoke tests: `/healthz`, login, evaluation submission, worker job processing. Log each step in the release checklist.
    5. In Cloudflare DNS, update `@` and `www` records to the new VPS IP (ensure DNS-only). After propagation (monitor with `dig`), remove maintenance mode and keep monitoring logs/metrics for at least one hour with the rollback plan ready.

Tasks marked **[Manual]** require direct Hostinger, Cloudflare, or Dokploy console access and must be executed by a human operator following the detailed steps. Tasks marked **[Agent]** can be carried out within the repository by the AI agent once manual prerequisites are complete.

## 10) Hotfix: Dokploy Env Resolution + Backend Boot

Summary of findings (root cause analysis)

-   Compose interpolation: initial errors came from Docker Compose seeing raw Dokploy placeholders. Escaping placeholders as `$${{...}}` in `infra/docker-compose.dokploy.yml` prevents Compose from parsing them and allows Dokploy to render values first (confirmed by successful deploy after change).
-   Backend crash: Pydantic Settings v2 attempts to JSON-decode complex types (e.g., `list[str]`) from environment before model validators run. The `cors_origins` env value was empty/invalid, leading to `JSONDecodeError` and boot failure. Any list/dict-type env set to an empty string will produce the same error. These keys must be valid JSON (e.g., `[]` or `["https://domain"]`) or be omitted.
-   Affected env keys (ensure JSON or omit):
    -   `CORS_ORIGINS` (list of strings)
    -   `AUTH_*_IP_ALLOWLIST` (all allowlist variables)
    -   `AUTH_PIN_VERIFY_LADDER_SECONDS` (list of ints)
-   Redis warning: host kernel `vm.overcommit_memory` is 0. Redis recommends `vm.overcommit_memory=1` to avoid background save issues. This is a host-level sysctl, not container-scoped; set it on the VPS and persist via `/etc/sysctl.conf`.

Hotfix plan (do first, then re-deploy)

1. Validate Dokploy variable rendering [Manual]

-   In Dokploy → Project → Variables and Environment → Variables (Production/Staging), ensure every referenced key exists and is non-empty when required. Avoid creating keys with blank values.
-   For list/dict-like keys, use valid JSON strings:
    -   Production `CORS_ORIGINS`: `["https://proficiency-evaluations.online","https://www.proficiency-evaluations.online"]`
    -   Staging `CORS_ORIGINS`: `["https://staging.proficiency-evaluations.online"]`
    -   All `*_IP_ALLOWLIST`: `[]` unless you need entries.
    -   `AUTH_PIN_VERIFY_LADDER_SECONDS`: `[]` or `[0,5,30,300,1800]` as desired.
-   If a variable is optional and unused, delete the key instead of leaving an empty string.

2. Smoke-check the injected values [Manual]

-   After saving variables, trigger a redeploy. Then in Dokploy → Logs or with a one-off exec, inspect env from the backend container:
    -   `docker compose -f infra/docker-compose.dokploy.yml exec backend env | egrep '^(CORS_ORIGINS|AUTH_.*_IP_ALLOWLIST|AUTH_PIN_VERIFY_LADDER_SECONDS)='`
-   Confirm `CORS_ORIGINS` shows a JSON array string and allowlists show `[]` or valid JSON.

3. Host sysctl for Redis [Manual]

-   On the VPS (as root):
    -   `sysctl -w vm.overcommit_memory=1`
    -   Persist by appending `vm.overcommit_memory = 1` to `/etc/sysctl.conf` and running `sysctl -p` (or reboot).
-   Optionally set `net.core.somaxconn = 1024` to improve Redis connection backlog handling.

4. Redeploy and verify health [Manual]

-   Trigger redeploy in Dokploy. Confirm backend boots and `/healthz` reports 200.
-   Verify logs no longer show `JSONDecodeError` for settings and Redis warning is gone after sysctl change.

5. Documentation hardening [Agent]

-   Update `infra/dokploy-env-strat/README.md` and `infra/README.md` to explicitly state: list/dict envs must be valid JSON; use `[]` for empty lists; do not create empty-string keys. Note behavior for Pydantic Settings v2.
-   Add a short “Env troubleshooting” snippet under `docs/operations/runbooks.md` to check env values and common fixes.

Acceptance for hotfix

-   No Compose variable warnings during deploy; backend container boots without Pydantic Settings errors.
-   Backend `/healthz` is healthy in production and staging; CORS works from the configured origins.
-   Redis warning about memory overcommit no longer appears after sysctl change.

— End of plan (hotfix section). Awaiting approval before executing any hotfix tasks.

— End of plan. Awaiting approval before making any code, infrastructure, or database changes.

### Safe Execution Defaults (Zero‑Risk Principle)

-   Production stays on the existing Dokploy app and `infra/docker-compose.dokploy.yml` until staging is healthy and approved.
-   All new automation and image pulls target staging first; production deploys remain manual/off by default.
-   DNS changes only add staging/admin records; no edits to existing production records.
-   Backups and new jobs are introduced in staging first and applied to production during off‑peak windows.
