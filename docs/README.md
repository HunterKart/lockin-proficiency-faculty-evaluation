# Documentation Index

This repository has a few “core” docs that define how the project is built and how contributors (including AI agents) should work. Everything else is supporting reference material.

## Start here

- **New developer setup:** `DEVELOPER-SETUP.md`
- **Non-negotiable project rules (principles, stack, workflow):** `.specify/memory/constitution.md`
- **AI agent + repo workflow guide:** `AGENTS.md`
- **Day-to-day standards (coding, testing, UX, errors):** `helpful-standards/`
- **Project overview + quick commands:** `README.md`
- **Infrastructure / deployment notes:** `infra/README.md`

## Authority & intent (to prevent drift)

If two documents conflict, the earlier item in this list wins:

1. `.specify/memory/constitution.md` — the rules and principles we do not break.
2. `AGENTS.md` — how to work in this repo (commands, guardrails, patterns).
3. `helpful-standards/*` — practical standards for writing and testing code.
4. `README.md` + `DEVELOPER-SETUP.md` — onboarding and “how to run it”.
5. `docs/*` — reference notes and runbooks (helpful, but not authoritative).
6. `specs/*` — feature specs/design notes. These may include planned work; treat them as “direction” unless you confirm the code already matches.

When describing something that is *not* current behavior yet, label it clearly as **Planned** or **Direction**.

## Key reference docs

- **Evaluations:** `docs/evaluations/README.md`
- **Geo reference data:** `docs/geo-reference.md`
- **AI / ML notes (optional):** `docs/ai-ml.md`
- **Storage and imports:** `docs/storage-and-imports.md`
- **Database schema notes:** `docs/database-schema.md`
- **Manual QA:** `docs/manual-qa/`
- **Security audit report:** `docs/security-audit-report.md`
- **Auth throttling runbooks:** `docs/runbooks/`
