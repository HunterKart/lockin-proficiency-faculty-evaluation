# Sentiment Model Staging and Runtime Notes

**Status:** Repo-staged asset with standalone backend loader/inference support from `IP-4`. Pipeline ingestion, Gemini fallback, and API exposure are still not active.

## Purpose

This note records the approved sentiment-model payload that was transferred from the fine-tuning workspace into the main repository so later implementation work can happen entirely here.

This note governs the staged sentiment artifact only. It does not define the runtime contract for KeyBERT, spaCy, retries, or queue ownership beyond what is required to identify the staged sentiment release correctly.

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

Authoritative runtime cap for later implementation:

- `256` tokens
- Source of truth: `training_config.yaml` and `artifact-manifest.json`
- The tokenizer default hint in `tokenizer_config.json` is not the release contract

## Current Runtime State

Current repository state after `IP-4`:

- a standalone backend loader and primary inference service exists for the staged release
- the loader validates the staged payload locally before initialization
- runtime inference enforces the `256` token cap anchored to the staged release contract
- the service remains standalone only; it is not wired into qualitative ingestion or any public API yet

## Observed Runtime Caveat

During local Python `3.12.x` runs, importing `sentencepiece` currently emits the following non-fatal deprecation warnings:

- `SwigPyPacked has no __module__ attribute`
- `SwigPyObject has no __module__ attribute`
- `swigvarlink has no __module__ attribute`

Current repo-local evidence:

- the warning reproduces on bare `import sentencepiece`
- the staged XLM-R tokenizer still resolves to `XLMRobertaTokenizerFast`
- the standalone staged-release loader still initializes and returns valid `primary_*` inference output
- the warning is therefore treated as an upstream dependency issue, not an `IP-4` loader correctness defect

Observed local package surface during investigation:

- Python `3.12.10`
- `sentencepiece 0.2.1`
- `transformers 4.55.4`
- `tokenizers 0.21.4`

Upstream tracking:

- SWIG issue `#2881` documents the same `Swig*` `__module__` warnings on Python `3.12`
- SentencePiece issue `#1150` tracks suppressing the warning in a future release

Repository handling rule for now:

- do not add ad hoc runtime warning suppression inside analysis-pipeline code
- revisit only if the warning becomes a hard failure, pollutes CI materially, or is resolved by a safe upstream dependency update

## What Is Not Implemented Yet

This staging iteration does **not** introduce:

- API endpoints
- database schema changes
- frontend consumers
- Gemini fallback execution
- staged keyphrase embedder assets
- staged spaCy runtime assets

If the backend currently appears to expose AI or analytics views elsewhere in the repository, those remain existing placeholders or planning surfaces until a later implementation iteration wires this staged asset into the full analysis pipeline.

## Planned Runtime Direction

When the main repository later activates runtime integration, the intended direction is:

- use the local staged Hugging Face / PyTorch model as the default sentiment classifier
- load the staged artifact through `transformers` for the initial runtime path rather than repackaging it during this staging iteration
- enforce the `256` token cap anchored to the staged release contract
- keep the output contract aligned with this document
- reserve Gemini as a fallback only for low-confidence, ambiguous qualitative responses

Related implementation note:

- Keyphrase runtime assets are intentionally **not** repo-staged in this note.
- The aligned planning package instead requires KeyBERT and spaCy assets to be provisioned locally during setup or image build and to fail fast if they are missing at worker startup.

That fallback direction is still **Planned** and is documented here so later implementation work can reuse the approved intent without re-deciding the model source.
