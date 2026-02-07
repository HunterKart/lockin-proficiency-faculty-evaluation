# **Proficiency: A Sentiment-Analysis Driven Faculty Feedback System for Smarter Educational Assessment**

## Overview

-   Proficiency is a web-based faculty evaluation system for universities that collects, analyzes, and reports on teaching performance.
-   It is not an LMS or enrollment portal; it focuses on evaluations while including only the minimal adjacent elements needed to support evaluation workflows.
-   Roles: Students (primary evaluators), Faculty, Department Heads (secondary evaluators), Admins, and Super Admins.
-   Outcomes: clear dashboards, time-series trends, and actionable insights derived from quantitative scores and qualitative feedback.
-   Multi-tenant by design; initial deployments target a single institution. See Architecture for data model details supporting future multi-tenancy.

---

## Developer Environment Setup

For detailed, step-by-step instructions on setting up your development environment on Windows (with or without WSL2) and macOS, see [DEVELOPER-SETUP.md](DEVELOPER-SETUP.md).

## **Core Features**

### **1. Dynamic Evaluation Forms & Templating**

Inspired by the flexibility of tools like Google Forms, this feature provides University Admins with a comprehensive, step-by-step workflow for managing evaluation form templates.

-   **Form Creation/Editing Workflow:**

    -   **Step 1: Define Metadata:** Start by setting the template's name, an intended evaluator label (e.g., "For Students," "For Department Heads") to guide future assignments, and the Likert-scale to be used (4-point, 5-point, or 7-point).
    -   **Step 2: Build the Form:**
        -   **Criteria & Weighting:** Structure the evaluation by defining high-level criteria and assigning each a decimal weight. A non-blocking validator provides real-time feedback to help ensure the total weight sums to 100%; this basically refers to when an admin tries to click proceed but the weight doesn't properly equate to a 100, it will warn them and have them correct it, no sort of auto-adjusting mechanism will be in place as that was proven to be annoying and difficult by the stakeholders.
        -   **Quantitative Questions:** Add Likert-scale questions under each criterion. These are required by default, but their status can be toggled.
        -   **Qualitative Questions:** Include up to five optional, open-ended questions for general feedback, which are always placed at the end of the form.
    -   **Step 3: Preview:** Review the complete form exactly as an evaluator will see it, allowing for final checks before saving.
    -   **Step 4: Save & Confirm:** Upon saving, a confirmation modal appears. Confirming creates the template. The editing process follows the same workflow with pre-filled data.

-   **Template Lifecycle & Management:**
    -   **Status: `draft` vs. `active`:**
        -   A template is automatically saved as a `draft` if it's incomplete or abandoned.
        -   It transitions to `active` only when it meets all validation rules: required metadata is present, criteria weights sum to 100, and each criterion has at least three Likert-type questions; open-ended questions are again not required at default so its not part of the validation rules to make a form `active`.
        -   Editing an `active` template automatically reverts its status to `draft` until it is re-validated and saved.
    -   **Archival (Soft Deletion):**
        -   Admins can archive templates they no longer need. This sets the template's status to `archived` and moves it from the main list to a separate "Archived" view.
        -   To prevent accidental archival, the system requires a confirmation action similar to GitHub, where the admin must type the template's name to confirm the action (e.g., `UCLM/name-of-evaluation-form-template/delete`).
    -   **Safeguards:** Templates are locked from editing or archival once they are "assigned" to an active evaluation period, ensuring the integrity of in-progress evaluations. However, there will be a way for admins to be able to edit evaluation forms that are assigned or have the `assigned` status but that is completely different and will involve a more destructive and more strict process.

### **2. Secure Submissions & Data Integrity**

This feature focuses on creating a secure and user-friendly evaluation submission process, incorporating automated checks to enhance the quality and integrity of the feedback data.

-   **Secure & Private by Design:**

    -   The submission process is engineered to protect evaluator anonymity, addressing concerns about privacy and traceability.
    -   **Role-Based Access:** Students can only evaluate their assigned faculty for the current term, and Department Heads can only evaluate faculty within their department, ensuring evaluations are relevant and contained.
    -   **Evaluation History:** Evaluators can access a dedicated page to view their past submissions in a tabular format. They can expand each entry to see their historical data displayed in the context of the original evaluation form.

-   **Real-time Quality Nudges (Client-Side):**

    -   **Low-Effort Rating Nudge:** The system monitors for low-variance responses (e.g., all '5's or all '1's) in real-time. A gentle, dismissible toast notification nudges the evaluator to provide more thoughtful ratings, without blocking submission.
    -   **Submission Speed Warning:** A timer tracks the completion duration. Unusually fast submissions are softly flagged (non-blocking) for potential administrative review.

-   **Automated Integrity Checks (Server-Side):**
    -   **Low-Confidence Flag:** After submission, an automated check flags evaluations for review if they meet a dual-criteria: (1) the variance of quantitative scores is zero, **AND** (2) no qualitative feedback is provided in any of the open-ended questions.
    -   **Recycled Content Detection:** The system flags evaluations that appear to contain duplicated content across open-ended questions, helping to identify disengaged submissions.
    -   **Tuned for Accuracy:** Both server-side checks are designed with adjustable thresholds to minimize false positives and ensure that only genuinely low-quality submissions are flagged.

### **3. Analysis Pipeline**

This core feature orchestrates the asynchronous and hybrid processing of evaluation data, combining real-time and batch processing to ensure performance and stability under varying traffic loads.
**How it runs (concise):** real-time updates target p95 ≤ **1.5s**; an **hourly** batch job recomputes aggregates; automatic cutover to batch-first occurs when **queue depth > 500**, **ingest > 5 req/s**, or **p95 > 1.5s for 5 minutes**.

**Data rules (apply to all layers):**

-   **Cohort / window:** All statistics are computed **per department, per term**.
-   **Minimum data:** Publish only if a faculty–term has **≥ 12** submissions; compute a per-question stat only if that question has **≥ 8** answers.
-   **Likert scales:** We accept **4-point, 5-point (default), and 7-point** scales. Before any calculations, we **linearly rescale** all responses to a **1–5** range (so results are comparable). Reverse-coded items are flipped during preprocessing.
-   **Missing data:** If a question has missing values but **n ≥ 5** for that question, we fill with the **per-question median** for that (faculty, course, term); otherwise we drop that item from that submission.
-   **Low-effort responses:** We drop obvious straight-lining and very fast completions based on simple thresholds.
-   **Languages:** Qualitative analysis supports **English, Filipino/Tagalog, and Cebuano**. Unsupported languages are stored but **excluded from qualitative scoring**.

---

-   **1. Quantitative Analysis:**

    -   **Focus:** Likert-type responses from evaluation submissions (rescaled to 1–5 first).
    -   **Question-Level Analysis:** For each Likert question, compute the **median** across all valid submissions for the given faculty member in the current term.
    -   **Criterion-Level Analysis:** For each criterion, compute the **mean of those question-level medians**.
    -   **Overall Quantitative Score:** Use the **policy-defined criterion weights** (which sum to 1) to compute a **weighted mean** of the criterion-level scores.
    -   **Reliability check (plain-English):** For each criterion, we check internal consistency (Cronbach’s alpha—a 0–1 measure of how well the questions “hang together”). If **alpha < 0.65**, we **exclude that criterion** from aggregation for this term and **flag** it for review.
    -   **Uncertainty (kept simple):** We compute confidence estimates internally for QA and **do not show** them in the UI.

-   **2. Qualitative Analysis:**

    -   **Focus:** Open-ended responses to qualitative questions (English, Filipino/Tagalog, Cebuano).
    -   **Sentiment Analysis (XLM-RoBERTa):**

        -   We use an **XLM-RoBERTa** model that we **further fine-tune** on our domain (positive / neutral / negative). We apply simple **probability calibration** so the confidence scores are sensible.
        -   **Confidence floor:** If the model’s top probability is **< 0.55**, we treat that item as **neutral** (to avoid over-confident mislabels).
        -   **From probabilities to a single score (centered mapping):**
            We convert the positive / neutral / negative probabilities into a single **1–5** score by first mapping them to **−1, 0, +1**, taking the expected value, then **rescaling to 1–5**. This centered approach avoids bias if most text is neutral.

    -   **Mixed-polarity handling:** We analyze **by sentence**, and when contrast words like “**but**” / “**however**” appear, we also score the relevant clause so that opposing sentiments are captured correctly.
    -   **Keyword Extraction (KeyBERT):**

        -   **Purpose:** Analytics and visualization only (e.g., word clouds with color-coding); **keywords do not affect scores**.
        -   **Model & settings:** Multilingual embeddings with **top-k = 8**, **n-grams = 1–3**, and **deduplication ≈ 0.85**; basic lemmatization/stopwords and **PII redaction** before display.
        -   **Embedder choice:** Your proposed **`sentence-transformers/paraphrase-xlm-r-multilingual-v1`** is **compatible with KeyBERT** and works well for English/Filipino/Cebuano.
            _Optional upgrade (drop-in):_ **`sentence-transformers/paraphrase-multilingual-mpnet-base-v2`** generally yields slightly stronger multilingual semantic matches; use it if you want the best quality.

-   **3. Normalization:**

    -   **Method:** **Z-score** within **department and term** (we standardize each score relative to peers in the same department and term).
    -   **Purpose:** Puts the quantitative and qualitative results on a **comparable scale** before combining them.
    -   **Refresh:** Baselines are refreshed **weekly**. For new departments/terms with little data, we fall back to the **prior term** or a **global** baseline.

-   **4. Final Aggregation:**

    -   **Method:** **Weighted mean** of the **normalized** components.
    -   **Weighting:** **60%** quantitative, **40%** qualitative.
    -   **Rounding:** Display to **2 decimal places**.
    -   **Edge cases:**

        -   If there’s **no qualitative text** for a faculty–term, we use **100% of the quantitative** component (and note this in the metadata).
        -   If the faculty–term has **< 12 submissions** (or a question has **< 8** answers), we **withhold** the affected aggregates and **flag** them for data sufficiency.

**When we recompute:** New submissions update real-time; the hourly batch recomputes aggregates. We also recompute when **weights** or **model versions** change, or when late submissions arrive.

---

#### Notes for implementers

-   **Scale support:** 4/5/7-point Likert are accepted; everything is **rescaled to 1–5** first, then follows the steps above.
-   **Reliability term (“Cronbach’s alpha”)**: a simple 0–1 indicator of whether questions inside a criterion are consistent; values **≥ 0.65** mean “good enough” for aggregation.
-   **Keep it simple:** Confidence bands are used only for internal checks; the UI shows the clean, rounded results and clear flags where applicable.

---

## **Core Tech Stack and Dependencies of Proficiency**

The following below exhaustively presents the core tech stack along with the utilized dependencies to assist with the creation of the core functionalities within the project. _However, **some of these dependencies may change**, **removed**, or **potentially get added with more libraries**; it **depends on what is needed and what is going to be compromised during development, testing, and later for deployment**_

-   **Frontend**

    -   Core: React (Vite), TypeScript
    -   Styling/UI: Tailwind CSS (v4), shadcn/ui
    -   Fonts: Inter (sans), Fira Code (mono) loaded via Google Fonts with fallbacks
    -   HTTP: Axios
    -   Data/Router: TanStack React Query, TanStack React Router
    -   Forms/Validation: React Hook Form, Zod
    -   Notifications/Utilities: date-fns
    -   Charts: ECharts, echarts-for-react, echarts-wordcloud
    -   Testing/Dev: vitest (+ coverage, ui), msw, React Query Devtools, React Router Devtools, @testing-library/\*, Playwright
    -   Lint/Format: ESLint, Prettier

-   **Backend**
    -   Core: FastAPI, Python 3.12.10
    -   ASGI/PM: Uvicorn, Gunicorn
    -   Env/Config: python-dotenv
    -   DB/ORM/Migrations: MySQL, SQLAlchemy, Alembic, aiomysql, PyMySQL
    -   Validation/Settings: pydantic, pydantic-settings
    -   Cache/Tasks: Redis, RQ
    -   Rate Limiting: slowapi
    -   Auth: fastapi-users[sqlalchemy]
    -   Email: fastapi-mail, email-validator
    -   Imaging: Pillow
    -   File Import/Export: pypdf, WeasyPrint, Jinja2, openpyxl, pandas, python-multipart
    -   Local AI/ML & NLP: transformers, sentencepiece, sentence-transformers, keybert, torch, numpy
    -   ONNX (CPU-optimized): onnx, onnxruntime, onnxruntime-tools, optimum[onnxruntime]
    -   Fine-tuning: datasets, accelerate, evaluate, peft, tensorboard
    -   External AI (Suggestions): google-genai
    -   Testing/Dev: pytest, pytest-cov, pytest-asyncio, httpx, respx, factory_boy
    -   Lint/Type: ruff

---

## Engineering Principles

-   **Simplicity over complexity** — pick the leanest approach that satisfies requirements; avoid overengineering even when tooling makes it easy.
-   **12-factor configuration** — keep secrets and per-environment values in `.env` files or secret managers, never in source control.
-   **Dev ↔ prod parity** — local, Compose, and CI pipelines share the same commands and layout so features ship with minimal surprises.
-   **Modular and reusable features** — build role-agnostic building blocks once (backend domain services, frontend headless hooks/components) and express role differences via configuration, policy/permissions, and presentation. Avoid per-role forks of similar features (e.g., forms, submissions, analytics) to keep behavior consistent and development fast.

---

## **Helpful Standards & Guidelines**

-   General coding rules: `helpful-standards/general-coding-rules.md`
-   Error handling: `helpful-standards/error-handling-guidelines.md`
-   UI/UX principles: `helpful-standards/ui-ux-principles.md`
-   Development guidelines: `helpful-standards/development-guidelines.md`
-   Testing guidelines: `helpful-standards/testing-guidelines.md`

These documents are project-specific and reference `frontend/package.json` and `backend/requirements-dev.txt` to align practices with the actual toolchain and scripts used here. Follow them when implementing features, reviews, and tests.

---

## Quick Commands

Run `make help` for the full list; the most common shortcuts are:

| Command                                                                 | Purpose                                                                                                                                                                                 |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `make setup`                                                            | Create the backend virtualenv, sync Python deps, and run `npm ci` in the frontend.                                                                                                      |
| `make dev-backend` / `make dev-frontend`                                | Start FastAPI and Vite dev servers for local development.                                                                                                                               |
| `make up` / `make down` / `make clean`                                  | Manage the Docker dev stack (clean also drops volumes).                                                                                                                                 |
| `make migrate` / `make migrate-dc`                                      | Apply Alembic migrations locally or inside the Docker backend. (Re-run `docker compose build backend` whenever `backend/requirements*.txt` changes so the container picks up new deps.) |
| `make alembic-status`                                                   | Show current/head revisions (runs inside the Docker backend by default; set `USE_LOCAL_ALEMBIC=1` to use the local virtualenv instead).                                                 |
| `make fmt` / `make fmt-check`                                           | Apply or check formatting (Ruff + Prettier).                                                                                                                                            |
| `make lint`, `make typecheck`, `make test`, `make ci`                   | Run the quality gates individually or together.                                                                                                                                         |
| `make logs` / `make logs-backend` / `make logs-db` / `make logs-worker` | Tail logs from Docker services (worker covers RQ jobs).                                                                                                                                 |
| `make db-tz-load` / `make db-tz-check`                                  | Populate and verify MySQL timezone tables in Docker.                                                                                                                                    |

---

### Geo reference data seeding

Alembic migration `0018_seed_geo_reference` imports the CountryStateCity dataset from CSV files. The repo now carries a copy under `backend/geo_data/{countries,states,cities}.csv`, so the backend image automatically has a default dataset at `/app/geo_data`.

-   **Docker dev stack:** `infra/docker-compose.dev.yml` mounts the repo's `../backend` folder, so the checked-in CSVs under `backend/geo_data` are available at `/app/geo_data` automatically. After `make up`, run `make migrate-dc` to load (or refresh) the data.
-   **Outside Docker:** point `GEO_DATA_DIR` at the folder containing `countries.csv`, `states.csv`, and `cities.csv` (the checked-in copy lives under `backend/geo_data/`) before running Alembic:

    ```bash
    export GEO_DATA_DIR=/abs/path/to/backend/geo_data
    alembic upgrade head
    ```

-   **CI / test runs:** export `GEO_SEED=false` to skip the heavy import; the tests rely on lightweight fixtures instead.
-   **Production builds:** the backend image already copies `backend/geo_data` into `/app/geo_data`. If you replace the dataset or host it elsewhere, update `GEO_DATA_DIR` before applying migrations.
-   **SQL seeds & staging tables:** the repo also ships trimmed SQL inserts under `backend/geo_sql`. Migration `0019_geo_reference_staging` loads them into prefixed staging tables (`geo_reference_countries_raw`, `geo_reference_states_raw`, `geo_reference_cities_raw`) inside the same database before syncing the canonical tables. Set `GEO_SQL_DIR` if you relocate those files; regenerate them whenever you pull a new CountryStateCity dump.

#### Populating shared dev/prod databases

If you manage a shared MySQL instance outside Docker Compose, load the CSC SQL once so everyone sees the same reference data:

```bash
# assumes mysql client credentials in ~/.my.cnf or replace with -u/-p
mysql < backend/geo_sql/countries.sql
mysql < backend/geo_sql/states.sql
mysql < backend/geo_sql/cities.sql
```

-   For Docker Compose dev, `make migrate-dc` already handles seeding; the SQL imports are only needed when provisioning shared environments directly.
-   To refresh the canonical dataset in any environment: update `backend/geo_data/*.csv` and/or `backend/geo_sql/*.sql`, then run `alembic upgrade head` (or `make migrate`/`make migrate-dc`).

### Geo API endpoints & rate limiting

-   Public lookup endpoints (all case-insensitive `iso2`):
    -   `GET /api/v1/geo/countries` → `{ code, name }[]`
    -   `GET /api/v1/geo/countries/{countryIso2}/states` → `{ id, iso2, name }[]`
    -   `GET /api/v1/geo/countries/{countryIso2}/states/{stateIso2}/cities?q=` → `{ id, name }[]` (also accepts `?stateId=` for canonical lookups)
    -   `GET /api/v1/geo/countries/{countryIso2}/cities?q=` → `{ id, name }[]` for countries without states.
-   `countryIso2`, `stateIso2`, and query params are normalized to uppercase on the server so callers don’t have to worry about casing.
-   Rate limiting is controlled by `GEO_REFERENCE_RATE_LIMIT` (default `300/minute` in `.env`); adjust this env var if you need higher limits for internal tooling.

---

## Fine-Tuning Workflow (AI/NLP)

1. **Prepare a GPU environment**
    - Local virtualenv: run `make setup`, activate `backend/.venv`, and you automatically get the CUDA-enabled stack from `backend/requirements-dev.txt`.
    - Container option: `docker compose -f infra/docker-compose.dev.yml build backend worker --build-arg REQUIREMENTS_FILE=requirements-dev.txt` (or `docker build` with the same arg) to restore the CUDA wheels inside a container. Use this only on GPU-capable hosts.
2. **Fine-tune the model**
    - Keep training scripts under `backend/app/ml/` (or similar) so they share utilities/config.
    - Log the base checkpoint, dataset version, hyperparameters, and training seed; store metrics (TensorBoard, CSV) for reproducibility.
3. **Export CPU-friendly artifacts**
    - Move the model to CPU before saving: `model.to("cpu")`; then `torch.save(...)`.
    - If loading later, always include `map_location="cpu"` (e.g., `torch.load(path, map_location="cpu")`).
    - Persist tokenizer/config files (e.g., `config.json`, `tokenizer.json`, `special_tokens_map.json`, `vocab.txt`).
4. **Stage artifacts for the app**
    - Place the exported files under `backend/app/models/<model-name>/` (already copied during `docker build`). For very large checkpoints consider an external artifact bucket and download at startup.
    - Update the inference service to read from this directory and fail loudly if assets are missing.
5. **Verify CPU inference**
    - Run inference locally inside the CPU-only stack (`make dev-backend` or Docker dev backend). Ensure batch perf is acceptable and add regression tests where possible.
    - Rebuild the dev images (`docker compose -f infra/docker-compose.dev.yml build`) to confirm the CPU wheels handle the new artifact.
6. **Ship to production**
    - Production builds still use `backend/requirements.txt`, so no extra work is required—just ensure the artifact path is included in the repo or retrieved during the image build.
    - The Hostinger VPS KVM 4 target is CPU-only; the checks above guarantee parity between dev containers and production runtime.
7. **Keep dependency locks aligned**
    - When dependencies change, regenerate `backend/requirements-dev.txt` first (`make compile-reqs`), then update `backend/requirements-docker-dev.txt`. The only deltas should be the CPU PyTorch wheel and the absence of CUDA/NVIDIA packages.

---

## Repository Structure (High-Level and Summary)

```
root/
├── README.md                         # Main project overview and setup guide
├── Makefile                          # Shared commands (setup, lint, tests, compose helpers)
├── pyproject.toml                    # Tooling configuration (ruff & pytest)
├── backend/
│   ├── Dockerfile                    # Gunicorn production image with virtualenv bootstrap
│   ├── requirements*.txt|in          # Pinned/projection dependency sets (prod + dev)
│   ├── .env.docker                   # Compose overrides (hostnames, Redis auth)
│   ├── app/
│   │   ├── main.py                   # FastAPI entry point
│   │   ├── core/config.py            # Settings (env parsing, Redis DSN builder)
│   │   ├── api/                      # Route registration, v1 endpoints
│   │   ├── db/                       # Session/base helpers for SQLAlchemy
│   │   ├── models|schemas|services   # Domain primitives (placeholders until fleshed out)
│   │   └── utils/                    # Shared backend utilities
│   ├── alembic/                      # Migration environment (env.py + versions/*)
│   └── tests/                        # Pytest suite (health checks, fixtures)
├── frontend/
│   ├── Dockerfile                    # Vite build → Nginx runtime image
│   ├── package.json / package-lock   # React + tooling dependencies
│   ├── src/
│   │   ├── api/client.ts             # Axios instance (reads Vite env)
│   │   ├── components/               # UI building blocks (shadcn, etc.)
│   │   ├── providers/                # React Query + Router dev tools wiring
│   │   ├── routes/                   # Route definitions + loaders
│   │   ├── styles/globals.css        # Tailwind base stylesheet
│   │   └── test/                     # Vitest examples & setup
│   └── vitest.config.ts              # Unit-test configuration
├── infra/
│   ├── README.md                     # Operational notes (Redis auth, worker scaling, deploy tips)
│   ├── .env.example                  # Compose secrets template (MySQL/Redis)
│   ├── docker-compose.dev.yml        # Dev stack (MySQL, Redis, backend, worker, frontend)
│   ├── docker-compose.yml            # Production-oriented stack + Caddy proxy
│   ├── db/Dockerfile                 # MySQL base with tzdata + timezone preload
│   ├── caddy/Caddyfile               # HTTPS reverse-proxy skeleton
│   └── nginx/default.conf            # Frontend Nginx config for static serve
├── .github/workflows/ci.yml          # Lint/type/test/build pipeline for both apps
└── infra/scripts/                    # Reserved for future automation hooks
```

Additional layout or infra clarifications live in `infra/README.md` (Redis auth, worker scaling, deployment tips).

### Ops: VPS Security Baseline

-   Harden SSH access is complete on the Hostinger VPS: key-only auth for `proficiency-deploy`, root SSH disabled, and SSH moved to port `22222` via systemd socket override. See `infra/README.md` for the exact runbook and verification commands.
-   Hostinger firewall + UFW + Fail2Ban are configured to allow only TCP 22222/80/443 and protect SSH from brute-force attempts. The full runbook and troubleshooting steps are in `infra/README.md`.

## Prerequisites

-   Node 24.12.0
-   Python 3.12.10
-   MySQL 8.4.6 (LTS)
-   Redis 7.4.2 (latest LTS; Redis 6.4.0 for dependency in requirements.txt)
-   Docker + Docker Compose (for deployment)
-   OS: Ubuntu 22.04 LTS (for VPS; Hostinger's KVM 4 or KVM 8)

## Quickstart (Development)

1. Clone and install

```
git clone <repo-url>
cd <repo>
make setup
```

2. Configure environment

-   Copy `.env.example` to `.env` in both `frontend/` and `backend/` (update secrets locally).
-   Copy `infra/.env.example` to `infra/.env` and revise the MySQL credentials; Compose picks them up automatically.
-   Adjust `.env.docker` files only if container networking or defaults need to change; they override the base `.env` during Compose runs.
-   Set DB, Redis, mail, auth secrets (see next section).

3. Initialize database

-   Local MySQL (outside Docker): `make migrate`
-   Docker stack: `make up` (first terminal), then `make migrate-dc`

4. Run dev servers

-   Local: `make dev-backend` (FastAPI) and `make dev-frontend` (Vite)
-   Docker: `make up` launches backend, frontend, MySQL, and Redis together

5. Run project checks

-   `make fmt-check`, `make lint`, `make typecheck`, `make test` (or `make ci` for all)
-   Auto-fix formatting with `make fmt` when needed

### Local-only workflow (no Docker)

1. `make setup` (first time) to install Python and Node dependencies.
2. Ensure your local MySQL and Redis match the values in `backend/.env` (set `REDIS_PASSWORD` to blank if your local Redis instance does not require auth).
3. `make migrate` to apply Alembic migrations.
4. In two terminals run `make dev-backend` and `make dev-frontend`.
5. (Optional but recommended) Start an RQ worker in a third terminal:
    ```
    cd backend
    source .venv/bin/activate
    rq worker default
    ```
6. Use `make fmt-check`, `make lint`, `make typecheck`, and `make test` before pushing.

### Docker-based workflow

1. Prepare env files: backend/frontend `.env`, backend/frontend `.env.docker`, and `infra/.env` (keep the Redis password identical across them).
2. Start the stack with `make up`.
3. The initial build pulls and installs the full Python stack inside the image; watch `make logs-backend` for `Application startup complete`, then run `make migrate-dc`.
4. Tail logs with `make logs` (or `make logs-backend` / `make logs-db` / `make logs-worker`).
5. Stop the stack with `make down` (or `make clean` to reset volumes).

### Verification checklist

Use these quick checks whenever you set up a new machine or refresh the stack:

1. `make fmt-check`, `make lint`, `make typecheck`, `make test` — confirms toolchains work locally.
2. `make build` (first time, or whenever dependencies change) then `make up` → `make logs-backend` — wait for `Application startup complete`.
3. `make migrate-dc` once the backend is ready — applies database migrations inside the container.
4. `make db-tz-check` — verifies timezone tables were loaded (`timezones` should be > 0).
5. `docker compose -f infra/docker-compose.dev.yml exec redis redis-cli -a "$REDIS_PASSWORD" ping` — ensures Redis auth is enforced.
6. (Optional) `make logs-worker` and enqueue a sample job to confirm the RQ worker consumes queue items (`infra/README.md` shows sample commands).

## Authentication Flow (Login & Logout)

-   **Backend contract** – `/api/v1/auth/login` and `/api/v1/auth/pin/verify` both return a `redirectPath` that reflects the user’s primary role (student, faculty, dept head, university admin, super admin). `/api/v1/auth/session` mirrors the same shape and is the source of truth for role/tenant/redirect data.
-   **Frontend login sequence** – After a successful login or PIN verification, the client calls `clearAuthSessionCache(queryClient)` and `router.clearCache()`, then refetches `sessionQueryOptions()` and navigates with `replace: true` to `session.redirectPath`. This guarantees every redirect is based on the newest session rather than any leftover cache entry.
-   **Logout sequence** – `resetAuthEnvironment({ queryClient, router })` runs immediately after `/api/v1/auth/logout`, cancelling in-flight queries, clearing the QueryClient, and dropping all cached router matches before redirecting to `/login`. This prevents the next user from inheriting a stale dashboard loader.
-   **Caching guardrails** – The `["auth","session"]` query and `/dashboard` routes use `gcTime: 0`, so they are evicted as soon as they become inactive. Always fetch `sessionQueryOptions()` (instead of trusting the login payload) when you need the authoritative redirect.

## Docker (Local Development)

You can run the entire stack with Docker once environment files are prepared:

    -   `make build` — build/update the backend/worker image (run again after changing requirements or Dockerfiles)
    -   `make up` — start backend, frontend, MySQL (with timezone tables preloaded), and Redis (uses existing image; no rebuild)

-   `make down` — stop the stack (`make clean` also drops volumes and cached dependencies)

Under the hood this wraps `docker compose -f infra/docker-compose.dev.yml up --build`, so feel free to call it directly if you prefer.

-   Backend: http://localhost:8000 (FastAPI + automatic reload)
-   Frontend: http://localhost:5173 (Vite dev server proxied to the backend service)
-   MySQL and Redis data persist in named Docker volumes (`mysql_data`, `redis_data`).
-   First build may take several minutes because the image installs the full ML stack (torch, transformers, etc.); subsequent `make up` runs reuse the cached image unless requirements change.
-   An RQ worker is launched alongside the API to process background jobs (`make logs-worker` to observe activity).

## Configuration (Environment)

Environment config follows a layered convention:

1. Copy `backend/.env.example`, `frontend/.env.example`, and `infra/.env.example` to their `.env` counterparts.
2. Adjust values for your machine (or deployment) and keep those `.env` files gitignored.
3. When using Docker Compose, `.env` and `.env.docker` are loaded (in that order) so you can override only what changes inside containers.

The tables below describe every supported variable so humans (and tooling) know exactly what to supply.

### Backend (`backend/.env`)

#### Database & Core Secrets

| Variable                      | Description                                                                                                                 | Example                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `DATABASE_URL`                | Async SQLAlchemy URL used by the FastAPI app. Use the `mysql+aiomysql` driver.                                              | `mysql+aiomysql://user:pass@localhost:3306/proficiency_database?charset=utf8mb4` |
| `ALEMBIC_DATABASE_URL`        | Sync SQLAlchemy URL used by Alembic migrations (`mysql+pymysql`). Must point to the same DB as `DATABASE_URL`.              | `mysql+pymysql://user:pass@localhost:3306/proficiency_database?charset=utf8mb4`  |
| `SECRET_KEY`                  | Long random string used for signing/cryptography. Generate with `python -c "import secrets; print(secrets.token_hex(32))"`. | `b1fa...`                                                                        |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Legacy JWT lifetime (minutes). Keep `>=60` as a fallback for FastAPI Users flows that still mint JWTs.                      | `60`                                                                             |

#### Redis, Auth Cookies, and URLs

| Variable                                                 | Description                                                                                                             | Example                                            |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_DB`, `REDIS_PASSWORD` | Low-level Redis connection pieces for throttling + session storage. Keep `REDIS_PASSWORD` strong; match Compose values. | `localhost`, `6379`, `0`, `change-me`              |
| `REDIS_URL`                                              | Full DSN that overrides the host/port/db vars when set (useful for Docker).                                             | `redis://:change-me@localhost:6379/0`              |
| `AUTH_COOKIE_SECURE`                                     | `true` in HTTPS environments so cookies require TLS, `false` when testing on `http://localhost`.                        | `false`                                            |
| `AUTH_COOKIE_DOMAIN`                                     | Optional domain suffix for cookies (leave blank for host-only).                                                         | `.example.edu`                                     |
| `CORS_ORIGINS`                                           | JSON array or comma-separated list of allowed origins.                                                                  | `["http://localhost:5173","http://frontend:5173"]` |
| `FRONTEND_BASE_URL`                                      | Base URL used to build password-reset links and redirects.                                                              | `http://localhost:5173`                            |

#### Mail (fastapi-mail)

| Variable                          | Description                                                     | Example                               |
| --------------------------------- | --------------------------------------------------------------- | ------------------------------------- |
| `MAIL_SERVER` / `MAIL_PORT`       | SMTP host/port. Use 587 for STARTTLS or 465 for implicit SSL.   | `smtp.gmail.com`, `587`               |
| `MAIL_USERNAME` / `MAIL_PASSWORD` | SMTP credentials. Leave blank for unauthenticated relays.       | `noreply@example.com`, `app-password` |
| `MAIL_FROM` / `MAIL_FROM_NAME`    | Default sender email + display name. Required for reset emails. | `no-reply@example.com`, `Proficiency` |
| `MAIL_TLS`                        | `true` = STARTTLS, `false` = implicit SSL.                      | `true`                                |

#### Super Admin Registration & Notifications

| Variable                                           | Description                                                                                          | Example                                                      |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `REGISTRATION_PUBLIC_STATUS_URL`                   | Frontend URL shared with registrants for status-aware messaging and resubmission guidance.           | `http://localhost:5173/signup/register-university`           |
| `REGISTRATION_ACTIVATION_URL_TEMPLATE`             | Format string (must include `{token}`) used to build activation links sent in approval emails.       | `http://localhost:5173/signup/university-activation/{token}` |
| `REGISTRATION_DASHBOARD_POLL_INTERVAL_SECONDS`     | Polling cadence (seconds) for Super Admin dashboard summaries.                                       | `15`                                                         |
| `REGISTRATION_NOTIFICATIONS_POLL_INTERVAL_SECONDS` | Polling cadence (seconds) for in-app Super Admin notifications.                                      | `15`                                                         |
| `REGISTRATION_WORKBENCH_POLL_INTERVAL_SECONDS`     | Polling cadence (seconds) for the requests workbench when idle.                                      | `30`                                                         |
| `REGISTRATION_CLAIM_HEARTBEAT_INTERVAL_SECONDS`    | Interval (seconds) between claim heartbeat updates while a Super Admin keeps the request modal open. | `60`                                                         |
| `REGISTRATION_CLAIM_EXPIRY_MINUTES`                | Minutes of inactivity before an active claim automatically expires.                                  | `15`                                                         |
| `REGISTRATION_CONFIRMATION_SUBJECT`                | Subject line for the initial submission confirmation email sent to registrants.                      | `We received your university registration`                   |
| `REGISTRATION_APPROVAL_SUBJECT`                    | Subject line for approval decision emails sent to registrants.                                       | `Your university registration was approved`                  |
| `REGISTRATION_REJECTION_SUBJECT`                   | Subject line for rejection decision emails sent to registrants.                                      | `Update on your university registration`                     |
| `REGISTRATION_ACTIVATION_SUBJECT`                  | Subject line for activation emails (initial + resend) guiding registrants to set their PIN.          | `Activate your Proficiency university account`               |
| `REGISTRATION_PUBLIC_SUBMISSION_RATE_LIMIT`        | SlowAPI rate limit applied to `POST /public/university-registration` submissions.                    | `5/hour`                                                     |

#### Rate Limiting & Throttling

| Variable                                                               | Description                                                                           | Example             |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------- |
| `RATE_LIMIT`                                                           | Default SlowAPI ceiling applied globally (format `requests/window`).                  | `100/minute`        |
| `AUTH_LOGIN_RATE_LIMIT`                                                | SlowAPI rate limit for `/auth/login`.                                                 | `10/minute`         |
| `AUTH_FORGOT_PASSWORD_RATE_LIMIT`                                      | SlowAPI rate limit for `/auth/forgot-password`.                                       | `5/minute`          |
| `REGISTRATION_PUBLIC_SUBMISSION_RATE_LIMIT`                            | SlowAPI rate limit for `/public/university-registration`.                             | `5/hour`            |
| `AUTH_FORGOT_POLICY_ENABLED`                                           | Toggle the identifier-based limiter + Turnstile integration on/off per environment.   | `true`              |
| `AUTH_FORGOT_DAILY_LIMIT`                                              | Rolling 24h cap per identifier.                                                       | `5`                 |
| `AUTH_FORGOT_COOLDOWN_SECONDS`                                         | Cooldown duration between accepted attempts (seconds).                                | `900`               |
| `AUTH_FORGOT_VERIFICATION_START_INDEX` / `_END_INDEX`                  | Attempt index (inclusive) range requiring human verification before dispatch.         | `3` / `5`           |
| `AUTH_FORGOT_IP_WINDOW_SECONDS`                                        | Sliding window (seconds) for the IP backstop counter.                                 | `120`               |
| `AUTH_FORGOT_IP_FRICTION_THRESHOLD` / `_DEFER_THRESHOLD`               | Attempt counts that trigger verification friction or a defer message for the IP.      | `20` / `50`         |
| `AUTH_FORGOT_IP_DEFER_SECONDS`                                         | Deferral duration (seconds) when an IP is temporarily throttled.                      | `60`                |
| `AUTH_FORGOT_IP_ALLOWLIST`                                             | Comma-separated CIDRs/IPs exempt from the backstop (support tools, corporate).        | `203.0.113.0/24`    |
| `TURNSTILE_ENABLED`                                                    | Enables server-side Turnstile validation (requires `TURNSTILE_SECRET_KEY`).           | `true`              |
| `TURNSTILE_SECRET_KEY`                                                 | Cloudflare Turnstile secret key used to validate tokens.                              | `0x000…`            |
| `AUTH_PIN_VERIFY_RATE_LIMIT`                                           | SlowAPI rate limit for `/auth/pin/verify`.                                            | `10/minute`         |
| `AUTH_PIN_VERIFY_WINDOW_SECONDS`                                       | Quiet window (seconds) for counting consecutive PIN failures; ladder resets after.    | `3600`              |
| `AUTH_PIN_VERIFY_STORAGE_TTL_SECONDS`                                  | TTL (seconds) for PIN throttle state; also used as hard-lock duration upper bound.    | `86400`             |
| `AUTH_PIN_VERIFY_LADDER_SECONDS`                                       | Per-failure delay schedule in seconds (JSON or comma list). Start with `0` for grace. | `[0,5,30,300,1800]` |
| `AUTH_PIN_CHANGE_RATE_LIMIT`                                           | SlowAPI rate limit for `/auth/pin/change`.                                            | `20/minute`         |
| `AUTH_PIN_CHANGE_POLICY_ENABLED`                                       | Toggle PIN change policy enforcement (cooldown, daily limits, verification, IP).      | `true`              |
| `AUTH_PIN_CHANGE_DAILY_LIMIT`                                          | Rolling 24h cap per user for accepted PIN change attempts.                            | `5`                 |
| `AUTH_PIN_CHANGE_COOLDOWN_SECONDS`                                     | Cooldown duration (seconds) between accepted PIN changes.                             | `900`               |
| `AUTH_PIN_CHANGE_VERIFICATION_START_INDEX` / `_END_INDEX`              | Attempt index (inclusive) range requiring Turnstile verification.                     | `3` / `5`           |
| `AUTH_PIN_CHANGE_IP_WINDOW_SECONDS`                                    | Sliding window (seconds) for the per-IP backstop counter during PIN change.           | `120`               |
| `AUTH_PIN_CHANGE_IP_FRICTION_THRESHOLD` / `_DEFER_THRESHOLD`           | Attempt counts that trigger verification friction or a defer message for the IP.      | `20` / `50`         |
| `AUTH_PIN_CHANGE_IP_DEFER_SECONDS`                                     | Deferral duration (seconds) when an IP is temporarily throttled.                      | `60`                |
| `AUTH_PIN_CHANGE_IP_ALLOWLIST`                                         | Comma-separated CIDRs/IPs exempt from the PIN-change IP backstop.                     | `203.0.113.0/24`    |
| `AUTH_LOGIN_USERNAME_WINDOW_SECONDS` / `AUTH_LOGIN_USERNAME_THRESHOLD` | Rolling window + max failures per user identifier before delays kick in.              | `300`, `5`          |
| `AUTH_LOGIN_IP_WINDOW_SECONDS` / `AUTH_LOGIN_IP_THRESHOLD`             | Same concept but keyed by client IP.                                                  | `300`, `20`         |
| `AUTH_LOGIN_DELAY_BASE_SECONDS` / `AUTH_LOGIN_DELAY_CAP_SECONDS`       | Progressive delay curve (quadratic) and its cap.                                      | `15`, `900`         |
| `AUTH_LOGIN_LOCK_THRESHOLD` / `AUTH_LOGIN_LOCK_DURATION_SECONDS`       | Hard-lock trigger count and lock duration (seconds) within the 24h safety window.     | `25`, `1800`        |

#### Session & Remember-me Controls

| Variable                              | Description                                                                                                                            | Example             |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `AUTH_ACCESS_SESSION_TTL_SECONDS`     | TTL for the short-lived auth cookie stored in Redis (session token).                                                                   | `600`               |
| `AUTH_SESSION_REFRESH_TTL_SECONDS`    | Sliding TTL for the refresh cookie when "Remember me" is unchecked (keeps idle tabs alive without persisting across browser restarts). | `86400` (24 hours)  |
| `AUTH_PERSISTENT_SESSION_TTL_SECONDS` | TTL for the refresh cookie when "Remember me" is enabled plus the per-user refresh index retention window.                             | `2592000` (30 days) |
| `AUTH_LEGACY_COOKIE_GRACE_SECONDS`    | Window during which legacy JWT cookies remain valid while users migrate to the Redis-backed session.                                   | `604800` (7 days)   |

> Non-remember sessions issue a short-lived refresh cookie scoped to the open browser session. The frontend automatically refetches `/api/v1/auth/session` on focus/interval to renew the access cookie before it expires; remember-me sessions reuse the same flow but with the persistent TTL.

#### AI / ML / Model Paths

| Variable                                                                                      | Description                                                               | Example                                                     |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `GOOGLE_GENAI_API_KEY`                                                                        | API key for Gemini/Google GenAI requests (if enabled).                    | `ai...`                                                     |
| `GEMINI_DEFAULT_MODEL`                                                                        | Model name passed to the GenAI client.                                    | `gemini-2.5-flash-lite`                                     |
| `ONNX_MODEL_DIR`                                                                              | Directory for ONNX exports.                                               | `backend/models/sentiment/onnx`                             |
| `HF_HOME`, `TRANSFORMERS_CACHE`                                                               | HuggingFace cache directories (optional).                                 | `.cache/huggingface`, `.cache/transformers`                 |
| `SENTIMENT_MODEL_NAME`                                                                        | Base transformer name for sentiment analysis.                             | `AmaanP314/youtube-xlm-roberta-base-sentiment-multilingual` |
| `SENTIMENT_MODEL_CACHE_DIR` / `SENTIMENT_FINETUNE_OUTPUT_DIR` / `SENTIMENT_TRAINING_DATA_DIR` | Local folders for checkpoints, fine-tuning output, and training datasets. | `backend/models/sentiment/...`                              |
| `SENTIMENT_ONNX_MODEL_PATH` / `SENTIMENT_ONNX_QUANTIZED_PATH`                                 | Absolute or relative paths to ONNX exports.                               | `backend/models/sentiment/onnx/model.onnx`                  |
| `KEYWORD_MODEL_NAME`                                                                          | Optional keyword extractor identifier.                                    | _(blank or model name)_                                     |
| `KEYWORD_EMBEDDER_MODEL_NAME`                                                                 | Sentence-transformer used for keyword embeddings.                         | `sentence-transformers/paraphrase-xlm-r-multilingual-v1`    |

#### Logging

| Variable    | Description                       | Example |
| ----------- | --------------------------------- | ------- |
| `LOG_LEVEL` | Python logging level for the API. | `INFO`  |

### Frontend (`frontend/.env`)

| Variable                      | Description                                                                  | Example                 |
| ----------------------------- | ---------------------------------------------------------------------------- | ----------------------- |
| `VITE_API_BASE_URL`           | Base URL for API requests. Append `/api` if your backend exposes the prefix. | `http://localhost:8000` |
| `VITE_APP_NAME`               | Text label shown in public components (footer, titles).                      | `Proficiency`           |
| `VITE_ENABLE_QUERY_DEVTOOLS`  | `true` to include the TanStack Query DevTools overlay in dev builds.         | `false`                 |
| `VITE_ENABLE_ROUTER_DEVTOOLS` | `true` to include the TanStack Router DevTools overlay.                      | `false`                 |
| `VITE_TURNSTILE_SITE_KEY`     | Cloudflare Turnstile site key used to render the verification widget.        | `0x0000000000000000000` |

### Public University Registration Wizard

-   `/signup/register-university` now guides registrants through three steps: **University details**, **Registrant information**, and a **Review & submit** preview.
-   University details capture name, acronym, street, city, province, country, postal code, optional website (normalized to `https://`), and supporting documents (max 5 files, 5 MB each, 15 MB total, PDF/PNG/JPEG/DOCX; `.doc` uploads are rejected with guidance).
-   Registrant step records University/School ID (alphanumeric only, ≤ 100 chars), first/last names (letters only, 1–50 chars), optional middle name, job title, email, optional phone, and a read-only username preview derived from acronym + University/School ID. The backend applies the same deterministic 8–25 character username rule.
-   The preview step summarises the submission, enforces two confirmations (authorization + terms modal), and integrates Cloudflare Turnstile when enabled (server-side flag `TURNSTILE_ENABLED`, frontend site key `VITE_TURNSTILE_SITE_KEY`).
-   Guests who already submitted see a blocking state when `GET /api/v1/public/university-registration/status` reports a pending request (the cookie is cleared once the request is approved/rejected). The banner shows the Request ID, ETA (“within two to three business days”), and an “Understood” button that routes to `/`.
-   Successful submissions now trigger a confirmation dialog that surfaces the Request ID, reiterates the review ETA/pending restriction, and displays a five-second progress indicator before redirecting to `/`. A “Go to Home now” button lets users navigate immediately; no inline summary renders on the wizard anymore.

#### Public Registration API

-   `POST /api/v1/public/university-registration` accepts the multi-step payload described above, enforces Turnstile when enabled, and sets the `registration_request_token` HttpOnly cookie (90-day lifetime) so guests can check status or resume later.
-   `GET /api/v1/public/university-registration/status` reads that cookie and responds with `{ allowed: boolean, requestId: number | null, status: string | null }`. When the stored request is resolved or the token is unknown, the endpoint clears the cookie by mirroring the original attributes (`Secure`, `SameSite=Lax`, `path=/`). Frontend callers should treat `allowed: false` as a hard block and fall back gracefully on network errors (the wizard still submits but the backend rejects duplicate pending requests).

### Docker Compose / Infra (`infra/.env`)

| Variable                        | Description                                                                                    | Example                      |
| ------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------- |
| `MYSQL_ROOT_PASSWORD`           | Root password for the dev MySQL container. Needed for `make db-tz-load`.                       | `root`                       |
| `MYSQL_DATABASE`                | Default schema created in the container. Must match the DB names referenced in backend `.env`. | `proficiency_database`       |
| `MYSQL_USER` / `MYSQL_PASSWORD` | Application-level DB credentials. Mirror them in `DATABASE_URL`.                               | `proficiency`, `proficiency` |
| `REDIS_PASSWORD`                | Password injected into the Redis container. Copy the same value to `backend/.env`.             | `change-me`                  |

### Additional Notes

-   Docker MySQL images in `infra/db` already contain timezone data. If you reuse an old volume, run `make db-tz-load` then `make db-tz-check`.
-   The Redis service requires authentication. Keep `REDIS_PASSWORD`/`REDIS_URL` in sync across backend, worker, and infra files.
-   Secrets shown in any example files are placeholders—never commit real credentials.
-   Regenerate backend requirement locks with `make compile-reqs`; the target runs `pip-compile` inside a container pinned to `pip==25.0.1` + `pip-tools==7.5.1` so it stays aligned with our Docker images.
-   GitHub Actions mirrors that tooling: the backend CI job installs `pip==25.0.1` and `pip-tools==7.5.1` so `pip-sync` stays compatible with the current lock files. Keep those versions until a newer `pip-tools` release supports `pip 25.1+`.
-   For external media storage (profile images) and temporary import handling expectations, see [`docs/storage-and-imports.md`](docs/storage-and-imports.md).

---

## Common Commands

Prefer the `make` shortcuts above; they bundle the right flags and paths. For quick reference, the underlying scripts are:

Frontend: `npm run dev` (Vite), `npm run build`, `npm run test -- --run`, `npm run lint`, `npm run typecheck`, `npm run format`, `npm run format:write`

Backend: `pip-sync backend/requirements-dev.txt`, `ruff check backend`, `ruff format backend`, `pytest -q backend/tests`, `alembic -c backend/alembic.ini upgrade head`, `uvicorn app.main:app --reload --port 8000`

---

## Testing

-   Frontend: unit/component tests via vitest and Testing Library; playwright optional for E2E.
-   Backend: pytest (+ pytest-asyncio), httpx/respx for HTTP; factory_boy for fixtures.
-   Mark heavy ML tests as optional or skipped in CI by default.

## Continuous Integration (CI)

Intent: fast, minimal, actionable checks on PRs to `main` and pushes to `main`.

Jobs (suggested):

-   Frontend: install deps (cache), lint, typecheck, test, build
-   Backend: install deps (cache), ruff, pytest, Alembic migration check against ephemeral MySQL
-   Artifacts: frontend build output (if needed)

Example (GitHub Actions skeleton/sketch/example; not final):

```yaml
name: ci
on: [push, pull_request]
jobs:
    frontend:
        runs-on: ubuntu-latest
        steps:
            - uses: actions/checkout@v4
            - uses: actions/setup-node@v4
              with: { node-version: 20 }
            - run: corepack enable
            - run: npm -C frontend install --frozen-lockfile
            - run: npm -C frontend lint && npm -C frontend test && npm -C frontend build
    backend:
        runs-on: ubuntu-latest
        services:
            mysql:
                image: mysql:8
                env:
                    MYSQL_ROOT_PASSWORD: root
                    MYSQL_DATABASE: app
                ports: ["3306:3306"]
                options: >-
                    --health-cmd="mysqladmin ping -h 127.0.0.1 -uroot -proot" --health-interval=10s --health-timeout=5s --health-retries=5
        steps:
            - uses: actions/checkout@v4
            - uses: actions/setup-python@v5
              with: { python-version: "3.11" }
            - run: pip install -r backend/requirements.txt
            - run: ruff check backend
            - run: alembic -c backend/alembic.ini upgrade head
            - run: pytest -q backend/tests
```

## Deployment (Manual)

Assumptions:

-   VPS: Hostinger KVM 4 (or KVM 8), Ubuntu 22.04
-   Domain + DNS ready; TLS via Caddy or Nginx + certbot
-   Containerized via Docker Compose

High-level steps:

1. Provision VPS, create non-root user, enable UFW, install Docker + Compose
2. Clone repo into `/opt/proficiency` (or similar)
3. Create `.env` files and `infra/docker-compose.yml`
4. Pull/build images and start services: `docker compose up -d`
5. Run DB migrations: `docker compose exec backend alembic upgrade head`
6. Configure reverse proxy for frontend static and backend API + TLS
7. Set up backups (DB dumps) and log retention

Minimal docker-compose (sketch or example):

```yaml
services:
    db:
        image: mysql:8
        environment:
            MYSQL_DATABASE: app
            MYSQL_USER: app
            MYSQL_PASSWORD: change-me
            MYSQL_ROOT_PASSWORD: change-me
        volumes: [db:/var/lib/mysql]
    redis:
        image: redis:7
        volumes: [redis:/data]
    backend:
        build: ./backend
        env_file: backend/.env
        depends_on: [db, redis]
    worker:
        build: ./backend
        command: rq worker
        env_file: backend/.env
        depends_on: [redis]
    frontend:
        build: ./frontend
        env_file: frontend/.env
        depends_on: [backend]
volumes: { db: {}, redis: {} }
```

## Optional CD (Later)

-   Option A: GitHub Actions builds/pushes images to registry; VPS pulls and restarts via SSH.
-   Option B: Self-hosted runner on VPS executing `docker compose pull && up -d`.
-   Ensure zero-downtime strategy and migration ordering.

## Security

-   Auth: fastapi-users with strong `SECRET_KEY`, password policies, and email verification
-   CORS configured to known origins; HTTPS enforced via proxy
-   Rate limiting via `slowapi`; sane defaults for sensitive endpoints
-   Secrets in env vars; never commit secrets
-   Regular DB backups and tested restore procedure

## Observability

-   Structured logs (backend) at INFO; error-level alerts
