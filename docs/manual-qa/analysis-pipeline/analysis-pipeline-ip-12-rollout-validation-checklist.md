# Analysis Pipeline IP-12 Rollout Validation Checklist

**Status:** Planned (`worker-topology and worker-runtime prerequisites hardened on 2026-04-06`)

Use this checklist when `IP-12` lands.

## Latest prerequisite hardening evidence

- `2026-04-06`: the checked-in worker bootstrap path (`python scripts/run_rq_worker.py`) was verified in Docker with a 10-plus-minute idle soak, stable restart counts (`0 -> 0` for `worker`, `analysis-worker`, `analysis-ml-worker`), and no `Redis connection timeout, quitting...` logs after startup.
- `2026-04-06`: the same hardened workers then processed one normal queued analysis run for `period_id=2` and one startup-reconciled run for `period_id=3`.

## Before You Start

- `IP-11` must already be complete.
- Prepare a validation environment with the checked-in split worker topology running:
  - `worker` for `python scripts/run_rq_worker.py --with-scheduler email default`
  - `analysis-worker` for `python scripts/run_rq_worker.py analysis`
  - `analysis-ml-worker` for `python scripts/run_rq_worker.py --verify-analysis-ml-assets analysis-ml`
- Confirm `analysis-ml-worker` prints its asset self-check line before the rollout run starts.
- Confirm each worker prints its `rq worker bootstrap (...)` line with the configured worker-only Redis settings before continuing.

## Checklist

- Confirm migrations apply cleanly.
- Confirm `analysis` and `analysis-ml` workers are both available.
- Confirm the default compose or deployment topology provisions those workers without ad hoc shell-started replacements.
- Confirm the worker-only Redis hardening path is active through `RQ_WORKER_*` settings rather than a global `REDIS_URL` rewrite.
- Confirm all checked-in workers remain stable through a 10-minute idle soak with no `Redis connection timeout, quitting...` log lines.
- Confirm staged sentiment-model assets are visible to workers.
- Confirm the configured KeyBERT embedder and spaCy model are locally available before worker startup.
- Confirm one normal-path run completes successfully.
- Confirm one failure-path run produces expected failure signals.
- Confirm one reconciliation-path run behaves as expected after restart.
- Confirm production remains disabled after validation.

## Deferred Frontend Surfaces To Record

- Record that `Reports Center` remains preview-only and out of rollout activation for this phase because dedicated backend report/export contracts are not present in the current analysis-pipeline package.
- Record that `AI Suggestions` remain placeholder-only and out of rollout activation for this phase because no live backend contract or implementation slice exists yet.
- Confirm the rollout sign-off language does not imply either deferred surface is production-ready just because the pipeline-backed dashboards, results pages, and run-management surfaces passed validation.

## Evidence To Record

- Exact rollout integration test command and result
- `docker compose ... ps` or deployment equivalent showing all three worker services
- Worker bootstrap and self-check outputs
- Idle-soak start/end time plus worker restart counts before and after the soak
- Queue readiness evidence
- The exact deferred-state note recorded for `Reports Center` and `AI Suggestions`, including the current blocker for each surface
- Any blockers before production activation
