# Analysis Pipeline IP-04 Model Loader And Primary Inference Checklist

**Status:** Completed (`2026-04-04`)

Use this checklist for the standalone `IP-4` loader and inference component only. This phase does not touch ingestion or database writes.

## Before You Start

- `IP-3` must already be complete.
- Ensure the staged sentiment release is present locally.

## Automated Evidence

- `pytest apps/backend/tests/unit/test_analysis_sentiment.py -q`
  Expected result: `16 passed`.
  Recorded result on `2026-04-04`: `16 passed` with explicit coverage for missing required files, required-path-is-directory rejection, malformed `label_map.json`, invalid JSON/YAML payloads, manifest/config drift against `label_map.json`, slash-form runtime-locator rejection, training-config max-length drift, tokenizer/model load failure wrapping, init-time `num_labels` drift rejection, staged-release smoke inference, unexpected logits-shape rejection, and enforced tokenizer `max_length=256`.

## Manual QA Performed

- Environment used: `apps/backend` with the repo-local backend virtualenv at `.venv`.
- Command run:

```bash
.venv/bin/python - <<'PY'
from pathlib import Path
from app.services.evaluations.analysis_sentiment import PrimarySentimentInferenceService

release = Path('models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis')
service = PrimarySentimentInferenceService(release_path=release)
result = service.infer('This faculty member explains concepts clearly and keeps the class engaging.')
print(result)
PY
```

- Expected result:
  - the loader initializes from the staged repo-owned release path only
  - no database access occurs
  - stdout prints a `PrimarySentimentInferenceResult(...)`
  - `primary_sentiment_distribution` contains exactly `positive`, `neutral`, and `negative`
  - `primary_confidence_score` matches the winning label probability
- Recorded result on `2026-04-04`:
  - stdout printed `PrimarySentimentInferenceResult(primary_sentiment_label='positive', primary_confidence_score=0.9754458665847778, primary_sentiment_distribution={'positive': 0.9754458665847778, 'neutral': 0.023306062445044518, 'negative': 0.001248126500286162})`

## Manual QA Still Available

1. Re-run the command above from `apps/backend`.
   Expected result: the staged model loads locally and prints one `PrimarySentimentInferenceResult(...)` with the exact `primary_*` field family and no DB activity.
2. Re-run `pytest apps/backend/tests/unit/test_analysis_sentiment.py -q`.
   Expected result: the missing-file, malformed-metadata, label-map-authority, and `256`-cap checks all pass.

## Known Non-Blocking Warning

- On Python `3.12.x`, local imports of `sentencepiece` currently emit `SwigPyPacked`, `SwigPyObject`, and `swigvarlink` `__module__` deprecation warnings.
- Investigation confirmed the warning reproduces on bare `import sentencepiece`, while the staged-release loader still initializes correctly and returns valid `primary_*` output.
- Treat this as an upstream dependency warning, not an `IP-4` loader failure.
- Do not suppress it inside `analysis_sentiment.py`; revisit only if it becomes a hard failure, a CI-noise problem, or an upstream-safe dependency update removes it.

## Phase Checklist

- Confirm the loader fails fast when a required release file is missing.
- Confirm malformed metadata is rejected explicitly.
- Confirm `label_map.json` is the only label-mapping source.
- Confirm runtime max length is exactly `256`.
- Confirm known input texts return the planned `primary_*` output shape.
- Confirm no DB writes happen in this phase.

## Evidence To Record

- Exact unit test command and result
- Missing-file and malformed-metadata cases exercised
- Any loader initialization caveats
