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
- **Repo worktree / workspace / secret hygiene runbook:** `docs/runbooks/repo-worktree-and-secret-hygiene.md`

Secret-scan note:

- `make secret-scan` treats explicit placeholders such as `<your-gemini-developer-api-key>` as safe examples, including shell-doc snippets that use a trailing line-continuation `\`.

For detailed contributor workflow rules, use `AGENTS.md` and the scoped app guides as the authoritative references. For UI/UX guardrails, use `helpful-standards/ui-ux-principles.md`. Table/matrix pagination, search/filter, action-pattern, and shared-footer rules live there and in `apps/frontend/AGENTS.md`. Speckit command flow and artifact scaffolding live under `.specify/templates/` and `.specify/scripts/`.

## Authority & intent (to prevent drift)

If two documents conflict, the earlier item in this list wins:

1. `.specify/memory/constitution.md` — the rules and principles we do not break.
2. Root `AGENTS.md` — repo-wide workflow, commands, validation gates, and cross-cutting guardrails.
3. The nearest scoped `AGENTS.md` — backend or frontend rules that apply within that app.
4. `helpful-standards/*` — practical standards for writing and testing code.
5. `README.md` + `DEVELOPER-SETUP.md` — onboarding and “how to run it”.
6. `docs/*` — reference notes and runbooks (helpful, but not authoritative).
7. `specs/*` — feature specs/design notes. These may include planned work; treat them as “direction” unless you confirm the code already matches.

When describing something that is _not_ current behavior yet, label it clearly as **Planned** or **Direction**.

Guide ownership rule:

- Root `AGENTS.md` owns repo-wide workflow, validation, and cross-app sharp edges.
- Scoped app guides own app-local APIs, tests, tooling quirks, and file maps.
- `.specify/*` owns Speckit template and command-flow details; it should complement repo workflow docs rather than compete with them.
- If a rule matters for repo-root or cross-app work, it must not live only in a scoped guide.

## Key reference docs

- **Evaluations:** `docs/evaluations/README.md`
- **Evaluation Results module spec:** `docs/evaluations/evaluation-results-module-spec.md`
- **Reports Center module spec:** `docs/evaluations/reports-center-module-spec.md`
- **Faculty Directory module spec:** `docs/evaluations/faculty-directory-module-spec.md`
- **AI Suggestions module spec:** `docs/evaluations/ai-suggestions-module-spec.md`
- **Historical evaluations implementation handoffs:** `docs/planning/handoffs/2026-04-05-university-setup-historical-evaluations-data-model-handoff.md`, `docs/planning/handoffs/2026-04-05-university-setup-historical-evaluations-implementation-handoff.md`, `docs/planning/handoffs/2026-04-10-analysis-scope-rollups-and-historical-analysis-handoff.md`
- **Geo reference data:** `docs/geo-reference.md`
- **AI / ML notes (optional):** `docs/ai-ml.md`
- **Staged sentiment model + planned runtime note:** `docs/planning/plans/sentiment-model-staging-and-runtime-notes.md`
- **Analysis-pipeline implementation prompt package:** `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-prompt.md`
- **Database schema notes:** `docs/database-schema.md`
- **Evaluator execution seed + checklist:** `docs/manual-qa/evaluator-execution-seed-and-checklist.md`
- **Analysis-pipeline seed + checklist:** `docs/manual-qa/analysis-pipeline/analysis-pipeline-seed-and-checklist.md`
- **Dashboard end-to-end seed + checklist:** `docs/manual-qa/dashboard-end-to-end-seed-and-checklist.md`
- **Analysis-pipeline manual QA checklists:** `docs/manual-qa/analysis-pipeline/`
- **Repo worktree + workspace + secret hygiene:** `docs/runbooks/repo-worktree-and-secret-hygiene.md`
- **Auth throttling runbooks:** `docs/runbooks/`
