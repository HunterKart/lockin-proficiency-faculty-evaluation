# Sentiment Model Staging and Runtime Notes

**Status:** Planned staging only. The model asset is now owned by the main repository for later wiring, but no backend inference or Gemini execution is active yet.

## Purpose

This note records the approved sentiment-model payload that was transferred from the fine-tuning workspace into the main repository so later implementation work can happen entirely here.

## Approved Source Artifact

- Canonical model name: `hunterkart/proficiency-xlm-roberta-sentiment-analysis`
- Source repository: `fine-tuning-xlm-roberta`
- Source release path:
  `outputs/released/hunterkart-proficiency-xlm-roberta-sentiment-analysis/`
- Approval record:
  `outputs/benchmarks/multilingual-sentiment-benchmark-round-001/final_holdout/approved_candidate.json`
- Approved at UTC: `2026-03-31T16:12:13.707243+00:00`

The newer remediation-round validation winners were intentionally not transferred as the authoritative release because they were not finalized into the approved deployable payload.

## Main Repository Staging Path

The staged release now lives at:

`apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/`

The directory is tracked through Git LFS and should be treated as a repo-owned asset, not as a runtime-activated feature.

## Transferred Payload

The staged release preserves the full approved packaged payload as-is:

- `model.safetensors`
- `config.json`
- `tokenizer.json`
- `tokenizer_config.json`
- `special_tokens_map.json`
- `label_map.json`
- `artifact-manifest.json`
- `metrics.json`
- `training_config.yaml`

No training runs, benchmark suites, datasets, or fine-tuning scripts were copied into the main repository.

## Inference Contract

Input:

- `text: str`

Output:

- `label: str`
- `score: float`
- `probabilities: {negative, neutral, positive}`

Fixed label contract:

- `negative`
- `neutral`
- `positive`

The label order and mapping must remain aligned with the staged `label_map.json`.

## What Is Not Implemented Yet

This staging iteration does **not** introduce:

- backend model loading
- inference services or jobs
- API endpoints
- database schema changes
- frontend consumers
- Gemini fallback execution

If the backend currently appears to expose AI or analytics views elsewhere in the repository, those remain existing placeholders or planning surfaces until a later implementation iteration uses this staged asset.

## Planned Runtime Direction

When the main repository later activates runtime integration, the intended direction is:

- use the local staged Hugging Face / PyTorch model as the default sentiment classifier
- load the staged artifact through `transformers` for the initial runtime path rather than repackaging it during this staging iteration
- keep the output contract aligned with this document
- reserve Gemini as a fallback only for low-confidence, ambiguous qualitative responses

That fallback direction is still **Planned** and is documented here so later implementation work can reuse the approved intent without re-deciding the model source.
