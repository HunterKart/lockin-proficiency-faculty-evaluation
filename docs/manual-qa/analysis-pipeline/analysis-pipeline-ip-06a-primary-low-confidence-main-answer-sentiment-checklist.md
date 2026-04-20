# Analysis Pipeline IP-06A Primary Low-Confidence Main Answer Sentiment Checklist

**Status:** Completed

Use this checklist for the current primary-only answer-level sentiment flow.

## Before You Start

- `IP-5` must already be complete.
- Use a backend environment with `analysis_pipeline_enabled=true`.
- Prepare one below-threshold answer and one high-confidence answer.

## Automated Evidence Recorded

- `pytest apps/backend/tests/unit/test_analysis_sentiment.py apps/backend/tests/integration/test_evaluation_analysis_sentiment.py -q`
  - expected result: `32 passed`
- `pytest apps/backend/tests/integration/test_evaluation_analysis_ingestion.py -q`
  - expected result: `3 passed`
- `pytest apps/backend/tests/integration/test_analysis_pipeline_qa.py -q`
  - expected result: `4 passed`
- `apps/backend/.venv/bin/ruff check apps/backend/app/services/evaluations/analysis_sentiment.py apps/backend/app/services/evaluations/analysis_ingestion.py apps/backend/app/services/evaluations/analysis_manual_qa.py apps/backend/tests/unit/test_analysis_sentiment.py apps/backend/tests/integration/test_evaluation_analysis_ingestion.py apps/backend/tests/integration/test_evaluation_analysis_sentiment.py`
  - expected result: `All checks passed!`

Automated evidence in this tranche covers the primary-only below-threshold persistence contract and the seeded QA verifier.

## Checklist

- Confirm below-threshold answers remain `analysis_source = primary`.
- Confirm below-threshold answers set `low_confidence = true`.
- Confirm `primary_*` and authoritative final fields remain aligned for primary-only analysis.
- Confirm structured logs stay metadata-only.

## Manual QA Steps

Manual QA was not run directly in the implementation session. Use the steps below.

### Primary-only path

1. Seed the reusable analysis QA data:

```bash
cd apps/backend
./.venv/bin/python scripts/seed_evaluator_execution_qa.py --include-analysis
```

Expected result:

- the analysis QA periods are present
- the shared seeded below-threshold text is `Some lessons helped, some did not.`

2. Run the reusable seeded verification flow:

```bash
cd apps/backend
export ANALYSIS_PIPELINE_ENABLED=true
./.venv/bin/python scripts/run_analysis_pipeline_qa.py
```

Expected result:

- the runner completes successfully
- the shared seeded below-threshold row persists as `primary`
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

Expected result:

- `analysis_source = primary`
- `low_confidence = true`
- `primary_confidence_score < 0.55`
- `primary_*` fields and authoritative `sentiment_*` / `confidence_score` stay aligned

## Evidence To Record

- Exact unit and integration test commands and results
- Example run or response IDs checked manually
- Any logging or payload-normalization issues
