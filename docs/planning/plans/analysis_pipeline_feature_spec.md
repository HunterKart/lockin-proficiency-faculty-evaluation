# Feature Specification: Core Analysis Pipeline Module
**System:** Faculty Evaluation System  
**Module:** Post-Evaluation Analysis Pipeline  
**Version:** 1.0 (Draft)  
**Status:** For Review  

---

## 1. Overview

### 1.1 Purpose

This document specifies the design and expected behavior of the **Core Analysis Pipeline Module** — the system's central post-evaluation processing layer that transforms raw evaluation submissions into structured, queryable, and visualization-ready results.

The pipeline runs automatically once an evaluation period closes and is responsible for producing all computed results that downstream features (dashboards, reports, filtering, comparisons) will rely upon. It is **not** a real-time calculation system; it is a **batch-oriented, event-triggered pipeline** that is expected to run at the natural conclusion of each evaluation period.

### 1.2 Position in the System

```
[Evaluation Submission Workflows]
         ↓  (period ends → trigger fires)
[Core Analysis Pipeline]        ← THIS MODULE
         ↓
[Results Storage Layer]
         ↓
[Visualization / Dashboards / Reports]
```

The pipeline sits immediately after the completed and operational evaluation submission workflows. Its inputs are the raw responses stored in the database by those workflows. Its outputs are structured result records that feed every downstream consumer.

### 1.3 Scope of This Specification

This spec covers:
- Pipeline trigger and scheduling behavior
- Batch processing architecture
- Layer 1 — Quantitative Analysis
- Layer 2 — Qualitative Analysis (Sentiment + Keyword Extraction)
- Layer 3 — Normalization and Aggregation (including 60/40 composite scoring)
- Layer 4 — Results Storage and Granularity
- Data control alignment (Scope, Time, Detail, Evaluator Source)
- Error handling and fault tolerance

This spec **does not** cover:
- Visualization or dashboard rendering
- Report generation
- The evaluation submission workflows (already built)
- The fine-tuning pipeline for the sentiment model (separate concern)
- Authentication or access control on result retrieval endpoints

---

## 2. System Context and Entities

### 2.1 Core Entities Involved

| Entity | Description |
|---|---|
| **Faculty** | The subject of evaluation. A faculty member may teach across multiple subjects/sections in a given academic year and semester. |
| **Evaluator** | Either a **Student** (evaluates faculty assigned to their enrolled subjects) or a **Department Head** (evaluates faculty belonging to their home department). |
| **Evaluation Period** | A scheduled window defined by an admin with a specific academic year, semester, and date-time range. Has a lifecycle: `active → ended`. |
| **Evaluation Form Template** | The form assigned to a period. Contains a set of **Likert-scale questions** (each tied to a specific criterion) and **open-ended questions** (broad/general, not criterion-tied). |
| **Criterion** | A named evaluation dimension (e.g., "Teaching Effectiveness") with an assigned weight. All criteria weights within a form must sum to a defined total (e.g., 100%). |
| **Response** | A single evaluator's submission for a specific faculty. Contains numeric ratings per Likert question and text answers per open-ended question. |

### 2.2 Evaluator-Faculty Linkage (Inherited from Submission Workflows)

- **Students** → evaluate faculty of subjects they are currently enrolled in, scoped to the active evaluation period's academic year and semester.
- **Department Heads** → evaluate all faculty belonging to their home department.

These linkages are already resolved and enforced upstream. The pipeline consumes results without needing to re-resolve them, but it must retain evaluator-type metadata per response for evaluator-source filtering.

---

## 3. Pipeline Trigger and Scheduling

### 3.1 Trigger Condition

The pipeline is triggered **automatically** when an evaluation period's scheduled end date-time is reached. No manual admin action is required to fire the pipeline, though an emergency manual trigger capability should be available to admins (e.g., for re-runs after a failure).

### 3.2 Trigger Behavior

1. A background scheduler (e.g., APScheduler integrated into FastAPI) polls or monitors active evaluation periods.
2. When a period's `end_datetime` is reached, its status transitions from `active` → `ended`.
3. This status transition fires the pipeline job for that specific evaluation period.
4. The pipeline job is enqueued (e.g., via a task queue such as Celery + Redis, or an async background task) to avoid blocking the main application thread.
5. Only one pipeline run per evaluation period is permitted. If a run is already in progress or completed for a given period, subsequent triggers are rejected and logged.

### 3.3 Pipeline Run States

Each pipeline run for a period should be tracked with the following states:

```
PENDING → IN_PROGRESS → COMPLETED
                      ↘ FAILED (partial or full)
```

A `pipeline_run` record should be maintained in the database capturing: period ID, trigger timestamp, start timestamp, end timestamp, state, and a summary of any errors encountered.

---

## 4. Batch Processing Architecture

### 4.1 Rationale

Given realistic evaluation volumes (potentially thousands of responses per period across a university), processing all responses in a single operation is not suitable. Batch processing ensures memory efficiency, fault isolation, and predictable performance.

### 4.2 Batch Unit Definition

The primary batch unit is **N responses at a time**, processed sequentially across all faculty within the period. The value of N is a **configurable system parameter** (recommended default: `N = 100`) that can be tuned based on deployment environment and load.

> **Design Note:** While batching by faculty member is intuitive, batching by response count is preferable because faculty response volumes are highly uneven (a popular faculty with many students will have significantly more responses than one with fewer). Fixed-size response batches provide more consistent processing time per batch.

### 4.3 Processing Order

Within a pipeline run, processing proceeds in the following order:

1. **Fetch** all raw response IDs for the period.
2. **Partition** them into batches of N.
3. **For each batch:**
   a. Load response data (ratings + open-ended text + evaluator type metadata).
   b. Run Layer 1 (Quantitative) calculations on the ratings within the batch.
   c. Run Layer 2 (Qualitative) analysis on the open-ended text within the batch.
   d. Write intermediate results to staging/intermediate tables.
4. **After all batches are processed**, run Layer 3 (Normalization and Aggregation) across all intermediate results per faculty.
5. Run higher-level aggregations (department-level, university-level).
6. Write final results to the results storage layer (Layer 4).
7. Mark the pipeline run as `COMPLETED`.

### 4.4 Concurrency Considerations

- Batches within a single pipeline run are processed **sequentially** (not in parallel) in v1 to reduce complexity and avoid race conditions on intermediate result writes.
- Parallel batch processing can be introduced in a future version if throughput becomes a bottleneck.
- Multiple pipeline runs for **different periods** may run concurrently without conflict since they operate on disjoint datasets.

---

## 5. Layer 1 — Quantitative Analysis

### 5.1 Purpose

Compute structured numeric scores from Likert-scale rating responses, organized in a three-level hierarchy from the most granular (per question) up to the overall quantitative evaluation score.

### 5.2 Input

- All Likert-scale question responses for a given faculty member within the evaluation period.
- The evaluation form template's question-to-criterion mappings and criterion weights.

### 5.3 Calculation Hierarchy

#### Level 1 — Per-Question Average Score

For each Likert-scale question `q` on the form, and for each faculty member `f`:

```
question_avg(f, q) = mean of all submitted ratings for question q towards faculty f
```

This is computed across all evaluators who submitted a response for that faculty, regardless of evaluator type (students and department heads are pooled at this level, separated only when evaluator-source filtering is applied).

#### Level 2 — Criterion-Level Average Score

For each criterion `c` that has one or more Likert questions mapped to it:

```
criterion_avg(f, c) = mean of question_avg(f, q) for all questions q mapped to criterion c
```

This simple mean of question-level averages within a criterion is consistent with how the partnered client university computes criterion scores, and is generalized as the system standard.

#### Level 3 — Overall Quantitative Score (Weighted)

Once all criterion-level averages are computed, the overall quantitative score is calculated using each criterion's assigned weight:

```
quantitative_score(f) = Σ [ criterion_avg(f, c) × weight(c) ] for all criteria c
```

Where `weight(c)` is the fractional weight assigned to criterion `c` in the form template (e.g., if a criterion has a 30% weight, `weight(c) = 0.30`). All criterion weights must sum to 1.0 (or 100%).

> **Edge Case:** If a criterion has no submitted responses (i.e., no evaluator answered any question mapped to it), it is excluded from the weighted average and the remaining criteria weights are **not** redistributed — this must be flagged in the pipeline run log as a data quality warning.

### 5.4 Evaluator-Type Separation

All three levels of quantitative scores are computed **twice**:
1. **Combined** (students + department heads pooled)
2. **By evaluator type** (students only; department heads only)

This supports the evaluator-source data control filter described in Section 8.

### 5.5 Completion Rate

For each faculty member per period, compute:

```
completion_rate(f) = (number of evaluators who submitted for f) / (number of evaluators expected to evaluate f)
```

"Expected evaluators" is derived from the linkage data: all enrolled students mapped to the faculty's subjects + all department heads in the faculty's department (for the given period).

This is stored as a float (0.0–1.0) and also expressed as a count pair `(submitted, expected)`.

### 5.6 Outputs (Intermediate)

Stored to intermediate/staging tables per faculty per period:

- `question_avg` per question
- `criterion_avg` per criterion
- `quantitative_score` (overall, combined)
- `quantitative_score_students` (overall, student evaluators only)
- `quantitative_score_dept_heads` (overall, dept head evaluators only)
- `completion_rate`, `submitted_count`, `expected_count`

---

## 6. Layer 2 — Qualitative Analysis

### 6.1 Purpose

Extract meaning from open-ended text responses through two complementary sub-processes: **sentiment analysis** (using a fine-tuned multilingual transformer model) and **keyword extraction** (using KeyBERT). Together, these produce a structured qualitative profile per response that can later be aggregated per faculty.

### 6.2 Models

| Model | Role | Status in v1 |
|---|---|---|
| `AmaanP314/youtube-xlm-roberta-base-sentiment-multilingual` (fine-tuned) | Sentiment analysis | Active — deployed, limitations in sarcasm detection noted but acceptable for v1 |
| `KeyBERT` | Keyword/keyphrase extraction | Active — fully integrated in v1 |

### 6.3 Sub-Process A — Sentiment Analysis

#### Input
Each individual open-ended text response submitted by an evaluator for a faculty member.

#### Processing Per Response

1. Pass the raw text to the sentiment model.
2. Receive output: a probability distribution across three classes — `positive`, `neutral`, `negative`.
3. Store:
   - **Sentiment label** — the class with the highest probability (`positive` | `neutral` | `negative`)
   - **Probability distribution** — all three class probabilities as a JSON object `{ positive: float, neutral: float, negative: float }`
   - **Confidence score** — the probability of the winning label (i.e., `max(positive, neutral, negative)`); stored as a 0–1 float for transparency

#### Known Limitation (v1)
The model has reduced accuracy on sarcastic or ironic text. This is an accepted limitation in v1. Responses processed under this limitation are not flagged individually — the overall model confidence score serves as the transparency signal. Further fine-tuning to address sarcasm is a post-v1 concern.

### 6.4 Sub-Process B — Keyword Extraction

#### Input
Same open-ended text responses as sentiment analysis.

#### Processing Per Response

1. Pass the raw text to KeyBERT.
2. Extract the top-K keyphrases (recommended default: `top_k = 5`, configurable).
3. For each extracted keyphrase, determine its sentiment label using the following rule:

**Keyword Sentiment Labeling Rule:**
- If the keyphrase is a **single word** → inherit the **parent response's sentiment label** (avoids unreliable single-token classification by the model).
- If the keyphrase is a **multi-word phrase (2+ tokens)** → **re-analyze independently** using the sentiment model, receiving its own label and probability distribution.

4. Store per keyphrase:
   - The keyphrase text
   - Sentiment label
   - Whether it was inherited or independently analyzed (metadata flag)

### 6.5 Faculty-Level Qualitative Aggregation

After all responses for a faculty member in a period are analyzed, compute:

#### Dominant Sentiment
The sentiment label (`positive`, `neutral`, or `negative`) that appears most frequently across all of the faculty's open-ended responses for the period.

```
dominant_sentiment(f) = mode of sentiment labels across all responses for f
```

Ties are broken by the highest aggregate probability sum for the tied labels.

#### Sentiment Distribution Summary
A count and percentage breakdown:
```json
{
  "positive": { "count": int, "percentage": float },
  "neutral":  { "count": int, "percentage": float },
  "negative": { "count": int, "percentage": float },
  "total_responses": int
}
```

#### Aggregated Keyword Frequency
Across all responses for a faculty member, aggregate all extracted keywords and count their frequency of occurrence. The top-K most frequent keywords per faculty per period are retained (recommended: top 10, configurable). Each retained keyword carries its most-assigned sentiment label.

### 6.6 Qualitative Score (Numeric Conversion)

To enable 60/40 composite scoring, the dominant sentiment must be converted into a continuous numeric score. The recommended approach is the **weighted probability distribution method**:

```
qualitative_score_per_response = (pos_prob × 1.0) + (neu_prob × 0.5) + (neg_prob × 0.0)
```

This yields a per-response qualitative score in the range `[0.0, 1.0]`.

The **faculty-level qualitative score** is then the mean of all per-response qualitative scores:

```
qualitative_score(f) = mean of qualitative_score_per_response across all open-ended responses for f
```

> **Rationale:** This method preserves the continuous gradient of sentiment rather than collapsing it to three discrete buckets. A response that is 80% positive / 15% neutral / 5% negative scores `(0.8×1.0)+(0.15×0.5)+(0.05×0.0) = 0.875`, which is meaningfully different from a 60/30/10 response. This makes the score more nuanced, scalable, and fair across different response profiles.

### 6.7 Outputs (Intermediate)

Per response:
- `sentiment_label`, `sentiment_distribution`, `confidence_score`
- `keywords[]` with each: text, sentiment label, inherited/analyzed flag

Per faculty per period:
- `dominant_sentiment`
- `sentiment_distribution_summary`
- `qualitative_score` (0.0–1.0 float)
- `top_keywords[]` with frequency counts and sentiment labels

---

## 7. Layer 3 — Normalization and Aggregation

### 7.1 Purpose

Bring quantitative and qualitative scores onto a common scale and combine them into a single composite evaluation score per faculty. Then, roll up individual faculty scores into department-level and university-level aggregates.

### 7.2 Score Normalization

#### Quantitative Score
The Likert scale used in the system (e.g., 1–5) must be normalized to a 0–1 scale:

```
quantitative_score_normalized(f) = (quantitative_score(f) - scale_min) / (scale_max - scale_min)
```

Where `scale_min` and `scale_max` are the minimum and maximum values of the Likert scale used in the form (these are configurable per form template). For a standard 1–5 scale: `scale_min = 1`, `scale_max = 5`.

#### Qualitative Score
Already in the `[0.0, 1.0]` range from the weighted probability method. No further normalization needed.

### 7.3 Composite Overall Score (60/40 Weighted)

```
overall_score(f) = (quantitative_score_normalized(f) × 0.60) + (qualitative_score(f) × 0.40)
```

This yields a final composite score in the range `[0.0, 1.0]` for each faculty member per evaluation period.

> **Edge Case — No Open-Ended Responses:** If a faculty member received zero open-ended responses (e.g., all evaluators skipped optional text questions), the qualitative score is absent. In this case, the `overall_score` falls back to `quantitative_score_normalized` only and this fallback is flagged in the stored result.

> **Edge Case — No Quantitative Responses:** Symmetric fallback applies; overall score = `qualitative_score`. Also flagged.

### 7.4 Department-Level Aggregation

For each department `d` and evaluation period `p`:

```
dept_score(d, p) = mean of overall_score(f) for all faculty f in department d
```

The simple mean is used as the base aggregation method. This mirrors the client university's approach and is the system standard.

Additionally, store:
- Count of faculty evaluated within the department
- Per-criterion average across all faculty in the department
- Dominant sentiment at the department level (mode across all faculty dominant sentiments)

### 7.5 University-Level Aggregation

```
university_score(p) = mean of dept_score(d, p) for all departments d in the university
```

The university score is derived from department scores (not directly from faculty scores), ensuring that each department contributes equally regardless of its faculty count.

Additionally store:
- Count of departments and total faculty evaluated
- Per-criterion university average
- University-level dominant sentiment

### 7.6 Per-Subject / Section Granularity (for Student Evaluators)

For the **Detail** data control (Section 8.4), faculty-level scores must also be computable broken down by subject. This requires storing intermediate per-subject aggregates:

- `question_avg` per question, per subject
- `criterion_avg` per criterion, per subject
- `quantitative_score` per subject (student evaluators only, since dept heads don't evaluate per subject)
- `qualitative_score` per subject
- `overall_score` per subject

These are stored as additional granularity records alongside the main faculty-level results.

---

## 8. Data Controls Alignment

The results storage schema must be designed to efficiently serve all four data control dimensions used in the viewing layer. These controls are not enforced by the pipeline itself but must be satisfied by how results are stored.

### 8.1 Scope

| Scope | Description | Pipeline Output Required |
|---|---|---|
| **Faculty (Self)** | Faculty views their own results | Per-faculty results per period |
| **Department Head (Self)** | Dept head views their own evaluation results (as an evaluated faculty) | Same as Faculty (Self) |
| **Department** | Dept head views department-wide aggregated results | Department-level aggregates per period |
| **University** | Admin views institution-wide aggregated results | University-level aggregates + per-department breakdown per period |

### 8.2 Time

Results must be stored with explicit references to:
- `academic_year`
- `semester`
- `evaluation_period_id` (links to the specific period schedule including date-time window)

These allow filtering across time at any granularity.

### 8.3 Detail (Subject-Level Breakdown)

Available only for Faculty (Self) and Department Head (Self) scopes. Allows a faculty to filter their results either across all their subjects or down to a specific subject, within a given academic year and semester.

This is served by the per-subject intermediate results stored in Section 7.6.

### 8.4 Evaluator Source

All result records (faculty-level, department-level, university-level) must carry parallel score sets:
- **Combined** (default — students + dept heads)
- **Students only**
- **Department heads only**

This requires that the pipeline compute and store separate quantitative, qualitative, and overall scores for each evaluator source.

---

## 9. Layer 4 — Results Storage

### 9.1 Storage Strategy

All pipeline outputs are persisted to the main application database (not a separate data warehouse in v1). Results are stored in purpose-built result tables, separate from the raw response tables, and are never computed on-the-fly at query time.

### 9.2 Table Groups

The following logical table groups are required:

#### 9.2.1 Pipeline Run Log
Tracks each pipeline execution:
- `pipeline_run_id`, `period_id`, `triggered_at`, `started_at`, `completed_at`
- `status` (PENDING | IN_PROGRESS | COMPLETED | FAILED)
- `error_summary` (JSON — list of batch-level errors encountered)
- `batch_count`, `batches_completed`, `batches_failed`

#### 9.2.2 Faculty Quantitative Results
Per faculty, per period, per evaluator source:
- Question-level averages
- Criterion-level averages
- Overall quantitative score (raw and normalized)
- Completion rate (`submitted_count`, `expected_count`, `completion_rate`)

#### 9.2.3 Faculty Qualitative Results
Per faculty, per period, per evaluator source:
- Per-response: `response_id`, `sentiment_label`, `sentiment_distribution`, `confidence_score`, `qualitative_score_contribution`
- Faculty aggregate: `dominant_sentiment`, `sentiment_distribution_summary`, `qualitative_score`, `top_keywords[]`

#### 9.2.4 Faculty Composite Results
Per faculty, per period, per evaluator source, per scope (overall + per subject):
- `quantitative_score_normalized`
- `qualitative_score`
- `overall_score`
- `fallback_flag` (indicates if 60/40 split was adjusted due to missing qualitative or quantitative data)

#### 9.2.5 Department Aggregate Results
Per department, per period:
- `dept_quantitative_avg`, `dept_qualitative_avg`, `dept_overall_score`
- Per-criterion department averages
- `dominant_sentiment`, `faculty_evaluated_count`

#### 9.2.6 University Aggregate Results
Per period:
- `university_overall_score`
- Per-department breakdown (scores per department)
- Per-criterion university averages
- `dominant_sentiment`, `departments_count`, `total_faculty_evaluated`

---

## 10. Error Handling and Fault Tolerance

### 10.1 Batch-Level Error Strategy

If a batch fails during processing (model inference error, database write failure, unexpected data shape, etc.):

1. The failed batch is **retried up to a configurable maximum** (recommended default: `max_retries = 3`) with a short delay between retries (recommended: exponential backoff starting at 2 seconds).
2. If all retries are exhausted, the batch is **skipped** and execution continues with the next batch.
3. The skipped batch is **logged** with:
   - Batch index and response ID range
   - Error type and message
   - Number of retries attempted
4. The pipeline run completes with status `COMPLETED` but with a `partial_failure` flag and a populated `error_summary`.

### 10.2 Faculty-Level Completeness Check

After all batches are processed, before running Layer 3 aggregations, the system checks that all faculty in the period have at least partial intermediate results. Faculty with no intermediate results at all (e.g., all their response batches failed) are flagged in the run log and excluded from aggregation. Their absence is noted in department and university aggregates.

### 10.3 Aggregation Safeguards

- Division-by-zero guards on all average calculations (check for empty response sets before dividing).
- Criterion weight validation before Layer 1 runs — if weights do not sum to 1.0 (within a small epsilon), the pipeline logs a warning and normalizes them proportionally before proceeding.

### 10.4 Idempotency and Re-runs

A pipeline run for a period should be **idempotent** — if re-triggered (by admin manual trigger after a failure), it must:
1. Clear any previously stored intermediate and final results for that period.
2. Reset the pipeline run record to `PENDING`.
3. Re-run the full pipeline from scratch.

Partial re-runs (resuming from a failed batch) are a future enhancement; v1 always re-runs fully.

---

## 11. Pipeline Flow Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                   EVALUATION PERIOD ENDS                        │
│              (end_datetime reached by scheduler)                │
└────────────────────────────┬────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                  PIPELINE RUN INITIALIZED                       │
│   • Period status → ENDED                                       │
│   • pipeline_run record created (PENDING → IN_PROGRESS)         │
│   • All response IDs for period fetched                         │
│   • Responses partitioned into batches of N                     │
└────────────────────────────┬────────────────────────────────────┘
                             │
              ┌──────────────▼──────────────┐
              │     FOR EACH BATCH          │
              │                             │
              │  ┌────────────────────┐     │
              │  │  LAYER 1           │     │
              │  │  Quantitative      │     │
              │  │  Analysis          │     │
              │  │  • Question avgs   │     │
              │  │  • Criterion avgs  │     │
              │  │  • Quant. score    │     │
              │  └────────┬───────────┘     │
              │           │                 │
              │  ┌────────▼───────────┐     │
              │  │  LAYER 2           │     │
              │  │  Qualitative       │     │
              │  │  Analysis          │     │
              │  │  • Sentiment model │     │
              │  │  • KeyBERT         │     │
              │  │  • Keyword labels  │     │
              │  └────────┬───────────┘     │
              │           │                 │
              │  ┌────────▼───────────┐     │
              │  │  Write Intermediate│     │
              │  │  Results to DB     │     │
              │  └────────────────────┘     │
              │                             │
              │  [retry on failure, up to N]│
              └──────────────┬──────────────┘
                             │ (all batches done)
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                        LAYER 3                                  │
│              Normalization and Aggregation                      │
│                                                                 │
│  • Normalize quantitative scores (Likert → 0–1)                │
│  • Compute faculty qualitative_score (weighted prob. method)    │
│  • Compute overall_score per faculty (60/40 composite)         │
│  • Per-subject breakdown aggregation                           │
│  • Department-level aggregation (mean of faculty scores)       │
│  • University-level aggregation (mean of dept scores)          │
└────────────────────────────┬────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                        LAYER 4                                  │
│                   Results Storage                               │
│                                                                 │
│  • Write faculty quantitative results                          │
│  • Write faculty qualitative results                           │
│  • Write faculty composite results (all evaluator sources)     │
│  • Write per-subject results                                   │
│  • Write department aggregate results                          │
│  • Write university aggregate results                          │
│  • Mark pipeline_run → COMPLETED (or COMPLETED/partial)        │
└─────────────────────────────────────────────────────────────────┘
                             │
                             ▼
                  [Ready for Visualization
                   and Report Generation]
```

---

## 12. Score Computation Summary

```
RAW RATINGS (per question, per evaluator)
        │
        ▼ average per question per faculty
QUESTION-LEVEL AVERAGES
        │
        ▼ average per criterion (across question averages)
CRITERION-LEVEL AVERAGES
        │
        ▼ weighted sum (criterion weights)
QUANTITATIVE SCORE (raw, on Likert scale)
        │
        ▼ normalize to [0,1]
QUANTITATIVE SCORE NORMALIZED
        │
        │                    OPEN-ENDED TEXT RESPONSES
        │                           │
        │              ┌────────────┼────────────┐
        │              ▼            ▼             ▼
        │        Sentiment      Sentiment     KeyBERT
        │          Label      Distribution   Keywords
        │              └────────────┼─────────────┘
        │                          ▼
        │           per-response qualitative score
        │           (pos×1.0 + neu×0.5 + neg×0.0)
        │                          │
        │                    ▼ mean across all responses
        │           QUALITATIVE SCORE [0,1]
        │                          │
        └──────────────┬───────────┘
                       ▼
        OVERALL SCORE = (Quant × 0.60) + (Qual × 0.40)
                       │
          ┌────────────┼────────────┐
          ▼            ▼            ▼
      Faculty      Department   University
      Score        Score        Score
                (mean of       (mean of
               faculty)        dept scores)
```

---

## 13. Non-Goals and Future Considerations

### 13.1 Out of Scope for v1

- Real-time or on-demand score calculation
- Parallel batch processing within a single pipeline run
- Further fine-tuning of the sentiment model for sarcasm detection (separate workstream)
- Partial pipeline re-runs (resume from failed batch)
- Dashboard/visualization rendering
- Report generation
- Manual per-response override or correction of sentiment labels

### 13.2 Future Enhancements

- **Parallel batch processing** for improved throughput on large institutions
- **Sarcasm-aware sentiment model** after further fine-tuning
- **Configurable 60/40 ratio** per institution (currently hardcoded)
- **Trend analysis layer** — comparing a faculty's scores across multiple periods
- **Anomaly detection** — flagging statistically unusual scores for admin review
- **Resumable pipeline runs** — allowing continuation from last successful batch after failure

---

## 14. Open Questions and Decisions Log

| # | Question | Decision | Rationale |
|---|---|---|---|
| 1 | Batch unit definition | N responses (configurable, default 100) | More consistent processing time per batch vs. faculty-based chunking due to uneven response volumes |
| 2 | Department/university rollup method | Simple mean of faculty/dept scores | Consistent with client university standard |
| 3 | Keyword sentiment for single words | Inherit parent response sentiment | Avoids misclassification risk of isolated single-token sentiment analysis |
| 4 | Keyword sentiment for multi-word phrases | Re-analyze independently via model | Phrases carry enough context for reliable model inference |
| 5 | Qualitative → numeric conversion | Weighted probability distribution method | Preserves sentiment gradient; continuous and normalizable |
| 6 | Sarcasm handling in v1 | Accepted limitation; confidence score serves as transparency signal | Model is reliable for standard cases; sarcasm tuning is post-v1 |
| 7 | 60/40 composite weight | Fixed at 60% quantitative / 40% qualitative | Open-ended responses are supplementary, not primary evaluation signals |
| 8 | Parallel batch processing | Sequential in v1 | Reduces complexity and avoids intermediate result race conditions |
