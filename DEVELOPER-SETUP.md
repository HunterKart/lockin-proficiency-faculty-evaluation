# Developer Environment Setup Guide

This guide explains, step by step, how to set up a development environment for this project on:

- **Windows + WSL2 (recommended for Windows)**
- **Windows (native, without WSL)**
- **macOS**

It’s written so that even a **beginner** can follow it. If you already have some tools installed, you can skim and skip the parts you’ve already completed.

The project is **Linux‑first**. That means:

- The backend dev tooling (`make setup`, `make dev-backend`, etc.) assumes a Linux‑like environment.
- On Windows, the **best experience** is to develop inside **WSL2 Ubuntu** or rely on **Docker** for the backend.

---

## 1. Quick Overview (What You’re Going to Install)

Across all operating systems, you’ll need:

- **Git** – for cloning and updating the repository.
- **Git LFS** – for fetching the staged approved sentiment-model release payload tracked in the repository.
- **Python 3.12.10** – for the backend (via `pyenv` or a system installer).
- **Node.js 24.12.0** – for the frontend (via `nvm` or a system installer).
- **Docker Desktop** – to run MySQL, Redis, backend, frontend, and worker in containers.
- **A POSIX shell + `make`** – to run the `Makefile` commands.

After installing these tools, the usual happy path is:

1. Open a terminal (WSL2, macOS Terminal, or similar).
2. Go to the project folder.
3. Run `make bootstrap` once after cloning.
4. Run `make dc-start` to build, start, and migrate the Docker dev stack.
5. Later, when host dependencies change, rerun `make setup` instead of redoing the whole bootstrap flow.
6. Use `make dev-backend` and `make dev-frontend` only when you want host-local dev servers after bootstrap.

---

## 2. Which Setup Should You Use?

Use this mini decision tree:

- You are on **Windows** and comfortable installing WSL → **Use _Windows + WSL2_ (recommended)**.
- You are on **Windows** and do **not** want WSL → Use **Windows (native)** with Docker‑based backend and native frontend.
- You are on **macOS** → Use the **macOS** section.

If you’re unsure and you’re on Windows, **pick “Windows + WSL2”**. It matches how the project was developed and avoids many compatibility issues.

---

## 3. Windows + WSL2 (Recommended)

This setup runs your development environment inside an Ubuntu Linux distribution, while still using your Windows machine. It gives you a Linux shell and file system inside Windows.

### 3.1 Install WSL2 and Ubuntu

1. **Open PowerShell as Administrator**
   - Click the Start menu.
   - Type `PowerShell`.
   - Right‑click **Windows PowerShell** (or **Windows Terminal**) and choose **Run as administrator**.

2. **Install WSL and Ubuntu**
   - Run:
     ```powershell
     wsl --install -d Ubuntu
     ```
   - If it asks you to reboot, do so.
   - After reboot, the Ubuntu terminal window will open automatically the first time.

3. **Create your Ubuntu user**
   - When Ubuntu starts, it will ask for:
     - A **username** (this is only for Ubuntu, not your Windows account).
     - A **password** (choose something you can remember).

4. **Verify WSL version is 2**
   - Back in PowerShell (non‑admin is fine), run:
     ```powershell
     wsl -l -v
     ```
   - You should see your Ubuntu distribution in the list, with `VERSION` set to `2`.
   - If not, you can convert it with:
     ```powershell
     wsl --set-version Ubuntu 2
     ```

### 3.2 Install Docker Desktop and Connect it to WSL

1. **Install Docker Desktop for Windows**
   - Download from: <https://www.docker.com/products/docker-desktop/>
   - Run the installer and accept the defaults.

2. **Enable WSL2 integration in Docker Desktop**
   - Open Docker Desktop.
   - Go to **Settings → General**:
     - Make sure **Use the WSL 2 based engine** is checked.
   - Go to **Settings → Resources → WSL Integration**:
     - Turn on integration for your Ubuntu distribution.

3. **Verify Docker works inside Ubuntu**
   - Open the **Ubuntu** app (from the Start menu) or select it in **Windows Terminal**.
   - In the Ubuntu shell, run:
     ```bash
     docker version
     docker compose version
     ```
   - Both commands should print version information (if not, check Docker Desktop is running and WSL integration is enabled).

### 3.3 Install Basic Tools in Ubuntu

In the Ubuntu terminal:

1. **Update package lists**

   ```bash
   sudo apt update
   ```

2. **Install Git, Git LFS, make, and build tools**

   ```bash
   sudo apt install -y git git-lfs make build-essential curl
   ```

3. **Verify Git and Git LFS**

   ```bash
   git --version
   git lfs version
   ```

4. **(Optional but recommended) Create a folder for your code**
   ```bash
   mkdir -p ~/code
   cd ~/code
   ```

> From here on, you will typically do all development work **inside this Ubuntu terminal**, not in PowerShell.

### 3.4 Install `pyenv` and Python 3.12.10 in Ubuntu

We’ll use `pyenv` to install and manage Python versions.

1. **Install dependencies for building Python**

   ```bash
   sudo apt install -y \
     build-essential \
     libssl-dev zlib1g-dev libbz2-dev \
     libreadline-dev libsqlite3-dev \
     libncursesw5-dev xz-utils tk-dev \
     libxml2-dev libxmlsec1-dev \
     libffi-dev liblzma-dev
   ```

2. **Install pyenv**
   - Run the official installer script:
     ```bash
     curl https://pyenv.run | bash
     ```

3. **Add pyenv to your shell configuration**
   - Append the following lines to your shell profile (usually `~/.bashrc` or `~/.zshrc`):
     ```bash
     export PATH="$HOME/.pyenv/bin:$PATH"
     eval "$(pyenv init -)"
     eval "$(pyenv virtualenv-init -)"
     ```
   - If you’re using the default Ubuntu shell (bash), you can run:
     ```bash
     echo 'export PATH="$HOME/.pyenv/bin:$PATH"' >> ~/.bashrc
     echo 'eval "$(pyenv init -)"' >> ~/.bashrc
     echo 'eval "$(pyenv virtualenv-init -)"' >> ~/.bashrc
     ```

4. **Restart your shell**
   - Close the Ubuntu window and reopen it, **or** run:
     ```bash
     exec "$SHELL"
     ```

5. **Install Python 3.12.10 via pyenv**

   ```bash
   pyenv install 3.12.10
   pyenv global 3.12.10
   ```

6. **Verify Python**

   ```bash
   python --version
   ```

   - It should print `Python 3.12.10`.

### 3.5 Install `nvm` and Node.js 24.12.0 in Ubuntu

We’ll use `nvm` (Node Version Manager) to install and manage Node versions.

1. **Install nvm**
   - Run the official installer script:
     ```bash
     curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.0/install.sh | bash
     ```
   - This adds the needed lines to your shell profile (e.g., `~/.bashrc`).

2. **Restart your shell (again)**
   - Close and reopen Ubuntu, or run:
     ```bash
     exec "$SHELL"
     ```

3. **Install Node 24.12.0**

   ```bash
   nvm install 24.12.0
   nvm use 24.12.0
   ```

4. **Verify Node and npm**

   ```bash
   node -v
   npm -v
   ```

   - `node -v` should show `v24.12.0`.

### 3.6 Clone and Set Up the Project in Ubuntu

1. **Navigate to your code folder**

   ```bash
   cd ~/code
   ```

2. **Clone the repository**

   ```bash
   git clone <your-repo-url>
   cd lockin-proficiency-faculty-evaluation
   ```

3. **Run the initial setup**

   ```bash
   make bootstrap
   ```

   - This will:
     - Check whether `git-lfs` is installed, initialize Git LFS, and fetch the staged sentiment-model release payload automatically. `make bootstrap` is safe to rerun when you need to resync Git LFS assets, env files, or local dependencies; if an existing Git hook blocks repo-hook installation, bootstrap now falls back to `git lfs install --skip-repo` so setup can continue without overwriting the hook, and it points you to `git lfs update --manual` or `git lfs update --force` only if you later want Git LFS to manage hooks in that clone.
     - Create missing `.env` / `.env.docker` files for backend, frontend, and infra.
     - Fail early if this repo already contains an unexpected `.venv` outside `apps/backend/.venv`.
     - Create a Python virtualenv in `apps/backend/.venv`.
     - Install backend dependencies.
     - Install the locked backend spaCy pipeline and cache the remaining keyphrase runtime assets used by `IP-6b`.
     - Install frontend dependencies from the committed `package-lock.json` via `npm ci`.

4. **Start the Docker dev stack**

   ```bash
   make dc-start
   ```

   - This is the recommended one-command start path after `make bootstrap`.
   - It runs `make build`, `make up`, and `make migrate-dc` in sequence.

5. **Rerun only what changed later**

   - If host dependencies changed, rerun:
     ```bash
     make setup
     ```
   - If only env files drifted, rerun:
     ```bash
     make env-bootstrap
     ```
   - If only Docker images are stale, rerun:
     ```bash
     make build
     make up
     make migrate-dc
     ```

You are now ready to develop. See **Section 6 (Post‑Setup Workflow)** for everyday commands.

If you open the repo root in a VS Code-family editor on Linux/WSL after bootstrap, the tracked workspace settings point Python tooling at `apps/backend` and new integrated terminals should open through the repo's backend-activated bash profile. If your editor cached a different interpreter before these settings existed, run **Python: Clear Workspace Interpreter Setting**, then **Python: Select Interpreter**, and choose `apps/backend/.venv` once so Python editor features re-align with the backend environment.

---

## 4. Windows (Native, Without WSL)

This path is primarily for:

- **Frontend development**, and
- Running the **backend in Docker containers**.

Running the backend Python toolchain **directly** on Windows (outside of Docker) is **not** recommended for this project due to Linux‑only packages in `apps/backend/requirements-dev.txt`.

### 4.1 Install Git for Windows

1. Go to <https://git-scm.com/download/win>.
2. Download the installer and run it.
3. During installation:
   - When asked about the default editor, you can pick Notepad or VS Code.
   - When asked about PATH, choose **“Git from the command line and also from 3rd‑party software”**.

4. After installation, open **PowerShell** or **Windows Terminal** and run:

   ```powershell
   git --version
   git lfs version
   ```

   - You should see version output for both commands.

### 4.2 Install Docker Desktop (Windows)

1. Download Docker Desktop from <https://www.docker.com/products/docker-desktop/>.
2. Run the installer and accept the defaults.
3. After installation, start Docker Desktop.
4. Verify in PowerShell:

   ```powershell
   docker version
   docker compose version
   ```

   - Both commands should print version information.

### 4.3 Install Node.js 24.12.0 via nvm‑windows

1. Go to the nvm‑windows releases page: <https://github.com/coreybutler/nvm-windows/releases>.
2. Download the latest `nvm-setup.exe` installer.
3. Run the installer and accept the defaults (it will install to a directory like `C:\Program Files\nvm`).

4. Open a **new** PowerShell window and run:

   ```powershell
   nvm install 24.12.0
   nvm use 24.12.0
   ```

5. Verify:

   ```powershell
   node -v
   npm -v
   ```

   - `node -v` should show `v24.12.0`.

### 4.4 (Optional) Install Python 3.12.10 on Windows

If you only run the backend inside Docker (recommended on Windows), you do **not** need Python installed natively.

If you want Python locally (for small scripts, etc.):

1. Go to <https://www.python.org/downloads/release/python-31210/>.
2. Download the Windows installer.
3. Run it and **check** the box “Add Python to PATH”.
4. After installation, open PowerShell and run:

   ```powershell
   python --version
   ```

   - It should show `Python 3.12.10` or similar.

> Note: Native Windows backend work is still best done through **WSL2** or **Docker-only backend** because the repo’s primary backend workflow assumes a POSIX shell, Docker Compose, and repo-local Linux/WSL-friendly tooling.

### 4.5 Clone the Repository on Windows

1. Choose a folder for your projects, such as `C:\dev`.
2. Open **PowerShell** and run:
   ```powershell
   cd C:\dev
   git clone <your-repo-url>
   cd lockin-proficiency-faculty-evaluation
   ```

If you later run `make bootstrap` from WSL2 or another POSIX environment, bootstrap will initialize Git LFS and fetch the staged model payload automatically after Git LFS is installed on that machine.

If you stay on native Windows without `make` and you need the staged model files locally, run:

```powershell
git lfs install
git lfs pull --include="apps/backend/models/sentiment/releases/**" --exclude=""
```

### 4.6 Run the Backend and DB via Docker

From the project root (`C:\dev\lockin-proficiency-faculty-evaluation`):

1. **Start the dev stack**

   ```powershell
   docker compose -f infra/docker-compose.dev.yml build
   docker compose -f infra/docker-compose.dev.yml up -d
   ```

   - This will:
     - Build the MySQL image plus one reusable backend image for `backend`, `worker`, `import-worker`, `analysis-worker`, and `analysis-ml-worker`.
     - Start MySQL, Redis, the backend, all worker services, and a Node container for the frontend dev server (see `infra/docker-compose.dev.yml`).
     - Start the checked-in lifecycle worker with scheduler support through `python scripts/run_rq_worker.py --with-scheduler email default`, which is required for Evaluation Assignment lifecycle automation.
     - Start the dedicated `imports`, `analysis`, and `analysis-ml` workers with scheduler support through the same worker bootstrap script so delayed cleanup jobs and retry intervals keep draining. The `analysis-ml-worker` still fails fast during startup if the staged sentiment release or local spaCy keyphrase-runtime assets are unavailable.
     - Apply worker-only Redis hardening from `RQ_WORKER_*` env vars without changing the backend app's normal Redis client behavior.

2. **Apply DB migrations inside Docker**
   - After the containers are up, in another PowerShell window:
     ```powershell
     docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/alembic -c alembic.ini upgrade head
     ```
   - This is equivalent to `make migrate-dc`.

3. **Stop the stack**
   ```powershell
   docker compose -f infra/docker-compose.dev.yml down
   ```

### 4.7 Run the Frontend Locally on Windows

You can run the frontend **either** inside Docker (already covered) **or** on your Windows host using Node.

1. Open a new PowerShell and go to the frontend folder:

   ```powershell
   cd C:\dev\lockin-proficiency-faculty-evaluation\apps\frontend
   ```

2. Install dependencies:

   ```powershell
   npm ci
   ```

3. Start the dev server:

   ```powershell
   npm run dev
   ```

4. Open your browser and visit the URL printed in the terminal (typically `http://localhost:5173`).

> Ensure `VITE_API_BASE_URL` in your `.env` or `.env.local` points to the backend running in Docker (usually `http://localhost:8000`).

---

## 5. macOS

This section assumes modern macOS (e.g., Ventura or Sonoma) and that you’re comfortable using the Terminal.

### 5.1 Install Xcode Command Line Tools

1. Open **Terminal** (from Applications → Utilities or Spotlight).
2. Run:
   ```bash
   xcode-select --install
   ```
3. A dialog will ask to install the command line developer tools. Accept.
4. After installation, you’ll have Git and basic build tools.

### 5.2 Install Homebrew (Package Manager)

1. Go to <https://brew.sh/>.
2. Copy the install command shown on the page (it will look like a long `/bin/bash -c "..."` command).
3. Paste it into Terminal and press Enter.
4. Follow the prompts. When it finishes, it may show commands to add Homebrew to your PATH.
   - Follow those instructions (usually adding a line to your `~/.zprofile` or `~/.zshrc`).
5. Close and reopen Terminal, then run:
   ```bash
   brew --version
   ```

### 5.3 Install Git LFS

1. Install Git LFS with Homebrew:

   ```bash
   brew install git-lfs
   ```

2. Verify:

   ```bash
   git lfs version
   ```

### 5.4 Install Docker Desktop for Mac

1. Download Docker Desktop from <https://www.docker.com/products/docker-desktop/>.
2. Open the `.dmg` file and drag Docker into your Applications folder.
3. Launch Docker Desktop from Applications.
4. Wait until Docker reports that it is running.
5. In Terminal, verify:
   ```bash
   docker version
   docker compose version
   ```

### 5.5 Install `pyenv` and Python 3.12.10

1. Install pyenv:

   ```bash
   brew install pyenv
   ```

2. Add pyenv to your shell configuration (for zsh, the default shell on modern macOS):

   ```bash
   echo 'export PYENV_ROOT="$HOME/.pyenv"' >> ~/.zshrc
   echo 'export PATH="$PYENV_ROOT/bin:$PATH"' >> ~/.zshrc
   echo 'eval "$(pyenv init -)"' >> ~/.zshrc
   ```

3. Restart Terminal or run:

   ```bash
   exec "$SHELL"
   ```

4. Install Python 3.12.10:

   ```bash
   pyenv install 3.12.10
   pyenv global 3.12.10
   ```

5. Verify:

   ```bash
   python --version
   ```

   - It should show `Python 3.12.10`.

### 5.6 Install `nvm` and Node.js 24.12.0

You can install `nvm` via Homebrew or via the official script. Here we’ll use Homebrew.

1. Install nvm:

   ```bash
   brew install nvm
   ```

2. Create an `nvm` directory and add it to your shell configuration:

   ```bash
   mkdir -p ~/.nvm
   echo 'export NVM_DIR="$HOME/.nvm"' >> ~/.zshrc
   echo '[ -s "/opt/homebrew/opt/nvm/nvm.sh" ] && . "/opt/homebrew/opt/nvm/nvm.sh"' >> ~/.zshrc
   echo '[ -s "/opt/homebrew/opt/nvm/etc/bash_completion.d/nvm" ] && . "/opt/homebrew/opt/nvm/etc/bash_completion.d/nvm"' >> ~/.zshrc
   ```

   - Note: On Intel Macs, the Homebrew path may be `/usr/local/opt/nvm` instead of `/opt/homebrew/opt/nvm`. Adjust accordingly if needed.

3. Restart Terminal or run:

   ```bash
   exec "$SHELL"
   ```

4. Install Node 24.12.0:

   ```bash
   nvm install 24.12.0
   nvm use 24.12.0
   ```

5. Verify:
   ```bash
   node -v
   npm -v
   ```

### 5.7 Clone and Set Up the Project on macOS

1. Choose a directory for your code (for example, `~/code`):

   ```bash
   mkdir -p ~/code
   cd ~/code
   ```

2. Clone the repository:

   ```bash
   git clone <your-repo-url>
   cd lockin-proficiency-faculty-evaluation
   ```

3. Run the initial setup:

   ```bash
   make bootstrap
   ```

   - `make bootstrap` checks for `git-lfs`, initializes Git LFS, and fetches the staged sentiment-model release payload automatically. It is safe to rerun when you need to resync local setup. If an existing Git hook blocks repo-hook installation, bootstrap now falls back to `git lfs install --skip-repo` so setup can continue and then tells you about the `git lfs update --manual` / `git lfs update --force` follow-up options only if you later want Git LFS to manage hooks in that clone.

4. Start the Docker dev stack (optional but recommended for DB + Redis):

   ```bash
   make dc-start
   ```

   - This runs `make build`, `make up`, and `make migrate-dc` in sequence.

For local dev without Docker, see the next section.

---

## 6. Environment Files (.env)

The application reads configuration (database URLs, API base URLs, Redis settings, etc.) from **environment variables** loaded via `.env` files. For local development, the repository includes example files you can copy and customize.

For a first-time clone, the quickest way to create the local env files is:

```bash
cd lockin-proficiency-faculty-evaluation
make env-bootstrap
```

This creates missing `apps/backend`, `apps/frontend`, and `infra` `.env` files (including `.env.docker` variants) and also backfills any missing keys from the current `.env.example` files without overwriting existing values.

> Important: Never commit `.env` files containing real passwords, API keys, or tokens to a public repository.
> Important: `make env-bootstrap` only creates or patches files; it should not print secret values. If a command or script ever echoes a real secret, treat that as a security issue.

### 6.1 Backend `.env` files

Relevant files:

- `apps/backend/.env.example`
- `apps/backend/.env`
- `apps/backend/.env.docker`

Steps:

1. From the project root, ensure backend env files exist (or use `make env-bootstrap` above):
   ```bash
   cd lockin-proficiency-faculty-evaluation
   [ -f apps/backend/.env ] || cp apps/backend/.env.example apps/backend/.env
   [ -f apps/backend/.env.docker ] || cp apps/backend/.env.example apps/backend/.env.docker
   ```
2. Open `apps/backend/.env` in your editor and review values such as:
   - `DATABASE_URL`
   - `ALEMBIC_DATABASE_URL`
   - `DB_POOL_*`
   - `REDIS_*`
   - `RQ_WORKER_REDIS_URL` (optional; leave unset to reuse `REDIS_URL`)
   - `CORS_ORIGINS`
   - `FRONTEND_BASE_URL`

   For local development, the defaults in the example file are usually safe to start with. Only change these if you know why (for example, if your database host or port differs).

### 6.2 Frontend `.env` files

Relevant files:

- `apps/frontend/.env.example`
- `apps/frontend/.env`
- `apps/frontend/.env.docker`

Steps:

1. Ensure frontend env files exist (or use `make env-bootstrap` above):
   ```bash
   cd lockin-proficiency-faculty-evaluation
   [ -f apps/frontend/.env ] || cp apps/frontend/.env.example apps/frontend/.env
   [ -f apps/frontend/.env.docker ] || cp apps/frontend/.env.example apps/frontend/.env.docker
   ```
2. Open `apps/frontend/.env` and confirm:
   - `VITE_API_BASE_URL` points to your backend (for example, `http://localhost:8000` for local dev).
   - Any other variables (such as `VITE_APP_NAME`, `VITE_TURNSTILE_SITE_KEY`) are set appropriately for your environment.

### 6.3 Infra / Docker `.env` files

Relevant files:

- `infra/.env.example`
- `infra/.env`
- `infra/dokploy-env-strat/project.env.example`
- `infra/dokploy-env-strat/environment.staging.env.example`
- `infra/dokploy-env-strat/environment.production.env.example`
- `infra/dokploy-env-strat/service-vars.env.example`

Steps:

1. For local Docker development, ensure `infra/.env` exists (or use `make env-bootstrap` above):
   ```bash
   cd lockin-proficiency-faculty-evaluation
   [ -f infra/.env ] || cp infra/.env.example infra/.env
   ```
2. For Dokploy deployments, use:
   - `infra/dokploy-env-strat/project.env.example` for Dokploy Project variables,
     including shared runtime defaults like `DB_POOL_*`.
   - `infra/dokploy-env-strat/environment.production.env.example` or `infra/dokploy-env-strat/environment.staging.env.example` for the matching Environment variables.
     `RQ_WORKER_REDIS_URL` is optional there; leave it blank to reuse `REDIS_URL`.
   - `infra/dokploy-env-strat/service-vars.env.example` for the Dokploy service/app variable mappings that reference `${{project.KEY}}` and `${{environment.KEY}}`.
   - Fill in actual secrets only inside Dokploy or another private secret store.

Again, treat any `.env` files with real secrets as **private** and never commit them to a shared/public repository.

### 6.4 Workspace layout switching

This repository now treats `apps/backend` + `apps/frontend` as the standard layout. Older branches that still use `backend` + `frontend` are legacy.

- Prefer `git worktree` when you need to keep working on both layout families.
- If you switch one working tree between the two layouts, run:
  ```bash
  make workspace-doctor
  ```
- If the doctor reports stale ignored files from the other layout and you want to remove them safely, run:
  ```bash
  make workspace-doctor-clean
  ```
- This cleanup removes only stale ignored layout-specific files such as `.env`, `.env.docker`, `.venv`, `node_modules`, and `dist`. It must not print or expose their contents.

---

## 7. Post‑Setup: Everyday Commands (All Platforms)

Once tools and dependencies are installed, daily development on **WSL2 Ubuntu** or **macOS** (and inside Docker on Windows) looks like this:

### 7.1 Start Backend Dev Server (local FastAPI)

In your terminal:

```bash
cd lockin-proficiency-faculty-evaluation
make dev-backend
```

- This:
  - Activates the backend virtual environment.
  - Runs `uvicorn app.main:app` on port `8000`.

Visit: <http://localhost:8000/docs> for the interactive API docs.

### 7.2 Start Frontend Dev Server

In another terminal window:

```bash
cd lockin-proficiency-faculty-evaluation
make dev-frontend
```

- This runs the Vite dev server on port `5173`.

Visit: <http://localhost:5173>.

### 7.3 Run the Full Docker Dev Stack

```bash
cd lockin-proficiency-faculty-evaluation
make dc-start
```

- Recommended after bootstrap because it builds, starts, and migrates in one step.
- If images are already current and you only need containers back up, you can use:
  ```bash
  make up
  ```
- The Docker stack runs:
  - MySQL
  - Redis
  - Backend
  - `worker`
  - `import-worker`
  - `analysis-worker`
  - `analysis-ml-worker`
  - Frontend (for dev, via Node container)

To stop:

```bash
  make down
```

### 7.4 Run Checks (Lint, Tests, Formatting)

From the project root:

- **Backend + frontend formatting check:**

  ```bash
  make fmt-check
  ```

- **Lint (Ruff + ESLint):**

  ```bash
  make lint
  ```

- **Repo-local environment layout sanity check:**

  ```bash
  make repo-sanity
  ```

  - Fails if a `.venv` exists anywhere except `apps/backend/.venv`.
  - Fails if the tracked VS Code workspace settings drift away from the backend terminal profile or backend Python project mapping.

- **Frontend type checking:**

  ```bash
  make typecheck
  ```

- **Tests (backend + frontend):**

  ```bash
  make test
  ```

  - Runs backend pytest plus frontend `test:unit` and `test:integration`.

- **Backend tests only:**

  ```bash
  make test-backend
  ```

- **Frontend unit tests only (fast tier):**

  ```bash
  make test-frontend-unit
  ```

- **Frontend integration tests only (route/app-shell/MSW tier):**

  ```bash
  make test-frontend-integration
  ```

  - Uses the repo's batched integration runner for whole-suite execution.
  - If you need to debug one hotspot directly, pass explicit file targets with `npm --prefix apps/frontend run test:integration -- --run <file>`.

- **Frontend production build from the repo root:**

  ```bash
  make build-frontend
  ```

- **Full CI suite locally:**

  ```bash
  make ci
  ```

  - Mirrors the main local quality gate and includes both frontend test tiers.
  - `make secret-scan` allows explicit placeholder examples such as `<your-gemini-developer-api-key>`, including shell snippets that use a trailing line-continuation `\`.
  - If a long-running shell or agent session is interrupted, resume from the smallest unfinished checkpoint instead of restarting `make ci` from zero.

---

## 8. Troubleshooting Tips

### 7.1 “Command not found” for `docker`, `python`, `node`, or `nvm`

- Make sure you:
  - Restarted your terminal after modifying your shell configuration (`.bashrc`, `.zshrc`, etc.).
  - Completed the installation steps for each tool.
- On Windows:
  - Verify Docker Desktop is running.

### 7.2 “Switching branches left behind apps/backend or backend folders”

- Run `make workspace-doctor` from the repo root.
- If it reports stale ignored files from the opposite layout, either:
  - remove them with `make workspace-doctor-clean`, or
  - move that branch to its own `git worktree`.
- If the doctor reports a non-ignored path, stop and inspect it manually instead of deleting it blindly.
  - Make sure you opened a **new** PowerShell window after installing Git, Python, or nvm‑windows.

### 7.2 `make` is not recognized (Windows)

- On native Windows, `make` is not installed by default.
- Options:
  - Use **WSL2** (recommended) and run `make` in Ubuntu.
  - Or install a POSIX environment like Git Bash / MSYS2 that includes `make`, but note that the project is optimized for WSL2/Docker.

### 7.3 Backend Python dependencies fail on native Windows

- If native Windows backend dependency sync or local backend scripts fail:
  - Prefer:
    - **WSL2 Ubuntu** for backend dev, or
    - **Docker** (`infra/docker-compose.dev.yml`) for the backend and DB.
  - The tracked backend setup and validation path is maintained primarily for WSL2/macOS/Linux and Docker-backed workflows.

### 8.4 Ports Already in Use (8000, 5173, 3306, 6379)

- If you see errors about ports being in use:
  - Check if you already have services running on those ports.
  - Stop old processes or containers:
    ```bash
    docker ps
    docker stop <container-id>
    ```
  - Or change the ports in your local environment if needed (see `Makefile` and compose files).

### 8.5 Line Ending Issues (Windows)

- The project prefers `LF` line endings.
- On Windows, configure Git to avoid converting line endings automatically:
  ```powershell
  git config core.autocrlf input
  ```
- This helps avoid noisy diffs when running formatters (Ruff, Prettier).

### 8.6 Docker is slow or Docker Desktop shows very high memory usage

- First, distinguish reserved WSL memory from live container usage.
- Check the live containers with:
  ```bash
  docker stats --no-stream
  ```
- This repository already follows Docker's WSL performance guidance by assuming the repo lives in the Linux filesystem, such as `/home/<user>/code/...`, not under `/mnt/c/...`.
- Docker Desktop can still show several gigabytes reserved for the shared WSL VM even when the live containers are using much less.
- If WSL memory pressure is a problem on Windows, Docker recommends using WSL resource controls such as a `.wslconfig` limit and `autoMemoryReclaim`.
- Official Docker guidance:
  - WSL best practices: <https://docs.docker.com/desktop/features/wsl/best-practices/>
  - Build context and `.dockerignore`: <https://docs.docker.com/build/building/context/>

---

If you follow the steps for your operating system in order, you should end up with a working environment where:

- Backend and frontend dependencies are installed.
- Docker can run the dev stack.
- `make` commands work (in WSL2 Ubuntu or macOS).
- You can run dev servers and tests reliably.

If you run into a specific error, capture the **exact message and command**, and it will be much easier to diagnose and fix.
