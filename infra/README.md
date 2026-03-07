# Infra Notes

## Alembic Migrations into the VPS/Deployment/Production

sudo docker exec -it <backend-container-name> /opt/venv/bin/alembic -c /app/alembic.ini upgrade head

## VPS Security Baseline: Harden SSH Access (Ubuntu 24.04 + Hostinger)

Follow these steps before any deployment. Keep the Hostinger web console session open until you verify login works on the new SSH port.

Prerequisites

-   Admin user: `proficiency-deploy`
-   New SSH port: `22222`
-   Your local public key ready (e.g., `~/.ssh/id_ed25519.pub`)

1. Create admin user and grant sudo

-   `adduser proficiency-deploy`
-   `usermod -aG sudo proficiency-deploy`
-   Verify: `id proficiency-deploy` (should include `sudo`)

2. Install SSH key for the user (strict permissions required)

-   `install -d -m 700 -o proficiency-deploy -g proficiency-deploy /home/proficiency-deploy/.ssh`
-   `install -m 600 -o proficiency-deploy -g proficiency-deploy /dev/null /home/proficiency-deploy/.ssh/authorized_keys`
-   Paste your public key: `nano /home/proficiency-deploy/.ssh/authorized_keys` (one line)
-   Verify perms: `.ssh` is `700`, `authorized_keys` is `600`

3. Server-side SSH settings (drop-in)

-   `nano /etc/ssh/sshd_config.d/99-proficiency-hardening.conf`
-   Add (transitional):
    -   `Port 22222`
    -   `PermitRootLogin no`
    -   `PasswordAuthentication yes`
    -   `KbdInteractiveAuthentication yes`
    -   `PubkeyAuthentication yes`
    -   `AllowUsers proficiency-deploy`
    -   `ChallengeResponseAuthentication no`
    -   `UseDNS no`
-   Validate and reload: `sshd -t && systemctl reload ssh`

4. Handle systemd socket activation (bind the new port)

-   Edit socket override: `systemctl edit ssh.socket`
-   Paste in the editable area:
    -   `[Socket]`
    -   `ListenStream=`
    -   `ListenStream=0.0.0.0:22222`
    -   `ListenStream=[::]:22222`
-   Apply: `systemctl daemon-reload && systemctl restart ssh.socket && systemctl restart ssh`
-   Verify listener: `ss -ltnp | egrep '(:22|:22222)'` (should show 22222)

5. Test from your machine

-   `ssh -p 22222 proficiency-deploy@<VPS-IP>`
-   If refused, ensure Hostinger firewall allows TCP 22222; verify permissions and key content.

6. Lock down authentication (final)

-   Edit `/etc/ssh/sshd_config.d/99-proficiency-hardening.conf` and set:
    -   `PasswordAuthentication no`
    -   `KbdInteractiveAuthentication no`
-   Keep: `PermitRootLogin no`, `AllowUsers proficiency-deploy`, `PubkeyAuthentication yes`, `Port 22222`
-   Apply: `sshd -t && systemctl reload ssh`

7. Optional: remove port 22 if you temporarily left it open

-   If you enabled both ports during testing, revert the socket override to only 22222 (keep the same lines as step 4 but without any 22 entries), then restart `ssh.socket` and `ssh`.

8. Sanity checks

-   Effective settings: `sshd -T | egrep '^(port|permitrootlogin|passwordauthentication|pubkeyauthentication|kbdinteractiveauthentication|allowusers) '`
-   Listeners: `ss -ltnp | egrep '(:22|:22222)'` → only 22222
-   Root SSH must fail; `proficiency-deploy` must succeed via key.

Document the final state for ops:

-   Socket override: `/etc/systemd/system/ssh.socket.d/override.conf`
-   SSH drop-in: `/etc/ssh/sshd_config.d/99-proficiency-hardening.conf`

## VPS Security Baseline: Hostinger Firewall + UFW + Fail2Ban

Goal

-   Allow inbound only on TCP `22222` (SSH), `80` (HTTP), `443` (HTTPS). Deny everything else.
-   Enforce SSH brute-force protection via Fail2Ban on port `22222`.

Safety checklist

-   Confirm you can SSH as `proficiency-deploy` on port `22222` before changes.
-   Keep the Hostinger web console open while applying rules.

1. Hostinger Firewall (panel)

-   Hostinger → VPS → Firewall
-   Remove any broad/default rules and port `22` if present.
-   Add inbound allow rules: `TCP 22222`, `TCP 80`, `TCP 443`.
-   Save/apply and wait 1–2 minutes.
-   Optional quick check from your machine: `nc -zv <VPS-IP> 22222 80 443` (should succeed).

2. UFW baseline (on the VPS)

-   Install if missing: `sudo apt update && sudo apt install -y ufw`
-   If UFW is already active, pre-allow ports first: `sudo ufw allow 22222/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp`
-   Clean slate (optional): `sudo ufw --force reset`
-   Defaults: `sudo ufw default deny incoming && sudo ufw default allow outgoing`
-   Allow rules: `sudo ufw allow 22222/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp`
-   Enable: `sudo ufw enable`
-   Verify: `sudo ufw status verbose` (expect: deny incoming, allow outgoing; rules only for 22222/80/443)
-   Notes: Do not use the `OpenSSH` profile (targets port 22). If you later disable IPv6, set `/etc/ufw/ufw.conf` `IPV6=no` then `sudo ufw reload`.

3. Fail2Ban for SSH (port 22222)

-   Install/start: `sudo apt install -y fail2ban && sudo systemctl enable --now fail2ban`
-   Create jail: `sudo nano /etc/fail2ban/jail.d/sshd.local`
-   Paste (single `ignoreip` line; add your public IP with `/32` if you want to whitelist it):
    [sshd]
    enabled = true
    port = 22222
    filter = sshd
    backend = systemd
    banaction = ufw
    maxretry = 5
    findtime = 10m
    bantime = 1h
    ignoreip = 127.0.0.1/8 ::1 YOUR.IPV4/32
-   Apply and validate:
    -   `sudo fail2ban-client -t` (should end with OK)
    -   `sudo systemctl restart fail2ban`
    -   `sudo fail2ban-client ping` (expect “pong”)
    -   `sudo fail2ban-client status sshd` (port 22222, action ufw)
-   Optional recidive jail (repeat offenders):
    -   `sudo nano /etc/fail2ban/jail.d/recidive.local`
    -   Paste:
        [recidive]
        enabled = true
        logpath = /var/log/fail2ban.log
        bantime = 1w
        findtime = 1d
        maxretry = 10
        banaction = ufw
    -   `sudo systemctl restart fail2ban`

4. External verification (from your machine)

-   Full scan: `nmap -Pn -p- <VPS-IP> --reason`
-   Expect only ports `22222/tcp`, `80/tcp`, `443/tcp` open; everything else closed/filtered.
-   Optional: save output in `docs/operations/firewall.md` with timestamp.

Troubleshooting

-   Dokploy UI unreachable: ensure Hostinger firewall and UFW both allow `80/443`; check listeners with `ss -ltnp | egrep '(:80|:443)'`; confirm containers with `docker ps`.
-   SSH locked out: use console; run `sudo ufw allow 22222/tcp && sudo ufw reload`.
-   Fail2Ban socket error: validate config `sudo fail2ban-client -t`; check logs `sudo journalctl -u fail2ban -n 100 --no-pager`; restart service.
-   Unban yourself: `sudo fail2ban-client set sshd unbanip YOUR.IP`.

## Monitoring & Integrity (Unattended upgrades, logrotate, ClamAV)

Unattended security updates

-   Install/ensure: `sudo apt update && sudo apt install -y unattended-upgrades`
-   Enable: `sudo dpkg-reconfigure --priority=low unattended-upgrades`
-   Verify config:
    -   `/etc/apt/apt.conf.d/20auto-upgrades` has:
        -   `APT::Periodic::Update-Package-Lists "1";`
        -   `APT::Periodic::Unattended-Upgrade "1";`
    -   `/etc/apt/apt.conf.d/50unattended-upgrades` sets:
        -   `Unattended-Upgrade::Automatic-Reboot "false";`
-   Check timers: `systemctl list-timers '*apt*'`

Log rotation sanity

-   Ensure installed: `dpkg -l logrotate | grep ^ii || sudo apt install -y logrotate`
-   Dry-run: `sudo logrotate -d /etc/logrotate.conf`
-   Optional: persistent journald logs via `/etc/systemd/journald.conf` → `Storage=persistent`, then `sudo systemctl restart systemd-journald`.

ClamAV weekly scan (lightweight)

-   Install: `sudo apt install -y clamav clamav-daemon`
-   Seed DB: `sudo systemctl stop clamav-freshclam || true && sudo freshclam && sudo systemctl enable --now clamav-freshclam`
-   Create log dir: `sudo install -d -m 755 /var/log/clamav`
-   Weekly cron: create `/etc/cron.weekly/clamav-scan` (executable) with:
    ```sh
    #!/bin/sh
    set -eu
    LOGDIR=/var/log/clamav
    LOGFILE="$LOGDIR/weekly.log"
    mkdir -p "$LOGDIR"
    nice -n 10 ionice -c2 -n7 \
      clamscan -r / \
        --infected -i \
        --exclude-dir='^/proc' \
        --exclude-dir='^/sys' \
        --exclude-dir='^/dev' \
        --exclude-dir='^/run' \
        --exclude-dir='^/var/lib/docker' \
        --max-filesize=200M \
        --max-scansize=400M \
        --log="$LOGFILE" || true
    ```
-   Rotate only the weekly scan log to avoid duplicates with package-provided rules:
    -   Create `/etc/logrotate.d/clamav-scan` with:
        ```
        /var/log/clamav/weekly.log {
          weekly
          rotate 8
          compress
          delaycompress
          missingok
          notifempty
          create 0640 root adm
        }
        ```
-   Validate: `sudo /etc/cron.weekly/clamav-scan` then `sudo tail -n 50 /var/log/clamav/weekly.log`
-   Later, target only your uploads volume once Dokploy volumes exist for faster scans.

## Environment files

Copy `infra/.env.example` to `infra/.env` and fill in:

-   `MYSQL_ROOT_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`
-   `REDIS_PASSWORD` (required; Redis will refuse connections without it)

These values are read automatically by both compose files. Never commit the real `.env`.

## Services

-   Build images whenever dependencies change: `make build` (dev) / `make prod-build` (prod).
-   Start the stack using the existing images: `make up` (dev) / `make prod-up` (prod).

-   `db`: custom MySQL 8.4.6 image that installs `tzdata` and preloads timezone tables.
-   `redis`: Redis 7.4.2 with append-only persistence and `requirepass` enforced.
-   `backend`: FastAPI app running via Uvicorn (dev) / Gunicorn (prod).
-   `worker`: RQ worker sharing the backend codebase and configuration.
-   `frontend`: Vite dev server (dev) or static build served by Nginx (prod).
-   `reverse-proxy`: Caddy (prod) for TLS termination and routing.

## Redis access

Authenticate with the password from `infra/.env`:

```bash
docker compose -f infra/docker-compose.dev.yml exec redis \
  redis-cli -a "$REDIS_PASSWORD"
```

Keep the same `REDIS_PASSWORD` in `apps/backend/.env` / `.env.docker`. Docker Compose now derives a full `REDIS_URL` for the backend and worker services (`redis://:password@redis:6379/db`); if you run either service outside Compose, set the matching DSN manually.

## Workers

-   Logs: `make logs-worker`
-   Scale: `docker compose -f infra/docker-compose.dev.yml up -d --scale worker=2`
-   Manual run: `docker compose ... exec worker rq worker default`

Define queues in application code (defaults to `default`).

Quick smoke test:

```bash
docker compose -f infra/docker-compose.dev.yml exec backend \
  bash -lc 'python - <<"PY"\nfrom rq import Queue\nfrom redis import Redis\nfrom app.core.config import settings\n\nredis = Redis.from_url(settings.redis_dsn)\nQueue().enqueue(lambda: "worker ok")\nprint("Enqueued job")\nPY'
```

Then watch `make logs-worker` for the job completion message.

## Deployment tips

-   Use a separate `.env.prod` or secrets manager for production credentials.
-   Rotate `REDIS_PASSWORD` and database credentials before going live.
-   Adjust Caddy config (`infra/caddy/Caddyfile`) with your domain and TLS settings.
-   Consider enabling Redis persistence/aof rewrite tuning for production workloads.

## Dokploy deployment stack

Dokploy runs the production and staging environments from the shared compose definition at `infra/docker-compose.dokploy.yml`. The file mirrors the production stack (MySQL, Redis, backend API, worker, frontend, and Caddy) but applies the following Dokploy-specific rules:

-   **Network** — All services join an external network named `dokploy-network`. Create it once on the VPS (`docker network create dokploy-network`) and Dokploy will attach each application automatically. No `ports:` bindings are declared; Traefik proxies traffic internally.
-   **Healthchecks & startup order** — MySQL/Redis retain their existing healthchecks, while the backend and frontend now expose health endpoints so Caddy waits for healthy services (`depends_on` uses `condition: service_healthy`).
-   **Uploads persistence** — The backend mounts the `uploads_data` volume at `/app/app/static/uploads`, ensuring profile images and registration documents survive redeploys. Dokploy will snapshot this volume alongside `mysql_data`, `redis_data`, `caddy_data`, and `caddy_config`.
-   **Caddy** — Dokploy relies on `infra/caddy/Caddyfile.dokploy`, which listens on `:8080` (HTTP only) and proxies `/api/*` to the backend while forwarding all other routes to the frontend Nginx container. Traefik terminates TLS at the edge, so certificates stay managed by Dokploy.
-   **Environment management** — Place production secrets in a copy of `infra/.env.production.template` and staging secrets in `infra/.env.staging.template`. Upload those values into Dokploy’s secret manager (or mount them as project env files) so both compose apps can reuse the same template without committing secrets.
-   **Environment isolation** — Create two Dokploy “Compose apps” (production and staging) that both reference `infra/docker-compose.dokploy.yml`. Dokploy assigns unique project names per app, so volumes/secrets remain isolated even though the compose file is shared.

When running the compose file manually (e.g., for preflight tests on the VPS), remember to provide the correct `.env` file:

```bash
docker compose \
  -f infra/docker-compose.dokploy.yml \
  --env-file infra/.env.production \
  up -d
```

Use the staging template for `staging.proficiency-evaluations.online` (CORS origins, cookie domain, Turnstile keys, etc.) and the production template for the apex + www domains. Both templates default to the in-cluster hosts (`db`, `redis`) for DSNs.
