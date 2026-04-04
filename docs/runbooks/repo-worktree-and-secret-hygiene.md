# Repo Worktree and Secret Hygiene

This runbook covers two related operational rules:

1. Keep legacy `backend/frontend` branches isolated from the `apps/` layout.
2. Keep real secrets out of tracked files, logs, and branch-switch cleanup flows.

## 1. Preferred branch workflow

- `apps/backend` + `apps/frontend` is the standard layout going forward.
- Older branches that still use `backend` + `frontend` are legacy.
- Prefer a separate `git worktree` for legacy branches instead of switching one working tree back and forth.

Example:

```bash
git worktree add ../lockin-proficiency-faculty-evaluation-legacy develop
```

If you must switch one working tree between layout families, run:

```bash
make workspace-doctor
```

If the doctor reports only stale ignored layout files and you want to remove them:

```bash
make workspace-doctor-clean
```

`workspace-doctor-clean` only removes stale ignored files from the opposite layout family, such as `.env`, `.env.docker`, `.venv`, `node_modules`, and `dist`.

## 2. Tracked secret rules

- Keep only `.env.example` and `.template` env files in Git.
- Real `.env`, `.env.docker`, deployment env files, and rotated credentials must stay ignored or live in a private secret store.
- Run:

```bash
make repo-sanity
make secret-scan
```

before pushing env, config, CI, or security-sensitive changes.

`repo-sanity` blocks tracked real env files, legacy layout drift, and tracked VS Code workspace drift around the backend terminal activation profile. `secret-scan` checks tracked file contents for likely real secret values.

The scanner intentionally allows explicit placeholders such as `<your-gemini-developer-api-key>`, including shell examples that end the assignment with a line-continuation `\`.

## 3. If a likely secret is found

Treat it as an incident until proven otherwise.

1. Rotate the credential immediately if it was real.
2. Check whether it was committed, pushed, or shared outside your machine.
3. If it was shared in Git history, decide whether history scrubbing is required.
4. Remove the secret from tracked files and regenerate local env files from the examples if needed.
5. Re-run `make repo-sanity` and `make secret-scan`.

Treat any likely tracked secret as compromised immediately. Rotate it first, then review whether it was committed, pushed, or shared elsewhere before deciding whether history scrubbing is required.

## 4. Additional platform protection

- Enable GitHub secret scanning and push protection when the repository/account plan supports it.
- Treat GitHub scanning as an extra layer, not a replacement for local checks and CI guards.
