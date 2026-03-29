# Quickstart — Auth, RBAC, and Password Reset

Created: 2025-10-23 | Branch: 003-tenant-auth-rbac

## Prerequisites

-   Python 3.12.10, Node 24.12.0+
-   MySQL 8, Redis 7
-   Env files copied as per README (`apps/backend/.env`, `apps/frontend/.env`, `infra/.env` for Docker)

## 1) Install and run

-   make setup
-   Dev (local):
    -   make migrate
    -   make dev-backend
    -   make dev-frontend
-   Dev (Docker):
    -   make up
    -   make migrate-dc
-   Always run `make migrate` (or `make migrate-dc` when using Docker) before exercising auth flows to ensure the latest revisions are applied.

## 2) Seed UCLM tenant + users

-   Apply Alembic revision that seeds:
    -   University of Cebu: Lapu-Lapu and Mandaue (UCLM)
    -   Registration request with address: A. C. Cortes Avenue, Mandaue City, Philippines, 6014
-   12 users: 4 students, 3 faculty, 3 department heads, 1 university admin, 1 super admin
    -   Unique username/email per user; salted password hashes; 6-digit PIN for admin and super admin

### Seeded credentials (development only)

| Role             | Name                     | Username                | Email                             | Password             | PIN      |
| ---------------- | ------------------------ | ----------------------- | --------------------------------- | -------------------- | -------- |
| Student          | Maria Santos             | `uclm.maria.santos`     | `maria.santos@uclm.edu.ph`        | `Passw0rd!`          | —        |
| Student          | Jose Dela Cruz           | `uclm.jose.cruz`        | `jose.cruz@uclm.edu.ph`           | `StudyHard9!`        | —        |
| Student          | Angela Reyes             | `uclm.angela.reyes`     | `angela.reyes@uclm.edu.ph`        | `LearnMore8#`        | —        |
| Student          | Jimarnie Parro Branzuela | `uclm-23210792`         | `jimarnie.branzuela@gmail.com`    | `062119@proficiency` | —        |
| Student          | Judy Lou Cortes          | `uclm-23232457`         | `judyloucortes@gmail.com`         | `@Bangtan143`        | —        |
| Student          | Chad Michael Sira        | `uclm-23236896`         | `chadsira321@gmail.com`           | `Nabi13$`            | —        |
| Student          | Francis Merc Barluado    | `uclm-23213119`         | `fmbarluado25@gmail.com`          | `Mercthegreat25!`    | —        |
| Student          | Jean Louise Castillote   | `uclm-24240681`         | `castillote.jeanlouise@yahoo.com` | `jnlscstllt@0621`    | —        |
| Student          | Ethanael Kelsen Tan      | `uclm-23226673`         | `ethk3250@gmail.com`              | `ethan@1234`         | —        |
| Faculty          | Luis Ramirez             | `uclm.luis.ramirez`     | `luis.ramirez@uclm.edu.ph`        | `Teach3rs!`          | —        |
| Faculty          | Patricia Gomez           | `uclm.patricia.gomez`   | `patricia.gomez@uclm.edu.ph`      | `Faculty#7`          | —        |
| Faculty          | Ramon Villanueva         | `uclm.ramon.villanueva` | `ramon.villanueva@uclm.edu.ph`    | `Guid3ance!`         | —        |
| Dept. Head       | Carmen Flores            | `uclm.carmen.flores`    | `carmen.flores@uclm.edu.ph`       | `LeadTeam6!`         | —        |
| Dept. Head       | Eduardo Perez            | `uclm.eduardo.perez`    | `eduardo.perez@uclm.edu.ph`       | `Headship8@`         | —        |
| Dept. Head       | Noemi Castillo           | `uclm.noemi.castillo`   | `noemi.castillo@uclm.edu.ph`      | `DeptLead9!`         | —        |
| University Admin | Helen Bautista           | `uclm.helen.bautista`   | `helen.bautista@uclm.edu.ph`      | `AdminWork7!`        | `482915` |
| Super Admin      | Victor Delgado           | `uclm.victor.delgado`   | `victor.delgado@uclm.edu.ph`      | `Sup3rAdmin!`        | `907531` |

#### Additional seeded user (no-email onboarding)

| Role    | Name                       | Username        | Email | Password        | PIN |
| ------- | -------------------------- | --------------- | ----- | --------------- | --- |
| Student | Jim Louise Parro Branzuela | `uclm-25218181` | —     | `uclm-25218181` | —   |

## 3) Configure mail

-   In `apps/backend/.env`, set SMTP values for fastapi-mail: `MAIL_SERVER`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM`, `MAIL_TLS`
-   For local testing, a sandbox provider (e.g., Mailtrap) or a dev SMTP relay is recommended.

## 4) Test flows (manual)

-   Standard login: visit `/login`, submit seeded student/faculty/department head. Expect role-based dashboard redirect. “Remember me” persists up to 30 days across browser restarts; otherwise a sliding 24-hour refresh cookie keeps the user signed in while the tab remains open, and the session ends when all browser windows close.
-   Elevated login: submit admin/super admin credentials. Expect PIN modal; verify PIN; session created after correct PIN.
-   Forgot password: visit `/forgot-password` and submit email. Expect neutral confirmation. Check inbox for reset link if rate limits allow (Jimarnie Parro Branzuela is a fresh student account for exercises).
-   Reset password: follow email link to reset view. Submit compliant password (8–16 chars, letter+number+symbol) different from current. Expect redirect to login and all sessions invalidated.

## 5) API contract

-   See specs/003-tenant-auth-rbac/contracts/openapi.yaml

## 6) Rate limiting configuration

-   Login: `AUTH_LOGIN_RATE_LIMIT` (default `10/minute`)
-   Forgot password: `AUTH_FORGOT_PASSWORD_RATE_LIMIT` (default `5/minute`)
-   PIN verify: `AUTH_PIN_VERIFY_RATE_LIMIT` (default `10/minute`)
-   Global fallback: `RATE_LIMIT` (default `100/minute`)

## 7) Session + throttling knobs

-   Session cookies:
    -   `AUTH_ACCESS_SESSION_TTL_SECONDS` = short-lived auth cookie TTL (default 600 seconds)
    -   `AUTH_SESSION_REFRESH_TTL_SECONDS` = refresh cookie TTL for non-remember sessions (default 24 hours)
    -   `AUTH_PERSISTENT_SESSION_TTL_SECONDS` = remember-me refresh cookie duration (default 30 days)
    -   `AUTH_LEGACY_COOKIE_GRACE_SECONDS` = legacy JWT grace window (default 7 days) while rolling out Redis sessions
-   Login throttling (per `.env`):
    -   `AUTH_LOGIN_USERNAME_WINDOW_SECONDS` / `AUTH_LOGIN_USERNAME_THRESHOLD` (default 5 attempts / 5 minutes)
    -   `AUTH_LOGIN_IP_WINDOW_SECONDS` / `AUTH_LOGIN_IP_THRESHOLD` (default 20 attempts / 5 minutes)
    -   `AUTH_LOGIN_DELAY_BASE_SECONDS` / `AUTH_LOGIN_DELAY_CAP_SECONDS` (default 15s base, 900s cap)
    -   `AUTH_LOGIN_LOCK_THRESHOLD` / `AUTH_LOGIN_LOCK_DURATION_SECONDS` (default 25 failures triggers 30-minute lock)

## Notes

-   Neutral copy and rate limiting apply; throttling ladder uses a rolling 60-minute window with a 24-hour safety ceiling.
-   Password reset invalidates all sessions using the `token_version` strategy.
-   Auth cookies are HttpOnly, Secure, SameSite=Lax. Configure `AUTH_COOKIE_SECURE=false` in local `.env` files when running without HTTPS.
