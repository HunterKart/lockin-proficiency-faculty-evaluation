# Analysis Pipeline Implementation Prompt Package

Use this package instead of a single one-shot implementation prompt.

## Purpose

This package splits the aligned analysis-pipeline development plan into checkpointed execution prompts that are safe to run in separate sessions. It is designed to keep implementation bounded, documentation-aware, and reviewable across backend, frontend, and rollout work.

The package follows the settled planning authority and the current OpenAI Codex guidance for coding-agent prompts:

- define role and workflow clearly
- keep `Goal`, `Context`, `Constraints`, and `Done when` explicit
- require structured tool use, validation, and clean markdown
- keep durable repo rules in `AGENTS.md` and task-specific execution detail in prompt docs
- use subagents for bounded exploration, testing, review, and triage rather than for the whole critical path

Primary OpenAI references used for this package design:

- `https://developers.openai.com/api/docs/guides/prompt-engineering/#coding`
- `https://developers.openai.com/api/docs/guides/latest-model/#migrating-from-other-models-to-gpt-54`
- `https://developers.openai.com/codex/learn/best-practices/`

## Authority

Use this prompt package only after the planning package is aligned and the latest development plan is the execution authority.

Authority order for implementation work:

1. `.specify/memory/constitution.md`
2. `AGENTS.md`
3. nearest scoped guide such as `apps/backend/AGENTS.md` or `apps/frontend/AGENTS.md`
4. `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
5. `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`
6. `docs/planning/plans/sentiment-model-staging-and-runtime-notes.md`
7. this prompt package and its child prompts

If the package index and a child prompt ever diverge, the child prompt wins only for its own phase-specific workflow details. It must not override repo rules or planning-package behavior.

## Package-wide rules

Every child prompt in this package assumes:

- default primary execution model class: `gpt-5.4`
- one bounded implementation phase at a time unless an approved bundle prompt is explicitly chosen
- the implementer must gather repo truth before editing
- the implementer must stop at the current checkpoint instead of rolling into the next phase
- the implementer must run the exact phase validation first, then broader checks only when the current tranche justifies it
- the implementer must review the final diff for regressions and stale placeholder behavior
- the implementer must update the documentation artifacts listed in the prompt before close-out

Supported subagents and skills:

- registered agents only: `code-mapper`, `backend-developer`, `frontend-developer`, `sql-pro`, `test-automator`, `reviewer`, `debugger`
- do not invent custom subagents in this package
- use repo-local or global agent definitions as the source of truth for model and reasoning settings
- require `uncodixfy` for any `IP-11` prompt that edits visible frontend UI
- reference `frontend-design` only when `IP-11` adds a net-new visible surface or materially restructures one

Prompt-shape standard for every child prompt:

- `Goal`
- `Context`
- `Constraints`
- `Required repo authorities`
- `Preconditions`
- `Required subagents`
- `Execution steps`
- `Validation`
- `Documentation updates required before close-out`
- `Done when`
- `Final deliverables`

Required close-out artifacts for every executed phase or approved bundle:

- update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- update the phase status row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- update or create the assigned QA checklist under `docs/manual-qa/analysis-pipeline/`
- leave a practical manual-QA path where the phase produces runnable behavior:
  - either a repo-runnable seed/run/check workflow
  - or a concrete UI/API manual-QA workflow on existing runnable surfaces
- if a phase is planning-only or otherwise not meaningfully runnable yet, state in the phase doc that manual QA is not applicable and why
- note exact validation commands run, exact results, and any remaining blockers

## Package layout

- package index:
  - `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-prompt.md`
- child prompt directory:
  - `docs/planning/plans/analysis-pipeline/implementation-prompts/`
- progress ledger:
  - `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- manual QA directory:
  - `docs/manual-qa/analysis-pipeline/`

## Usage matrix

| Phase or bundle | Prompt file | Preconditions | Required subagents | Required QA doc | Checkpoint target |
| --- | --- | --- | --- | --- | --- |
| `IP-1` | `implementation-prompts/ip-01-foundation.md` | planning package aligned; `IP-0` resolved | `code-mapper`, `sql-pro`, `backend-developer`, `test-automator`; `reviewer` before sign-off | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-01-foundation-checklist.md` | `CP-1` |
| `IP-2` | `implementation-prompts/ip-02-run-lifecycle-and-trigger.md` | `IP-1` completed | `code-mapper`, `backend-developer`, `test-automator`; `reviewer` before sign-off; `debugger` if checkpoint fails | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-02-run-lifecycle-and-trigger-checklist.md` | `CP-2` |
| `IP-3` | `implementation-prompts/ip-03-quantitative-ingestion.md` | `IP-2` completed | `backend-developer`, `test-automator`; `sql-pro` if persistence semantics drift; `reviewer` before sign-off | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-03-quantitative-ingestion-checklist.md` | `CP-3` |
| `IP-4` | `implementation-prompts/ip-04-model-loader-and-primary-inference.md` | `IP-3` completed | `backend-developer`, `test-automator`; `reviewer` before sign-off | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-04-model-loader-and-primary-inference-checklist.md` | `CP-4` |
| `IP-5` | `implementation-prompts/ip-05-qualitative-ingestion-primary-only.md` | `IP-4` completed | `backend-developer`, `test-automator`; `reviewer` before sign-off | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-05-qualitative-ingestion-primary-only-checklist.md` | `CP-5` |
| `IP-6a` | `implementation-prompts/ip-06a-gemini-fallback-main-answer-sentiment.md` | `IP-5` completed | `backend-developer`, `test-automator`; `reviewer` before sign-off | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-06a-gemini-fallback-main-answer-sentiment-checklist.md` | `CP-6a` |
| `IP-6b` | `implementation-prompts/ip-06b-keyphrase-extraction-and-analysis.md` | `IP-6a` completed | `backend-developer`, `test-automator`; `reviewer` before sign-off | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-06b-keyphrase-extraction-and-analysis-checklist.md` | `CP-6b` |
| `IP-7` | `implementation-prompts/ip-07-aggregation-and-result-materialization.md` | `IP-6b` completed | `sql-pro`, `backend-developer`, `test-automator`; `reviewer` before sign-off | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-07-aggregation-and-result-materialization-checklist.md` | `CP-7` |
| `IP-8` | `implementation-prompts/ip-08-startup-reconciliation.md` | `IP-7` completed | `code-mapper`, `backend-developer`, `test-automator`; `reviewer` before sign-off; `debugger` if checkpoint fails | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-08-startup-reconciliation-checklist.md` | `CP-8` |
| `IP-9` | `implementation-prompts/ip-09-admin-run-management-apis-and-alerting.md` | `IP-8` completed | `code-mapper`, `backend-developer`, `test-automator`, `reviewer` | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-09-admin-run-management-apis-and-alerting-checklist.md` | `CP-9` |
| `IP-10` | `implementation-prompts/ip-10-result-query-apis.md` | `IP-9` completed | `code-mapper`, `backend-developer`, `test-automator`, `reviewer`; `frontend-developer` for consumer-gap confirmation before sign-off | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-10-result-query-apis-checklist.md` | `CP-10` |
| `IP-11` | `implementation-prompts/ip-11-frontend-wiring.md` | `IP-9` and `IP-10` completed | `frontend-developer`, `test-automator`, `reviewer`; `backend-developer` only if a contract bug is proven; `uncodixfy` required; `frontend-design` conditional | `docs/manual-qa/analysis-pipeline/analysis-pipeline-admin-run-management-checklist.md` and `docs/manual-qa/analysis-pipeline/analysis-pipeline-results-and-insights-checklist.md` | `CP-11` |
| `IP-12` | `implementation-prompts/ip-12-rollout-validation.md` | `IP-11` completed | `backend-developer`, `test-automator`, `reviewer`; `debugger` for failures | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-12-rollout-validation-checklist.md` and the same checklist's explicit deferred-state note for `Reports Center` and `AI Suggestions` | `CP-12` |
| `IP-4-5` bundle | `implementation-prompts/ip-04-05-model-loader-through-primary-ingestion.md` | `IP-3` completed; use only when one owner can land both `CP-4` and `CP-5` coherently | `backend-developer`, `test-automator`, `reviewer` | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-04-05-model-loader-through-primary-ingestion-checklist.md` | `CP-5` |
| `IP-6a-6b` bundle | `implementation-prompts/ip-06a-06b-fallback-and-keyphrases.md` | `IP-5` completed; use only when one owner can land both fallback and keyphrase work without reopening schema or API contracts | `backend-developer`, `test-automator`, `reviewer` | `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-06a-06b-fallback-and-keyphrases-checklist.md` | `CP-6b` |

## Bundle policy

Only these two bundled prompts are allowed:

- `IP-4-5`
- `IP-6a-6b`

Bundle rules:

- do not bundle across `IP-1`, `IP-2`, `IP-7`, `IP-8`, `IP-11`, or `IP-12`
- do not bundle across the backend contract freeze into `IP-11`
- a bundle must still satisfy every underlying phase acceptance rule, validation step, and documentation update
- a bundle must update every underlying phase status row in the development plan and the shared bundle QA doc

## Child prompts

- `implementation-prompts/ip-01-foundation.md`
- `implementation-prompts/ip-02-run-lifecycle-and-trigger.md`
- `implementation-prompts/ip-03-quantitative-ingestion.md`
- `implementation-prompts/ip-04-model-loader-and-primary-inference.md`
- `implementation-prompts/ip-05-qualitative-ingestion-primary-only.md`
- `implementation-prompts/ip-06a-gemini-fallback-main-answer-sentiment.md`
- `implementation-prompts/ip-06b-keyphrase-extraction-and-analysis.md`
- `implementation-prompts/ip-07-aggregation-and-result-materialization.md`
- `implementation-prompts/ip-08-startup-reconciliation.md`
- `implementation-prompts/ip-09-admin-run-management-apis-and-alerting.md`
- `implementation-prompts/ip-10-result-query-apis.md`
- `implementation-prompts/ip-11-frontend-wiring.md`
- `implementation-prompts/ip-12-rollout-validation.md`
- `implementation-prompts/ip-04-05-model-loader-through-primary-ingestion.md`
- `implementation-prompts/ip-06a-06b-fallback-and-keyphrases.md`
