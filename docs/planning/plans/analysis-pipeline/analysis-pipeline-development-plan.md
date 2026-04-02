# Analysis Pipeline Development Plan

## 1. Executive summary

Build the Analysis Pipeline module as a new post-period evaluations slice that extends the existing evaluation lifecycle, queue, schema, and admin surfaces without changing current evaluator execution behavior. The implementation should treat v2.1 as the behavioral authority, the staged model note as the current repository-state authority for sentiment runtime readiness, and the current codebase as proof that analysis runtime activation is still missing.

The safest implementation path is incremental:

1. add explicit analysis schema and run-state tracking;
2. add analysis services and RQ jobs with preflight and reconciliation;
3. activate the local staged `transformers` model path with strict metadata validation;
4. add Gemini fallback as the authoritative low-confidence path;
5. expose admin run-management and result-query APIs;
6. wire frontend consumers only after backend contracts stabilize.

## 2. Authoritative scope baseline from v2.1

- The canonical document for this run is `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`, whose content version is `2.1 (Revised)`.
- The module is a batch-oriented, event-triggered, two-phase pipeline that runs after an evaluation period ends.
- It must support shared and separate template modes, 4/5/7-point Likert scales, and quantitative plus qualitative scoring with v2.1 composition rules.
- It must retain permanent intermediate records where needed for evaluator-source derivation and recovery-safe aggregation.
- It must support admin run management, failed/partial visibility, reruns only from `FAILED`, and locked `COMPLETED` / `COMPLETED/PARTIAL` runs unless explicitly escalated.
- It must treat the local staged Hugging Face/PyTorch model as the intended default sentiment classifier once runtime integration is activated.
- It must support Gemini fallback for low-confidence qualitative answers and low-confidence multi-word keyphrases.
- It must persist both primary raw output and authoritative final output using the exact storage fields required in the user instructions.

## 3. Key deltas learned from v1

- v1 described a single post-period pipeline but did not contain the v2.x structural addendum for shared versus separate form handling. v2.1 now requires explicit preflight handling of `TemplateMode.SHARED` and `TemplateMode.SEPARATE`.
- v1 assumed generic form-scale normalization; v2.1 explicitly binds implementation to 4/5/7-point Likert support already present in the live submission system.
- v1 described per-subject qualitative and overall results. v2.1 supersedes that and requires subject-level detail to remain quantitative-only.
- v1 treated low-confidence sentiment as a transparency concept around the classifier. v2.1 replaces the neutral-override style with Gemini fallback, dual storage, `analysis_source`, and `primary_fallback`.
- v1 referenced the fine-tuned model conceptually. v2.1 plus the staging/runtime note now give a concrete repo-owned local artifact path and packaging baseline.
- v1 described failure handling and reruns broadly. v2.1 sharpens this into explicit run states, locked completed states, admin escalation semantics, and decisions 23-28.

## 4. v2.1 decisions-log items 23–28 and their implementation implications

- Decision 23
  Implementation must treat `hunterkart-proficiency-xlm-roberta-sentiment-analysis` as the local runtime release identity. The slash-form provenance name may remain in manifests and docs, but backend loading should resolve from the staged repo path.
- Decision 24
  The low-confidence threshold is fixed at `0.55` for the primary model. Anything below that threshold routes to Gemini instead of being force-normalized to neutral.
- Decision 25
  Gemini output must be normalized into the same storage contract as the primary model: winning label, full probability distribution, and winning-label probability.
- Decision 26
  Persistence must retain both primary raw output and authoritative final output. This is not optional metadata; it is core lineage needed for transparency and future evaluation of the primary model. For successful Gemini fallback, the authoritative final fields carry Gemini's accepted output; v2.1 does not require separate `gemini_*` storage columns.
- Decision 27
  Gemini failure does not skip the answer. The pipeline must persist the primary model's low-confidence result as authoritative with `analysis_source = primary_fallback` and `low_confidence = true`.
- Decision 28
  The two-stage fallback path also applies to independently analyzed multi-word keyphrases. Single-word keyphrases inherit parent sentiment and never invoke the fallback flow.

## 5. Assumptions confirmed from the current codebase

- Evaluation periods, templates, tasks, submissions, and submission items already exist in `apps/backend/app/models/evaluations.py`.
- `EvaluationSubmissionItem` already stores per-question `response_type`, `likert_value`, and `text_value`, making it the natural analysis input unit.
- Existing evaluator execution code in `apps/backend/app/services/evaluations/execution.py` already enforces open-ended length bounds and Likert scale limits, so the analysis pipeline can trust submission-shape invariants for new data.
- Current period lifecycle orchestration uses delayed RQ jobs in `apps/backend/app/jobs/evaluations.py`, not APScheduler. The implementation should satisfy the spec's scheduling intent by extending the current RQ-based pattern rather than introducing APScheduler from scratch.
- `apps/backend/app/main.py` currently has no startup reconciliation for lifecycle or analysis jobs, so reconciliation is a new requirement.
- `apps/backend/app/core/config.py` already contains Gemini settings and an unrelated `evaluation_low_confidence_threshold` value; the analysis pipeline should introduce explicit analysis settings instead of overloading that existing field.
- Frontend execution flows are live, but results pages are still placeholder-driven, so backend contract stability comes before UI integration.

## 6. Staged sentiment model baseline and current activation status

- The staging/runtime note exists and was used; inline fallback was not needed.
- Approved staged runtime path:
  `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/`
- Confirmed staged payload:
  - `model.safetensors`
  - `config.json`
  - `tokenizer.json`
  - `tokenizer_config.json`
  - `special_tokens_map.json`
  - `label_map.json`
  - `artifact-manifest.json`
  - `metrics.json`
  - `training_config.yaml`
- Confirmed fixed label contract:
  - `negative`
  - `neutral`
  - `positive`
- Confirmed mapping contract:
  - `label_map.json` is the inference-time source of label/index alignment.
  - persisted JSON should use `{ positive, neutral, negative }`.
- Confirmed current state:
  - staged only
  - no backend model loading
  - no inference services/jobs
  - no API activation
  - no schema changes
  - no Gemini execution
- Activation caveat:
  - staging metadata disagrees on max-length values (`128`, `256`, `514`-related capacity). Runtime integration must not silently choose one without an explicit validation checkpoint.

## 7. Final module boundary and responsibilities

The Analysis Pipeline module should own only post-period analysis responsibilities:

- creating and tracking analysis runs for ended evaluation periods;
- preflight validation and run-state transitions;
- durable phase-1 ingestion and accumulation for quantitative and qualitative data;
- local primary-model sentiment inference using the staged artifact;
- Gemini fallback for low-confidence qualitative answers and multi-word keyphrases;
- phase-2 aggregation and score materialization;
- admin run-management APIs and alerts;
- result-query APIs needed by dashboards and reports.

It should not take over:

- evaluator task creation or submission collection;
- template building or assignment validation already handled by current services;
- real-time scoring during evaluator submission;
- dashboard rendering logic itself;
- partial-batch resume, manual per-response overrides, language detection, or additional fine-tuning.

## 8. Proposed implementation workstreams in dependency order

### Workstream 1: Add explicit analysis configuration

Extend `apps/backend/app/core/config.py` with analysis-specific settings:

- `analysis_pipeline_enabled`
- `analysis_pipeline_queue_name`
- `analysis_pipeline_batch_size`
- `analysis_pipeline_retry_limit`
- `analysis_pipeline_primary_confidence_threshold` default `0.55`
- `analysis_pipeline_model_release_name` default `hunterkart-proficiency-xlm-roberta-sentiment-analysis`
- `analysis_pipeline_model_root`
- `analysis_pipeline_gemini_enabled`
- `analysis_pipeline_gemini_model`
- `analysis_pipeline_reconciliation_enabled`
- `analysis_pipeline_reconciliation_cutover_at`

Do not reuse `evaluation_low_confidence_threshold`; that field already exists for another concern and would create semantic drift.

### Workstream 2: Add analysis schema and ORM support

Preferred first implementation path:

- extend `apps/backend/app/models/evaluations.py` with analysis enums and tables so ownership stays inside the current evaluations domain;
- add one new Alembic migration after `0033_eval_execution_foundation.py`.

### Workstream 3: Add analysis services

Add new service modules under `apps/backend/app/services/evaluations/`:

- `analysis_runs.py`
- `analysis_preflight.py`
- `analysis_ingestion.py`
- `analysis_sentiment.py`
- `analysis_keyphrases.py`
- `analysis_aggregation.py`
- `analysis_results.py`

Keep each module narrow. Do not build a monolithic service that mixes run state, inference, aggregation, and query logic.

### Workstream 4: Add RQ job orchestration and reconciliation

- add `apps/backend/app/jobs/evaluation_analysis.py` for analysis job entrypoints;
- call into it from the existing period-end lifecycle boundary in `apps/backend/app/jobs/evaluations.py`;
- add startup reconciliation in `apps/backend/app/main.py`.

### Workstream 5: Add admin run-management and result APIs

- add an admin analysis endpoint module, for example `apps/backend/app/api/v1/endpoints/evaluations_analysis.py`;
- keep result-query routes separate from evaluator execution routes;
- wire them into `app/api/v1/router.py`.

### Workstream 6: Add frontend clients and consumers

- add analysis/run-management API clients under `apps/frontend/src/api/evaluations/`;
- add query hooks under `apps/frontend/src/hooks/`;
- wire admin run-management UI first;
- replace mock faculty/department/university result pages only after backend contracts are stable.

## 9. Data model / schema / storage plan

Add the following analysis tables. Naming can be adjusted to fit existing conventions, but the responsibilities should remain stable.

- `evaluation_analysis_runs`
  - purpose: period-scoped run attempts and terminal/non-terminal state tracking
  - core fields:
    - `id`
    - `period_id`
    - `status`
    - `trigger_type`
    - `attempt_number`
    - `triggered_at`
    - `started_at`
    - `completed_at`
    - `error_summary`
    - `no_responses`
    - `form_config_type`
    - `score_composition`
    - `batch_size`
    - `batch_count`
    - `batches_completed`
    - `batches_skipped`
    - `faculty_with_no_results`
    - `weight_normalization_applied`
    - `original_weights`
    - `normalized_weights`
    - `model_release_name`
    - `primary_confidence_threshold`
    - `gemini_model_name`
    - `reconciliation_error_code` nullable
    - `created_by_admin_id` nullable
- `evaluation_analysis_batches`
  - purpose: durable batch progress, counts, retry state, and failure visibility
  - core fields:
    - `run_id`
    - `batch_index`
    - `state`
    - `submission_item_start_id`
    - `submission_item_end_id`
    - `started_at`
    - `finished_at`
    - `error_tier`
    - `retry_count`
    - `error_summary`
    - processed/skipped/fallback counts
- `evaluation_analysis_responses`
  - purpose: authoritative response-level qualitative retention
  - scope: one row per analyzed open-ended `EvaluationSubmissionItem`
  - core fields:
    - linkage: `run_id`, `batch_id`, `period_id`, `submission_id`, `submission_item_id`
    - scope: `faculty_id`, `department_id`, `evaluator_role`, `subject_id`, `subject_offering_id`
    - raw input: `question_prompt`, `raw_text`, `sanitized_text`
    - preprocessing flags: `skipped`, `skip_reason`, `below_minimum_length`, `truncated`, `truncated_token_count`
    - primary output:
      - `primary_sentiment_label`
      - `primary_sentiment_distribution`
      - `primary_confidence_score`
    - authoritative output:
      - `sentiment_label`
      - `sentiment_distribution`
      - `confidence_score`
    - lineage:
      - `analysis_source`
      - `low_confidence`
      - `gemini_invoked`
      - `gemini_failed`
      - `qualitative_score_per_answer`
      - `score_contribution_weight`
      - timestamps
- `evaluation_analysis_keyphrases`
  - purpose: retained keyphrase lineage and sentiment
  - scope: one row per extracted keyphrase
  - core fields:
    - `response_analysis_id`
    - `keyphrase_text`
    - `token_count`
    - `analysis_mode` values like `inherited_single_word` or `analyzed_multi_word`
    - same dual-storage sentiment fields as above when independently analyzed
    - inherited authoritative values when single-word
    - `analysis_source`
    - `low_confidence`
- `evaluation_analysis_quantitative_accumulators`
  - purpose: durable phase-1 sums/counts for quantitative rollup
  - scope: per run, faculty, evaluator role, criterion/question, and subject where applicable
  - core fields:
    - `run_id`
    - `period_id`
    - `faculty_id`
    - `evaluator_role`
    - `subject_id` / `subject_offering_id` nullable
    - `template_question_id`
    - `criterion_title`
    - `likert_scale`
    - `sum_value`
    - `response_count`
- `evaluation_analysis_faculty_results`
  - purpose: materialized faculty-level results for API reads
  - store quantitative, qualitative, overall, score composition, `partial_fallback`, `single_source_flag`, low-confidence counts, and rollup metadata
- `evaluation_analysis_subject_results`
  - purpose: materialized subject-level quantitative-only results
  - do not store qualitative or overall subject sentiment metrics; v2.1 rejects subject-level qualitative attribution
- `evaluation_analysis_department_results`
  - purpose: department-level rollups
- `evaluation_analysis_university_results`
  - purpose: university-level rollups

Storage contract rules:

- never reuse generic `score` in storage docs without mapping it to a concrete field;
- map raw primary output explicitly:
  - `label -> primary_sentiment_label`
  - `score -> primary_confidence_score`
  - `probabilities -> primary_sentiment_distribution`
- map authoritative final output explicitly:
  - `label -> sentiment_label`
  - `score -> confidence_score`
  - `probabilities -> sentiment_distribution`
- persist probability JSON as `{ positive, neutral, negative }`;
- use `label_map.json` only for inference-time class index mapping;
- successful Gemini analyses should populate the authoritative final fields and `analysis_source = gemini` without adding separate `gemini_*` columns;
- keep `analysis_source` constrained to `primary | gemini | primary_fallback`;
- enforce `low_confidence = true` only when `analysis_source = primary_fallback`;
- derive `low_confidence_response_count` from authoritative response rows where `analysis_source = primary_fallback`.

## 10. Pipeline execution design

### Trigger model

- Reuse the existing evaluation lifecycle job pattern.
- When `_run_lifecycle_job` transitions a period to `ended`, call an analysis-run creation service.
- If `analysis_pipeline_enabled = false`, only log that analysis was skipped by configuration.
- If the period ended before `analysis_pipeline_reconciliation_cutover_at`, skip automatic startup backfill and require an explicit admin-triggered backfill run.
- If an eligible non-rerunnable run already exists for the period, reject the duplicate automatic trigger and log it.

### Run state machine

- Persist only the v2.1 `pipeline_run.status` states:
  - `PENDING`
  - `IN_PROGRESS`
  - `COMPLETED`
  - `COMPLETED/PARTIAL`
  - `FAILED`
- Store the enum safely in code as snake_case values, but keep the admin display aligned to the spec labels.
- Do not add extra persisted run statuses for precheck, ingestion, or aggregation; track those as progress metadata, batch states, and structured logs so the stored state machine remains spec-aligned.
- `no_responses` is represented as `status = COMPLETED` plus `no_responses = true` and zero result rows written.

### Phase 1: ingestion and accumulation

- After preflight passes, move the run from `PENDING` to `IN_PROGRESS`.
- If preflight detects zero submitted responses, short-circuit before Phase 1, set `status = COMPLETED`, set `no_responses = true`, and write no intermediate or final result rows.
- Resolve all submitted `EvaluationSubmissionItem` rows for the ended period.
- Partition only open-ended items into sequential qualitative batches using `analysis_pipeline_batch_size`.
- In the same run, accumulate quantitative sums/counts from Likert items into durable quantitative accumulator rows.
- Do not compute per-faculty averages or final scores in Phase 1.
- For each qualitative item:
  - sanitize text;
  - skip empty or invalid text with retained reason flags;
  - run primary model inference if the row is eligible;
  - if the primary confidence is `< 0.55`, invoke Gemini if enabled and available;
  - persist both primary and authoritative outputs;
  - extract keyphrases and apply inheritance or independent two-stage analysis per v2.1.

### Phase 2: aggregation

- Compute faculty-level quantitative averages and normalized scores from durable accumulators.
- Compute qualitative score contributions from authoritative per-answer distributions.
- Apply score-composition rules for:
  - quantitative-only forms
  - composite forms
  - single-source periods
  - separate-form periods with missing evaluator types
- Materialize faculty, subject, department, and university result rows.
- Finalize run state and notification behavior.

## 11. Preflight / validation / retry / recovery design

Preflight validations before the run leaves `PENDING` and enters Phase 1:

- period exists and is `ended`;
- run is eligible for automatic creation or rerun;
- period templates are valid and remain within supported shared/separate plus 4/5/7-point contracts;
- for `TemplateMode.SEPARATE`, validate both assigned template chains independently; if either side fails preflight, fail the whole run rather than partially analyzing one evaluator source;
- form criteria weights outside `[99.0, 101.0]` should not fail the run, but must trigger proportional normalization plus run-log retention of original and normalized values;
- if the period has no submitted responses, mark the run `COMPLETED` with `no_responses = true` and stop without writing results;
- detect `score_composition` during preflight using the v2.1 rules and persist it on the run row;
- if a form has no Likert questions, fail preflight even though the schema should normally prevent this; keep `qualitative_only` enum compatibility available only for spec completeness and legacy-data safety, not as an expected newly generated path;
- staged model directory exists and contains required files;
- `label_map.json` matches `config.json` label mappings;
- queue and Gemini settings are syntactically valid;
- there is no conflicting active analysis run for the same period.

Retry and recovery rules:

- classify batch errors explicitly into transient vs permanent tiers and store the tier on the batch/run error record;
- batch retries should be explicit and capped by configuration, not implicit queue redelivery;
- retries operate at the batch level, but v2.1 still forbids partial-batch resume after a failed run;
- if the process crashes before the run reaches a terminal state, startup reconciliation should mark the stranded run `FAILED`; `COMPLETED/PARTIAL` is reserved for runs that reached Phase 2 finalization with skipped batches, not for mid-run crashes;
- before Phase 2 begins, identify faculty with zero intermediate records because every relevant batch failed; exclude them from aggregation and store them in `faculty_with_no_results`;
- admin rerun is allowed only from `FAILED`;
- `COMPLETED` and `COMPLETED/PARTIAL` remain locked unless explicitly escalated to `FAILED`.

Startup reconciliation in `apps/backend/app/main.py`:

- on application startup, run one reconciliation query for ended periods with missing/stuck analysis runs;
- scope that query to periods whose effective end timestamp is on or after `analysis_pipeline_reconciliation_cutover_at`, unless the period already has a run row;
- if a qualifying period is ended and has no run, enqueue one;
- if a run is in `PENDING` or `IN_PROGRESS` and its expected job is missing, mark it `FAILED` with a reconciliation error code and let the normal admin rerun path or explicit reconciliation policy handle the next step;
- never silently leave runs in `PENDING` or `IN_PROGRESS` after startup if the owning job no longer exists.

## 12. Scoring and aggregation implementation plan

- Use `EvaluationSubmissionItem.response_type = likert` rows to build quantitative accumulators.
- Apply criterion-weight proportional normalization when preflight recorded out-of-epsilon sums, and carry both original and normalized weights into the run log for auditability.
- Normalize Likert scores using the form scale attached to each template; do not assume a 5-point scale.
- For shared forms:
  - compute normalized quantitative inputs directly because both evaluator types share one form definition.
- For separate forms:
  - normalize each evaluator type on its own form scale first;
  - combine available evaluator types using the v2.1 equal-weight rule;
  - if one evaluator type is absent, fall back to the available type and record the composition reason.
- Use authoritative qualitative distributions to compute `qualitative_score_per_answer` with the weighted formula from v2.1.
- Preserve score composition flags so APIs can explain:
  - quantitative-only
  - composite
  - single-source student
  - single-source department_head
  - partial_fallback
  - missing qualitative data
- Keep subject-level result rows quantitative-only.
- Exclude faculty listed in `faculty_with_no_results` from department and university aggregations while still exposing their absence in run metadata.
- Compute department and university rollups from materialized faculty-level results plus retained role-scoped intermediates to support evaluator-source filtering without rerunning ML.

## 13. Sentiment model runtime activation and Gemini fallback plan

### Primary local model

- Build a loader in `apps/backend/app/services/evaluations/analysis_sentiment.py` that resolves the staged model from:
  `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/`
- Use `transformers` for the initial runtime path and validate all required files at load time.
- Validate these before serving inference:
  - required files present;
  - `config.json` and `label_map.json` agree on labels;
  - manifest/output schema is readable;
  - runtime dependency versions are available in the worker environment.

### Runtime max-length safeguard

The metadata conflict between `tokenizer_config.json`, `artifact-manifest.json`, and model capacity should remain an explicit blocker to activation until resolved. Implementation task acceptance should require selecting and documenting one authoritative runtime truncation rule, then validating it in the loader.

### Gemini fallback

- Add a Gemini wrapper in the same service area rather than calling `google-genai` directly from job code.
- Trigger Gemini only when the primary confidence is `< 0.55` and the answer is otherwise eligible.
- Require structured JSON output that can be normalized to:
  - final label
  - final distribution `{ positive, neutral, negative }`
  - final winning-label probability
- On Gemini success:
  - keep the primary raw output untouched in `primary_*`;
  - write Gemini's accepted output into `sentiment_label`, `sentiment_distribution`, and `confidence_score`;
  - set `analysis_source = gemini`;
  - keep `low_confidence = false`.
- On Gemini failure:
  - keep the primary raw output untouched;
  - copy the primary output into the authoritative final fields;
  - set `analysis_source = primary_fallback`;
  - set `low_confidence = true`.

### Keyphrase flow

- Single-word keyphrases inherit the parent answer's authoritative final sentiment and source.
- Multi-word keyphrases run the same two-stage primary-then-Gemini-fallback path and persist their own dual-storage lineage.

## 14. Admin run-management / observability / alerting plan

Add admin endpoints for:

- list runs by period/state/date;
- fetch run detail with batch summaries, counts, and errors;
- re-trigger a `FAILED` run;
- escalate a `COMPLETED/PARTIAL` run to `FAILED` so it becomes rerunnable;
- fetch failure summaries and low-confidence statistics.

Observability and admin visibility:

- persist batch counts, skipped counts, Gemini invocation counts, `primary_fallback` counts, and error summaries on the run;
- surface `no_responses`, `faculty_with_no_results`, and weight-normalization metadata on run detail;
- log queue job IDs, period IDs, run IDs, batch IDs, model release name, and request IDs;
- reuse email plus `services/notifications/inbox.py` for `FAILED` and `COMPLETED/PARTIAL` alerts;
- make `primary_fallback` rate and `low_confidence_response_count` visible in run detail.
- require every results view for a non-`COMPLETED` run to show the v2.1 incomplete-results warning indicator; admins should get a deep link to run management, non-admins should get the generic advisory only.

Frontend admin surface:

- add a university-admin run table page that follows repo table conventions;
- add a run detail modal or route with batch summaries;
- render the re-trigger action only for `FAILED` runs;
- keep frontend work after backend contract stabilization.

## 15. Query-time evaluator-source derivation plan

Implementation decision:

- `analysis_source` means where the authoritative final qualitative output came from for a given answer or keyphrase;
- `evaluator_source` is a separate query concept meaning which evaluator population contributed to a rollup.

To keep these separate and avoid schema confusion:

- retain role-scoped quantitative accumulators keyed by `evaluator_role`;
- retain qualitative answer rows keyed by `evaluator_role`;
- materialize faculty-level result rows for the default combined view;
- derive student-only and department-head-only filtered results from retained role-scoped data at query time;
- materialize department/university default combined rows, but keep enough retained faculty/role data so filtered department/university queries do not require rerunning the pipeline.

Benefits:

- avoids duplicating every aggregate row for every evaluator-source slice;
- satisfies v2.1 lineage and filter requirements;
- preserves enough retained data for later caching if query costs become high.

## 16. Test strategy

### Unit tests

- config parsing for new analysis settings
- staged model path resolution and required-file validation
- `label_map.json` to stored distribution mapping
- primary confidence threshold decisions
- Gemini normalization and parse-failure handling
- keyphrase inheritance versus independent multi-word analysis
- score composition rules for shared/separate and single-source cases
- `low_confidence` invariant enforcement

### Integration tests

- Alembic migration creates new tables and constraints correctly
- period-end lifecycle creates exactly one eligible analysis run
- analysis run preflight fails cleanly on missing model files or invalid config
- successful ingestion and aggregation produce expected faculty/subject/department/university rows
- `FAILED` rerun eligibility and locked `COMPLETED` / `COMPLETED/PARTIAL` behavior
- startup reconciliation marks or re-enqueues stranded runs correctly
- admin run-management APIs expose run states and counts correctly
- query-time evaluator-source filters return correct student-only, department-head-only, and combined results

### Operational-failure tests

- duplicate enqueue / duplicate period-end trigger
- worker crash mid-ingestion
- Gemini timeout or invalid JSON
- staged model metadata mismatch
- missing Git LFS payload on worker
- partial batch failure leading to `COMPLETED/PARTIAL`

## 17. Rollout / migration / backfill / operational safety plan

- Deploy schema and config changes first with `analysis_pipeline_enabled = false`.
- Validate worker environments can see the staged LFS payload and required ML dependencies.
- Land run-management APIs before auto-trigger activation so operators can inspect runs.
- Set `analysis_pipeline_reconciliation_cutover_at` to the production activation timestamp so startup reconciliation does not enqueue historical ended periods by accident.
- Enable automatic triggering only after:
  - loader self-check passes;
  - reconciliation job is live;
  - alerting paths are tested.
- Do not backfill historical periods automatically in the first rollout.
- Treat backfill as explicit admin-initiated runs after the first production validation period.
- Preserve rollback safety by:
  - keeping old evaluator execution behavior untouched;
  - using additive schema changes;
  - disabling the feature flag instead of removing the schema if runtime issues appear.

## 18. Risks, open questions, and explicit deferrals

### Risks

- runtime truncation mismatch for the staged model;
- confusion between submission-level and analysis-level `low_confidence`;
- query cost for evaluator-source filters if intermediates are under-modeled;
- long-running ML jobs saturating workers without queue isolation;
- frontend teams assuming existing mock dashboards reflect final backend contracts.

### Open questions

- Which exact runtime max length should be authoritative for the primary model.
- What exact response payload shape current frontend result pages need once placeholders are replaced.
- Whether operations wants raw Gemini request/response payloads retained in structured logs beyond the v2.1-required stored fields.

### Explicit deferrals

- partial-batch resume;
- language detection;
- sarcasm-aware re-fine-tuning;
- manual per-response sentiment overrides;
- dashboard redesign beyond wiring existing screens to real APIs.

## 19. Ordered task checklist with acceptance criteria per task

1. Add analysis config surface in `apps/backend/app/core/config.py`.
   Acceptance criteria:
   - explicit analysis settings exist for enablement, batching, retries, model path, and Gemini behavior;
   - config tests cover both valid and invalid values;
   - no existing submission-quality threshold is repurposed.

2. Add additive analysis schema and ORM models.
   Acceptance criteria:
   - new Alembic migration is append-only and follows repo conventions;
   - run, batch, response, keyphrase, accumulator, and result tables exist;
   - run storage captures `no_responses`, weight-normalization audit fields, and `faculty_with_no_results`;
   - constraints enforce `analysis_source` and `low_confidence` invariants;
   - existing submission tables remain semantically unchanged.

3. Implement run-state service and preflight validation.
   Acceptance criteria:
   - ended periods can create one eligible run;
   - duplicate active/completed triggers are rejected safely;
   - separate-form periods fail preflight if either assigned form chain is invalid;
   - zero-response periods terminate as `COMPLETED` plus `no_responses = true` with no result rows written;
   - out-of-epsilon criterion weights are normalized and logged rather than failing the run;
   - missing model/config prerequisites fail before any batch starts;
   - run rows capture actionable error summaries.

4. Implement phase-1 ingestion and durable accumulation.
   Acceptance criteria:
   - qualitative answers are processed from `EvaluationSubmissionItem`;
   - quantitative sums/counts are persisted durably;
   - skipped, truncated, and below-minimum cases are retained with flags;
   - batches are sequential and restart-safe at the run-state level.

5. Implement local primary-model loader and inference normalization.
   Acceptance criteria:
   - staged model loads only from the repo-owned path;
   - label/index mapping follows `label_map.json`;
   - stored `primary_*` fields use explicit mappings;
   - loader rejects unresolved metadata drift or missing payloads;
   - no hub-style or slash-form identifier is treated as the active runtime locator unless later code explicitly proves that indirection.

6. Implement Gemini fallback and keyphrase analysis.
   Acceptance criteria:
   - answers below `0.55` primary confidence invoke Gemini when enabled;
   - Gemini success stores accepted output in the authoritative final fields without introducing `gemini_*` storage columns;
   - Gemini failure produces `primary_fallback` plus `low_confidence = true`;
   - multi-word keyphrases follow the same two-stage path while single-word keyphrases inherit parent sentiment.

7. Implement phase-2 aggregation and result materialization.
   Acceptance criteria:
   - faculty, subject, department, and university rows are produced correctly;
   - subject-level results remain quantitative-only;
   - score composition reflects shared/separate, single-source, and `partial_fallback` rules;
   - faculty with zero intermediate records are excluded from rollups and surfaced in run metadata;
   - `low_confidence_response_count` is derived from authoritative response rows.

8. Implement startup reconciliation and queue orchestration.
   Acceptance criteria:
   - period-end lifecycle enqueues analysis runs through the existing RQ pattern;
   - startup reconciliation detects missing/stuck runs without auto-enqueueing pre-cutover historical periods;
   - stranded runs do not remain indefinitely non-terminal;
   - rerun eligibility matches v2.1 state rules.

9. Implement admin run-management and alerting APIs.
   Acceptance criteria:
   - admins can list runs, inspect details, and re-trigger only `FAILED` runs;
   - `COMPLETED/PARTIAL` escalation path exists and is explicit;
   - failed or partial runs trigger email and inbox notifications;
   - run detail exposes batch/fallback/error counts.

10. Implement result-query APIs with evaluator-source derivation.
    Acceptance criteria:
    - default combined results are available for faculty, department, and university scopes;
    - student-only and department-head-only filters derive correctly from retained data;
    - no rerun is needed to answer evaluator-source filter changes;
    - APIs return stable contracts suitable for frontend wiring.

11. Wire frontend admin and result consumers.
    Acceptance criteria:
    - admin run-management UI is backed by real APIs;
    - existing mock result pages can switch to API data without contract drift;
    - loading, empty, and failure states are explicit;
    - frontend tests cover the new API-driven states.

12. Validate rollout in a feature-flagged environment.
    Acceptance criteria:
    - migrations apply cleanly;
    - worker self-checks pass with the staged model payload present;
    - one successful normal-path run, one failure-path run, and one reconciliation-path run are exercised;
    - production activation stays disabled until those validations pass.
