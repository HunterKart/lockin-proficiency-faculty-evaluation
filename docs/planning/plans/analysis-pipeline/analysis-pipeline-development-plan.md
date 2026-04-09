# Analysis Pipeline Development Plan

## 0. Preliminary decisions

This section records the confirmed implementation decisions that must not be re-derived during execution.

### PD-1. Runtime inference max length

- Confirmed runtime cap: `256`
- Evidence summary:
  - `training_config.yaml` sets `max_length: 256`
  - `artifact-manifest.json` mirrors `training_config.max_length: 256`
  - `tokenizer_config.json` sets `max_length: 128`, which is treated as a tokenizer default hint rather than the release contract
  - `config.json` does not define `max_length`; its architectural ceiling is `max_position_embeddings = 514`
- Implementation rule:
  - The runtime loader must enforce `256` as the authoritative inference cap.
  - The loader must not silently use the tokenizer default `128`.
  - The loader must not infer a larger cap from `max_position_embeddings`.

### PD-2. Analysis ORM placement

- Confirmed placement: create analysis ORM tables in a companion model file, not in `apps/backend/app/models/evaluations.py`.
- Confirmed companion path for planning purposes: `apps/backend/app/models/evaluations_analysis.py`
- Reasoning summary:
  - `apps/backend/app/models/evaluations.py` is already large and spans multiple subdomains.
  - Analysis tables are downstream, derived, and aggregation-oriented rather than part of the evaluator transaction path.
- Migration convention to follow:
  - Next 4-digit sequential Alembic prefix after `0033_eval_execution_foundation.py`
  - Explicit `pk_`, `uq_`, `ck_`, `fk_`, and `ix_` naming
  - Guarded alters for existing tables
  - Backfill-then-tighten nullability where a required column is added to populated tables

### PD-3. `score_composition` enum

- Confirmed canonical enum values:
  - `composite`
  - `quantitative_only`
  - `qualitative_only`
  - `single_source_student`
  - `single_source_department_head`
- Important rule:
  - `partial_fallback` is not part of `score_composition`; it remains a separate result flag.
- Naming note:
  - These singular names are the canonical persisted enum values and are now mirrored directly in the aligned v2.1 spec.

### PD-4. Gemini prompt template

- Confirmed prompt contract:

```text
"You are a sentiment scoring function.\nAnalyze the input text and return only a JSON object with exactly three keys: \"positive\", \"neutral\", and \"negative\".\nEach value must be a float between 0.0 and 1.0.\nThe three values must sum to 1.0.\nIf the input text is empty or whitespace-only, return {\"positive\": 0.0, \"neutral\": 1.0, \"negative\": 0.0}.\nDo not return any other keys, text, explanation, markdown, or code fences.\nInput text:\n<<<INPUT_TEXT>>>\nOutput format:\n{\"positive\": <float>, \"neutral\": <float>, \"negative\": <float>}"
```

### PD-5. Queue topology

- Existing queues remain unchanged:
  - `default` for current lifecycle jobs
  - `email` for email jobs
- Confirmed new topology:
  - `analysis` for run orchestration, run-state transitions, period-end enqueueing, and reconciliation jobs
  - `analysis-ml` for local `transformers` inference and Gemini fallback calls
- Worker expectations:
  - `analysis` runs on a separate worker process from `analysis-ml`
  - `analysis` should stay fast and use a lightweight timeout budget aligned with existing lifecycle work, defaulting to `120` seconds unless an implementation-specific reason is documented
  - `analysis-ml` should assume a longer timeout budget of `300` to `600` seconds
  - local and staging environments should run at least one worker per queue
  - exact worker counts remain deployment-time configuration

### PD-6. Authority and supersession inside the planning package

- Authority order for this planning package:
  - `.specify/memory/constitution.md`
  - `AGENTS.md` plus scoped guides
  - this development plan for execution-critical repo-derived overrides
  - `docs/planning/plans/analysis_pipeline_feature_spec_v2.md` for the target behavioral contract after the same overrides are mirrored there
  - `docs/planning/plans/sentiment-model-staging-and-runtime-notes.md` for staged sentiment-asset identity, payload path, and current non-active status
- Explicit execution-critical overrides that this plan settles:
  - scheduler and reconciliation implementation uses the existing delayed-RQ lifecycle pattern, not APScheduler
  - queue topology uses `default`, `email`, `analysis`, and `analysis-ml`
  - analysis settings use the `analysis_pipeline_*` namespace
  - runtime truncation cap is `256`
  - retry policy uses `analysis_pipeline_retry_limit`
  - keyphrase runtime uses bootstrap-cached assets with no runtime downloads
- Implementer rule:
  - if the spec and this plan disagree in one of the overridden areas above, this plan wins until the spec is updated in the same change set
  - outside those overridden areas, the spec remains the target behavioral reference

### PD-7. Result API contract strategy

- Backend result-query APIs must expose normalized backend-native contracts aligned to the analysis domain, period scope, evaluator-source filters, aggregate summaries, warnings, and stable identifiers.
- The current faculty, department-head, and university-admin result and insights pages are placeholder consumers only; they do not define the backend payload contract.
- IP-10 owns the normalized backend contract. IP-11 owns the explicit frontend mapping layer that reshapes those normalized responses into the existing dashboard and report view-models where needed.

### PD-8. Evaluator-source derivation strategy

- v1 keeps evaluator-source derivation on-demand at query time from retained intermediate records.
- Do not add helper views, cache tables, or extra persisted student-only / department-head-only result rows in v1.
- Result and storage contracts should remain compatible with later optimization, but no v1 implementation task should depend on cached derived storage.

### PD-9. Gemini observability and notification reuse

- Gemini and fallback observability is metadata-only in v1.
- Structured logs may include run identifiers, request IDs when available, batch or response identifiers, model name, attempt count, latency, usage metadata when available, outcome, fallback reason, and exception class.
- Structured logs must not retain raw Gemini request bodies, raw Gemini responses, or raw evaluation text.
- `FAILED` and `COMPLETED/PARTIAL` alerting reuses the existing inbox and email infrastructure and dispatch patterns already present in the repository.
- v1 does not add a dedicated analysis-only notification template family; analysis-specific wording or action types must fit inside the existing notification and email flows.

## 1. Executive summary

This module is a new post-period evaluations slice that extends the existing evaluation lifecycle, queue, schema, and admin surfaces without changing current evaluator execution behavior.

Execution authority for repo-derived implementation details now follows `PD-6`. Repository-state authority for staged sentiment-model identity and current non-active status remains `docs/planning/plans/sentiment-model-staging-and-runtime-notes.md`. Current codebase evidence still shows that runtime model activation is not implemented yet.

The implementation path remains:

1. Add explicit analysis schema and run-state tracking.
2. Add analysis services and RQ jobs with preflight and reconciliation.
3. Activate the local staged transformers model path with strict metadata validation.
4. Add Gemini fallback as the authoritative low-confidence path.
5. Expose admin run-management and result-query APIs.
6. Wire frontend consumers only after backend contracts stabilize.

### Manual QA artifact rule

Every implementation phase in this package that produces runnable behavior must leave a practical manual-QA path, not only automated evidence.

- Acceptable manual-QA closeout artifacts:
  - a repo-runnable seed/run/check workflow
  - a concrete UI/API manual-QA workflow built on existing runnable surfaces
- If a phase is planning-only or otherwise not meaningfully runnable yet, the phase documentation must say manual QA is not applicable and why.
- Automated tests alone are not sufficient phase closeout evidence when a practical manual-QA path is feasible.

## 2. Authoritative scope baseline from v2.1

The canonical source is `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`, content version `2.1 (Revised)`.

This module is a batch-oriented, event-triggered, two-phase pipeline that runs after an evaluation period ends. It must:

- Support `TemplateMode.SHARED` and `TemplateMode.SEPARATE`
- Support `4/5/7-point Likert` scales
- Keep quantitative plus qualitative scoring with v2.1 composition rules
- Retain permanent intermediate records needed for evaluator-source derivation and recovery-safe aggregation
- Support admin run management, failed and partial visibility, reruns only from `FAILED`, and locked `COMPLETED` and `COMPLETED/PARTIAL` unless explicitly escalated
- Treat the staged Hugging Face and PyTorch model as the intended default sentiment classifier once activated
- Support Gemini fallback for low-confidence qualitative answers and low-confidence multi-word keyphrases
- Persist both primary raw output and authoritative final output using the exact required storage fields

For naming clarity in this plan:

- `Pipeline Phase 1` means the spec-defined ingestion phase
- `Pipeline Phase 2` means the spec-defined aggregation phase
- `Implementation Phase` or `IP` means the execution sequence in this plan

## 3. Key deltas learned from v1

- v1 lacked the v2.x structural addendum for shared versus separate evaluator handling.
- v2.1 now requires explicit preflight handling of `TemplateMode.SHARED` and `TemplateMode.SEPARATE`.
- v2.1 is explicitly bound to live `4/5/7-point` Likert support.
- Subject-level detail is now quantitative-only.
- Low-confidence handling is no longer a neutral override; it now requires Gemini fallback, dual storage, `analysis_source`, and `primary_fallback`.
- The staged/runtime note now gives a concrete repo-owned local artifact path.
- Failure and rerun handling is now sharpened into explicit run states, locked completed states, admin escalation semantics, and decisions `23-28`.

## 4. v2.1 decisions-log items 23-28 and their implementation implications

- Decision 23: runtime identity is `hunterkart-proficiency-xlm-roberta-sentiment-analysis`; slash-form provenance can remain in manifests and docs, but backend loading resolves from the staged repo path.
- Decision 24: primary-model low-confidence threshold is fixed at `0.55`; below that routes to Gemini instead of forcing neutral.
- Decision 25: Gemini output must normalize into the same storage contract as the primary model: winning label, full probability distribution, and winning-label probability.
- Decision 26: persist both primary raw output and authoritative final output; for successful Gemini fallback, final authoritative fields carry Gemini output; no separate `gemini_*` storage columns are required.
- Decision 27: Gemini failure does not skip the answer; persist the primary model's low-confidence result as authoritative with `analysis_source = primary_fallback` and `low_confidence = true`.
- Decision 28: the same two-stage fallback path applies to independently analyzed multi-word keyphrases; single-word keyphrases inherit parent sentiment and never invoke fallback.

## 5. Assumptions confirmed from the current codebase

- `apps/backend/app/models/evaluations.py` already contains periods, templates, tasks, submissions, and submission items.
- `EvaluationSubmissionItem` already stores `response_type`, `likert_value`, and `text_value`.
- `apps/backend/app/services/evaluations/execution.py` already enforces open-ended length bounds and Likert scale limits.
- Current lifecycle orchestration uses delayed RQ jobs in `apps/backend/app/jobs/evaluations.py`, not APScheduler.
- `apps/backend/app/main.py` has no startup reconciliation yet.
- `apps/backend/app/core/config.py` already has Gemini settings and an unrelated `evaluation_low_confidence_threshold`.
- Frontend execution flows are live, while result pages are still placeholder-driven.

Implications:

- Extend the current RQ-based pattern rather than introducing APScheduler.
- Introduce explicit analysis settings instead of overloading `evaluation_low_confidence_threshold`.
- Backend contract stability comes before UI integration.

## 6. Staged sentiment model baseline and current activation status

Approved staged runtime path:

- `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/`

Confirmed staged payload set:

- `model.safetensors`
- `config.json`
- `tokenizer.json`
- `tokenizer_config.json`
- `special_tokens_map.json`
- `label_map.json`
- `artifact-manifest.json`
- `metrics.json`
- `training_config.yaml`

Fixed label and mapping contracts:

- Canonical labels are `negative`, `neutral`, and `positive`
- `label_map.json` is the inference-time source of label and index alignment
- Persisted probability JSON uses `{ positive, neutral, negative }`

Current activation status:

- Staged only
- No backend model loading
- No inference services or jobs
- No API activation
- No schema changes
- No Gemini execution

Activation caveat:

- Metadata disagrees on max-length values (`128`, `256`, and `514`-related capacity), so runtime integration must not silently choose a value. This plan resolves that ambiguity through `PD-1`.

## 7. Final module boundary and responsibilities

Owned responsibilities:

- Creating and tracking analysis runs for ended periods
- Preflight validation and run-state transitions
- Durable Pipeline Phase 1 ingestion and accumulation for quantitative and qualitative data
- Local primary-model sentiment inference using the staged artifact
- Gemini fallback for low-confidence qualitative answers and multi-word keyphrases
- Pipeline Phase 2 aggregation and score materialization
- Admin run-management APIs and alerts
- Result-query APIs needed by dashboards and reports

Explicit non-goals:

- Evaluator task creation or submission collection
- Template building or assignment validation already handled by current services
- Real-time scoring during evaluator submission
- Dashboard rendering logic itself
- Partial-batch resume
- Manual per-response overrides
- Language detection
- Additional fine-tuning

## 8. Unified implementation phases and tasks

### Execution status tracking

Update this table whenever an implementation phase or approved bundle changes checkpoint state. Status values are `Planned`, `In progress`, `Completed`, or `Blocked`.

Approved bundle note:

- `IP-4-5` and `IP-6a-6b` are the only approved multi-phase prompts.
- A bundled execution must still update every underlying phase row and record shared validation evidence explicitly.
- The cross-session progress ledger lives at `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`.

| Phase | Prompt file | Checkpoint | Status | Latest evidence |
| --- | --- | --- | --- | --- |
| `IP-1` | `implementation-prompts/ip-01-foundation.md` | `CP-1` | `Completed` | `2026-04-03: Docker-backed Alembic head, make migrate-dc, and focused pytest passed.` |
| `IP-2` | `implementation-prompts/ip-02-run-lifecycle-and-trigger.md` | `CP-2` | `Completed` | `2026-04-03: focused pytest, full backend pytest, make fmt, make ci, and frontend build passed after extracting shared integration fixtures into a dedicated pytest plugin and removing the duplicate plugin declaration from tickets visibility tests.` |
| `IP-3` | `implementation-prompts/ip-03-quantitative-ingestion.md` | `CP-3` | `Completed` | `2026-04-03: IP-3 quantitative ingestion pytest passed with exact shared/separate persisted intermediates; the 0036 MySQL migration blocker was fixed; focused backend regression coverage, make migrate-dc, make fmt, make ci, and frontend build all passed. Reusable manual-QA seed/run verification now lives in docs/manual-qa/analysis-pipeline/analysis-pipeline-seed-and-checklist.md.` |
| `IP-4` | `implementation-prompts/ip-04-model-loader-and-primary-inference.md` | `CP-4` | `Completed` | `2026-04-04: pytest apps/backend/tests/unit/test_analysis_sentiment.py -q passed; the staged-release loader rejected missing, non-file, malformed, and drifted payload fixtures plus slash-form runtime locators, wrapped tokenizer/model load failures, enforced max_length 256, and a manual runtime smoke test from apps/backend returned the expected primary_* shape without any DB wiring.` |
| `IP-5` | `implementation-prompts/ip-05-qualitative-ingestion-primary-only.md` | `CP-5` | `Completed` | `2026-04-04: pytest apps/backend/tests/integration/test_evaluation_analysis_ingestion.py -q passed with deterministic primary-only qualitative coverage, and pytest apps/backend/tests/integration/test_analysis_pipeline_qa.py -q passed after aligning the shared QA verifier to seeded qualitative-row expectations.` |
| `IP-6a` | `implementation-prompts/ip-06a-gemini-fallback-main-answer-sentiment.md` | `CP-6a` | `Completed` | `2026-04-04: pytest apps/backend/tests/unit/test_analysis_sentiment.py apps/backend/tests/integration/test_evaluation_analysis_sentiment_fallback.py -q passed with exact Gemini prompt-contract coverage, success/failure authoritative-field assertions, unchanged primary_* fields, and integer-valued JSON-number normalization; focused ingestion and seeded-QA follow-up pytest also passed. Metadata-only logging behavior and the Gemini-enabled seeded-QA branch remain manual-QA checks.` |
| `IP-6b` | `implementation-prompts/ip-06b-keyphrase-extraction-and-analysis.md` | `CP-6b` | `Completed` | `2026-04-05: focused CP-6b pytest passed; the configured spaCy pipeline is now a locked backend dependency while `make bootstrap-analysis-assets` and Docker image preload only cache the remaining KeyBERT embedder asset; a 62-test cross-phase backend regression sweep passed; rebuilt Docker-backed seeded QA passed on first-run and replay-safe rerun with Gemini disabled and enabled; and the strengthened separate-period seeded fixture now persists `keyphrase_text = had uneven` with `analysis_source = gemini`. Full repo gates (`make fmt`, `make ci`, and `npm --prefix apps/frontend run build`) also passed.` |
| `IP-7` | `implementation-prompts/ip-07-aggregation-and-result-materialization.md` | `CP-7` | `Completed` | `2026-04-05: IP-7 hardening is complete. Subject rows now materialize only from retained subject-scoped intermediates, failed reruns reset stale batch/result state safely on the same run id, the seeded QA verifier now proves faculty/subject/department/university result tables, focused IP-7 pytest passed (`25 passed`), the full backend suite passed (`552 passed`), and Docker-backed seeded QA plus IP-7 SQL spot checks passed with Gemini disabled.` |
| `IP-8` | `implementation-prompts/ip-08-startup-reconciliation.md` | `CP-8` | `Completed` | `2026-04-05: pytest apps/backend/tests/integration/test_evaluation_analysis_reconciliation.py -q` passed (`8 passed`); startup reconciliation now runs through the FastAPI lifespan, treats persisted naive MySQL `started_at` values as Manila wall-clock time for stale-run detection, re-enqueues only post-cutover pending or stale `IN_PROGRESS` runs on the `analysis` queue, skips fresh active `IN_PROGRESS` runs, and leaves pre-cutover ended periods untouched. Docker-backed manual QA also passed with `CUTOVER_AT=2026-04-05T21:45:00+08:00`, reusing `run_id=1` for period `2` while period `3` stayed without a run.` |
| `Analysis worker topology recovery bundle` | `Session-approved recovery plan` | `N/A` | `Completed` | `2026-04-06: the checked-in dev and Dokploy compose topologies now provision `worker`, `analysis-worker`, and `analysis-ml-worker`; `analysis` is coordinator-only while `analysis-ml` runs per-batch work behind an asset self-check; focused bundle pytest (`50 passed`), Ruff, `python3 scripts/infra_check.py`, `make ci`, and `npm --prefix apps/frontend run build` all passed; Docker-backed QA confirmed topology boot, a normal queued run, and restart reconciliation using the checked-in workers.` |
| `Shared RQ worker Redis hardening bundle` | `Session-approved recovery plan` | `N/A` | `Completed` | `2026-04-06: all checked-in workers now start through `python scripts/run_rq_worker.py` with worker-only Redis hardening via `RQ_WORKER_*`; focused backend pytest (`49 passed`), Ruff, `python3 scripts/infra_check.py`, and `npm --prefix apps/frontend run build` passed; `make ci` completed through repo-sanity, secret-scan, backend tests, frontend unit, and all frontend integration batches with passing output; Docker-backed QA confirmed a 10-plus-minute idle soak with no worker restarts or `Redis connection timeout, quitting...` logs plus normal queued-run and startup-reconciliation coverage on the checked-in topology.` |
| `IP-9` | `implementation-prompts/ip-09-admin-run-management-apis-and-alerting.md` | `CP-9` | `Completed` | `2026-04-06: post-implementation QA hardened IP-9 so analysis alert emails are queued only after commit and enqueue-failure recovery can reuse the live session; the expanded admin API suite passed (`8 passed`), and the adjacent cross-phase regression sweep passed (`48 passed`).` |
| `IP-10` | `implementation-prompts/ip-10-result-query-apis.md` | `CP-10` | `Completed` | `2026-04-06: IP-10 now exposes six normalized result-query endpoints under `/api/v1/evaluations/analysis/results/*`, reuses query-time evaluator-source derivation from retained intermediates, carries incomplete-result warning and explicit empty-state contracts, keeps frontend placeholder gaps as IP-11 adaptation work, and `pytest apps/backend/tests/integration/test_evaluation_analysis_results_api.py -q` passed (`5 passed`) with explicit success, empty, failure-path, omitted-period, and tenant-scoping coverage.` |
| `IP-11` | `implementation-prompts/ip-11-frontend-wiring.md` | `CP-11` | `Completed` | `2026-04-06: the frontend now wires the university-admin analysis run-management screen plus the faculty, department-head, and university-admin results or insights surfaces to the frozen IP-9 and IP-10 contracts with explicit loading, empty, failure, and partial-run warning states, evaluator-source and department-id mapping, locked completed-run handling, and focused split integration coverage for records, template detail, and admin run management; the focused integration suites passed, and `npm --prefix apps/frontend run build` passed.` |
| `IP-12` | `implementation-prompts/ip-12-rollout-validation.md` | `CP-12` | `Completed` | `2026-04-09: rollout validation is complete in Docker dev. The new rollout integration suite passed (`3 passed`), `make test-backend` passed (`625 passed`), the split results-flow suites plus admin run-management integration suite passed, `npm --prefix apps/frontend run build` passed after fixing the queued-rerun state copy, worker topology and asset self-check evidence were captured with a 10-plus-minute idle soak (`0 -> 0` restarts), and live dashboard, results, and admin manual QA passed while `Reports Center` and `AI Suggestions` remained explicitly deferred from activation.` |

### IP-0. Preliminary: resolve staged model metadata

Flag state: developed and reviewed with `analysis_pipeline_enabled = false`; this phase produces no runnable code.

Task definition:

- Record the five confirmed decisions from Section 0 as citable implementation records.
- Freeze the following contracts before code changes begin:
  - runtime max length `256`
  - ORM placement in `apps/backend/app/models/evaluations_analysis.py`
  - `score_composition` enum values
  - Gemini prompt template including empty-input fallback
  - queue topology `analysis` plus `analysis-ml`

Acceptance criteria:

- Section 0 remains the single reference point for these decisions.
- No later implementation phase requires re-deriving runtime max length, ORM placement, enum values, prompt contract, or queue topology.
- `partial_fallback` is explicitly documented as separate from `score_composition`.

Test guidance:

- Test type: none; this phase is planning-only and does not produce runnable code.
- Test file: none.
- Review assertion style: verify the five decisions are stated explicitly, are internally consistent, and can be cited from later tasks without ambiguity.

Observable milestone:

- What to run: document review only.
- Inputs: Section 0 plus the confirmed human decisions.
- Correct output: all five decisions are written down as named records; no later phase needs to revisit them.
- Not yet present: schema, code, jobs, APIs, or UI wiring.

### IP-1. Foundation: config, schema, enums, ORM models, migration

Flag state: developed and tested with `analysis_pipeline_enabled = false`.

Task definition:

- Extend `apps/backend/app/core/config.py` with the explicit analysis settings carried forward from the original plan:
  - `analysis_pipeline_enabled`
  - `analysis_pipeline_queue_name`
  - `analysis_pipeline_batch_size`
  - `analysis_pipeline_retry_limit`
  - `analysis_pipeline_primary_confidence_threshold` defaulting to `0.55`
  - `analysis_pipeline_model_release_name` defaulting to `hunterkart-proficiency-xlm-roberta-sentiment-analysis`
  - `analysis_pipeline_model_root`
  - `analysis_pipeline_gemini_enabled`
  - `analysis_pipeline_gemini_model`
  - `analysis_pipeline_keybert_model_name` defaulting to `sentence-transformers/paraphrase-xlm-r-multilingual-v1`
  - `analysis_pipeline_keyphrase_top_k` defaulting to `5`
  - `analysis_pipeline_spacy_model_name` defaulting to `en_core_web_sm`
  - `analysis_pipeline_reconciliation_enabled`
  - `analysis_pipeline_reconciliation_cutover_at`
- Document the field distinction in code comments and test coverage:
  - existing `evaluation_low_confidence_threshold` is an existing non-analysis setting and must not be reused or overridden by the pipeline
  - new `analysis_pipeline_primary_confidence_threshold` governs only primary-model-to-Gemini routing
- Document keyphrase runtime prerequisites in config and tests:
  - the KeyBERT embedder is bootstrap-cached, not repo-staged
  - `analysis-ml` workers must fail fast if the configured KeyBERT or spaCy assets are unavailable locally
  - runtime code must reuse existing Hugging Face cache envs instead of performing first-request downloads
- Add analysis enums and ORM models in `apps/backend/app/models/evaluations_analysis.py`.
- Keep ownership in the evaluations domain by importing the companion models from the existing model package without adding the tables directly to `apps/backend/app/models/evaluations.py`.
- Add one additive Alembic migration after `0033_eval_execution_foundation.py`.
  - Expected slug if no newer migration lands first: `apps/backend/alembic/versions/0034_analysis_pipeline_foundation.py`
  - If another migration lands first, keep the 4-digit sequential convention and update the prefix accordingly
- The migration must create the additive analysis run, batch, response, keyphrase, accumulator, and result tables required by later phases.
- The migration must preserve exact contracts needed later:
  - run storage captures `no_responses`, weight-normalization audit fields, and `faculty_with_no_results`
  - constraints enforce `analysis_source = primary | gemini | primary_fallback`
  - constraints preserve `low_confidence` invariants
  - analysis tables include the confirmed `score_composition` enum and a separate `partial_fallback` result flag

Acceptance criteria:

- Config validation accepts valid analysis settings and rejects out-of-range values.
- A unit test proves `evaluation_low_confidence_threshold` and `analysis_pipeline_primary_confidence_threshold` are independent fields with distinct semantics.
- A unit test proves the new keyphrase settings default to the approved bootstrap-cached model names.
- ORM models import without error from the companion file arrangement.
- The migration is append-only, uses explicit names, and follows the guarded-alter and backfill-then-tighten conventions confirmed from `0033_eval_execution_foundation.py`.
- Existing submission tables remain semantically unchanged.

Test guidance:

- Test type: unit plus integration.
- Test files:
  - extend `apps/backend/tests/unit/test_config_settings.py`
  - create `apps/backend/tests/unit/test_analysis_models.py`
  - create `apps/backend/tests/integration/test_evaluation_analysis_schema.py`
- Assertion style:
  - unit tests should assert exact accepted and rejected config values, not generic truthiness
  - the independence test should assert exact field values after `Settings` construction and exact validation failures for out-of-range analysis values
  - integration tests should assert exact table presence, exact enum values, and exact constraint or invariant behavior rather than only successful migration completion

Observable milestone:

- What to run:
  - `cd apps/backend && .venv/bin/alembic upgrade head`
  - `pytest apps/backend/tests/unit/test_config_settings.py apps/backend/tests/unit/test_analysis_models.py apps/backend/tests/integration/test_evaluation_analysis_schema.py -q`
- Inputs: a local test database and config fixtures covering valid and invalid threshold values.
- Correct output:
  - migration applies cleanly
  - models import without error
  - config validation rejects out-of-range values
  - a unit test confirms the two low-confidence fields are independent
- Not yet present: period-end trigger wiring, ingestion, model loading, Gemini fallback, aggregation, or frontend changes.

### IP-2. Run lifecycle and period-end trigger

Flag state: this phase introduces the `analysis_pipeline_enabled` guard for automatic period-end enqueueing and reconciliation-triggered re-enqueueing.

Task definition:

- Add narrow service modules under `apps/backend/app/services/evaluations/`:
  - `analysis_runs.py`
  - `analysis_preflight.py`
- Add `apps/backend/app/jobs/evaluation_analysis.py` for analysis job entrypoints.
- Assign batch failure ownership here:
  - `analysis_runs.py` owns typed failure taxonomy, batch outcome recording, batch-skip summary payloads, and terminal-state derivation
  - `apps/backend/app/jobs/evaluation_analysis.py` owns transient retry scheduling and re-enqueue behavior on the `analysis` queue
  - ingestion, aggregation, sentiment, and keyphrase services raise typed exceptions only and do not self-retry
- Reuse the existing lifecycle boundary in `apps/backend/app/jobs/evaluations.py` rather than creating a separate scheduler.
- Reuse the current queue helpers and patterns confirmed by code mapping:
  - `ensure_period_lifecycle_jobs(...)`
  - `enqueue_delayed_job(...)`
  - `cancel_queued_job(...)`
  - `get_queue(...)`
- Wire the end-of-period path so that when the existing delayed end job transitions an `EvaluationPeriod` from `active` to `ended`, the analysis run can be created and enqueued on the new `analysis` queue.
- Keep lifecycle and notification jobs on the existing `default` queue and `email` queue unchanged.
- Introduce run-state service behavior, including the initial ownership of `COMPLETED/PARTIAL` as a valid terminal state distinct from `COMPLETED`.
- Own the incomplete-result warning contract here:
  - define the run-level warning flag that downstream admin and result consumers must display when a run terminates `COMPLETED/PARTIAL`
- Implement preflight validation before any batch work starts:
  - one eligible run per ended period
  - duplicate active or completed triggers are rejected safely
  - separate-form periods fail preflight if either assigned form chain is invalid
  - zero-response periods terminate as terminal success with `no_responses = true` and zero result rows
  - out-of-epsilon criterion weights are normalized and logged rather than failing the run
  - missing model or config prerequisites fail before any batch starts
- Fix the retry and failure contract now so later phases do not re-decide it:
  - transient retry schedule is fixed exponential backoff `2s`, `4s`, `8s` up to `analysis_pipeline_retry_limit`
  - exhausted transient failures mark the batch skipped with `severity = medium`
  - permanent failures skip immediately with `severity = high`
  - skipped-batch summaries must record batch index, response ID range, error tier, exception type, message, and retry count
  - preflight failures terminate the run `FAILED` before batch creation
  - a run becomes `COMPLETED` only when every batch succeeds
  - a run becomes `COMPLETED/PARTIAL` only when at least one batch succeeds and at least one batch is skipped or exhausts retries
  - a run becomes `FAILED` when preflight fails, orchestration crashes before a terminal state is written, or zero batches succeed
  - per-answer Gemini fallback does not by itself create a partial batch or partial run
- Keep this phase batch-processing stubbed:
  - a successful eligible run transitions immediately to terminal completion with no result rows

Acceptance criteria:

- Ending a test period creates one eligible run and reaches terminal success without any analysis result rows.
- Duplicate trigger attempts are rejected with exact, replay-safe behavior.
- A zero-response period terminates with `no_responses = true` and zero result rows.
- `COMPLETED/PARTIAL` is recognized as a valid terminal state distinct from `COMPLETED`.
- The run record stores actionable error summaries for preflight failures.
- The run detail contract includes the incomplete-result warning flag definition even before result APIs are added.
- Retry, skip logging, and terminal-state rules are defined here and are not left to later phases to infer.

Test guidance:

- Test type: unit plus integration.
- Test files:
  - create `apps/backend/tests/unit/test_evaluation_analysis_runs.py`
  - create `apps/backend/tests/integration/test_evaluation_analysis_runs.py`
- Assertion style:
  - unit tests should assert exact allowed and blocked state transitions, including exact terminal-state membership for `COMPLETED` and `COMPLETED/PARTIAL`
  - integration tests should follow the existing workflow pattern: trigger a real ended-period path, then assert exact run counts, exact terminal state, exact `no_responses` flag, exact zero result-row count, and exact replay-safe rejection behavior on duplicate trigger

Observable milestone:

- What to run:
  - `pytest apps/backend/tests/unit/test_evaluation_analysis_runs.py apps/backend/tests/integration/test_evaluation_analysis_runs.py -q`
- Inputs: synthetic ended periods covering normal, duplicate-trigger, and zero-response cases.
- Correct output:
  - one run record is created for an eligible ended period
  - duplicate trigger is rejected
  - zero-response case ends with `no_responses = true`
  - `COMPLETED/PARTIAL` is accepted as a distinct terminal state in unit coverage
- Not yet present: quantitative accumulation, model loading, qualitative inference, Gemini routing, keyphrases, aggregation, or result-query APIs.

### IP-3. Quantitative ingestion only

Flag state: requires `analysis_pipeline_enabled = true` in local development and integration tests.

Task definition:

- Add narrow ingestion behavior in `apps/backend/app/services/evaluations/analysis_ingestion.py`.
- Implement Pipeline Phase 1 quantitative ingestion only.
- Read quantitative responses from `EvaluationSubmissionItem`.
- Reuse the existing Likert and open-ended constraints already enforced in `apps/backend/app/services/evaluations/execution.py`.
- Carry forward the concrete quantitative specifics from the original plan:
  - reuse `LIKERT_SCALE_LIMITS`
  - compute per-question averages
  - compute criterion-level weighted sums using the form template's criterion weights
  - normalize out-of-epsilon weights instead of failing the run
- Persist durable quantitative intermediate rows so later aggregation can run without re-reading raw submissions.
- Handle both `TemplateMode.SHARED` and `TemplateMode.SEPARATE` here.
- Do not stub the qualitative path in this phase; it is absent.

Acceptance criteria:

- A known rating dataset produces exact persisted sums, counts, averages, and weighted sums that match hand calculations.
- Shared-template and separate-template periods both ingest correctly.
- Weight normalization is durable and audit-visible rather than implicit.
- The run remains restart-safe at the run-state level even though partial-batch resume is still deferred.

Test guidance:

- Test type: integration.
- Test files:
  - create `apps/backend/tests/integration/test_evaluation_analysis_ingestion.py`
- Assertion style:
  - integration tests should seed real periods, templates, and submissions in the database, then assert exact persisted quantitative totals, exact criterion averages, exact weighted sums, and exact mode-specific behavior for shared versus separate templates
  - when weights are normalized, assert exact normalized values or exact audit fields rather than only asserting that the run succeeds

Observable milestone:

- What to run:
  - `pytest apps/backend/tests/integration/test_evaluation_analysis_ingestion.py -q`
- Inputs: a test period with hand-calculable Likert responses for both shared and separate template modes.
- Correct output:
  - quantitative intermediate records are written
  - averages and weighted sums match the hand-calculated expected values
  - both template modes pass
- Not yet present: model loading, open-ended text processing, Gemini fallback, keyphrases, or result materialization.

### IP-4. Model loader and primary inference as a standalone component

Flag state: developed and tested with `analysis_pipeline_enabled = false`; this is a standalone component.

Task definition:

- Add `apps/backend/app/services/evaluations/analysis_sentiment.py`.
- Activate the local staged transformers model path with strict metadata validation.
- Load only from `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/`.
- Validate the staged payload set before the loader can initialize.
- Treat `label_map.json` as the sole inference-time mapping source.
- Enforce `PD-1`: runtime max length `256`.
- Reject unresolved metadata drift or missing payloads.
- Do not accept a hub-style or slash-form identifier as the active runtime locator unless later code explicitly proves that indirection.
- Normalize inference output into the exact stored field contract:
  - `label -> primary_sentiment_label`
  - `score -> primary_confidence_score`
  - `probabilities -> primary_sentiment_distribution`
- Preserve probability JSON shape `{ positive, neutral, negative }`.

Acceptance criteria:

- The loader fails fast on missing or malformed release files.
- `label_map.json` is the sole mapping source used to align model output labels.
- The loader enforces `256` as the truncation cap.
- Known inputs produce deterministic `primary_*` output shape without any database dependency.

Test guidance:

- Test type: unit.
- Test files:
  - create `apps/backend/tests/unit/test_analysis_sentiment.py`
- Assertion style:
  - unit tests should assert exact error conditions for missing payload files and malformed metadata
  - inference tests should assert exact `primary_sentiment_label`, exact `primary_confidence_score` shape, exact probability keys `{ positive, neutral, negative }`, and exact enforcement of the `256` cap

Observable milestone:

- What to run:
  - `pytest apps/backend/tests/unit/test_analysis_sentiment.py -q`
- Inputs: fixture texts with known expected output shape plus staged-artifact fixtures with missing-file and malformed-metadata variants.
- Correct output:
  - correct inference output shape
  - `label_map.json` is the only mapping authority
  - missing payloads are rejected
  - max length `256` is enforced
- Not yet present: database writes, pipeline-run integration, Gemini routing, keyphrases, or aggregation.

### IP-5. Qualitative ingestion with primary model only

Flag state: requires `analysis_pipeline_enabled = true` in local development and integration tests.

Task definition:

- Extend `apps/backend/app/services/evaluations/analysis_ingestion.py` and `apps/backend/app/services/evaluations/analysis_sentiment.py`.
- Wire the IP-4 loader into the Pipeline Phase 1 batch loop for open-ended items.
- Reuse the existing open-ended constraints already enforced in `apps/backend/app/services/evaluations/execution.py`, including the current minimum-length contract represented there by `OPEN_ENDED_MIN_LENGTH`.
- Apply text sanitization and tiered skip or truncate logic per the v2.1 rules.
- Process open-ended answers from `EvaluationSubmissionItem`.
- Persist:
  - `primary_sentiment_label`
  - `primary_confidence_score`
  - `primary_sentiment_distribution`
  - authoritative `sentiment_label`
  - authoritative `confidence_score`
  - authoritative `sentiment_distribution`
  - `analysis_source = primary`
  - `low_confidence = false`
- At this phase, authoritative fields equal primary fields for all processed answers.
- Do not add Gemini routing here and do not stub it.
- Important contract note:
  - below-threshold primary-only rows remain `analysis_source = primary` in IP-5 because Gemini is not active yet
  - after IP-6a, below-threshold rows must resolve to either `analysis_source = gemini` or `analysis_source = primary_fallback`
  - `low_confidence = true` is reserved for `analysis_source = primary_fallback` only

Acceptance criteria:

- A full run can produce both quantitative and qualitative intermediate rows.
- Below-threshold primary results in this phase are persisted with `analysis_source = primary` and `low_confidence = false`.
- The path does not read, reuse, or mutate `evaluation_low_confidence_threshold`.
- Skipped, truncated, and below-minimum open-ended cases are retained with explicit flags.

Test guidance:

- Test type: integration.
- Test files:
  - extend `apps/backend/tests/integration/test_evaluation_analysis_ingestion.py`
- Assertion style:
  - integration tests should assert exact row counts for quantitative and qualitative intermediates
  - below-threshold primary-only cases should assert exact `analysis_source = primary`, exact `low_confidence = false`, and exact unchanged primary-to-authoritative field equality
  - config-isolation coverage should assert that changing `evaluation_low_confidence_threshold` does not change analysis behavior

Observable milestone:

- What to run:
  - `pytest apps/backend/tests/integration/test_evaluation_analysis_ingestion.py -q`
- Inputs: a completed test period containing open-ended answers with known high-confidence and below-threshold cases.
- Correct output:
  - both quantitative and qualitative intermediate records exist
  - a below-threshold answer is stored with `low_confidence = false` and `analysis_source = primary`
  - the old config field is not consulted
- Not yet present: Gemini routing, keyphrase analysis, aggregation, result APIs, or frontend wiring.

### IP-6a. Gemini fallback for main answer sentiment

Flag state: requires `analysis_pipeline_enabled = true` in local development and integration tests.

Task definition:

- Extend `apps/backend/app/services/evaluations/analysis_sentiment.py`.
- Implement Gemini client integration using the confirmed prompt template from `PD-4`.
- Route to Gemini only when primary confidence is `< 0.55` and Gemini is enabled.
- Keep Gemini observability metadata-only in v1:
  - structured logs may include run identifiers, model name, attempt count, latency, token usage when available, outcome, and error category
  - do not retain raw Gemini request bodies, raw Gemini responses, or evaluation free text in structured logs
- Normalize Gemini output into the same authoritative final field contract:
  - `label -> sentiment_label`
  - `score -> confidence_score`
  - `probabilities -> sentiment_distribution`
- Do not add `gemini_*` storage columns.
- Preserve the primary-model raw output in the `primary_*` fields.
- Keep Gemini observability metadata-only:
  - structured logs may include request or run identifiers, model name, attempt count, outcome, latency, token usage when available, and error category
  - do not retain raw Gemini request bodies, raw Gemini responses, or evaluation free-text in structured logs
- On Gemini failure:
  - keep the primary model's low-confidence result as authoritative
  - set `analysis_source = primary_fallback`
  - keep `low_confidence = true`
- On empty or whitespace-only input reaching Gemini, the client must still enforce the prompt contract's neutral fallback output.
- ML queue placement:
  - enqueue Gemini and primary inference work on `analysis-ml`
  - keep orchestration and run-state work on `analysis`

Acceptance criteria:

- A below-threshold answer routes to Gemini and updates authoritative fields while leaving `primary_*` unchanged.
- A simulated Gemini failure produces `analysis_source = primary_fallback` and `low_confidence = true`.
- The exact three-key JSON contract is enforced.
- Empty-input fallback produces the neutral object and no extra keys.

Test guidance:

- Test type: unit plus integration.
- Test files:
  - extend `apps/backend/tests/unit/test_analysis_sentiment.py`
  - create `apps/backend/tests/integration/test_evaluation_analysis_sentiment_fallback.py`
- Assertion style:
  - unit tests should assert exact prompt output expectations, exact empty-input neutral fallback behavior, and exact contract rejection for malformed Gemini payloads
  - integration tests should assert exact authoritative-field updates on success, exact unchanged `primary_*` fields on both success and failure, and exact `analysis_source` values `gemini` versus `primary_fallback`

Observable milestone:

- What to run:
  - `pytest apps/backend/tests/unit/test_analysis_sentiment.py apps/backend/tests/integration/test_evaluation_analysis_sentiment_fallback.py -q`
- Inputs: a below-threshold answer fixture plus one simulated Gemini success and one simulated Gemini failure.
- Correct output:
  - Gemini success updates authoritative fields with `analysis_source = gemini`
  - Gemini failure leaves authoritative fields on the primary result with `analysis_source = primary_fallback`
  - `primary_*` fields are unchanged in both cases
- Not yet present: keyphrase extraction, lemmatized frequency normalization, aggregation, or frontend result consumption.

### IP-6b. Keyphrase extraction and two-stage keyphrase analysis

Flag state: requires `analysis_pipeline_enabled = true` in local development and integration tests.

Task definition:

- Add `apps/backend/app/services/evaluations/analysis_keyphrases.py`.
- Implement KeyBERT extraction using `analysis_pipeline_keybert_model_name`, defaulting to `sentence-transformers/paraphrase-xlm-r-multilingual-v1`.
- Persist keyphrase intermediates separately from answer-level sentiment rows.
- Apply the same two-stage routing contract as IP-6a for multi-word keyphrases.
- Preserve the single-word inheritance rule:
  - single-word keyphrases inherit the parent answer's authoritative sentiment
  - they never invoke fallback
- Add spaCy lemmatization-based frequency normalization using `analysis_pipeline_spacy_model_name`, defaulting to `en_core_web_sm`.
- Lock the runtime bootstrap contract:
  - `analysis-ml` workers must preload the configured KeyBERT embedder and spaCy model during setup or image build
  - runtime downloads on first request or first batch are not allowed
  - when lemma output is missing or not trustworthy for the phrase language, normalization falls back to the lowercased surface form
  - this fallback is an accepted v1 multilingual-quality tradeoff, not an open implementation question
- Keep all ML-heavy keyphrase analysis work on `analysis-ml`.

Acceptance criteria:

- A known answer produces keyphrase rows with correct single-word inheritance.
- Multi-word keyphrases are analyzed independently.
- A below-threshold multi-word keyphrase routes to Gemini.
- Frequency counts are normalized on the lemmatized form.

Test guidance:

- Test type: unit plus integration.
- Test files:
  - create `apps/backend/tests/unit/test_analysis_keyphrases.py`
  - create `apps/backend/tests/integration/test_evaluation_analysis_keyphrases.py`
- Assertion style:
  - unit tests should assert exact keyphrase extraction and exact lemmatized frequency normalization outputs
  - integration tests should assert exact parent-sentiment inheritance for single-word keys, exact independent analysis for multi-word keys, and exact Gemini routing only for eligible multi-word below-threshold cases

Observable milestone:

- What to run:
  - `pytest apps/backend/tests/unit/test_analysis_keyphrases.py apps/backend/tests/integration/test_evaluation_analysis_keyphrases.py -q`
- Inputs: a known open-ended answer with both single-word and multi-word candidate keyphrases.
- Correct output:
  - single-word keyphrases inherit parent sentiment
  - multi-word keyphrases are independently analyzed
  - lemmatized or lowercased fallback frequency counts are exact per the configured runtime
- Not yet present: aggregated faculty, subject, department, or university result rows.

### IP-7. Pipeline Phase 2: aggregation and result materialization

Flag state: requires `analysis_pipeline_enabled = true` in local development and integration tests.

Task definition:

- Add `apps/backend/app/services/evaluations/analysis_aggregation.py` and `apps/backend/app/services/evaluations/analysis_results.py`.
- Implement Pipeline Phase 2 aggregation and materialization.
- Produce faculty, subject, department, and university result rows.
- Preserve the subject-level rule from v2.1:
  - subject-level results remain quantitative-only
- Apply `score_composition` using the confirmed enum:
  - `composite`
  - `quantitative_only`
  - `qualitative_only`
  - `single_source_student`
  - `single_source_department_head`
- Keep `partial_fallback` as a separate result flag rather than an enum value.
- Implement single-source fallbacks for separate-template periods.
- Exclude faculty with zero intermediate records from rollups and surface them in run metadata as `faculty_with_no_results`.
- Derive `low_confidence_response_count` from authoritative response rows.

Acceptance criteria:

- End-to-end test data produces correct faculty, subject, department, and university rows.
- Subject rows contain no qualitative-only fields.
- The 60/40 formula is verified against a hand-calculated expected value.
- `score_composition` is verified for at least `composite`, `quantitative_only`, `qualitative_only`, and `single_source_student`.
- `partial_fallback` is stored and asserted separately from `score_composition`.

Test guidance:

- Test type: integration.
- Test files:
  - create `apps/backend/tests/integration/test_evaluation_analysis_aggregation.py`
- Assertion style:
  - integration tests should assert exact aggregated numeric results, exact composition enum values, exact absence of qualitative fields on subject-level rows, exact exclusion counts for faculty with no intermediate records, and exact `low_confidence_response_count`

Observable milestone:

- What to run:
  - `pytest apps/backend/tests/integration/test_evaluation_analysis_aggregation.py -q`
- Inputs: a completed analysis run with hand-calculable quantitative and qualitative data, including one single-source case and one no-intermediate faculty case.
- Correct output:
  - result rows exist at all four granularities
  - 60/40 calculations match the expected values
  - subject rows stay quantitative-only
  - composition flags and `partial_fallback` are correct
- Not yet present: startup reconciliation, admin APIs, result-query APIs, or frontend wiring.

### IP-8. Startup reconciliation

Flag state: requires `analysis_pipeline_enabled = true` in local development and integration tests.

Task definition:

- Add startup reconciliation in `apps/backend/app/main.py`.
- Reuse run-state logic from `analysis_runs.py` and enqueueing logic from `apps/backend/app/jobs/evaluation_analysis.py`.
- Reuse the `analysis` queue for reconciliation work.
- Detect stranded or missing runs after startup and re-enqueue them when eligible.
- Enforce the cutover guard through `analysis_pipeline_reconciliation_cutover_at`.
- Document the local and staging test sentinel:
  - use a deliberately recent, explicit timestamp during local and staging validation so the "do not re-enqueue pre-cutover periods" behavior is observable before production

Acceptance criteria:

- Restarting with a stranded `IN_PROGRESS` run causes it to be detected and re-enqueued.
- Restarting with historical ended periods older than the configured cutover does not re-enqueue them.
- Stranded runs do not remain indefinitely non-terminal.

Test guidance:

- Test type: integration.
- Test files:
  - create `apps/backend/tests/integration/test_evaluation_analysis_reconciliation.py`
- Assertion style:
  - integration tests should assert exact re-enqueue counts for stranded runs, exact no-op behavior for pre-cutover periods, and exact terminal-state or replay-safe results after reconciliation

Observable milestone:

- What to run:
  - `pytest apps/backend/tests/integration/test_evaluation_analysis_reconciliation.py -q`
- Inputs: one stranded `IN_PROGRESS` run plus one ended period timestamped before a chosen cutover sentinel.
- Correct output:
  - stranded run is re-enqueued
  - pre-cutover period is left untouched
- Not yet present: admin run-management UI, result-query APIs, or frontend integration.

### IP-9. Admin run-management APIs and alerting

Flag state: requires `analysis_pipeline_enabled = true` in local development and integration tests.

Task definition:

- Add admin API surface in `apps/backend/app/api/v1/endpoints/evaluations_analysis.py`.
- Keep result-query routes separate from evaluator execution routes and wire them into `app/api/v1/router.py`.
- Add admin run-management clients later under `apps/frontend/src/api/evaluations/` only after these contracts are stable.
- Implement run list, run detail, and rerun endpoints.
- Preserve rerun rule:
  - reruns only from `FAILED`
  - `COMPLETED` reruns are rejected
- Own the admin escalation path for `COMPLETED/PARTIAL` here:
  - this phase defines how an admin can explicitly escalate a run into `FAILED` when operational follow-up is required
- Reuse the existing notification infrastructure:
  - current inbox consumption remains in `apps/backend/app/services/notifications/inbox.py`
  - existing lifecycle and notification patterns in `apps/backend/app/jobs/evaluations.py` remain the model for enqueueing notifications and emails
- Keep alerting within the existing channel and dispatch model:
  - analysis alerts may add analysis-specific wording or action types if needed
  - do not introduce a dedicated analysis-only email template family in v1
- Trigger email and inbox notifications on `FAILED` and `COMPLETED/PARTIAL`.
- Run detail must expose batch counts, fallback counts, and error counts.

Acceptance criteria:

- Admins can list runs and retrieve run detail.
- Only `FAILED` runs can be re-triggered directly.
- Re-triggering a `COMPLETED` run is rejected with an exact domain error contract.
- `COMPLETED/PARTIAL` escalation is explicit and auditable.
- Simulated failed and partial runs produce both inbox and email side effects.

Test guidance:

- Test type: integration.
- Test files:
  - create `apps/backend/tests/integration/test_evaluation_analysis_admin_api.py`
- Assertion style:
  - integration tests should assert exact HTTP status codes, exact domain error codes, exact visible run metadata fields, and exact side-effect counts for inbox and email notifications
  - replay and rerun tests should assert exact allowed versus blocked states rather than generic success or failure

Observable milestone:

- What to run:
  - `pytest apps/backend/tests/integration/test_evaluation_analysis_admin_api.py -q`
- Inputs: one `FAILED` run, one `COMPLETED` run, and one `COMPLETED/PARTIAL` run fixture.
- Correct output:
  - admin list and detail endpoints return real data
  - rerun succeeds only for `FAILED`
  - failure and partial cases trigger both email and inbox notifications
- Not yet present: public result-query APIs wired to frontend screens.

### IP-10. Result query APIs with evaluator-source derivation

Flag state: requires `analysis_pipeline_enabled = true` in local development and integration tests.

Task definition:

- Extend `apps/backend/app/api/v1/endpoints/evaluations_analysis.py` or split a separate result-query module if needed, but keep result-query routes separate from evaluator execution routes and wire them through `app/api/v1/router.py`.
- Add or extend `apps/backend/app/services/evaluations/analysis_results.py`.
- Implement faculty, department, and university result endpoints.
- Define normalized backend-native response contracts here rather than mirroring current mock dashboard data structures.
- Freeze the endpoint families in this phase:
  - one dashboard-summary endpoint per scope (`faculty`, `department`, `university`)
  - one insights/detail endpoint per scope (`faculty`, `department`, `university`)
  - every response must keep one stable top-level envelope containing scope metadata, period metadata, evaluator-source filter state, incomplete-result warning state, summary data, and the scope-specific collections needed by that endpoint
  - valid no-data responses must keep the same envelope with explicit empty markers and empty collections instead of switching to 404 or an ad hoc error shape
- Derive student-only and department-head-only filters from retained intermediates without rerunning analysis.
- Keep evaluator-source derivation query-time only in v1; do not add helper views, cache tables, or extra persisted derived result rows in this phase.
- Own downstream `COMPLETED/PARTIAL` visibility here:
  - result-query responses must carry the incomplete-result warning flag contract introduced in IP-2 so downstream consumers can display it
- Treat the current frontend shells as adaptation targets for IP-11 rather than as the source of truth for backend payload shape.

Named API contract gaps from current frontend shells:

- `CG-1: no existing API wiring`
  - None of the six result shells currently call a backend endpoint, repo API client, Axios, TanStack Query, or `fetch`.
  - IP-10 must therefore define backend contracts explicitly rather than assuming any current runtime shape already exists.
- `CG-2: results dashboards expect nested trend, sentiment, and word-cloud shapes`
  - Faculty dashboard effectively expects fields such as `academicYear`, `semester`, `period`, metric values, `trends[].label|score|changeLabel`, `sentiments[].label|value|tone`, and `words[].text|value|sentiment`
  - Department-head and university dashboards add scope and department wrappers on top of similar nested arrays
- `CG-3: insights pages expect preloaded record collections with nested report datasets`
  - Faculty insights expect record-level fields including `studentRating`, `deptHeadRating`, `overallRating`, `subjects`, `deptHead`, and nested report data such as `criteria`, `studentFeedback`, `departmentHeadRemark`, `reportSections`, `openEndedQuestions`, `numericalAverage`, `commentsAverage`, and `finalOverallAverage`
  - Department-head and university-admin insights expect similar nested collections with scope-specific branches
- `CG-4: current shells do not yet handle incomplete-result warnings`
  - The backend must include this flag in a stable contract so IP-11 can render it explicitly
- `CG-5: current shells do not yet handle loading, request failure, or truly empty backend payloads`
  - IP-10 must document the response shape for successful empty states so IP-11 can distinguish "empty but valid" from failure
- `CG-6: some current shells assume local keys or local department identifiers`
  - University-admin screens currently assume local department keys and preloaded department arrays; if backend identifiers differ, IP-11 must include a mapping step instead of silent reuse
- Resolution rule for IP-10:
  - treat `CG-2`, `CG-3`, and `CG-6` as frontend adaptation work unless a stable analysis-domain contract truly cannot express the needed data
  - do not let current placeholder arrays or local keys force backend payload mirroring

Acceptance criteria:

- Default combined results are available for faculty, department, and university scopes.
- Each scope has one summary endpoint and one insights/detail endpoint; the endpoint count is no longer left for implementers to decide.
- Student-only and department-head-only filters derive correctly from retained data with no rerun.
- Result responses are normalized backend contracts rather than direct copies of placeholder dashboard objects.
- No helper views, cache tables, or extra derived-storage dependencies are introduced for evaluator-source filtering in v1.
- Result contracts explicitly document how the incomplete-result warning flag is returned.
- Valid no-data responses preserve the same top-level envelope with explicit empty markers.
- Each named contract gap is either resolved in the endpoint shape or carried forward as an explicit IP-11 UI adaptation item.

Test guidance:

- Test type: integration.
- Test files:
  - create `apps/backend/tests/integration/test_evaluation_analysis_results_api.py`
- Assertion style:
  - integration tests should assert exact response keys, exact evaluator-source filter behavior, exact incomplete-result warning visibility, and exact empty-state payload shape for valid no-data responses
  - filter tests should assert exact subset counts and exact no-rerun behavior

Observable milestone:

- What to run:
  - `pytest apps/backend/tests/integration/test_evaluation_analysis_results_api.py -q`
- Inputs: one completed run with combined data, one single-source run, and one `COMPLETED/PARTIAL` run.
- Correct output:
  - result endpoints return real data
  - evaluator-source filters return correct subsets
  - the API contract and remaining gap list are explicit
- Not yet present: frontend pages wired to these endpoints.

### IP-11. Frontend wiring

Flag state: requires `analysis_pipeline_enabled = true` in the local backend environment to be testable end to end.

Task definition:

- Add analysis and run-management API clients under `apps/frontend/src/api/evaluations/`.
- Add query hooks under `apps/frontend/src/hooks/`.
- Wire admin run-management UI first.
- Replace mock or placeholder data in the existing result shells only after IP-10 contracts are stable:
  - `apps/frontend/src/features/evaluations/faculty/FacultyEvaluationResultsDashboard.tsx`
  - `apps/frontend/src/features/evaluations/department-head/DepartmentHeadEvaluationResultsDashboard.tsx`
  - `apps/frontend/src/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard.tsx`
  - `apps/frontend/src/features/evaluations/faculty/FacultyEvaluationInsightsPage.tsx`
  - `apps/frontend/src/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage.tsx`
  - `apps/frontend/src/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage.tsx`
- Keep the currently routed AI Suggestions pages explicitly out of scope for this implementation plan:
  - `apps/frontend/src/features/evaluations/faculty/FacultyAISuggestionsPage.tsx`
  - `apps/frontend/src/features/evaluations/department-head/DepartmentHeadAISuggestionsPage.tsx`
  - do not wire them to analysis APIs in IP-11 unless a separate contract update lands first
- Resolve or explicitly adapt each carried contract gap from IP-10.
- Add UI handling for:
  - loading
  - empty
  - failure
  - incomplete-result warning states

Acceptance criteria:

- Existing result shells render real API data without silent contract drift.
- Empty states are explicit rather than implicit fallbacks.
- Request failures are explicit rather than chart-library fallbacks only.
- `COMPLETED/PARTIAL` warning state is visible on affected views.
- Any local-key or local-shape assumptions that cannot match the backend exactly are replaced by explicit mapping code rather than hidden coupling.

Test guidance:

- Test type: integration.
- Test files:
  - create `apps/frontend/src/test/evaluations/analysis-results-records-overview-flow.test.tsx`
  - create `apps/frontend/src/test/evaluations/analysis-results-template-detail-flow.test.tsx`
  - create `apps/frontend/src/test/evaluations/analysis-admin-run-management.test.tsx`
- Assertion style:
  - tests should assert exact visible states for loading, empty, failure, and incomplete-result warnings
  - tests should assert exact rendered contract data for at least one successful faculty, department-head, and university-admin case
  - tests should assert that a valid empty response does not render a failure state
  - admin run-management coverage should assert rerun visibility for `FAILED`, escalation visibility for `COMPLETED/PARTIAL`, and locked view-only handling for `COMPLETED`

Observable milestone:

- What to run:
  - `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-results-records-overview-flow.test.tsx src/test/evaluations/analysis-results-template-detail-flow.test.tsx`
  - `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-admin-run-management.test.tsx`
  - `npm --prefix apps/frontend run build`
- Inputs: mocked API responses matching IP-10 contracts for success, empty, failure, and `COMPLETED/PARTIAL` warning cases.
- Correct output:
  - admin run management and result shells display real pipeline output
  - incomplete-result warning is visible for a partial run
  - empty and failure states are explicit and distinct
- Not yet present: production rollout activation.

### IP-12. Rollout validation

Flag state: requires `analysis_pipeline_enabled = true` only in the dedicated validation environment; production remains disabled until this phase passes.

Task definition:

- Validate the full feature-flagged path end to end.
- Preserve the original rollout requirements:
  - one successful normal-path run
  - one failure-path run
  - one reconciliation-path run
- Include the queue topology from `PD-5` in validation:
  - `analysis` worker available
  - `analysis-ml` worker available
  - staged model payload present to workers
- Validate that the loader self-check passes, reconciliation is live, and alerting works before any production activation.
- Record the rollout-time status of the two frontend surfaces deferred from `IP-11`:
  - `Reports Center` remains preview-only until dedicated backend report/export contracts land.
  - `AI Suggestions` remain placeholder-only until a separate contract and implementation slice lands.
- Treat that deferred-surface work as documentation-only inside `IP-12`; do not wire or validate either surface as production-ready in this phase.

Acceptance criteria:

- Migrations apply cleanly.
- Worker self-checks pass with the staged model payload present.
- `analysis-ml` worker self-checks also confirm the configured KeyBERT embedder and spaCy model are already available locally.
- Normal, failure, and reconciliation paths all complete with expected operational signals.
- The `IP-12` artifacts explicitly record that `Reports Center` and `AI Suggestions` remain deferred and are excluded from rollout activation.
- Production activation remains disabled until the three validation paths pass.

Test guidance:

- Test type: integration plus operational validation.
- Test files:
  - create `apps/backend/tests/integration/test_evaluation_analysis_rollout.py`
- Assertion style:
  - integration tests should assert exact terminal states, exact alerting side effects, and exact reconciliation behavior for the three paths
  - operational validation should record exact queue availability and exact worker-self-check outcomes rather than generic "healthy" status

Observable milestone:

- What to run:
  - `pytest apps/backend/tests/integration/test_evaluation_analysis_rollout.py -q`
  - `make test-backend`
  - `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-results-records-overview-flow.test.tsx src/test/evaluations/analysis-results-template-detail-flow.test.tsx`
  - `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-admin-run-management.test.tsx`
- Inputs: one normal-path period, one induced-failure run, and one reconciliation scenario in a feature-flagged validation environment.
- Correct output:
  - all three validation paths pass
  - notifications and reconciliation behavior are observable
  - deferred frontend surfaces are explicitly documented as excluded from activation
  - production remains disabled until explicitly activated after validation
- Not yet present: automatic production enablement.

## 9. Testing and validation approach

Apply the backend testing conventions already established in the repository:

- Unit tests live under `apps/backend/tests/unit/` with `test_*.py` names and focus on a single seam or contract.
- Integration tests live under `apps/backend/tests/integration/` with `test_*.py` names and validate workflow behavior through real DB and service paths.
- Use shared fixtures and helper builders rather than large inline setup blocks.
- Patch only scheduler or outbound side effects when the workflow under test should still hit real DB and service logic.
- Assert exact postconditions:
  - exact status codes
  - exact domain error codes
  - exact state flags
  - exact counts
  - exact side-effect counts
  - exact replay or idempotency behavior

Per-phase milestone commands in Section 8 are intentionally smaller than the full ready-to-merge gate. Before handoff or merge readiness, run the full repo gate required by the repository guide.

## 10. Rollout and operational sequencing

Rollout sequencing remains backend-first and additive:

1. Land schema and config first with `analysis_pipeline_enabled = false`.
2. Validate worker environments can see the staged LFS payload and required ML dependencies.
3. Land run-management APIs before auto-trigger activation.
4. Set `analysis_pipeline_reconciliation_cutover_at` to the intended production activation timestamp so startup reconciliation does not enqueue historical ended periods by accident.
5. Enable automatic triggering only after loader self-check passes, reconciliation is live, and alerting paths are tested.
6. Do not backfill historical periods automatically in the first rollout.
7. Treat backfill as explicit admin-initiated runs after the first production validation period.

Queue rollout guidance:

- Keep current `default` and `email` queues unchanged.
- Bring up a dedicated `analysis` worker before enabling automatic triggering.
- Bring up a separate `analysis-ml` worker before enabling any primary-model or Gemini processing.
- In local and staging, run at least one worker per queue.
- In production, size workers separately; do not assume `analysis-ml` latency is acceptable on the orchestration worker.

Rollback safety remains additive:

- Old evaluator execution behavior stays untouched.
- Schema changes remain additive.
- Disable the feature flag rather than removing schema if runtime issues appear.

## 11. Risks, open questions, and explicit deferrals

### Risks

- Runtime truncation mismatch is now resolved in the plan, but the loader still needs strict enforcement and tests so the staged model metadata cannot drift silently.
- Confusion between submission-level and analysis-level `low_confidence` remains a real implementation risk if config and storage fields are named loosely.
- Evaluator-source filters may become expensive if intermediate storage is under-modeled.
- Long-running ML jobs can still saturate workers if `analysis-ml` is underprovisioned even though queue isolation is now implemented in the checked-in dev and Dokploy topologies.
- Frontend teams may still assume existing mock dashboards imply final backend contracts unless IP-10 contract gaps are treated as authoritative.
- spaCy lemmatization is intentionally English-first in v1, so multilingual keyword normalization may fall back to lowercased surface forms more often than ideal.

### Open questions

- No remaining blocking open questions remain inside the scoped planning package.
- Resolved in this pass:
  - result-query APIs use normalized backend-native contracts, with UI reshaping deferred to IP-11
  - evaluator-source derivation stays query-time in v1 with no helper views or cache tables
  - Gemini observability is metadata-only and admin alerting reuses existing inbox and email infrastructure without a new template family

### Explicit deferrals

- Partial-batch resume
- Language detection
- Sarcasm-aware re-fine-tuning
- Manual per-response sentiment overrides
- Dashboard redesign beyond wiring existing screens to real APIs
- `Reports Center` report/export implementation beyond the current preview-only shell; `IP-12` must keep its deferred status explicit in rollout docs until dedicated backend contracts and a follow-up implementation slice land
- `AI Suggestions` backend contracts, live-data wiring, and production-readiness validation; `IP-12` must keep their deferred status explicit in rollout docs until a separate planning and implementation slice lands

## 12. Planning-package verification gate

Before implementation starts, the aligned planning package must pass one narrow doc-verification loop:

- Spawn `reviewer`, `backend-developer`, and `frontend-developer` in parallel on the same bounded planning-doc scope.
- Have the main agent run its own bounded pass in parallel with the subagents.
- Consolidate all findings into one result set using the same labels:
  - `Still open`
  - `New issues`
  - `Re-opened issues`
  - `Pending verification`
  - `No material issues found`
- If any surviving issue is doc-only and in scope, resolve it immediately, realign every affected planning doc plus the implementation prompt, and rerun the same verification loop.
- The planning package is ready for implementation only when the consolidated rerun reports either:
  - `No material issues found`, or
  - an explicitly documented accepted tradeoff with no remaining implementation ambiguity
