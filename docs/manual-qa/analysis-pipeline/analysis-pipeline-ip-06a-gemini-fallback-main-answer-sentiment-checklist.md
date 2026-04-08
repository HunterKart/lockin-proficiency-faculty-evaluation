# Analysis Pipeline IP-06A Gemini Fallback Main Answer Sentiment Checklist

**Status:** Completed

Use this checklist when `IP-6a` lands.

## Before You Start

- `IP-5` must already be complete.
- Use a backend environment with `analysis_pipeline_enabled=true`.
- For Gemini-success verification, also set:
  - `analysis_pipeline_gemini_enabled=true`
  - `GEMINI_API_KEYS_SENTIMENT=["<your-sentiment-gemini-key-1>","<your-sentiment-gemini-key-2>"]`
    or the legacy single-key fallback `GEMINI_API_KEY=<your-gemini-developer-api-key>` / `GOOGLE_GENAI_API_KEY=<your-gemini-developer-api-key>`
- Prepare one below-threshold answer and one deterministic Gemini-failure scenario.

## Automated Evidence Recorded

- `pytest apps/backend/tests/unit/test_analysis_sentiment.py apps/backend/tests/integration/test_evaluation_analysis_sentiment_fallback.py -q`
  - expected result: `32 passed`
- `pytest apps/backend/tests/integration/test_evaluation_analysis_ingestion.py -q`
  - expected result: `3 passed`
- `pytest apps/backend/tests/integration/test_analysis_pipeline_qa.py -q`
  - expected result: `4 passed`
- `apps/backend/.venv/bin/ruff check apps/backend/app/services/evaluations/analysis_sentiment.py apps/backend/app/services/evaluations/analysis_ingestion.py apps/backend/app/services/evaluations/analysis_manual_qa.py apps/backend/tests/unit/test_analysis_sentiment.py apps/backend/tests/integration/test_evaluation_analysis_ingestion.py apps/backend/tests/integration/test_evaluation_analysis_sentiment_fallback.py`
  - expected result: `All checks passed!`

Automated evidence in this tranche does not directly assert metadata-only log contents or execute the Gemini-enabled branch of the seeded QA verifier. Treat those as manual checks below.

## Checklist

- Confirm below-threshold answers route to Gemini only when eligible.
- Confirm Gemini success changes only authoritative final fields.
- Confirm `primary_*` fields remain unchanged after Gemini success.
- Confirm Gemini failure yields `analysis_source = primary_fallback`.
- Confirm Gemini failure sets `low_confidence = true`.
- Confirm structured logs stay metadata-only.
- Confirm malformed Gemini payloads are rejected.

## Manual QA Steps

Manual QA was not run directly in the implementation session. Use the steps below.

### Success path: Gemini returns authoritative sentiment

1. Seed the reusable analysis QA data:

```bash
cd apps/backend
./.venv/bin/python scripts/seed_evaluator_execution_qa.py --include-analysis
```

Expected result:

- the analysis QA periods are present
- the shared seeded below-threshold text is `Some lessons helped, some did not.`

2. Run the reusable seeded verification flow with Gemini enabled:

```bash
cd apps/backend
export ANALYSIS_PIPELINE_ENABLED=true
export ANALYSIS_PIPELINE_GEMINI_ENABLED=true
export GEMINI_API_KEYS_SENTIMENT='["<your-sentiment-gemini-key-1>","<your-sentiment-gemini-key-2>"]'
./.venv/bin/python scripts/run_analysis_pipeline_qa.py
```

Expected result:

- the runner completes successfully
- the shared seeded below-threshold row is accepted as either `gemini` or `primary_fallback`
- no duplicate runs are created on rerun

3. Inspect the shared below-threshold row directly:

```bash
cd apps/backend
./.venv/bin/python - <<'PY'
import asyncio
from sqlalchemy import select
from app.db.session import async_session_factory
from app.models.evaluations_analysis import EvaluationAnalysisQualitativeResponse

TARGET = "Some lessons helped, some did not."

async def main() -> None:
    async with async_session_factory() as session:
        row = await session.scalar(
            select(EvaluationAnalysisQualitativeResponse)
            .where(EvaluationAnalysisQualitativeResponse.raw_text == TARGET)
            .order_by(EvaluationAnalysisQualitativeResponse.id.desc())
        )
        assert row is not None
        print(
            {
                "id": row.id,
                "analysis_source": row.analysis_source.value,
                "low_confidence": row.low_confidence,
                "primary_sentiment_label": None if row.primary_sentiment_label is None else row.primary_sentiment_label.value,
                "sentiment_label": None if row.sentiment_label is None else row.sentiment_label.value,
                "primary_confidence_score": None if row.primary_confidence_score is None else str(row.primary_confidence_score),
                "confidence_score": None if row.confidence_score is None else str(row.confidence_score),
                "primary_sentiment_distribution": row.primary_sentiment_distribution,
                "sentiment_distribution": row.sentiment_distribution,
            }
        )

asyncio.run(main())
PY
```

Expected result for Gemini success:

- `analysis_source = gemini`
- `low_confidence = false`
- `primary_confidence_score < 0.55`
- `primary_*` fields remain the primary-model output
- authoritative `sentiment_*` / `confidence_score` come from Gemini and may differ from `primary_*`

### Failure path: deterministic primary fallback

1. Re-run the same seeded verification with Gemini enabled but no API key:

```bash
cd apps/backend
ANALYSIS_PIPELINE_ENABLED=true \
ANALYSIS_PIPELINE_GEMINI_ENABLED=true \
./.venv/bin/python scripts/run_analysis_pipeline_qa.py
```

Expected result:

- the runner still completes successfully
- the shared below-threshold row resolves to `primary_fallback`
- if a quota error happens on one configured sentiment key, the runtime may retry a later sentiment-pool key before settling on `primary_fallback`

2. Re-run the SQL inspection from the success path.

Expected result for deterministic fallback:

- `analysis_source = primary_fallback`
- `low_confidence = true`
- authoritative `sentiment_*` / `confidence_score` exactly match the `primary_*` values

## Evidence To Record

- Exact unit and integration test commands and results
- Example run or response IDs checked manually
- Any logging or payload-normalization issues
