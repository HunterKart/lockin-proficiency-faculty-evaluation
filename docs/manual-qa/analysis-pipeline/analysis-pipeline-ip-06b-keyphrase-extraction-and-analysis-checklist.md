# Analysis Pipeline IP-06B Keyphrase Extraction And Analysis Checklist

**Status:** Completed

Use this checklist when `IP-6b` lands.

## Before You Start

- `IP-6a` must already be complete.
- Use a backend environment with `analysis_pipeline_enabled=true`.
- Run `make setup`, `make bootstrap-backend`, or `make bootstrap-analysis-assets` before local QA so backend dependency sync installs the locked spaCy pipeline and bootstrap can cache the configured KeyBERT embedder.
- Rebuild the Docker backend and worker images with `make build` before Docker-backed QA when the Dockerfile or backend dependencies changed.
- Do not rely on first-request or first-batch downloads during manual QA; this phase requires dependency-sync plus bootstrap-time or image-build provisioning.

## Automated Evidence Recorded

- `pytest apps/backend/tests/unit/test_bootstrap_analysis_keyphrase_assets.py apps/backend/tests/unit/test_analysis_keyphrases.py apps/backend/tests/integration/test_analysis_pipeline_qa.py -q`
  - recorded result: `12 passed`
- `pytest apps/backend/tests/unit/test_analysis_keyphrases.py apps/backend/tests/integration/test_evaluation_analysis_keyphrases.py -q`
  - recorded result: `6 passed`
- `pytest apps/backend/tests/unit/test_bootstrap_analysis_keyphrase_assets.py apps/backend/tests/unit/test_analysis_models.py apps/backend/tests/unit/test_evaluation_analysis_runs.py apps/backend/tests/unit/test_analysis_sentiment.py apps/backend/tests/unit/test_analysis_keyphrases.py apps/backend/tests/integration/test_evaluation_analysis_schema.py apps/backend/tests/integration/test_evaluation_analysis_runs.py apps/backend/tests/integration/test_evaluation_analysis_ingestion.py apps/backend/tests/integration/test_evaluation_analysis_sentiment_fallback.py apps/backend/tests/integration/test_evaluation_analysis_keyphrases.py apps/backend/tests/integration/test_analysis_pipeline_qa.py -q`
  - recorded result: `62 passed`
- `apps/backend/.venv/bin/ruff check apps/backend/scripts/bootstrap_analysis_keyphrase_assets.py apps/backend/app/db/seeds/analysis_pipeline_qa.py apps/backend/app/services/evaluations/analysis_manual_qa.py apps/backend/tests/integration/analysis_keyphrase_fakes.py apps/backend/tests/integration/test_analysis_pipeline_qa.py apps/backend/tests/unit/test_bootstrap_analysis_keyphrase_assets.py apps/backend/tests/unit/test_analysis_keyphrases.py`
  - recorded result: `All checks passed!`
- `make bootstrap-analysis-assets`
  - recorded result: `Analysis keyphrase assets are already available locally.`

Automated evidence in this tranche now covers both the exact `IP-6b` contract and the broader `IP-2` through `IP-6b` backend regression surface. The live seeded QA path below was also executed in the Docker-backed backend environment after bootstrap-time or image-build keyphrase provisioning.

## Checklist

- Confirm keyphrase rows are stored separately from answer-level sentiment rows.
- Confirm single-word keyphrases inherit parent authoritative sentiment.
- Confirm multi-word keyphrases are analyzed independently.
- Confirm eligible below-threshold multi-word keyphrases can route to Gemini.
- Confirm normalization uses spaCy lemmas when trustworthy.
- Confirm normalization falls back to lowercase surface forms when lemma output is unavailable or unreliable.
- Confirm no runtime asset downloads occur on first request or first batch.

## Manual QA Steps

Manual QA was executed in the Docker-backed backend environment because the host-local backend environment resolves MySQL as `db`, which is only reachable inside Docker.

### 1. Bootstrap and verify local assets before running the seeded flow

```bash
make bootstrap-analysis-assets
cd apps/backend
./.venv/bin/python - <<'PY'
from sentence_transformers import SentenceTransformer
import spacy

SentenceTransformer(
    "sentence-transformers/paraphrase-xlm-r-multilingual-v1",
    local_files_only=True,
)
spacy.load("en_core_web_sm")
print("keyphrase-assets-ready")
PY
```

Expected result:

- `make bootstrap-analysis-assets` completes successfully
- the command prints `keyphrase-assets-ready`
- the command must not attempt any network download
- if the verification command fails, stop and rerun bootstrap or rebuild the stale environment before continuing

Recorded outcome:

- host-local asset verification passed after backend dependency sync installed the locked `en_core_web_sm` package and bootstrap cached the approved KeyBERT embedder
- rebuilt Docker images also preloaded the same assets through `python scripts/bootstrap_analysis_keyphrase_assets.py`
- Docker-backed backend asset verification also passed with `keyphrase-assets-ready`

### 2. Seed the reusable analysis QA data

```bash
cd apps/backend
./.venv/bin/python scripts/seed_evaluator_execution_qa.py --include-analysis
```

Expected result:

- the shared and separate analysis QA periods exist
- the same seeded periods from the shared guide are refreshed without duplicate analysis runs

Recorded outcome:

- Docker-backed seed command succeeded and refreshed the shared period `period_id=2` and separate period `period_id=3`

### 3. Run the reusable analysis verification flow

```bash
cd apps/backend
ANALYSIS_PIPELINE_ENABLED=true ./.venv/bin/python scripts/run_analysis_pipeline_qa.py
```

Expected result:

- the runner completes successfully
- the shared and separate seeded periods finish with `analysis=completed`
- rerunning the command leaves the periods on `analysis=noop`

Recorded outcome:

- first Docker-backed run succeeded with `shared period_id=2 run_id=1 lifecycle=ended analysis=completed status=completed`
- first Docker-backed run succeeded with `separate period_id=3 run_id=2 lifecycle=ended analysis=completed status=completed`
- second Docker-backed run succeeded replay-safely with `lifecycle=noop analysis=noop` for both seeded periods
- Gemini-enabled Docker-backed run also succeeded with `shared period_id=2 run_id=3 lifecycle=ended analysis=completed status=completed` and `separate period_id=3 run_id=4 lifecycle=ended analysis=completed status=completed`
- Gemini-enabled Docker-backed rerun also remained replay-safe with `analysis=noop` for both seeded periods

### 4. Inspect persisted keyphrase rows directly

```sql
SELECT
  p.id AS period_id,
  r.id AS run_id,
  qr.id AS qualitative_response_id,
  qr.raw_text,
  qk.id AS keyphrase_id,
  qk.keyphrase_index,
  qk.keyphrase_text,
  qk.normalized_keyphrase,
  qk.sentiment_source,
  qk.sentiment_label,
  qk.analysis_source,
  qk.confidence_score,
  qk.low_confidence
FROM evaluation_analysis_keyphrases AS qk
JOIN evaluation_analysis_responses AS qr
  ON qr.id = qk.analysis_response_id
JOIN evaluation_analysis_runs AS r
  ON r.id = qr.run_id
JOIN evaluation_periods AS p
  ON p.id = r.period_id
WHERE JSON_EXTRACT(p.summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1'
ORDER BY qr.id, qk.keyphrase_index;
```

Expected result:

- keyphrase rows exist separately from `evaluation_analysis_responses`
- every row has a non-null `normalized_keyphrase`
- single-word inherited rows show:
  - `sentiment_source = inherited`
  - `analysis_source IS NULL`
  - `confidence_score IS NULL`
  - `low_confidence = 0`
- analyzed multi-word rows show:
  - `sentiment_source = analyzed`
  - `analysis_source IN ('primary', 'gemini', 'primary_fallback')`
  - `confidence_score IS NOT NULL`
- at least one normalized phrase should show lemma-style collapse where applicable, while non-English or untrusted lemma cases may remain lowercase surface forms
- with Gemini enabled and a valid API key, the seeded sanitized separate-period row should also persist `keyphrase_text = had uneven` with `analysis_source = gemini`

Recorded outcome:

- Docker-backed SQL spot check returned `20` keyphrase rows across the seeded shared and separate periods
- sampled rows included analyzed phrases such as `class engaging -> class engage` and `lessons helped -> lesson help`
- sampled rows also included inherited single-word rows such as `lessons` with `analysis_source = NULL` and `confidence_score = NULL`
- under the Gemini-enabled seeded run, answer-level rows included one live `analysis_source = gemini` row on the shared seeded period and one `analysis_source = primary` row on the other shared response
- under the Gemini-enabled seeded run, the separate seeded period kept three answer-level `analysis_source = primary` rows
- under the Gemini-enabled seeded run, keyphrase-level counts were `period_id=2: analyzed primary=9, inherited NULL=1` and `period_id=3: analyzed primary=8, analyzed gemini=1, inherited NULL=1`
- under the Gemini-enabled seeded run, the separate seeded sanitized row also persisted `keyphrase_text = had uneven`, `analysis_source = gemini`, and `confidence_score = 0.8000`

### 5. Confirm only eligible multi-word phrases route to Gemini

Run the same seeded flow with Gemini enabled only if you have a valid API key:

```bash
cd apps/backend
ANALYSIS_PIPELINE_ENABLED=true \
ANALYSIS_PIPELINE_GEMINI_ENABLED=true \
GEMINI_API_KEY='<your-gemini-developer-api-key>' \
./.venv/bin/python scripts/run_analysis_pipeline_qa.py
```

Expected result:

- single-word rows still never receive an `analysis_source`
- any routed Gemini case appears only on analyzed multi-word rows
- Gemini-success rows show `analysis_source = gemini` and `low_confidence = 0`
- Gemini-failure rows, if any, show `analysis_source = primary_fallback` and `low_confidence = 1`

Recorded outcome:

- Docker-backed Gemini-enabled seeded QA was run using one-shot env overrides because `apps/backend/.env.docker` already contained a Gemini API key while leaving both analysis toggles off by default
- the seeded shared period produced one live answer-level `gemini` row
- the seeded separate period produced one live keyphrase-level `gemini` row on the sanitized department-head response: `had uneven`
- the Gemini-enabled keyphrase branch remains covered end to end by automated integration tests in `apps/backend/tests/integration/test_evaluation_analysis_keyphrases.py` and by the seeded live manual-QA fixture

## Evidence To Record

- Exact unit and integration test commands and results
- Example answer or keyphrase IDs checked manually
- Any asset-bootstrap or normalization issues
