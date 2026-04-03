# Analysis Pipeline IP-06B Keyphrase Extraction And Analysis Checklist

**Status:** Planned

Use this checklist when `IP-6b` lands.

## Before You Start

- `IP-6a` must already be complete.
- Ensure the configured KeyBERT embedder and spaCy model are locally available before starting workers.

## Checklist

- Confirm keyphrase rows are stored separately from answer-level sentiment rows.
- Confirm single-word keyphrases inherit parent authoritative sentiment.
- Confirm multi-word keyphrases are analyzed independently.
- Confirm eligible below-threshold multi-word keyphrases can route to Gemini.
- Confirm normalization uses spaCy lemmas when trustworthy.
- Confirm normalization falls back to lowercase surface forms when lemma output is unavailable or unreliable.
- Confirm no runtime asset downloads occur on first request or first batch.

## Evidence To Record

- Exact unit and integration test commands and results
- Example answer or keyphrase IDs checked manually
- Any asset-bootstrap or normalization issues

