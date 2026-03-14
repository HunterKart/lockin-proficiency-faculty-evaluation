# Documentation Index

This repository has a few “core” docs that define how the project is built and how contributors (including AI agents) should work. Everything else is supporting reference material.

## Start here

- **New developer setup:** `DEVELOPER-SETUP.md`
- **Non-negotiable project rules (principles, stack, workflow):** `.specify/memory/constitution.md`
- **AI agent + repo workflow guide:** `AGENTS.md`
- **Scoped app guides:** `apps/backend/AGENTS.md`, `apps/frontend/AGENTS.md`
- **Day-to-day standards (coding, testing, UX, errors):** `helpful-standards/`
- **Project overview + quick commands:** `README.md`
- **Infrastructure / deployment notes:** `infra/README.md`
- **VPS hardening / maintenance runbook:** `docs/runbooks/hostinger-vps-baseline.md`

For Codex planning work, prefer Plan Mode after inspecting the repo and verifying the relevant context. Contributors who still have `create-plan` installed can use it as a legacy helper, but repository guidance does not depend on it. For Codex UI/UX work, `AGENTS.md` and `apps/frontend/AGENTS.md` define when `uncodixfy` must be used, while `helpful-standards/ui-ux-principles.md` is the written fallback when that skill is unavailable in the current environment.

## Authority & intent (to prevent drift)

If two documents conflict, the earlier item in this list wins:

1. `.specify/memory/constitution.md` — the rules and principles we do not break.
2. Root `AGENTS.md` — repo-wide workflow, commands, validation gates, and cross-cutting guardrails.
3. The nearest scoped `AGENTS.md` — backend or frontend rules that apply within that app.
4. `helpful-standards/*` — practical standards for writing and testing code.
5. `README.md` + `DEVELOPER-SETUP.md` — onboarding and “how to run it”.
6. `docs/*` — reference notes and runbooks (helpful, but not authoritative).
7. `specs/*` — feature specs/design notes. These may include planned work; treat them as “direction” unless you confirm the code already matches.

When describing something that is *not* current behavior yet, label it clearly as **Planned** or **Direction**.

Guide ownership rule:

- Root `AGENTS.md` owns repo-wide workflow, validation, and cross-app sharp edges.
- Scoped app guides own app-local APIs, tests, tooling quirks, and file maps.
- If a rule matters for repo-root or cross-app work, it must not live only in a scoped guide.

## Key reference docs

- **Evaluations:** `docs/evaluations/README.md`
- **Geo reference data:** `docs/geo-reference.md`
- **AI / ML notes (optional):** `docs/ai-ml.md`
- **Storage and imports:** `docs/storage-and-imports.md`
- **Database schema notes:** `docs/database-schema.md`
- **Manual QA:** `docs/manual-qa/`
- **Security audit report:** `docs/security-audit-report.md`
- **Auth throttling runbooks:** `docs/runbooks/`
