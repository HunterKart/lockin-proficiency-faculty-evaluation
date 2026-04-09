# Feature Specification: Core Analysis Pipeline Module

**System:** Faculty Evaluation System  
**Module:** Post-Evaluation Analysis Pipeline  
**Version:** 2.1 (Revised)  
**Status:** For Technical Specification  
**Supersedes:** v2.0 (Revised)

---

## Revision Summary

**v2.1 additions:** Introduces the Gemini LLM fallback for sentiment analysis. When the primary fine-tuned model produces a confidence score below the established `0.55` threshold, Gemini is invoked as the authoritative analysis source for that response. The pipeline always stores the primary model's raw output plus one authoritative final output alongside an `analysis_source` flag; Gemini success writes only the authoritative final fields, and Gemini failure falls back gracefully to the primary model's low-confidence output. The primary model's released artifact name is updated to `hunterkart-proficiency-xlm-roberta-sentiment-analysis`. All decisions are logged in Section 15.

**v2.0 baseline:** Incorporates resolutions to all 15 findings identified during the v1.0 audit, plus a structural addendum addressing dynamic evaluation form templates, multi-scale Likert support (4/5/7-point), and the shared vs. separate form configuration model.

**Implementation alignment note:** This spec is aligned to the repository-backed execution decisions captured in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`. Where the planning package previously diverged on scheduler ownership, queue topology, truncation cap, retry setting names, or keyphrase bootstrap behavior, this spec now mirrors the settled plan so implementers do not need to arbitrate between documents.

---

## 1. Overview

### 1.1 Purpose

This document specifies the design and expected behavior of the **Core Analysis Pipeline Module** — the system's central post-evaluation processing layer that transforms raw evaluation submissions into structured, queryable, and visualization-ready results.

The pipeline runs automatically once an evaluation period closes and is responsible for producing all computed results that downstream features (dashboards, reports, filtering, comparisons) rely upon. It is **not** a real-time calculation system. It is a **batch-oriented, event-triggered, two-phase pipeline** that runs at the natural conclusion of each evaluation period — the only realistic moment when complete results are expected and meaningful.

### 1.2 Position in the System

```
[Evaluation Form Template Builder]
         ↓
[Evaluation Assignment / Period Scheduling]
         ↓
[Evaluation Submission Workflows]  ← Already built and operational
         ↓  (period ends → trigger fires)
[Core Analysis Pipeline]           ← THIS MODULE
         ↓
[Results Storage Layer]
         ↓
[Visualization / Dashboards / Reports]
```

The pipeline sits immediately after the completed and operational evaluation submission workflows. Its inputs are raw responses stored in the database by those workflows. Its outputs are structured result records that feed every downstream consumer.

### 1.3 Scope of This Specification

This spec covers:

- Evaluation form template structure and its effect on pipeline behavior
- Pipeline trigger, scheduling, and restart recovery
- Two-phase batch processing architecture
- Layer 1 — Quantitative Analysis
- Layer 2 — Qualitative Analysis (text preprocessing, sentiment analysis, keyword extraction)
- Layer 3 — Normalization and Aggregation (including 60/40 composite scoring)
- Layer 4 — Results Storage and Granularity
- Data control alignment (Scope, Time, Detail, Evaluator Source)
- Admin pipeline run management interface
- Error handling, fault tolerance, and alerting

This spec does **not** cover:

- Visualization or dashboard rendering
- Report generation
- The evaluation submission workflows (already built)
- The sentiment model fine-tuning pipeline (separate workstream)
- Authentication or access control on result retrieval endpoints
- Language detection (deferred to a future version — see Section 15)

---

## 2. System Context and Entities

### 2.1 Core Entities Involved

| Entity                       | Description                                                                                                                                                                                        |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Faculty**                  | The subject of evaluation. A faculty member may teach across multiple subjects/sections in a given academic year and semester.                                                                     |
| **Evaluator**                | Either a **Student** (evaluates faculty assigned to their enrolled subjects) or a **Department Head** (evaluates all faculty belonging to their home department).                                  |
| **Evaluation Period**        | A scheduled window defined by a university admin. Scoped to a specific academic year, semester, and date-time range. Lifecycle: `active → ended`.                                                  |
| **Evaluation Form Template** | A dynamically configured form created by a university admin. Its structure is described fully in Section 2.2.                                                                                      |
| **Criterion**                | A named evaluation dimension (e.g., "Teaching Effectiveness") with an assigned percentage weight. All criteria weights on a form must sum to 100%.                                                 |
| **Likert Question**          | A rating question tied to a specific criterion. All Likert questions on a given form share the same scale type (4, 5, or 7 points).                                                                |
| **Open-Ended Question**      | A broad, general text-response question not tied to any specific criterion or subject. A form may have zero or more open-ended questions.                                                          |
| **Response**                 | A single evaluator's complete submission for a specific faculty. Contains one numeric rating per Likert question and one text answer per open-ended question (each answer is an independent unit). |

### 2.2 Evaluation Form Template Structure

University admins dynamically construct evaluation form templates through the form builder. Every template is defined by the following:

- **Name** — a human-readable identifier for the template
- **Target audience** — designates the form as intended for students, department heads, or both (shared)
- **Likert scale type** — one of `4`, `5` (default), or `7`; applies uniformly to all Likert questions on the form
- **Criteria** — one or more named criteria, each with a percentage weight (decimal-precision values permitted, e.g., `43.5`); all criteria weights must sum to `100%`; enforced by the form builder UI
- **Likert questions** — one or more questions per criterion; Likert questions are always required on a form
- **Open-ended questions** — zero or more broad, general text-response questions; not tied to any criterion; entirely optional

### 2.3 Form Assignment Model (Shared vs. Separate)

When a university admin creates an evaluation period assignment, they choose one of two form configurations:

- **Shared configuration** — a single form template designated for both evaluator types (students and department heads). Both groups answer the same questions on the same Likert scale.
- **Separate configuration** — two distinct form templates are explicitly assigned: one for students and one for department heads. The two forms may have different criteria, different question sets, different weights, and different Likert scale types.

The pipeline detects this configuration at runtime and adjusts its combined score computation accordingly (see Section 7.2).

### 2.4 Evaluator-Faculty Linkage (Inherited from Submission Workflows)

- **Students** evaluate faculty of subjects they are currently enrolled in, scoped to the active evaluation period's academic year and semester.
- **Department Heads** evaluate all faculty belonging to their home department.

These linkages are resolved and enforced upstream. The pipeline consumes results without re-resolving them but retains `evaluator_role` metadata per response for all evaluator-source computations. The repo-backed evaluator-role values are `student` and `department_head`.

---

## 3. Pipeline Trigger, Scheduling, and Recovery

### 3.1 Automatic Trigger

The pipeline is triggered **automatically** when an evaluation period's scheduled `end_at` is reached. The existing delayed-RQ evaluation lifecycle flow monitors and executes period transitions. When a period's end time is reached:

1. Period status transitions from `active` → `ended`
2. A `pipeline_run` record is created with state `PENDING`
3. The pipeline job is enqueued onto the dedicated `analysis` queue, decoupled from the main application thread

Only one pipeline run per evaluation period is permitted at any time. If a run already exists for a given period in any non-re-runnable state, subsequent automatic triggers are rejected and logged.

### 3.2 Startup Reconciliation (Restart Recovery)

Because the analysis run is attached to the existing lifecycle queue flow, a server or worker restart can still leave ended periods without an analysis run or leave a run stranded before terminal completion. To recover from this:

On every application startup, the system executes a **reconciliation query** that identifies:

- Evaluation periods in `ENDED` state with no associated `pipeline_run` record
- Evaluation periods with a `pipeline_run` record stuck in `PENDING` or `IN_PROGRESS` state (indicating a mid-run crash)

Any such periods are automatically re-enqueued for pipeline execution. This query runs once on startup and costs a single indexed database lookup.

### 3.3 Pipeline Run State Machine

Each pipeline run is tracked via a `pipeline_run` record with the following defined states and transitions:

```
PENDING          → IN_PROGRESS         (pipeline begins processing)
IN_PROGRESS      → COMPLETED           (all batches processed, no errors)
IN_PROGRESS      → COMPLETED/PARTIAL   (all batches processed, some failed)
IN_PROGRESS      → FAILED              (pipeline itself crashed before reaching terminal state)

FAILED           → PENDING             (admin re-triggers — allowed)
COMPLETED        → [locked]            (re-trigger rejected)
COMPLETED/PARTIAL → [locked]           (re-trigger rejected unless admin escalates state to FAILED)
```

**Re-trigger eligibility:** Only runs in `FAILED` state may be re-triggered by an admin. `COMPLETED` and `COMPLETED/PARTIAL` runs are locked. To re-run a `COMPLETED/PARTIAL` result set, an admin must explicitly escalate the run state to `FAILED` via the pipeline run management interface — this escalation action serves as a deliberate acknowledgment that the existing result set is invalid and will be overwritten.

### 3.4 Admin Pipeline Run Management Interface

A dedicated admin interface page provides visibility into all pipeline runs. It contains:

- A data table listing all pipeline runs with columns for: evaluation period name, academic year, semester, trigger timestamp, completion timestamp, and run state
- Row-level detail modal accessible per run, showing: batch summary (total batches, succeeded, failed), full error log, and — conditionally — a re-trigger control button

The re-trigger control is **only rendered** when the selected run is in `FAILED` state. It is not displayed at all for `COMPLETED` or `COMPLETED/PARTIAL` runs, eliminating the need for a confirmation prompt since the absence of the control is itself the safeguard.

### 3.5 Manual Re-Run Behavior (Idempotency)

When an admin re-triggers a `FAILED` pipeline run:

1. All previously stored intermediate and final result records for that period are cleared
2. The `pipeline_run` record is reset to `PENDING`
3. The full pipeline executes from scratch

Partial re-runs (resuming from the last failed batch) are not supported in v1. All re-runs are full re-executions.

---

## 4. Preflight Checks

Before any batch processing begins, the pipeline executes a preflight validation pass against the evaluation period and its assigned form template(s). The pipeline does not proceed if any preflight check fails.

### 4.1 Preflight Check List

| Check                                                             | Failure Behavior                                                                           |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Form template's Likert scale type is one of `{4, 5, 7}`           | Halt pipeline, mark run `FAILED`, log error, notify admin                                  |
| All criteria weights sum within `[99.0, 101.0]`% (epsilon: `1.0`) | Log warning, apply proportional normalization (see Section 10.3), continue                 |
| Period has at least one submitted response                        | Halt pipeline, mark run `COMPLETED` with a `no_responses` flag, no results written         |
| Form configuration type detected (shared or separate)             | Stored as `form_config_type` on the `pipeline_run` record for all downstream logic         |
| Form has Likert questions (always required)                       | Should be guaranteed by form builder; if absent, halt and mark `FAILED`                    |
| Form has open-ended questions (optional)                          | Sets `score_composition` flag: `composite` if present, `quantitative_only` if absent |

### 4.2 score_composition Flag

The `score_composition` flag is set during preflight and governs how the overall composite score is computed throughout the pipeline:

| Value               | Condition                                     | Composite Formula                                               |
| ------------------- | --------------------------------------------- | --------------------------------------------------------------- |
| `composite`         | Form has both Likert and open-ended questions | `(quantitative_normalized × 0.60) + (qualitative_score × 0.40)` |
| `quantitative_only` | Form has no open-ended questions              | `overall_score = quantitative_normalized`                       |
| `qualitative_only`  | Form has no Likert questions (edge case)      | `overall_score = qualitative_score`                             |

This flag is stored on every result record so downstream consumers always know the derivation basis of any overall score they display.

---

## 5. Two-Phase Batch Processing Architecture

### 5.1 Rationale

Processing all responses in a single operation is unsuitable at realistic evaluation volumes. Batch processing ensures memory efficiency and fault isolation. Critically, the batch unit (N responses at a time) means a single batch may contain responses for multiple faculty members — making it impossible to compute correct per-faculty averages mid-batch. The pipeline therefore separates its work into two distinct phases with different responsibilities.

### 5.2 Phase 1 — Batch Ingestion and Accumulation

Phase 1 is I/O-heavy and ML-inference-heavy. It operates in fixed-size response batches and performs **no averaging or final score computation**. Its sole responsibility is to accumulate raw data and run model inference, writing results to intermediate staging records.

**Batch size:** Configurable via `analysis_pipeline_batch_size`. Bounded between a minimum of `10` and a maximum of `500`. Default: `100`.

> The default of 100 is a conservative starting point based on XLM-RoBERTa base model memory characteristics (~500MB–1GB per inference pass on CPU). Values above 500 risk memory pressure on standard server deployments without dedicated GPU infrastructure. Values below 10 produce batching overhead that outweighs benefit.

**Phase 1 processing order:**

1. Fetch all response IDs for the period, ordered by faculty ID then evaluator type
2. Partition into batches of `analysis_pipeline_batch_size`
3. For each batch:
    - Load response data: Likert ratings, open-ended text answers, evaluator type, faculty ID, question-criterion mappings
    - For each Likert rating: accumulate into a running `(sum, count)` record per `(faculty_id, question_id, evaluator_role)` in the intermediate accumulation table
    - For each open-ended text answer: run text preprocessing (Section 6.1), then sentiment analysis (Section 6.2) and keyword extraction (Section 6.3); write per-answer qualitative results to intermediate qualitative table
    - On batch failure: apply two-tier error handling (Section 11.2)

### 5.3 Phase 2 — Computation, Normalization, and Aggregation

Phase 2 is CPU-heavy and runs **after all Phase 1 batches are complete**. It operates on the fully accumulated intermediate records — not on raw responses — and performs all averaging, scoring, normalization, and aggregation. It produces the final result records written to the results storage layer.

Phase 2 is not batched — it runs as a single sequential pass over the intermediate data, faculty by faculty, then department by department, then university-wide.

### 5.4 Concurrency Model

- Phase 1 batches within a single pipeline run are processed **sequentially** in v1
- Multiple pipeline runs for **different periods** may run concurrently without conflict (disjoint datasets)
- Parallel batch processing within a single run is a future enhancement

---

## 6. Layer 2 — Text Preprocessing and Qualitative Analysis

> Layer 2 is presented before Layer 1 because it runs during Phase 1 (per-batch), while Layer 1 averaging runs during Phase 2. This ordering reflects actual execution sequence.

### 6.1 Text Preprocessing Pipeline

Every open-ended text answer passes through the following preprocessing steps before being submitted to any model. Preprocessing is applied in the order listed.

**Step 1 — Empty and whitespace check**
If the answer is empty, null, or contains only whitespace after trimming, it is marked `skipped: true` with reason `empty_response`. No further processing occurs for this answer. It does not contribute to any qualitative score.

**Step 2 — Minimum length check**
If the answer contains fewer than 30 characters after trimming (relevant for historical import data which may not have enforced the current submission minimum), it is marked `skipped: true` with reason `below_minimum_length`. No further processing occurs. It does not contribute to any qualitative score. The raw text is retained in storage as-is.

**Step 3 — Tiered sanitization**

- _Always applied:_ Strip leading and trailing whitespace. Normalize internal whitespace (tabs and multiple consecutive spaces collapsed to a single space). Strip null bytes and non-printable control characters, except newlines which are semantically meaningful in multi-sentence responses.
- _Conditionally applied:_ If the text contains `<` or `&` characters, strip HTML tags and decode HTML entities. This check avoids running an HTML parser on every clean response.
- _Explicitly excluded from v1:_ Full unicode normalization. The sentiment model was trained on varied multilingual unicode input; aggressive normalization risks corrupting meaningful characters from Filipino, Spanish, and other non-ASCII scripts.

**Step 4 — Token length check**
If the sanitized text exceeds the approved runtime cap of 256 tokens, it is truncated to 256 tokens and a `truncated: true` flag is stored alongside the record. Processing continues on the truncated text. This scenario is not expected under the current 2000-character submission maximum but is explicitly handled for historical import data compatibility. The runtime cap is anchored to the staged release contract, not to the tokenizer default hint.

**Step 5 — Language detection**
Language detection is **not performed in v1** due to licensing constraints on available multilingual detection models that are incompatible with potential enterprise deployment. The raw response text is already stored in the database from the submission workflow, which provides sufficient corpus material for future model fine-tuning without language labels. Language detection is explicitly deferred to a future version.

### 6.2 Qualitative Analysis Models

| Model                                                   | Role                                    | Status in v1                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hunterkart-proficiency-xlm-roberta-sentiment-analysis` | Primary sentiment analysis              | Planned runtime dependency. The staged release is present in the repository, but runtime loading is not active until implementation lands. Confidence scores below `0.55` trigger the Gemini fallback (see Section 6.4).                                                                                                   |
| **Gemini** (Google)                                     | Fallback sentiment analysis             | Planned runtime dependency. Invoked only when the primary model's winning-label confidence falls below `0.55`. Returns a full `{ positive, neutral, negative }` probability distribution for computational consistency with the primary model.                                                                            |
| `KeyBERT`                                               | Keyphrase extraction                    | Planned runtime dependency. Uses the embedder `sentence-transformers/paraphrase-xlm-r-multilingual-v1`, which must be provisioned locally during setup or image build before `analysis-ml` starts.                                                                                                                       |
| `spaCy`                                                 | Lemmatization for keyword normalization | Planned runtime dependency. Uses `en_core_web_sm` for lemma normalization, provisioned locally during setup or image build. When lemma output is unavailable or not trustworthy for the phrase language, normalization falls back to the lowercased surface form.                                                      |

### 6.3 Unit of Analysis

Each individual answer to each open-ended question is treated as an **independent unit of analysis**. The sentiment model and KeyBERT each run once per answer. A single evaluator who answered three open-ended questions contributes three independent qualitative analysis units for that faculty member. Results are stored at the answer level and aggregated upward to the faculty level.

### 6.4 Sentiment Analysis (Per Answer)

For each preprocessed answer that passes all preprocessing checks, the pipeline applies a **two-stage sentiment analysis** process using the primary model with Gemini as an automatic fallback.

#### Stage 1 — Primary Model Inference

1. Submit the preprocessed text to `hunterkart-proficiency-xlm-roberta-sentiment-analysis`
2. Receive probability distribution: `{ positive: float, neutral: float, negative: float }`
3. Determine the winning label: the class with the highest probability
4. Evaluate the confidence threshold: if the winning label's probability is **≥ 0.55**, the primary model result is accepted — proceed to storage (Stage 1 accepted)
5. If the winning label's probability is **< 0.55**, the answer becomes fallback-eligible and **Stage 2 (Gemini fallback) is invoked**

#### Stage 2 — Gemini Fallback (triggered when primary confidence < 0.55)

Gemini is prompted to perform sentiment analysis on the response text and return a structured probability distribution across the same three classes (`positive`, `neutral`, `negative`) summing to `1.0`. The prompt instructs Gemini to return JSON only, in the exact format `{ "positive": float, "neutral": float, "negative": float }`, consistent with the primary model's output format so that all downstream computations are uniform regardless of analysis source.

1. Submit the preprocessed text to Gemini
2. Receive and parse the probability distribution `{ positive: float, neutral: float, negative: float }`
3. Determine the winning label from Gemini's distribution
4. Accept Gemini's result as the authoritative output for this answer — `analysis_source` is set to `gemini`

**Gemini failure handling:** If Gemini is unavailable or returns an unparseable response, the pipeline falls back gracefully to the primary model's original low-confidence output. `analysis_source` is set to `primary_fallback` and `low_confidence` remains `true`. This is treated as a transient error (see Section 11.1) and logged accordingly. The primary model's output is used as-is without any neutral override.

#### Storage Per Answer

All answers that were not skipped store the following fields. The pipeline always retains the primary model's raw output in `primary_*` fields plus one authoritative final output in the final fields. Successful Gemini fallback updates only the authoritative final fields; no parallel `gemini_*` storage family is required.

**Primary model output fields** (always stored for non-skipped answers):

- `primary_sentiment_label` — winning label from the primary model
- `primary_sentiment_distribution` — `{ positive: float, neutral: float, negative: float }` from the primary model
- `primary_confidence_score` — winning label probability from the primary model

**Final result fields** (reflect whichever model was authoritative):

- `sentiment_label` — final winning label (from primary if accepted, from Gemini if fallback used, from primary if Gemini failed)
- `sentiment_distribution` — `{ positive: float, neutral: float, negative: float }` from the authoritative source
- `confidence_score` — winning label probability from the authoritative source
- `analysis_source` — one of: `primary` (primary accepted, confidence ≥ 0.55), `gemini` (Gemini fallback used successfully), `primary_fallback` (Gemini failed, primary low-confidence used)
- `low_confidence` — `true` only when `analysis_source` is `primary_fallback`; `false` for `primary` and `gemini`
- `skipped` — boolean (set during preprocessing; if `true`, all sentiment fields are null)
- `skip_reason` — string if skipped, null otherwise
- `truncated` — boolean flag

**Qualitative score per answer:**
For every answer that was not skipped, compute a continuous qualitative score using the weighted probability distribution method applied to the **final `sentiment_distribution`** (whichever model was authoritative):

```
qualitative_score_per_answer = (pos_prob × 1.0) + (neu_prob × 0.5) + (neg_prob × 0.0)
```

This yields a score in `[0.0, 1.0]`. The formula is applied identically regardless of whether the primary model or Gemini was the analysis source, ensuring full computational consistency across all answers.

### 6.5 Keyword Extraction (Per Answer)

For each preprocessed answer that was not skipped:

1. Submit the text to KeyBERT using the provisioned embedder `sentence-transformers/paraphrase-xlm-r-multilingual-v1`
2. Extract top-K keyphrases (default `top_k = 5`; configurable via `analysis_pipeline_keyphrase_top_k`)
3. For each extracted keyphrase, determine its sentiment label:
    - **Single-word keyphrases** — inherit the parent answer's final `sentiment_label` (the authoritative label from whichever stage of the two-stage sentiment process was used for that answer — `primary`, `gemini`, or `primary_fallback`). Rationale: single tokens provide insufficient context for reliable independent model inference.
    - **Multi-word keyphrases (2+ tokens)** — re-analyze independently using the sentiment model. The full two-stage sentiment analysis process applies (primary model first; Gemini fallback if primary confidence < 0.55). The keyphrase receives its own `sentiment_label`, `sentiment_distribution`, `analysis_source`, and `confidence_score`.
4. Store per keyphrase:
    - `keyphrase_text` (raw, pre-normalization)
    - `sentiment_label`
    - `sentiment_source` — `inherited` (single-word) or `analyzed` (multi-word)
    - `analysis_source` — `primary`, `gemini`, or `primary_fallback` (null if `sentiment_source` is `inherited`)
    - `confidence_score` (null if inherited)

### 6.6 Faculty-Level Qualitative Aggregation (Phase 2)

After Phase 1 completes, Phase 2 aggregates all per-answer qualitative results per faculty member per period.

**Faculty qualitative score:**

```
qualitative_score(f) = mean of qualitative_score_per_answer
                       across all non-skipped answers for faculty f
```

If all answers for a faculty member were skipped, `qualitative_score` is null and the `score_composition` flag is adjusted accordingly (see Section 4.2 edge case handling).

**Dominant sentiment:**
The sentiment label (`positive`, `neutral`, or `negative`) appearing most frequently across all non-skipped answers for the faculty member in the period. Ties are broken by the highest aggregate probability sum across tied labels.

**Sentiment distribution summary:**

```json
{
  "positive": { "count": int, "percentage": float },
  "neutral":  { "count": int, "percentage": float },
  "negative": { "count": int, "percentage": float },
  "total_analyzed": int,
  "total_skipped": int
}
```

**Keyword aggregation:**
All keyphrases extracted across all answers for the faculty member are normalized before frequency counting:

1. Lowercase the keyphrase
2. Lemmatize using spaCy `en_core_web_sm` when lemma output is available and trustworthy for the phrase
3. Otherwise fall back to the lowercased surface form
4. No stemming — stemming is excluded as it conflates semantically distinct terms (e.g., `"evaluate"` and `"evaluation"` both stem to `"evalu"`)

Frequency is counted on the normalized form. The top-K most frequent normalized keyphrases are retained per faculty per period (default `top_k = 10`; configurable via `analysis_pipeline_keyphrase_top_k` for extraction and the implementation-defined aggregate cap for rollups). Each retained keyphrase carries its most-assigned sentiment label across all its occurrences. Runtime downloads for the KeyBERT or spaCy assets are not allowed; workers must fail fast if the assets are missing locally.

---

## 7. Layer 1 — Quantitative Analysis (Phase 2)

### 7.1 Purpose

Compute structured numeric scores from the accumulated Likert-scale rating data, organized in a three-level hierarchy from per-question averages up to an overall weighted quantitative score.

### 7.2 Form Configuration Handling

The pipeline detects whether the period uses a **shared** or **separate** form configuration (established during preflight). This governs how evaluator-type data is handled:

- **Shared configuration:** All Likert ratings (students and department heads) were collected against the same form. The combined quantitative score is computed from the full pooled accumulation. Evaluator-type-specific intermediate records are retained for on-demand source filtering.
- **Separate configuration:** Student and department head ratings were collected against different forms with potentially different criteria, weights, and scale types. Each evaluator type is processed independently against its own form's structure. The combined score is derived by normalizing each type's score independently and combining at equal weight (see Section 7.6).

### 7.3 Calculation Hierarchy

All three levels operate on the accumulated `(sum, count)` records from Phase 1, not on raw response records.

#### Level 1 — Per-Question Average Score

For each Likert question `q` and faculty member `f`:

```
question_avg(f, q) = accumulated_sum(f, q) / accumulated_count(f, q)
```

Computed separately for: all evaluators combined; students only; department heads only.

For **shared-form periods**, the combined average pools all evaluator types. For **separate-form periods**, "combined" at question level is not computed (since questions differ between forms) — it is only computed at the normalized score level in Section 7.6.

#### Level 2 — Criterion-Level Average Score

For each criterion `c` that has one or more Likert questions mapped to it:

```
criterion_avg(f, c) = mean of question_avg(f, q) for all questions q mapped to criterion c
```

This is a simple mean of question-level averages within a criterion, consistent with the partnered client university's methodology and generalized as the system standard.

**Edge case:** If a criterion has no submitted responses (no evaluator answered any of its mapped questions), it is excluded from the weighted average computation. This is logged as a data quality warning in the pipeline run record. Criterion weights are **not** redistributed — the affected criterion simply contributes zero to the weighted sum.

#### Level 3 — Overall Quantitative Score (Weighted)

```
quantitative_score(f) = Σ [ criterion_avg(f, c) × (weight(c) / 100) ]
                        for all criteria c with at least one response
```

Criterion weights are stored as percentages (e.g., `43.5`) and divided by 100 before multiplication. This yields a score on the form's native Likert scale (e.g., 1–5 for a 5-point scale).

### 7.4 Criterion Weight Validation and Normalization

If the preflight check detects criterion weights summing outside `[99.0, 101.0]`%:

- A warning is logged with the original weight values
- Weights are normalized proportionally before use:

```
normalized_weight(c) = weight(c) / sum_of_all_weights × 100
```

For example: weights `[30, 30, 30]` summing to `90` become `[33.33, 33.33, 33.33]`. Both original and normalized weights are stored in the pipeline run log for auditability.

### 7.5 Completion Rate

For each faculty member per period:

```
completion_rate(f) = submitted_count(f) / expected_count(f)
```

`expected_count` is derived from the linkage data established by the submission workflows: all enrolled students mapped to the faculty's subjects in the period's academic year and semester, plus all department heads whose home department includes the faculty member.

Stored as: `completion_rate` (float, 0.0–1.0), `submitted_count` (int), `expected_count` (int).

### 7.6 Combined Score Derivation for Separate-Form Periods

For periods using the **separate form configuration**, the combined quantitative score is computed after normalizing each evaluator type's score independently:

```
quantitative_normalized_students(f)   = (quantitative_score_students(f) - 1) / (scale_max_students - 1)
quantitative_normalized_dept_heads(f) = (quantitative_score_dept_heads(f) - 1) / (scale_max_dept_heads - 1)

quantitative_normalized_combined(f)   = (quantitative_normalized_students(f) × 0.50)
                                      + (quantitative_normalized_dept_heads(f) × 0.50)
```

Where `scale_max_students` and `scale_max_dept_heads` are the Likert scale maxima of the respective assigned forms (4, 5, or 7).

**Edge case — one evaluator type absent:** If only one evaluator type submitted responses for a faculty member (e.g., no department head evaluated them), the combined normalized score falls back to the sole available type's normalized score. This is stored with a `score_composition` flag of `single_source_student` or `single_source_department_head`.

For **shared-form periods**, the combined normalized score uses a single formula:

```
quantitative_normalized_combined(f) = (quantitative_score_combined(f) - 1) / (scale_max - 1)
```

Where `scale_max` is the shared form's Likert scale maximum. This unified normalization formula applies to both configurations — for shared forms it is simply applied once to the pooled score.

---

## 8. Layer 3 — Normalization and Composite Scoring

### 8.1 Quantitative Score Normalization

The normalization formula is applied per evaluator source using the form's configured Likert scale:

```
quantitative_normalized(f) = (quantitative_score(f) - scale_min) / (scale_max - scale_min)
```

Where `scale_min = 1` always, and `scale_max` is read dynamically from the form template at runtime (`4`, `5`, or `7`). This yields a score in `[0.0, 1.0]`.

### 8.2 Qualitative Score

Already in `[0.0, 1.0]` from the weighted probability method (Section 6.4). No further normalization required.

### 8.3 Composite Overall Score

The composite formula is governed by the `score_composition` flag set during preflight:

**`composite`:**

```
overall_score(f) = (quantitative_normalized(f) × 0.60) + (qualitative_score(f) × 0.40)
```

**`quantitative_only`** (form has no open-ended questions):

```
overall_score(f) = quantitative_normalized(f)
```

**`qualitative_only`** (form has no Likert questions — edge case):

```
overall_score(f) = qualitative_score(f)
```

**Fallback — all qualitative answers skipped for a faculty member:**
If the form has open-ended questions but every answer submitted for a faculty member was skipped (all empty, all below minimum length), the `qualitative_score` is null. In this case `overall_score` falls back to `quantitative_normalized`. A `partial_fallback: true` flag is stored on the result record.

All composite scores are stored in `[0.0, 1.0]`.

### 8.4 Per-Subject Overall Score

Per-subject results contain **quantitative data only**. The 60/40 composite formula does not apply at the subject level because open-ended questions are broad and general — they are not tied to any specific subject — making subject-level qualitative attribution logically unsound.

```
per_subject_overall_score(f, subject) = quantitative_normalized(f, subject)
```

This is stored explicitly as `quantitative_only` in its `score_composition` field so downstream consumers do not attempt to apply or display a qualitative component at this granularity.

### 8.5 Department-Level Aggregation

For each department `d` and evaluation period `p`, for each evaluator source (combined, students-only, dept-heads-only):

```
dept_overall_score(d, p) = mean of overall_score(f) for all faculty f in department d
                           with at least one submitted response
```

Additionally stored at department level:

- Per-criterion department average (mean of criterion averages across faculty in the department)
- Department dominant sentiment (mode of faculty dominant sentiments within the department)
- `faculty_evaluated_count` — number of faculty in the department with at least one response
- `faculty_total_count` — total faculty in the department for the period

Faculty with no responses are excluded from score aggregation but counted in `faculty_total_count`.

### 8.6 University-Level Aggregation

```
university_overall_score(p) = mean of dept_overall_score(d, p) for all departments d
```

The university score is derived from department scores — not directly from faculty scores — so each department contributes equally regardless of its faculty count.

Additionally stored at university level:

- Per-department score breakdown
- Per-criterion university average
- University dominant sentiment
- `departments_evaluated_count`, `departments_total_count`, `total_faculty_evaluated`

---

## 9. Evaluator-Source Storage Model

### 9.1 Core Principle

**Combined scores are the only scores stored as full pipeline output records.** Student-only and department-head-only scores are **never pre-computed and stored as final result records**. They are derived on-demand at query time by filtering the persisted intermediate accumulation records by `evaluator_role`.

### 9.2 Intermediate Record Retention

Phase 1 intermediate accumulation records are **permanently retained** after the pipeline completes. They are not transient staging data. These records are the sole source of truth for all on-demand evaluator-source breakdowns and must never be purged as part of normal pipeline operation.

Intermediate records carry:

- `faculty_id`, `period_id`, `question_id`, `criterion_id`
- `evaluator_role` (`student` | `department_head`)
- `sum`, `count` (for Likert accumulation)
- Per-answer qualitative records with `evaluator_role` tag

### 9.3 Query-Time Derivation

When a user applies the evaluator-source filter (students-only or department-head-only), the system filters intermediate records by `evaluator_role` and recomputes the relevant scores on-demand. This computation follows the same formula hierarchy as the pipeline (Levels 1→2→3→normalization) but operates at query time rather than pipeline time.

This is acceptable given that evaluation results are accessed periodically — not under high-frequency concurrent load — and the filtering logic is a straightforward indexed `WHERE evaluator_role = ?` against already-stored intermediate rows.

v1 does **not** add cached helper views, cache tables, or precomputed source-specific result sets for this filter. If later performance tuning is required, it must remain an internal optimization that preserves the same external API contract.

### 9.4 Storage Trade-Off Acknowledgment

This model avoids the 3× storage multiplier that would result from pre-computing all three evaluator-source result sets. The accepted trade-off is a modest query-time computation cost for source-filtered views, which is outweighed by the storage and maintenance simplicity gained.

---

## 10. Data Controls Alignment

The results storage schema is designed to serve all four data control dimensions used in the viewing layer. These controls are not enforced by the pipeline itself but are fully satisfiable from its stored outputs.

### 10.1 Scope

| Scope                      | Who                                                                    | Pipeline Output Required                                          |
| -------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------- |
| **Faculty (Self)**         | Faculty member viewing their own results                               | Per-faculty results per period                                    |
| **Department Head (Self)** | Dept head viewing their own evaluation results as an evaluated faculty | Same as Faculty (Self)                                            |
| **Department**             | Dept head viewing department-wide aggregated results                   | Department-level aggregates per period                            |
| **University**             | University admin viewing institution-wide results                      | University-level aggregates + per-department breakdown per period |

### 10.2 Time

All result records carry explicit references to `academic_year`, `semester`, and `evaluation_period_id` (which links to the specific period schedule including the date-time window). These fields support filtering at any time granularity.

### 10.3 Detail (Subject-Level Breakdown)

Available only for Faculty (Self) and Department Head (Self) scopes. Allows a faculty member to view results filtered to a specific subject within a given academic year and semester, or across all their subjects.

Served by per-subject intermediate results (quantitative only — see Section 8.4).

### 10.4 Evaluator Source

The evaluator-source filter (combined / students-only / dept-heads-only) is served at all scope levels via on-demand query-time derivation from retained intermediate records (see Section 9.3). The combined view is the default at every scope level.

### 10.5 Result Retrieval API Contract

Result-query endpoints for faculty, department-head, and university-admin consumers use normalized backend-native contracts aligned to analysis entities, scope metadata, evaluator-source filters, summaries, breakdown collections, warning states, and stable identifiers. The current frontend dashboards and insights pages remain adaptation targets only; they do not define the backend payload contract.

The endpoint families are fixed for v1:

- one dashboard-summary endpoint per scope (`faculty`, `department`, `university`)
- one insights/detail endpoint per scope (`faculty`, `department`, `university`)

Every result response keeps one stable top-level envelope containing:

- scope metadata
- period metadata
- evaluator-source filter state
- incomplete-result warning state
- summary data
- scope-specific collections for that endpoint

Valid no-data responses keep the same envelope shape with explicit empty markers and empty collections instead of switching to 404 or an ad hoc error payload.

v1 does not add helper views, cache tables, or separate precomputed student-only / department-head-only result rows. Later performance optimization is allowed only if it preserves the same external API contract.

---

## 11. Error Handling and Fault Tolerance

### 11.1 Two-Tier Error Classification

All batch-level errors are classified at the point of failure before any retry decision is made:

**Tier 1 — Transient Errors** (retry warranted):

- Database connection timeouts or temporary connection drops
- Model inference timeouts
- Deadlock-related database write failures
- Temporary network failures

These map to connection-type and timeout-type exception classes in the implementation. Transient errors are retried up to `analysis_pipeline_retry_limit` attempts (default: `3`) with exponential backoff (`2s`, `4s`, `8s`).

**Tier 2 — Permanent Errors** (skip immediately, no retry):

- Malformed or structurally invalid response records
- Model configuration errors (e.g., model not loaded, invalid model path)
- Database schema mismatches on write
- Unexpected null values in required fields
- Data validation failures (e.g., rating value outside valid scale range)

These map to data-type, value-type, and schema-type exception classes. Permanent errors are logged immediately with `severity: HIGH` and the batch is skipped without consuming any retry attempts.

The classification list of exception types to tier mappings is explicitly enumerated in the implementation code and must be maintained as the authoritative reference — not inferred at runtime.

### 11.2 Batch Failure Handling Flow

```
Batch fails
    │
    ├─ Classify error tier
    │
    ├─ Tier 1 (Transient)?
    │       ├─ retry_count < max_retries → retry with backoff
    │       └─ retry_count == max_retries → skip batch, log with severity: MEDIUM
    │
    └─ Tier 2 (Permanent)?
            └─ skip batch immediately, log with severity: HIGH
```

Skipped batches are recorded in the `pipeline_run` error summary with: batch index, response ID range, error tier, exception type, exception message, and retry count. The run-management layer owns this summary contract and the final terminal-state decision.

Gemini observability in v1 is metadata-only. Structured logs may include request or run identifiers, model name, attempt count, latency, usage metadata when available, outcome, fallback reason, and exception class. Raw Gemini request bodies, raw Gemini responses, and raw evaluation text are not retained in structured logs.

### 11.3 Faculty-Level Completeness Check (Phase 2 Precondition)

Before Phase 2 begins, the system verifies that all faculty expected to have results in the period have at least partial intermediate records. Faculty with zero intermediate records (all their response batches failed) are:

- Excluded from all aggregations (department and university level)
- Listed explicitly in the pipeline run log as `faculty_with_no_results`
- Their absence is noted in department and university aggregate metadata

### 11.4 Division-by-Zero Guards

All average computations check for empty denominators before division. If `accumulated_count` is zero for any `(faculty, question)` pair, that question is skipped and flagged. The pipeline never performs division without first confirming a non-zero count.

### 11.5 Pipeline Run Completion States

- If all batches succeeded: run state → `COMPLETED`
- If at least one batch succeeded and at least one batch was skipped (either tier): run state → `COMPLETED/PARTIAL`
- If preflight fails, zero batches succeed, or the pipeline process crashes before reaching a terminal state: run state → `FAILED` (with startup reconciliation handling replay-safe recovery on next startup)

### 11.6 Admin Alerting

When a pipeline run terminates in `FAILED` or `COMPLETED/PARTIAL` state, the system:

1. Sends an **email notification** to all users with the university admin role for the affected institution (primary channel — captures attention regardless of login state; leverages the existing email infrastructure already operational in the system)
2. Creates an **in-system notification** for the same recipients (persistent record visible on next login)

Both notifications contain: evaluation period name, run state, batch success/failure summary (e.g., "87 of 90 batches completed successfully"), and a direct link to the pipeline run management interface.

v1 reuses the existing email and in-system notification infrastructure. It does not require a dedicated analysis-specific email template family as a separate delivery system.

### 11.6a Gemini Observability

Gemini-related observability is metadata-only in v1. Structured logs may capture request or run identifiers, model name, retry attempt, outcome, latency, token usage when available, and error category. Structured logs must **not** retain raw Gemini request bodies, raw Gemini responses, or evaluation free-text.

### 11.7 Incomplete Result Flagging at Point of Consumption

Any result view (dashboard, report) for a period whose `pipeline_run` is not in `COMPLETED` state displays a **visible warning indicator** communicating that the results for this period may be incomplete due to a processing error. The indicator links to the pipeline run management page for admins and shows a generic advisory message for non-admin users.

---

## 12. Layer 4 — Results Storage

### 12.1 Storage Strategy

All pipeline outputs are persisted to the main application database. Results are stored in purpose-built result tables, separate from raw response tables. Combined scores are never computed on-the-fly at query time — they are always pre-computed by the pipeline. Evaluator-source-specific scores are always computed on-the-fly at query time from retained intermediate records.

### 12.2 Logical Table Groups

**Group 1 — Pipeline Run Log**

- `pipeline_run_id`, `period_id`, `triggered_at`, `started_at`, `completed_at`
- `status`, `form_config_type` (shared | separate), `score_composition`
- `batch_size`, `batch_count`, `batches_completed`, `batches_skipped`
- `error_summary` (JSON array of batch error records)
- `faculty_with_no_results` (JSON array of faculty IDs)
- `weight_normalization_applied` (boolean), `original_weights` (JSON), `normalized_weights` (JSON)

**Group 2 — Intermediate Accumulation Records** _(Phase 1 output; permanently retained)_

- Per `(faculty_id, period_id, question_id, evaluator_role)`: `sum`, `count`
- Index on `(period_id, faculty_id, evaluator_role)` for efficient on-demand source filtering

**Group 3 — Per-Answer Qualitative Records** _(Phase 1 output; permanently retained)_

- `answer_id`, `response_id`, `faculty_id`, `period_id`, `question_id`, `evaluator_role`
- `raw_text` (post-sanitization), `skipped`, `skip_reason`, `truncated`
- `primary_sentiment_label`, `primary_sentiment_distribution` (JSON), `primary_confidence_score`
- `sentiment_label`, `sentiment_distribution` (JSON), `confidence_score`
- `analysis_source` — `primary` | `gemini` | `primary_fallback`
- `low_confidence` — `true` only when `analysis_source = primary_fallback`
- `qualitative_score_per_answer`
- `keyphrases` (JSON array: `{ text, sentiment_label, sentiment_source, analysis_source, confidence_score }`)

**Group 4 — Faculty Quantitative Results** _(Phase 2 output; combined scores only)_

- Per `(faculty_id, period_id)`:
    - Question-level averages (JSON map: `question_id → avg`)
    - Criterion-level averages (JSON map: `criterion_id → avg`)
    - `quantitative_score` (raw, on native Likert scale)
    - `quantitative_score_normalized` (0–1)
    - `completion_rate`, `submitted_count`, `expected_count`
    - `score_composition`, `partial_fallback`

**Group 5 — Faculty Qualitative Results** _(Phase 2 output; combined scores only)_

- Per `(faculty_id, period_id)`:
    - `qualitative_score`
    - `dominant_sentiment`
    - `sentiment_distribution_summary` (JSON)
    - `top_keywords` (JSON array: normalized keyphrase, frequency count, sentiment label)
    - `low_confidence_response_count`

**Group 6 — Faculty Composite Results** _(Phase 2 output; combined scores only)_

- Per `(faculty_id, period_id)`:
    - `overall_score` (0–1)
    - `score_composition`, `partial_fallback`, `single_source_flag`
- Per `(faculty_id, period_id, subject_id)`:
    - `quantitative_score_normalized` (subject-level)
    - `overall_score` (quantitative only; `score_composition = quantitative_only`)

**Group 7 — Department Aggregate Results** _(Phase 2 output; combined scores only)_

- Per `(department_id, period_id)`:
    - `dept_overall_score`
    - Per-criterion department averages (JSON)
    - `dominant_sentiment`
    - `faculty_evaluated_count`, `faculty_total_count`
    - `score_composition`

**Group 8 — University Aggregate Results** _(Phase 2 output; combined scores only)_

- Per `(period_id)`:
    - `university_overall_score`
    - Per-department score breakdown (JSON)
    - Per-criterion university averages (JSON)
    - `dominant_sentiment`
    - `departments_evaluated_count`, `departments_total_count`, `total_faculty_evaluated`

### 12.3 Data Retention

The 3× storage multiplier that would result from pre-computing all three evaluator-source result sets is avoided by the on-demand derivation model. However, intermediate records are permanently retained, and over multiple universities, academic years, and periods the cumulative volume is non-trivial. A configurable data retention and archival policy should be planned before production deployment, with a recommended default retention window of **5 years** for intermediate records before candidates are moved to cold storage or compressed. This is a post-v1 infrastructure planning concern, not a v1 implementation requirement.

---

## 13. Pipeline Flow Diagrams

### 13.1 End-to-End Pipeline Flow

```
┌─────────────────────────────────────────────────────────────────────┐
│                    EVALUATION PERIOD ENDS                           │
│               (`end_at` reached by the delayed RQ lifecycle)        │
└──────────────────────────────┬──────────────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│                       PREFLIGHT CHECKS                              │
│  • Detect form config (shared / separate)                           │
│  • Validate Likert scale type ∈ {4, 5, 7}                          │
│  • Validate criterion weights within [99.0, 101.0]%                 │
│  • Determine score_composition flag                                  │
│  • Confirm at least one submitted response exists                   │
│  → Any hard failure: mark FAILED, notify admin, halt                │
└──────────────────────────────┬──────────────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│            PHASE 1 — BATCH INGESTION AND ACCUMULATION               │
│                                                                     │
│  Fetch all response IDs → partition into batches of N               │
│                                                                     │
│  FOR EACH BATCH:                                                    │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │  Load response data (ratings + answers + evaluator_role)      │  │
│  │                                                               │  │
│  │  For each Likert rating:                                      │  │
│  │    → Accumulate (sum, count) per (faculty, question,          │  │
│  │      evaluator_role) in intermediate table                    │  │
│  │                                                               │  │
│  │  For each open-ended answer:                                  │  │
│  │    → Text preprocessing pipeline                              │  │
│  │    → If skipped: store skip record, continue                  │  │
│  │    → Sentiment analysis (two-stage):                          │  │
│  │        Stage 1: primary model inference                       │  │
│  │        Stage 2: Gemini fallback if confidence < 0.55          │  │
│  │        Store: primary output + final output + analysis_source │  │
│  │        Compute: qualitative_score_per_answer                  │  │
│  │    → KeyBERT extraction → store keyphrases with               │  │
│  │      sentiment labels (two-stage for multi-word phrases)      │  │
│  │                                                               │  │
│  │  Write intermediate records to DB                             │  │
│  │  On failure: classify tier → retry or skip                    │  │
│  └───────────────────────────────────────────────────────────────┘  │
└──────────────────────────────┬──────────────────────────────────────┘
                               │ (all batches done)
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│            PHASE 2 — COMPUTATION, NORMALIZATION, AGGREGATION        │
│                                                                     │
│  Faculty completeness check                                         │
│                                                                     │
│  FOR EACH FACULTY:                                                  │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │  LAYER 1 (Quantitative)                                       │  │
│  │    Level 1: question_avg = sum / count (from accumulation)    │  │
│  │    Level 2: criterion_avg = mean(question_avgs per criterion) │  │
│  │    Level 3: quantitative_score = Σ(criterion_avg × weight)   │  │
│  │    Normalize: quantitative_normalized = (score-1)/(max-1)    │  │
│  │    Completion rate computation                                │  │
│  │                                                               │  │
│  │  LAYER 2 (Qualitative aggregation)                            │  │
│  │    qualitative_score = mean(per-answer scores)                │  │
│  │    dominant_sentiment = mode(answer labels)                   │  │
│  │    sentiment_distribution_summary                             │  │
│  │    keyword normalization + frequency aggregation              │  │
│  │                                                               │  │
│  │  LAYER 3 (Composite)                                          │  │
│  │    Apply score_composition formula                            │  │
│  │    overall_score per faculty                                  │  │
│  │    overall_score per subject (quantitative only)              │  │
│  └───────────────────────────────────────────────────────────────┘  │
│                                                                     │
│  Department-level aggregation (mean of faculty overall scores)      │
│  University-level aggregation (mean of dept overall scores)         │
└──────────────────────────────┬──────────────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    LAYER 4 — RESULTS STORAGE                        │
│  Write all final result records (combined scores only)              │
│  Mark pipeline_run → COMPLETED or COMPLETED/PARTIAL                 │
│  If FAILED/PARTIAL: send email + in-system notification to admins   │
└──────────────────────────────┬──────────────────────────────────────┘
                               │
                               ▼
                  ┌────────────────────────┐
                  │  Results available for  │
                  │  Visualization, Filters │
                  │  and Report Generation  │
                  └────────────────────────┘
```

### 13.2 Score Computation Summary

```
RAW LIKERT RATINGS (accumulated as sum + count per question per evaluator_role)
        │
        ▼ sum / count
QUESTION-LEVEL AVERAGES  [Level 1]
        │
        ▼ mean of question averages per criterion
CRITERION-LEVEL AVERAGES  [Level 2]
        │
        ▼ Σ(criterion_avg × weight/100)
QUANTITATIVE SCORE  [Level 3]  (on native Likert scale: 1–4, 1–5, or 1–7)
        │
        ▼ (score - 1) / (scale_max - 1)
QUANTITATIVE SCORE NORMALIZED  [0.0–1.0]
        │
        │                    OPEN-ENDED TEXT ANSWERS
        │                           │
        │               ┌───────────┼───────────────┐
        │               ▼           ▼                ▼
        │         Preprocess   Sentiment          KeyBERT
        │           + skip      Analysis        Extraction
        │           check     [two-stage:       keyphrases
        │               │     1. primary]     + sentiment
        │               │     [2. Gemini       per phrase
        │               │      fallback if    (two-stage
        │               │      conf < 0.55]    for multi-
        │               │     analysis_source  word only)
        │               │     + qual_score
        │               └───────────┼───────────────┘
        │                           ▼
        │               mean(per-answer qual scores)
        │               QUALITATIVE SCORE  [0.0–1.0]
        │                           │
        └──────────────┬────────────┘
                       ▼
           Apply score_composition flag:
           composite:         (Q_norm × 0.60) + (Qual × 0.40)
           quantitative_only: Q_norm
           qualitative_only:  Qual
                       │
                       ▼
               OVERALL SCORE  [0.0–1.0]
                       │
          ┌────────────┼──────────────┐
          ▼            ▼              ▼
      Faculty      Department    University
      Score        Score         Score
   (per period) (mean of      (mean of
   (per subject, faculty       dept
    quant. only) scores)       scores)
```

### 13.3 Shared vs. Separate Form Combined Score Derivation

```
SHARED FORM PERIOD                    SEPARATE FORM PERIOD
─────────────────────                 ──────────────────────────────────
Students ──┐                          Students          Dept Heads
Dept Heads ┤ same form                (form A)          (form B)
           ▼                          scale_max=5        scale_max=7
  Pooled accumulation                     │                  │
           │                              ▼                  ▼
           ▼                         normalize          normalize
  quantitative_score                 0–1 (÷4)           0–1 (÷6)
  (single scale)                          │                  │
           │                              └──────┬───────────┘
           ▼                                     ▼
      normalize                        × 0.50 + × 0.50
      (÷ scale_max-1)                            │
           │                                     ▼
           ▼                          combined_normalized
  combined_normalized                     [0.0–1.0]
      [0.0–1.0]
```

---

## 14. Non-Goals and Future Considerations

### 14.1 Explicitly Out of Scope for v1

- Real-time or on-demand score calculation
- Parallel batch processing within a single pipeline run
- Language detection (licensing constraints — deferred to future version)
- Partial pipeline re-runs (resume from last successful batch)
- Dashboard and visualization rendering
- Report generation
- Manual per-response override or correction of sentiment labels
- Data retention and archival automation (policy noted; implementation deferred)

### 14.2 Planned Future Enhancements

- **Language detection** — once an enterprise-safe, appropriately licensed multilingual detection model is identified and validated
- **Gemini fallback rate monitoring** — tracking how frequently Gemini is invoked per period to surface trends in primary model performance and inform further fine-tuning decisions
- **Parallel Phase 1 batch processing** — for improved throughput at high-volume institutions
- **Resumable pipeline runs** — continue from the last successfully completed batch after failure
- **Trend analysis layer** — comparing a faculty member's scores across multiple periods
- **Anomaly detection** — flagging statistically unusual scores for admin review
- **Configurable 60/40 composite weight** — per-institution customization of the quantitative/qualitative split
- **Data archival automation** — automated cold storage migration for intermediate records beyond the 5-year retention window

---

## 15. Full Decisions Log

| #   | Area                                               | Decision                                                                                                                                                                                      | Rationale                                                                                                                                                                                 |
| --- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Batch architecture vs. averaging conflict          | Two-phase pipeline — Phase 1 accumulates `(sum, count)` per question per faculty; Phase 2 computes all averages                                                                               | Separates I/O-heavy ingestion from computation; resolves the fundamental conflict between N-response batching and per-faculty averaging                                                   |
| 2   | Unit of analysis for open-ended responses          | Per-answer — each answer to each open-ended question is an independent analysis unit                                                                                                          | Maximizes granularity; avoids token-length risks of concatenation; enables question-level qualitative insight                                                                             |
| 3   | Pipeline re-run eligibility                        | Only `FAILED` runs are re-runnable; `COMPLETED` and `COMPLETED/PARTIAL` are locked unless admin explicitly escalates to `FAILED`                                                              | Prevents accidental overwrite of accepted result sets; escalation action serves as deliberate acknowledgment                                                                              |
| 3b  | Admin pipeline run management UI                   | Data table of all runs; row-level detail modal; re-trigger button conditionally rendered only for `FAILED` runs                                                                               | Clean and safe — absence of button is the safeguard; no confirmation prompt needed                                                                                                        |
| 4a  | Empty/whitespace responses                         | Skip entirely; flag `skipped: true` with reason `empty_response`; no contribution to qualitative score                                                                                        | Avoids meaningless model inference; submission minimum of 30 chars already enforced upstream                                                                                              |
| 4b  | Runtime truncation cap exceeded                    | Truncate to 256 tokens; process truncated text; store `truncated: true` flag                                                                                                                  | Matches the staged release contract and prevents silent drift between training metadata and runtime behavior                                                                               |
| 4c  | Text sanitization                                  | Tiered — always strip whitespace/control chars; conditionally strip HTML only when `<` or `&` detected                                                                                        | Balances safety and performance; protects multilingual unicode integrity                                                                                                                  |
| 4d  | Very short responses (historical imports)          | Skip analysis; store raw text with `below_minimum_length` flag                                                                                                                                | Avoids unreliable model inference on insufficient input                                                                                                                                   |
| 4e  | Language detection                                 | Not performed in v1 — deferred due to enterprise licensing constraints on available models                                                                                                    | Raw text retained in DB from submission workflow is sufficient for future fine-tuning corpus                                                                                              |
| 5   | Per-subject qualitative score                      | Excluded — per-subject results are quantitative only                                                                                                                                          | Open-ended questions are not subject-tied; qualitative attribution at subject level is logically indefensible                                                                             |
| 6   | Department/university aggregation evaluator source | All three evaluator-source score sets aggregated independently at every level                                                                                                                 | Required for evaluator-source data control filter to function at department and university scope                                                                                          |
| 7   | Low-confidence sentiment labels                    | Hard threshold `0.55` — below threshold triggers Gemini fallback instead of neutral override; Gemini failure falls back to primary model's low-confidence output with `primary_fallback` flag | Gemini as an LLM is more capable on hard linguistic cases (sarcasm, pragmatics) than a classification model; preserves meaningful sentiment output rather than forcing a neutral override |
| 8   | Batch size                                         | `analysis_pipeline_batch_size`; min 10, default 100, max 500                                                                                                                                  | Default is conservative based on XLM-RoBERTa memory characteristics; bounds prevent misconfiguration                                                                                      |
| 9   | Forms missing one question type                    | Preflight layer-skip check; `score_composition` flag governs composite formula; affected layer produces null results                                                                          | Prevents pipeline errors on valid form configurations; `score_composition` makes derivation transparent to downstream consumers                                                           |
| 10  | Criterion weight epsilon and normalization         | Epsilon 1.0% (weights in percentage form); proportional normalization; original and normalized weights logged                                                                                 | Accommodates floating-point rounding from percentage entry; normalization is auditable                                                                                                    |
| 11  | Scheduler restart recovery                         | Startup reconciliation query re-enqueues `ENDED` periods with missing or stuck `pipeline_run` records                                                                                         | Lightweight, self-healing, no additional infrastructure required                                                                                                                          |
| 12  | Retry error classification                         | Two-tier — transient errors retry up to `analysis_pipeline_retry_limit` with exponential backoff `2s`, `4s`, `8s`; permanent errors skip immediately with `severity: HIGH`                  | Avoids wasting retry budget on unrecoverable failures; exception-type classification list explicitly enumerated in implementation                                                         |
| 13  | Admin alerting                                     | Email + in-system notification to university admins on `FAILED`/`COMPLETED/PARTIAL`; existing email infrastructure leveraged and no dedicated analysis-only template family added in v1     | Email captures attention regardless of login state; in-system provides persistent record while keeping v1 aligned to existing channel ownership                                          |
| 13b | Incomplete result flagging                         | Visible warning indicator on all result views for periods with non-COMPLETED pipeline runs                                                                                                    | Prevents stakeholders from consuming partial results without awareness                                                                                                                    |
| 14  | Keyword frequency normalization                    | Lowercase then lemmatize with `en_core_web_sm` when reliable; otherwise keep the lowercased surface form; no stemming                                                                        | Preserves a deterministic bootstrap-time runtime contract without pretending v1 has a full multilingual lemmatization pipeline                                                            |
| 15  | Evaluator-source storage model                     | Combined scores stored as full pipeline output only; student-only and dept-head-only derived on-demand from retained intermediate records                                                     | Avoids 3× storage multiplier; query-time cost acceptable given periodic (not high-frequency) access pattern                                                                               |
| 16  | Form template structure                            | Dynamic — name, target audience, Likert scale type (4/5/7, uniform per form), criteria with percentage weights, Likert questions per criterion, optional open-ended questions                 | Reflects the existing form builder implementation                                                                                                                                         |
| 17  | Shared vs. separate form handling                  | Pipeline detects configuration at preflight; unified normalized combination formula for both; branching only at intermediate score derivation                                                 | One formula reduces implementation complexity; mathematically valid for both configurations                                                                                               |
| 18  | Combined score for separate-form periods           | Each evaluator type normalized independently on their own form's scale; combined at equal weight (50/50)                                                                                      | Evaluator count-weighting would systematically diminish department heads (structurally always fewer than students); equal weight treats both types as institutionally equivalent          |
| 19  | One evaluator type absent (separate forms)         | Falls back to sole available type's normalized score; flagged with `single_source_student` or `single_source_department_head` in `score_composition`                                         | Symmetric with qualitative/quantitative fallback pattern established in decision 9                                                                                                        |
| 20  | Keyword sentiment for single-word keyphrases       | Inherit parent answer's sentiment label                                                                                                                                                       | Single tokens provide insufficient context for reliable independent model inference                                                                                                       |
| 21  | Keyword sentiment for multi-word keyphrases        | Re-analyze independently; same 0.55 confidence threshold applies                                                                                                                              | Phrases carry sufficient context; independent analysis is more accurate than inheritance for multi-token input                                                                            |
| 22  | Qualitative → numeric conversion                   | Weighted probability distribution: `(pos×1.0) + (neu×0.5) + (neg×0.0)` applied to raw distribution regardless of label override                                                               | Preserves continuous sentiment gradient; directly normalizable; more nuanced than three-bucket collapse                                                                                   |
| 23  | Primary sentiment model identity                   | `hunterkart-proficiency-xlm-roberta-sentiment-analysis` — fine-tuning complete; model artifacts available in repository directory of same name                                                | Model is production-ready for integration; no further fine-tuning required as a blocker for v1                                                                                            |
| 24  | Gemini fallback trigger                            | Same `0.55` confidence threshold — responses below threshold are sent to Gemini rather than overridden to neutral                                                                             | Gemini as an LLM handles hard linguistic cases more reliably than a forced neutral label; unified threshold keeps logic simple                                                            |
| 25  | Gemini output format                               | Full probability distribution `{ positive, neutral, negative }` summing to `1.0` returned by Gemini via structured JSON prompt                                                                | Required for the weighted probability formula to compute `qualitative_score_per_answer` identically regardless of analysis source                                                         |
| 26  | Dual-output storage contract                       | Primary model raw output is always stored in `primary_*`; authoritative final fields store either accepted primary output, Gemini output, or primary fallback output; no separate `gemini_*` fields | Retains the raw primary output for audit and model evaluation while keeping one consistent authoritative output contract and avoiding redundant Gemini-only column families                |
| 27  | Gemini failure handling                            | Fall back to primary model's low-confidence output; `analysis_source = primary_fallback`; `low_confidence = true`; treated as transient error                                                 | Prevents a third-party API outage from causing entire responses to be skipped; primary model output, even low-confidence, is more useful than nothing                                     |
| 28  | Gemini fallback scope for keyphrases               | The full two-stage process (primary → Gemini fallback if < 0.55) applies to independently analyzed multi-word keyphrases, not to single-word inherited labels                                 | Consistent with the main answer analysis; single-word keys already inherit and do not go through model inference                                                                          |
| 29  | Result-query API shape                             | Backend result APIs use normalized analysis-domain contracts; current mock-heavy dashboards and insights pages adapt in the frontend rather than defining backend payloads                      | Keeps placeholder UI fixtures from hardening into backend contracts and allows stable backend ownership of scope, period, filter, and summary semantics                                   |
| 30  | Evaluator-source derivation optimization strategy  | v1 uses direct query-time derivation from retained intermediates only; no helper views, cache tables, or precomputed duplicate evaluator-source result sets                                   | Matches current access frequency assumptions, avoids premature persistence complexity, and keeps storage ownership simple                                                                  |
| 31  | Gemini structured logging depth                    | Metadata-only structured logs; do not retain raw Gemini request bodies, raw Gemini responses, or evaluation free text                                                                         | Protects sensitive evaluation content while preserving enough observability for retries, failure triage, and fallback-rate monitoring                                                     |
| 32  | Run-alert notification delivery                    | Reuse existing email and in-system notification channels with analysis-specific content only where needed; no dedicated analysis template family in v1                                        | Fits the existing notification infrastructure and avoids introducing a new template subsystem before the runtime behavior is live                                                         |
