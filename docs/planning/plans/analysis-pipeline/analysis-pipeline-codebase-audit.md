# Analysis Pipeline Codebase Audit

## 1. Executive summary

The repository already has the upstream evaluation workflow needed to feed an analysis pipeline: period lifecycle management, evaluator task creation, submission persistence, background job helpers, notification plumbing, and staged local sentiment-model assets. It does not yet have any analysis-specific runtime, schema, background jobs, startup reconciliation, admin run-management surface, or API contracts for results.

The implementation baseline has materially changed from older assumptions that the sentiment model lived elsewhere. The approved model release is now staged inside this repository under `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/`, but the staging/runtime note explicitly says that backend loading, inference jobs, Gemini fallback execution, schema changes, and frontend consumers are not active yet. The plan therefore has to bridge a real gap between the v2.1 target state and the current codebase, not treat staging as proof of integration.

## 2. Relevant existing modules and ownership boundaries

- `apps/backend/app/models/evaluations.py`
  Current evaluation domain ownership lives here: period state (`PeriodState`), template mode (`TemplateMode`), Likert scale support (`LikertScale`), evaluator roles, tasks, submissions, submission items, drafts, and flags. `EvaluationSubmission` already contains `overall_score` and a submission-level `low_confidence` flag, but that existing field is separate from the planned v2.1 qualitative-analysis fallback contract and should not be repurposed.
- `apps/backend/app/services/evaluations/assignments.py`
  Owns period validation, template pinning, schedule normalization, and summary snapshot construction for evaluation periods. This is the closest existing service boundary for period-end analysis triggering and run metadata reuse.
- `apps/backend/app/jobs/evaluations.py`
  Owns existing period lifecycle and notification jobs using delayed RQ jobs with deterministic job IDs. This is the strongest existing orchestration pattern to reuse for analysis scheduling and period-end triggering.
- `apps/backend/app/services/queue/core.py`
  Owns generic delayed-job enqueue and cancel helpers and is the current queue integration surface. Analysis work should use this instead of introducing a parallel queue abstraction.
- `apps/backend/app/services/evaluations/execution.py`
  Owns evaluator-side submission validation and persistence. It already enforces 4/5/7-point Likert limits and open-ended response bounds, and `EvaluationSubmissionItem` rows are the most direct source for later qualitative analysis inputs.
- `apps/backend/app/api/v1/endpoints/evaluations_periods.py`
  Owns university-admin period CRUD and the current lifecycle scheduling boundary. It is the most natural existing admin-side place to hook automatic analysis-run creation when a period ends.
- `apps/backend/app/api/v1/endpoints/me_evaluations.py`
  Owns evaluator pending/detail/draft/submit/history APIs. It is not a good home for analysis run-management or results administration; those will need separate admin/result surfaces.
- `apps/backend/app/services/notifications/inbox.py`
  Provides reusable in-system notification plumbing that can support failed or partial run alerts required by v2.1.
- `apps/frontend/src/api/evaluations/execution.ts` and `apps/frontend/src/hooks/useEvaluationExecution.ts`
  Own current evaluator-task client contracts. They confirm the frontend today is wired for evaluation execution, not post-period analysis.
- `apps/frontend/src/features/evaluations/faculty/FacultyEvaluationResultsDashboard.tsx`
  Provides a faculty-facing results shell, but it is currently static/mock data rather than backend-driven analysis output.

## 3. Current request / event / data flows related to the pipeline

1. University admins configure periods and pin templates through `apps/backend/app/api/v1/endpoints/evaluations_periods.py` and `apps/backend/app/services/evaluations/assignments.py`.
2. Period lifecycle jobs are scheduled by `apps/backend/app/jobs/evaluations.py` through delayed RQ enqueue helpers in `apps/backend/app/services/queue/core.py`.
3. When a period activates, tasks are materialized through `AssignmentTaskService`; evaluators then interact only with pending/detail/draft/submit/history flows.
4. Submitted evaluator data is stored in `EvaluationSubmission` plus `EvaluationSubmissionItem` rows in `apps/backend/app/models/evaluations.py`.
5. The current flow stops there. No period-end analysis trigger, no analysis run table, no intermediate accumulation, no sentiment inference, no result materialization, and no result APIs were found.

## 4. Reusable models, services, jobs, helpers, UI surfaces, and tests

- `EvaluationPeriod`, `EvaluationSubmission`, and `EvaluationSubmissionItem`
  These are the primary source entities for period scoping, quantitative responses, and qualitative answer text.
- `AssignmentTaskService`, `AssignmentLifecycleService`, `AssignmentNotificationService`
  These provide established evaluation-domain patterns for service composition, state transitions, and notification preparation.
- `ensure_period_lifecycle_jobs`, `_run_lifecycle_job`
  These provide the current job orchestration pattern and a clear place to attach an analysis trigger after the period reaches `ended`.
- `enqueue_delayed_job` and `cancel_queued_job`
  These are the queue primitives to preserve. Analysis work should not introduce a second queueing style.
- `build_summary_snapshot`
  This gives a current pattern for run metadata snapshots attached to period-scoped work.
- `apps/backend/tests/integration/test_evaluation_assignment_module.py`
  Existing coverage for lifecycle and idempotent-ish period transitions can be extended for analysis-run trigger behavior.
- `apps/backend/tests/integration/test_evaluation_assignment_notifications.py`
  Existing coverage for admin notifications can be adapted for `FAILED` and `COMPLETED/PARTIAL` run alerts.
- `apps/backend/tests/unit/test_config_settings.py`
  Existing config tests are the right place to extend for pipeline-specific settings and Gemini/model-path validation.
- `apps/backend/tests/unit/test_bootstrap_git_lfs.py`
  Already covers staged-model LFS bootstrap behavior. This is directly relevant because runtime activation will rely on the staged model being present locally.
- `apps/frontend/src/routes/app/dashboard-view-switch.tsx` and current evaluation results/insights pages
  These are reusable route surfaces for later frontend integration, but their current state is placeholder-heavy and should not drive backend contracts.

## 5. Staged sentiment model asset state and integration implications

- The staged release exists at `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/`.
- The staging/runtime note confirms the release is repo-owned, tracked through Git LFS, and not runtime-active yet.
- The staged payload matches the approved packaging set: `model.safetensors`, `config.json`, `tokenizer.json`, `tokenizer_config.json`, `special_tokens_map.json`, `label_map.json`, `artifact-manifest.json`, `metrics.json`, and `training_config.yaml`.
- `config.json` confirms `XLMRobertaForSequenceClassification`, `transformers_version` `4.55.4`, and label mapping `0=negative`, `1=neutral`, `2=positive`.
- `label_map.json` repeats the same fixed mapping and is the only safe inference-time source of index alignment.
- `artifact-manifest.json` defines the raw output schema as `label`, `score`, and `probabilities.{negative, neutral, positive}` and confirms the hyphenated local release name as the repo artifact identity.
- There is a planning-relevant metadata discrepancy: the model config exposes `max_position_embeddings = 514`, `tokenizer_config.json` exposes `max_length = 128`, and `artifact-manifest.json` training config records `max_length = 256`. Runtime activation should treat this as an explicit validation checkpoint, not as a silent default.
- The note treats the slash-form identifier as provenance only. Planning should use the hyphenated local artifact name as the runtime locator unless later repository code proves otherwise.
- Repo dependency truth already includes `keybert`, `sentence-transformers`, `transformers`, and `torch`, and the backend already carries Hugging Face cache env precedent in `.env.example`. It does not currently include `spacy`, so the aligned plan supplies the missing bootstrap and fail-fast rule for keyphrase runtime assets.

## 6. v2.1 qualitative-analysis storage and source-attribution implications

- The qualitative analysis unit should be the open-ended `EvaluationSubmissionItem` row, not the whole submission, because `response_type`, `likert_value`, and `text_value` are already stored per question.
- v2.1 requires dual storage, so each analyzed answer must retain:
  - `primary_sentiment_label`
  - `primary_sentiment_distribution`
  - `primary_confidence_score`
  - `sentiment_label`
  - `sentiment_distribution`
  - `confidence_score`
  - `analysis_source`
  - `low_confidence`
- `analysis_source` should be interpreted as the source of the authoritative final output. This is an implementation inference from the field naming plus decisions 24-27: the raw primary output is always retained separately in `primary_*`, while the final authoritative output may come from `primary`, `gemini`, or `primary_fallback`.
- For successful Gemini fallback, the authoritative final fields are sufficient to represent Gemini's accepted output; v2.1 does not require a parallel `gemini_*` column family as long as the primary raw output remains retained in `primary_*`.
- `low_confidence` must remain `true` only for `analysis_source = primary_fallback`; it must remain `false` for `primary` and `gemini`.
- Multi-word keyphrases need their own two-stage analysis path and retained lineage; single-word keyphrases should inherit the parent answer's authoritative sentiment and not invoke model inference again.
- Query-time evaluator-source derivation requires permanent retention of role-scoped intermediate data. The pipeline cannot rely on final dashboard tables alone if later queries need to separate student-only, department-head-only, and combined views.

## 7. Gaps versus v2.1 spec

- No `pipeline_run` or equivalent analysis run-state table exists.
- No durable batch-tracking table exists.
- No response-level qualitative analysis storage exists.
- No keyphrase analysis storage exists.
- No quantitative accumulation or aggregation storage exists for post-period results.
- No analysis-specific service layer exists.
- No runtime model loader exists for the staged local artifact.
- No Gemini-backed qualitative fallback path exists.
- No startup reconciliation hook exists in `apps/backend/app/main.py`.
- No admin run-management API or UI exists.
- No result-query API exists for faculty, department-head, or university-admin analysis views.
- No query-time evaluator-source derivation implementation exists.
- Existing frontend results dashboards and insights pages are still placeholder or static data surfaces.

## 8. Architectural constraints and conventions to preserve

- Keep analysis work inside the existing evaluations domain instead of introducing a separate cross-cutting subsystem.
- Reuse RQ and `services/queue/core.py` for long-running processing; do not run analysis inline inside request handlers.
- Reuse the existing delayed-RQ lifecycle seam for period-end triggering and startup reconciliation; do not introduce APScheduler for this module.
- Preserve thin async routes and keep workflow logic in services/jobs.
- Use Alembic append-only migrations and preserve the current migration conventions.
- Preserve MySQL timezone handling through `app/db/session.py` and `DateTime(timezone=True)` fields.
- Keep user-safe/admin-safe error handling with `requestId` on new APIs.
- Do not repurpose `evaluation_submissions.low_confidence` for sentiment fallback semantics.
- Treat the staged model as the default runtime source only after explicit loader, dependency, and metadata validation are implemented.
- Preserve the fixed sentiment label contract `negative`, `neutral`, `positive` and align inference-time mapping to `label_map.json`.
- Treat `256` as the settled runtime truncation cap.
- Treat `analysis_pipeline_retry_limit` as the settled retry-control setting.
- Treat keyphrase runtime assets as bootstrap-cached and fail-fast; no first-request downloads are allowed.

## 9. Integration risks and likely regression surfaces

- Period-end trigger duplication if automatic analysis scheduling is added without a run-state uniqueness guard.
- Semantic collision if submission-level `overall_score` or `low_confidence` is confused with post-period analysis fields.
- Startup-loss behavior because the repo currently has no reconciliation hook for missing or stranded jobs.
- Silent truncation drift because the staged model metadata disagrees on effective max length.
- Retry and partial-run drift if run-state ownership stays implicit instead of living in run-management code.
- Wrong probability mapping if runtime code trusts prose ordering rather than `label_map.json`.
- Query-time evaluator-source filters becoming too expensive if role-scoped intermediates are not retained at the right level.
- Result overwrite or mixed-state corruption if rerun rules are implemented as queue behavior instead of explicit run-state transitions.
- Frontend contract churn if backend results APIs are shaped around current mock dashboards instead of stable analysis data models.
- Multilingual keyword normalization quality can vary because v1 uses `en_core_web_sm` with lowercase fallback rather than a fully multilingual lemmatization pipeline.

## 10. Recommended implementation entry points

- `apps/backend/app/core/config.py`
  Add explicit analysis-pipeline settings rather than reusing the existing submission-quality threshold field.
- `apps/backend/app/models/evaluations_analysis.py`
  Add analysis enums and tables in a companion model module imported into the existing evaluations model package.
- `apps/backend/alembic/versions/`
  Add a new append-only migration after `0033_eval_execution_foundation.py`.
- `apps/backend/app/services/evaluations/`
  Add analysis-specific services for run orchestration, ingestion, aggregation, sentiment loading/inference, and result querying.
- `apps/backend/app/jobs/`
  Add an analysis job module that reuses current queue helpers and plugs into existing period-end lifecycle flow.
- `apps/backend/app/api/v1/endpoints/`
  Add admin analysis run-management endpoints and result-query endpoints; do not overload `me_evaluations.py`.
- `apps/backend/app/main.py`
  Add startup reconciliation for missing or stranded analysis runs before enabling runtime activation.
- `apps/frontend/src/api/evaluations/`
  Add dedicated analysis/run-management clients later, after backend contracts stabilize.
- `apps/frontend/src/features/evaluations/`
  Wire existing faculty/department/university result shells only after backend APIs and run state are real.

## 11. Settled implementation-readiness decisions and remaining unknowns

Settled by repo truth plus the aligned planning package:

- The authoritative runtime truncation cap is `256`.
- Analysis ORM additions belong in `apps/backend/app/models/evaluations_analysis.py`, not directly in `apps/backend/app/models/evaluations.py`.
- The execution topology reuses delayed RQ with the dedicated `analysis` and `analysis-ml` queues.
- `low_confidence = true` is reserved for `analysis_source = primary_fallback`.
- Retry taxonomy, retry scheduling, batch-skip summaries, and `COMPLETED/PARTIAL` terminal-state derivation belong to the run-management and analysis job layer, not to the ingestion or aggregation services.
- Keyphrase runtime uses:
  - KeyBERT embedder `sentence-transformers/paraphrase-xlm-r-multilingual-v1`
  - spaCy model `en_core_web_sm`
  - bootstrap-cached local assets with no runtime downloads
  - lowercase fallback normalization when lemma output is not reliable
- Result-query APIs will use normalized backend-native contracts; the current dashboard and insights shells remain placeholder consumers that IP-11 must adapt explicitly.
- Evaluator-source derivation stays on-demand at query time in v1; helper views, cache tables, and extra persisted derived result rows are deferred unless later performance evidence justifies them without changing the external contract.
- Gemini observability is metadata-only in v1; raw Gemini request bodies, raw Gemini responses, and raw evaluation text are not retained in structured logs.
- Existing admin inbox and email channels are sufficient for v1 run-failure visibility; analysis-specific wording may be added within the existing flows, but no dedicated analysis-only template family is planned.
- The currently routed faculty and department-head AI Suggestions pages remain explicitly out of scope for this planning package; they stay placeholder-only until a separate contract is planned.

No remaining blocking implementation-readiness unknowns remain in the scoped planning package after those decisions.

## 12. Appendix: key file paths, symbols, migrations, schema references, staged-model files, and decisions-log references

- Specs and planning references
  - `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`
  - `docs/planning/plans/analysis_pipeline_feature_spec.md`
  - `docs/planning/plans/sentiment-model-staging-and-runtime-notes.md`
- Required v2.1 decisions-log anchors
  - Decision 23: local staged model identity
  - Decision 24: Gemini fallback trigger at `0.55`
  - Decision 25: Gemini full probability distribution
  - Decision 26: dual storage plus `analysis_source`
  - Decision 27: `primary_fallback` and `low_confidence`
  - Decision 28: multi-word keyphrase fallback scope
- Existing backend ownership and symbols
  - `apps/backend/app/models/evaluations.py`
    - `PeriodState`
    - `TemplateMode`
    - `LikertScale`
    - `EvaluationSubmission`
    - `EvaluationSubmissionItem`
  - `apps/backend/app/services/evaluations/assignments.py`
    - `build_summary_snapshot`
  - `apps/backend/app/services/evaluations/execution.py`
    - `OPEN_ENDED_MIN_LENGTH`
    - `OPEN_ENDED_MAX_LENGTH`
    - `LIKERT_SCALE_LIMITS`
  - `apps/backend/app/jobs/evaluations.py`
    - `ensure_period_lifecycle_jobs`
    - `_run_lifecycle_job`
  - `apps/backend/app/services/queue/core.py`
    - `enqueue_delayed_job`
    - `cancel_queued_job`
  - `apps/backend/app/services/notifications/inbox.py`
- Existing frontend consumption surfaces
  - `apps/frontend/src/features/evaluations/faculty/FacultyEvaluationResultsDashboard.tsx`
  - `apps/frontend/src/features/evaluations/department-head/DepartmentHeadEvaluationResultsDashboard.tsx`
  - `apps/frontend/src/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard.tsx`
  - `apps/frontend/src/features/evaluations/faculty/FacultyEvaluationInsightsPage.tsx`
  - `apps/frontend/src/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage.tsx`
  - `apps/frontend/src/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage.tsx`
  - `apps/frontend/src/features/evaluations/faculty/FacultyAISuggestionsPage.tsx`
  - `apps/frontend/src/features/evaluations/department-head/DepartmentHeadAISuggestionsPage.tsx`
- Existing migrations and schema docs
  - `apps/backend/alembic/versions/0030_eval_assignment_module.py`
  - `apps/backend/alembic/versions/0033_eval_execution_foundation.py`
  - `docs/database-schema.md`
- Staged model files
  - `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/config.json`
  - `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/tokenizer_config.json`
  - `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/label_map.json`
  - `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/artifact-manifest.json`
  - `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/metrics.json`
  - `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/training_config.yaml`
- Relevant tests
  - `apps/backend/tests/integration/test_evaluation_assignment_module.py`
  - `apps/backend/tests/integration/test_evaluation_assignment_notifications.py`
  - `apps/backend/tests/integration/test_evaluations_migrations.py`
  - `apps/backend/tests/unit/test_config_settings.py`
  - `apps/backend/tests/unit/test_bootstrap_git_lfs.py`
  - `apps/frontend/src/features/evaluations/faculty/FacultyEvaluationResultsDashboard.test.tsx`
