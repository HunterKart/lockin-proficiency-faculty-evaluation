# Temporary Prompt: Implement the Analysis Pipeline Phase by Phase

Use the prompt below only after the planning package is aligned. If the plan-resolution prompt has already changed the docs, use the latest versions of those docs instead of stale copies.

```text
You are working in /home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation.

Implement the analysis pipeline one implementation phase at a time using `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md` as the primary execution guide. If this prompt and the latest plan disagree, stop and reconcile the docs first before changing code.

Primary execution documents:
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `apps/frontend/AGENTS.md`
- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`
- `docs/planning/plans/sentiment-model-staging-and-runtime-notes.md`

Core rules:
- Implement one IP at a time.
- Do not start the next IP until the current IP checkpoint passes.
- Do not edit outside the current phase unless the current phase cannot pass without that change.
- Preserve async thin handlers, service-owned domain logic, append-only Alembic history, MySQL timezone handling, requestId-safe errors, and the queue split between `analysis` and `analysis-ml`.
- Update docs in the same phase when behavior or operator workflow changes.
- For frontend UI work, preserve the existing visual language. Use `uncodixfy` if available for any UI code, but do not redesign the screens unless the plan explicitly requires it.

Use the global agents from `~/.codex/agents/` this way:
- `code-mapper`
  - Use at the start of each backend-heavy IP to map the current ownership seam before editing.
  - Mandatory for IP-1, IP-2, IP-8, IP-9, and IP-10.
- `sql-pro`
  - Use for schema, constraints, migration design, enum placement, and aggregation/materialization query review.
  - Mandatory for IP-1 and IP-7.
  - Optional for IP-3 if ingestion persistence or audit storage gets tricky.
- `backend-developer`
  - Use for service, job, model, endpoint, and startup wiring.
- `frontend-developer`
  - Use once the IP-9 and IP-10 payloads are frozen.
  - Own clients, hooks, mapping, and page wiring without redesigning the existing shells.
- `test-automator`
  - Use at the end of every IP to add the exact tests named in the plan and run only the phase-targeted checks before broader gates.
- `reviewer`
  - Use after major slices land to detect contract drift, hidden placeholder fallbacks, table-rule violations, missing warning states, or missed documentation updates.
- `debugger`
  - Use when a checkpoint fails or async, queue, reconciliation, or state behavior is unclear.
  - Fix root cause before widening retries, exception handling, or timeouts.

Execution sequence:

1. IP-1 Foundation
- Map `apps/backend/app/core/config.py`, current model loading, Alembic conventions, and evaluation models.
- Implement settings, companion ORM file, and one append-only migration.
- Verify:
  - `analysis_pipeline_enabled` stays false
  - invalid settings are rejected
  - `evaluation_low_confidence_threshold` remains independent from the new analysis threshold
  - companion models import cleanly
  - `alembic upgrade head` passes
  - the phase-specific schema tests pass
- Stop at CP-1: only config, schema, and models are live.

2. IP-2 Run lifecycle and period-end trigger
- Map the current end-of-period path in `apps/backend/app/jobs/evaluations.py`, queue helpers, and service boundaries.
- Implement `analysis_runs.py`, `analysis_preflight.py`, and `apps/backend/app/jobs/evaluation_analysis.py` without introducing a new scheduler.
- Verify:
  - one eligible ended period creates one run
  - duplicate trigger attempts are replay-safe
  - zero-response periods end with terminal success and `no_responses = true`
  - `COMPLETED/PARTIAL` is distinct from `COMPLETED`
  - preflight failures persist actionable summaries
- Stop at CP-2: run creation is safe, batch work is still stubbed.

3. IP-3 Quantitative ingestion only
- Implement durable quantitative Pipeline Phase 1 ingestion only.
- Verify exact sums, counts, averages, weighted sums, shared-template behavior, separate-template behavior, and durable normalization audit fields from hand-calculable fixtures.
- Stop at CP-3: quantitative intermediates are correct and restart-safe at run level.

4. IP-4 Model loader and standalone primary inference
- Implement `analysis_sentiment.py` as a standalone component with no DB writes.
- Verify:
  - missing or malformed files fail fast
  - `label_map.json` is the only mapping source
  - runtime max length is exactly `256`
  - output shape matches the exact `primary_*` contract
- Stop at CP-4: model loading is trustworthy before pipeline integration.

5. IP-5 Qualitative ingestion with primary model only
- Wire IP-4 into ingestion for qualitative rows only.
- Verify:
  - quantitative and qualitative intermediate rows coexist
  - below-threshold primary results persist exactly as the latest plan now requires
  - the legacy low-confidence setting is not read or mutated
  - skipped, truncated, and below-minimum cases retain explicit flags
- Stop at CP-5: qualitative primary-only flow is stable.

6. IP-6a Gemini fallback for main answer sentiment
- Extend `analysis_sentiment.py` for low-confidence fallback on `analysis-ml`.
- Verify:
  - Gemini success updates only the authoritative final fields
  - `primary_*` remains unchanged
  - Gemini failure yields the exact fallback contract required by the latest plan
  - the exact three-key JSON contract is enforced
  - empty or whitespace-only input returns the neutral fallback object
- Stop at CP-6a: answer-level fallback semantics are correct and there are no `gemini_*` columns.

7. IP-6b Keyphrase extraction and two-stage keyphrase analysis
- Implement `analysis_keyphrases.py`, KeyBERT extraction, single-word inheritance, multi-word independent analysis, and lemmatized frequency normalization on `analysis-ml`.
- Verify:
  - single-word keyphrases inherit parent authoritative sentiment
  - multi-word keyphrases analyze independently
  - Gemini is used only for eligible multi-word below-threshold cases
  - normalized lemma frequencies are exact
- Stop at CP-6b: keyphrase intermediates are correct and separated from answer-level rows.

8. IP-7 Aggregation and result materialization
- Implement aggregation and materialization in `analysis_aggregation.py` and `analysis_results.py`.
- Verify:
  - faculty, subject, department, and university rows materialize correctly
  - subject rows stay quantitative-only
  - hand-calculated 60/40 values match exactly
  - `score_composition` uses only the approved enum values
  - `partial_fallback` is separate from `score_composition`
  - `faculty_with_no_results` and `low_confidence_response_count` are correct
- Stop at CP-7: backend data is materially correct before startup or API exposure.

9. IP-8 Startup reconciliation
- Map `apps/backend/app/main.py`, run-state logic, and analysis queue entrypoints before editing startup flow.
- Implement reconciliation guarded by `analysis_pipeline_reconciliation_cutover_at`.
- Verify:
  - stranded `IN_PROGRESS` runs are detected and re-enqueued
  - historical ended periods before cutover are not re-enqueued
  - stranded runs do not remain non-terminal indefinitely
- Stop at CP-8: startup recovery is safe and cutover-aware.

10. IP-9 Admin run-management APIs and alerting
- Add admin list, detail, rerun, and escalation flows.
- Verify:
  - admin list and detail endpoints return real metadata
  - rerun is allowed only from `FAILED`
  - rerun of `COMPLETED` is rejected with the exact domain contract
  - `COMPLETED/PARTIAL` escalation is explicit and auditable
  - `FAILED` and `COMPLETED/PARTIAL` produce both inbox and email side effects
- Stop at CP-9: operator controls and alerts are stable.

11. IP-10 Result query APIs with evaluator-source derivation
- Add faculty, department, and university result endpoints and evaluator-source filters derived from retained intermediates only.
- Verify:
  - combined results work for all three scopes
  - student-only and department-head-only filters do not rerun analysis
  - incomplete-result warning is present in the response contract
  - valid empty-state payloads are explicit
  - every named frontend contract gap from the plan is either resolved in the response shape or documented as an IP-11 adaptation item
- Stop at CP-10: backend contracts are stable enough for frontend wiring.

12. IP-11 Frontend wiring
- Do not start frontend implementation until IP-9 admin contracts and IP-10 result-query contracts are stable.
- Add API clients under `apps/frontend/src/api/evaluations/`.
- Add hooks under `apps/frontend/src/hooks/`.
- Replace placeholder data in:
  - `apps/frontend/src/features/evaluations/faculty/FacultyEvaluationResultsDashboard.tsx`
  - `apps/frontend/src/features/evaluations/department-head/DepartmentHeadEvaluationResultsDashboard.tsx`
  - `apps/frontend/src/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard.tsx`
  - `apps/frontend/src/features/evaluations/faculty/FacultyEvaluationInsightsPage.tsx`
  - `apps/frontend/src/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage.tsx`
  - `apps/frontend/src/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage.tsx`
- If an admin run-management page is added, prefer a dedicated surface under `apps/frontend/src/features/evaluations/admin/` and update routing/menu files only as needed.
- Require explicit handling for:
  - loading
  - valid empty
  - request failure
  - visible `COMPLETED/PARTIAL` warning
  - blocked rerun of `COMPLETED`
  - explicit escalation flow for `COMPLETED/PARTIAL`
- Require explicit mapping code for backend-to-UI shape mismatches, especially identifiers and nested collections. Do not silently reuse current placeholder keys or static arrays.
- If the admin run list is table-based, follow repo table rules: `TablePagination`, debounced query inputs, pagination reset on filter changes, and explicit action controls instead of row-click.
- Stop at CP-11: frontend renders real data and all required states are visible and tested.

13. IP-12 Rollout validation
- Validate one normal path, one failure path, and one reconciliation path.
- Verify queue and worker readiness for both `analysis` and `analysis-ml`.
- Keep production disabled until validation passes.

Testing rules:
- Start with unit tests when the phase introduces a narrow contract or pure seam.
- Start with integration tests when the risk surface is persistence, queues, API shape, routing, or orchestration.
- If both are needed, lock the local contract first with unit tests, then prove the workflow with integration tests.
- Keep tests phase-scoped, deterministic, and exact. No sleeps, no vague success assertions.

Minimum test progression:
- IP-1: focused backend unit + schema integration + `alembic upgrade head`
- IP-2: run lifecycle unit + integration
- IP-3: quantitative ingestion integration
- IP-4: standalone loader unit tests
- IP-5: ingestion integration extension
- IP-6a: sentiment unit + fallback integration
- IP-6b: keyphrase unit + integration
- IP-7: aggregation integration
- IP-8: reconciliation integration
- IP-9: admin API integration
- IP-10: results API integration
- IP-11: frontend integration tests with MSW for success, empty, failure, and `COMPLETED/PARTIAL`
- IP-12: rollout integration plus readiness evidence

Frontend validation minimum:
- `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-results-pages.test.tsx`
- plus any dedicated admin run-management integration test if that UI lands in the same tranche
- plus `npm --prefix apps/frontend run build`

Broader gate rule:
- During implementation, run only the focused test files named for the current phase.
- Expand to `make test-backend`, `make test-frontend-unit`, or `make test-frontend-integration` when a meaningful slice completes.
- Run `make ci` only when crossing a repo-wide risk boundary or before handoff or merge readiness.
- Final ready-to-merge gate: `make fmt`, `make ci`, and `cd apps/frontend && npm run build`.

Stop conditions:
- If any checkpoint fails, stop phase progression.
- Invoke `debugger`, capture the exact failure, reproduce the smallest failing case, and fix the root cause before continuing.
- Do not mask failures with retries, broader exception handling, or timeout inflation.

Documentation update rule:
- Update docs in the same phase when behavior changes.
- Minimum set by change type:
  - new or changed settings or worker env: `apps/backend/.env.example`
  - changed commands, worker startup, queue topology, or operator workflow: `README.md`, `DEVELOPER-SETUP.md`, and `docs/README.md`
  - changed current runtime behavior or operator semantics for the analysis pipeline: update the relevant planning and runtime docs
  - new durable workflow or validation rules for future contributors: update `AGENTS.md` and/or the scoped guide that owns the rule

Final response after each phase:
- Files changed
- Tests run
- Checkpoint status
- Remaining blockers, if any
```
