# Security Audit Report & Remediation Plan

**Date:** January 5, 2026  
**Status:** Critical Issues Identified  
**Auditor:** Gemini CLI Agent

## Executive Summary

An intensive security analysis of the `lockin-proficiency-faculty-evaluation` repository has identified **multiple critical security vulnerabilities**, primarily involving exposed credentials in configuration files and source code. If this repository were to be made public in its current state, attackers would gain immediate administrative access, the ability to impersonate users, and control over external service quotas (Google Cloud, Gmail).

This document details every identified flaw, explains the specific risk, and provides concrete, copy-pasteable steps for remediation.

---

## 1. Critical Severity: Exposed Secrets in Configuration

### Finding
The `.env.docker` files, which are intended for local Docker environments but are committed to the repository, contain valid, high-value production secrets.

*   **Location:** `apps/backend/.env.docker`
    *   `SECRET_KEY`: `c6cc60351...` (Used for signing session cookies)
    *   `MAIL_PASSWORD`: `uqpdzjnudxolkkjt` (Valid Gmail App Password)
    *   `GEMINI_API_KEY`: `AIzaSyAg...` (Valid Google Cloud API Key)
    *   `TURNSTILE_SECRET_KEY`: `0x4AAAA...` (Cloudflare Secret)

### Risk
*   **Session Hijacking:** With the `SECRET_KEY`, an attacker can forge session cookies to log in as any user, including Super Admins.
*   **Data Exfiltration / Phishing:** The `MAIL_PASSWORD` allows sending emails as `proficiency.uclm@gmail.com`. Attackers could reset passwords or send phishing emails to your users from your official address.
*   **Financial Loss:** The `GEMINI_API_KEY` is a paid Google Cloud resource. Attackers can exhaust your quota or run up significant bills.

### Remediation Steps

#### Step 1: Revoke Credentials Immediately
You must assume these keys are compromised.
1.  **Google Cloud:** Go to the Google Cloud Console > Credentials. Delete the exposed API key and generate a new one.
2.  **Gmail:** Log in to the Google Account > Security > 2-Step Verification > App Passwords. Delete the "Proficiency" app password.
3.  **Cloudflare:** Rotate the Turnstile Secret Key in the Cloudflare Dashboard.

#### Step 2: Sanitize the Files
Replace the real values with safe placeholders in `apps/backend/.env.docker` and `apps/frontend/.env.docker`.

```bash
# Example of safe content for apps/backend/.env.docker
SECRET_KEY=change-me-locally
MAIL_PASSWORD=
GEMINI_API_KEY=
TURNSTILE_SECRET_KEY=
```

#### Step 3: Remove from History (Optional but Recommended)
If this repo was public or shared, the secrets are in the Git history. You should use `git filter-repo` or BFG Repo-Cleaner to scrub them, or flatten the repository if it's new.

---

## 2. Critical Severity: Hardcoded Passwords in Seed Data

### Finding
The database seed script contains hardcoded, plaintext passwords for all initial user roles.

*   **Location:** `apps/backend/app/db/seeds/uclm.py`
*   **Example:** `password='Sup3rAdmin!'`

### Risk
If this seed file is run in production (a common practice to initialize apps), known default passwords will exist for high-privilege accounts. Attackers scanning for these defaults can take over the system immediately.

### Remediation Steps

Modify `apps/backend/app/db/seeds/uclm.py` to use environment variables or randomized values.

**Recommended Change:**

```python
import os
import secrets

# ... inside the user definition ...
password = os.getenv("SEED_SUPER_ADMIN_PASSWORD") or secrets.token_urlsafe(16)
print(f"Generated Super Admin Password: {password}")
```

This ensures that even if you forget to set a password, a secure one is generated and printed to the logs (which you can read once), rather than a widely known default being baked in.

---

## 3. High Severity: Docker Container Running as Root

### Finding
The backend Docker image runs the application as the `root` user.

*   **Location:** `apps/backend/Dockerfile`
*   **Code:** The file lacks a `USER` instruction, defaulting to root.

### Risk
**Container Breakout:** If an attacker finds a Remote Code Execution (RCE) vulnerability in your Python code (e.g., via a malicious file upload or dependency vulnerability), they execute code as `root` inside the container. This makes it trivial to escape the container, modify the host filesystem, or access other containers on the same network.

### Remediation Steps

Update `apps/backend/Dockerfile` to create a non-privileged user.

**Add this before the `COPY . .` steps:**

```dockerfile
# Create a non-root user
RUN addgroup --system proficiency && adduser --system --group proficiency

# ... existing COPY and RUN steps ...

# Chown the app directory
RUN chown -R proficiency:proficiency /app

# Switch to non-root user
USER proficiency

# Run the application
CMD ["gunicorn", ...]
```

---

## 4. Medium Severity: Weak Default Configuration

### Finding
The `.env.example` and `config.py` files suggest or default to weak values like `SECRET_KEY=change-me`.

*   **Location:** `apps/backend/app/core/config.py`

### Risk
Developers or automated deployment scripts might use these defaults in production, leaving the app vulnerable to session forgery.

### Remediation Steps

Enforce a crash at startup if secrets are weak in production.

**Update `apps/backend/app/core/config.py`:**

```python
# Inside Settings class validator
@field_validator("secret_key")
def validate_secret_key(cls, v, info):
    if v == "change-me" and info.data.get("environment") == "production":
        raise ValueError("SECRET_KEY must be changed in production!")
    return v
```

---

## 5. High Severity: Potential SQL Injection Vector

### Finding
A script uses f-strings to construct SQL queries.

*   **Location:** `apps/backend/scripts/geo_verify.py`
*   **Code:** `conn.execute(text(f'SELECT COUNT(*) FROM {table}'))`

### Risk
While `table` comes from a predefined list in this specific script, this pattern is dangerous. If this code is copied or adapted to take user input for the table name, it becomes a direct SQL Injection vulnerability.

### Remediation Steps

Always use SQLAlchemy's metadata or safe interpolation for identifiers, or strictly validate against an allowlist if dynamic table names are absolutely necessary.

```python
# Safer approach using SQLAlchemy inspection
from sqlalchemy import inspect
inspector = inspect(engine)
if table not in inspector.get_table_names():
    raise ValueError("Invalid table name")
```

---

## 6. Medium Severity: Missing Security Headers (Frontend)

### Finding
The Nginx configuration for the frontend is minimal and lacks security headers.

*   **Location:** `apps/frontend/Dockerfile`

### Risk
*   **Clickjacking:** Without `X-Frame-Options` or `Content-Security-Policy`, your site can be embedded in an iframe on a malicious site to trick users into clicking buttons (e.g., "Delete Account").
*   **MIME Sniffing:** Without `X-Content-Type-Options: nosniff`, browsers might execute a malicious text file as JavaScript.

### Remediation Steps

Update the `NGINX_CONF` section in `apps/frontend/Dockerfile` to include standard hardening headers:

```nginx
server {
    listen 80;
    # ... existing config ...

    # Security Headers
    add_header X-Frame-Options "DENY";
    add_header X-Content-Type-Options "nosniff";
    add_header Referrer-Policy "strict-origin-when-cross-origin";
    add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline';";
    
    # ... location blocks ...
}
```

---

## Summary of Action Items

1.  **[IMMEDIATE]** Revoke Google API Key, Gmail App Password, and Cloudflare Secret.
2.  **[IMMEDIATE]** Wipe secrets from `.env.docker` files.
3.  **[HIGH]** Rewrite `apps/backend/app/db/seeds/uclm.py` to remove passwords.
4.  **[HIGH]** Update `apps/backend/Dockerfile` to run as a non-root user.
5.  **[MEDIUM]** Add security headers to `apps/frontend/Dockerfile`.
6.  **[MEDIUM]** Add validation to `config.py` to reject weak keys in production.
