# Analysis Pipeline IP-12 Rollout Validation Checklist

**Status:** Planned

Use this checklist when `IP-12` lands.

## Before You Start

- `IP-11` must already be complete.
- Prepare a validation environment with both `analysis` and `analysis-ml` workers running.

## Checklist

- Confirm migrations apply cleanly.
- Confirm `analysis` and `analysis-ml` workers are both available.
- Confirm staged sentiment-model assets are visible to workers.
- Confirm the configured KeyBERT embedder and spaCy model are locally available before worker startup.
- Confirm one normal-path run completes successfully.
- Confirm one failure-path run produces expected failure signals.
- Confirm one reconciliation-path run behaves as expected after restart.
- Confirm production remains disabled after validation.

## Evidence To Record

- Exact rollout integration test command and result
- Worker self-check outputs
- Queue readiness evidence
- Any blockers before production activation

