# AI / ML Notes (Optional)

Most day-to-day development does **not** require the ML toolchain. The Docker dev stack uses `apps/backend/requirements-docker-dev.txt` (CPU-only) so it runs on typical machines and matches CI.

Use this note only if you are working on local ML experiments, fine-tuning, or model export.

## Staged Sentiment Release (Planned)

The main repository now owns the approved sentiment-model release payload under:

- `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/`

This is a **staged asset only** for later implementation work. The repository does not yet load or execute that model at runtime in the current shipped backend path.

The staged payload is tracked through Git LFS. In the normal contributor flow, `make bootstrap` now checks for `git-lfs`, runs `git lfs install`, and fetches the staged model payload automatically after the `git-lfs` binary is installed on the machine.

For the release provenance, inference contract, and the planned future Gemini fallback direction, see:

- `docs/planning/plans/sentiment-model-staging-and-runtime-notes.md`

## Fine-tuning workflow (directional)

1. Prepare an environment
    - Local virtualenv: `make setup` installs `apps/backend/requirements-dev.txt` (larger; includes training deps).
    - Docker option (GPU-capable hosts only): rebuild apps/backend/worker with the dev requirements file:
      - `docker compose -f infra/docker-compose.dev.yml build backend worker --build-arg REQUIREMENTS_FILE=requirements-dev.txt`

2. Fine-tune
    - Keep training scripts under `apps/backend/app/` so they can reuse config and utilities.
    - Record base checkpoint, dataset version, hyperparameters, and seeds for reproducibility.

3. Export CPU-friendly artifacts
    - Save artifacts so the CPU-only runtime can load them (the dev Docker stack and production images default to CPU installs).
    - Prefer ONNX exports when practical for predictable CPU inference.

4. Verify in the CPU stack
    - Run inference locally via `make dev-backend` (local venv) or the Docker backend.
    - Rebuild dev images (`make build`) if the runtime image needs new artifacts.

5. Keep dependency locks aligned
    - Regenerate `requirements.txt`, `requirements-dev.txt`, and `requirements-docker-dev.txt` with `make compile-reqs` when dependencies change.
    - CI and Docker dev use `apps/backend/requirements-docker-dev.txt`; keep it in sync with `apps/backend/requirements-dev.txt` aside from CPU/GPU wheel differences.
