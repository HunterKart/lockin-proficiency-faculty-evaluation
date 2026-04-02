# Temporary Prompt: Resolve Remaining Analysis Pipeline Plan Gaps

Use the prompt below as a follow-up docs-and-decisions pass before implementation starts.

```text
You are working in /home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation.

Your job is to resolve the remaining high-signal planning issues around `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, update the planning package and any other affected documentation, and then align `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-prompt.md` with the new decisions.

This is a planning and documentation task, not an application-code task.

Use the `intent-guard` skill first in a bounded pass. Stay in the same skill for investigation, findings, clarification, and resolution as needed. Start with repo truth, not assumptions.

Authority order:
1. `.specify/memory/constitution.md`
2. `AGENTS.md`
3. nearest scoped guides
4. current repository truth
5. the planning docs in scope

Primary scope:
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-codebase-audit.md`
- `docs/planning/plans/sentiment-model-staging-and-runtime-notes.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-prompt.md`

Supporting scope when needed:
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `apps/frontend/AGENTS.md`
- `docs/README.md`
- `README.md`
- `DEVELOPER-SETUP.md`
- `apps/backend/requirements-prod.in`

Mandatory subagent use:
- Use the global agents from `~/.codex/agents/`.
- Spawn at least these three in parallel at the start:
  - `reviewer` for a bounded findings pass on the planning package
  - `backend-developer` for backend execution and doc-impact review
  - `frontend-developer` for frontend handoff and contract-gap review
- Add these as needed:
  - `sql-pro` if a surviving issue touches schema, migrations, enum placement, or persistence conventions
  - `code-mapper` if a surviving issue depends on current runtime ownership or queue wiring
  - `test-automator` if test guidance or validation checkpoints need to change

Known surviving issues to investigate first:
1. The plan still leaves a dual-authority problem in execution-critical areas.
   - The spec is still called the behavioral authority, but the plan now overrides key behavior such as scheduler choice and runtime truncation cap.
   - You must make the supersession rules explicit so implementers know which artifact wins.
2. `low_confidence` semantics are still contradictory.
   - The current plan says IP-5 should persist `analysis_source = primary` with `low_confidence = true` for below-threshold primary-only results.
   - The spec, audit, and plan decisions imply `low_confidence = true` should be reserved for `primary_fallback` after Gemini failure.
   - You must resolve this and normalize the contract across plan text, acceptance criteria, and test guidance.
3. Batch failure handling is still underplanned.
   - The plan introduces `analysis_pipeline_retry_limit`, but it still does not assign where retry taxonomy, backoff, batch skip logging, and `COMPLETED/PARTIAL` batch semantics are built.
4. The keyphrase runtime contract is still incomplete.
   - The plan assumes KeyBERT plus spaCy lemmatization, but the settings, package/model choice, and worker/bootstrap requirements are still underspecified.

Operating mode:
1. Run a bounded `intent-guard` Investigation + Findings pass first.
2. Report only surviving high-signal findings.
3. If a surviving issue still needs human confirmation, stop and ask before editing docs.
4. If repo truth settles the issue safely, apply the fix directly in docs.
5. After decisions are settled, update the docs and then align `analysis-pipeline-implementation-prompt.md`.

Required outputs in this run:
1. Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md` so the surviving issues above are resolved clearly and consistently.
2. Update any other documentation files that now need alignment. This includes any of the following when the changed rule belongs there:
   - `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`
   - `docs/planning/plans/analysis-pipeline/analysis-pipeline-codebase-audit.md`
   - `docs/planning/plans/sentiment-model-staging-and-runtime-notes.md`
   - `docs/README.md`
   - `README.md`
   - `DEVELOPER-SETUP.md`
   - `AGENTS.md`
   - `apps/backend/AGENTS.md`
   - `apps/frontend/AGENTS.md`
3. Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-prompt.md` so it reflects the resolved rules exactly.

Non-goals:
- Do not implement application code.
- Do not add migrations.
- Do not change source behavior outside documentation and prompt files.

Specific resolution targets:
- Add an explicit supersession rule for plan-vs-spec conflicts in scheduler/reconciliation behavior and authoritative truncation behavior.
- Make the `low_confidence` and `analysis_source` contract internally consistent across all implementation phases, schema notes, and tests.
- Add a concrete retry/failure design block with error taxonomy, retry owner, backoff policy, batch-skip logging, and exact terminal-state handling.
- Define the keyphrase runtime prerequisites end to end, including required settings, spaCy package/model choice, and worker/bootstrap expectations.
- Re-run a narrow verification pass after the doc changes so the resolved issues are either suppressed or clearly labeled as still open.

Editing constraints:
- Keep the revised docs practical and agent-executable.
- Prefer plain language over theory.
- Preserve concrete file paths, symbol names, queue names, and config names when they are still correct.
- If you introduce a durable new repo rule, update the relevant guide in the same run.

Final response format:
- Findings or `No material issues found`
- Decisions taken
- Files changed
- Remaining open questions, if any
- Confirmation that `analysis-pipeline-implementation-prompt.md` was aligned to match
```
