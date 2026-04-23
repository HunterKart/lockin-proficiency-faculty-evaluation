# Documentation Index

This repository has a few “core” docs that define how the project is built and how contributors (including AI agents) should work. Everything else is supporting reference material.

## Start here

- **New developer setup:** `DEVELOPER-SETUP.md`
- The old-flow happy path in that setup guide is `make bootstrap` then `make dc-start`.
- **Non-negotiable project rules (principles, stack, workflow):** `.specify/memory/constitution.md`
- **AI agent + repo workflow guide:** `AGENTS.md` (includes the repo-wide `Caveman` communication/compression policy)
- **Scoped app guides:** `apps/backend/AGENTS.md`, `apps/frontend/AGENTS.md`
- **Day-to-day standards (coding, testing, UX, errors):** `helpful-standards/`
- **Project overview + quick commands:** `README.md`
- **Infrastructure / deployment notes:** `infra/README.md`
- **VPS hardening / maintenance runbook:** `docs/runbooks/hostinger-vps-baseline.md`
- **Repository scale baseline / observability runbook:** `docs/runbooks/repository-scale-baseline-and-observability.md`
- **Repo worktree / workspace / secret hygiene runbook:** `docs/runbooks/repo-worktree-and-secret-hygiene.md`
- **Planned active roadmap / recovery checkpoints:** `docs/planned/`

Secret-scan note:

- `make secret-scan` treats explicit placeholders such as `<your-gemini-developer-api-key>` as safe examples, including shell-doc snippets that use a trailing line-continuation `\`.

For detailed contributor workflow rules, use `AGENTS.md` and the scoped app guides as the authoritative references. Repo-facing agent output defaults to `caveman:caveman` in `full` mode when the active environment exposes the `Caveman` plugin, and authoritative natural-language governance docs may use `caveman:compress` when that keeps headings, code, links, commands, paths, and policy meaning intact. For UI/UX guardrails, use `helpful-standards/ui-ux-principles.md`. Table/matrix pagination, stable page-table state shells, search/filter, zero-row footer hiding, action-pattern, and shared-footer rules live there and in `apps/frontend/AGENTS.md`. Speckit command flow and artifact scaffolding live under `.specify/templates/` and `.specify/scripts/`.

## Authority & intent (to prevent drift)

If two documents conflict, the earlier item in this list wins:

1. `.specify/memory/constitution.md` — the rules and principles we do not break.
2. Root `AGENTS.md` — repo-wide workflow, commands, validation gates, and cross-cutting guardrails.
3. The nearest scoped `AGENTS.md` — backend or frontend rules that apply within that app.
4. `helpful-standards/*` — practical standards for writing and testing code.
5. `README.md` + `DEVELOPER-SETUP.md` — onboarding and “how to run it”.
6. `docs/*` — reference notes and runbooks (helpful, but not authoritative).
7. Archived planning artifacts outside the living docs set — treat any leftovers as historical context only.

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
- **Evaluation analytics remediation ledger:** `docs/evaluation-analytics-remediation.md`
- **Geo reference data:** `docs/geo-reference.md`
- **AI / ML notes (optional):** `docs/ai-ml.md`
- **Database schema notes:** `docs/database-schema.md`
- **Repository scale hardening + URL hygiene archive (Completed):** `docs/planned/repository-scale-hardening-and-url-hygiene-plan.md`
- **Evaluator execution seed + checklist:** `docs/manual-qa/evaluator-execution-seed-and-checklist.md`
- **Analysis-pipeline seed + checklist:** `docs/manual-qa/analysis-pipeline/analysis-pipeline-seed-and-checklist.md`
- **Dashboard end-to-end seed + checklist:** `docs/manual-qa/dashboard-end-to-end-seed-and-checklist.md`
- **University Setup scale closeout seed + checklist:** `docs/manual-qa/university-setup-scale-closeout-seed-and-checklist.md`
- **Analysis-pipeline manual QA checklists:** `docs/manual-qa/analysis-pipeline/`
- **Repo worktree + workspace + secret hygiene:** `docs/runbooks/repo-worktree-and-secret-hygiene.md`
- **Repository scale baseline + observability runbook:** `docs/runbooks/repository-scale-baseline-and-observability.md`
- **Auth throttling runbooks:** `docs/runbooks/`
