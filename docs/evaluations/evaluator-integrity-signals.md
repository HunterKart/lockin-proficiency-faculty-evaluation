# Evaluator Integrity Signals

This note documents the current evaluator-side integrity nudges used during student and department-head evaluation submission.

## Current Behavior

- The evaluator form still shows soft, non-blocking warnings before submit.
- The backend now recomputes and stores the current quantitative nudges in `evaluation_submissions.nudges_triggered` during submit.
- The stored backend payload is the source of truth for future review and reporting work.
- These nudges do **not** create `evaluation_submission_flags`, do **not** set `low_confidence`, and do **not** make the submission fail.
- `rating_comment_mismatch` remains a frontend-only warning in the current implementation pass. It is shown to the evaluator, but it is not persisted in `nudges_triggered` yet.

## Stored Payload

When one or more persisted nudges trigger, `evaluation_submissions.nudges_triggered` stores this shape:

```json
{
  "version": 1,
  "codes": ["fast_completion", "identical_ratings"],
  "details": {
    "fast_completion": {
      "elapsed_seconds": 18,
      "threshold_seconds": 21
    },
    "identical_ratings": {
      "answered_likert_count": 8,
      "distinct_rating_count": 2,
      "dominant_share": 0.875,
      "trigger_reason": "global_dominance",
      "uniform_section_keys": []
    }
  }
}
```

If no persisted nudges trigger, `nudges_triggered` remains `null`.

## Fast Completion Rule

The fast-completion warning is based on the template size, not a fixed number.

Formula:

- `thresholdSeconds = clamp(15, 60, round(10 + ratingQuestionCount * 0.9 + requiredOpenQuestionCount * 7 + optionalOpenQuestionCount * 4))`

Notes:

- `ratingQuestionCount` uses all Likert questions in the template.
- `requiredOpenQuestionCount` uses all required open-ended questions in the template.
- `optionalOpenQuestionCount` uses all optional open-ended questions in the template.
- The backend compares that threshold with elapsed wall-clock seconds from persisted `task.started_at` to server-side `submitted_at`.

Examples:

- `1` Likert and no open-ended questions resolves to the `15` second minimum.
- `4` Likert and `1` required open-ended question resolves to `21` seconds.
- Very large templates clamp at the `60` second maximum.

## Repetitive Rating Rule

The stored `identical_ratings` code now means a very repetitive rating pattern, not only the literal “every rating is exactly the same” case.

Rule:

- Skip the warning entirely when answered Likert count is below `6`.
- For `6-9` answered Likert items, warn only when:
  - `dominantShare >= 0.90`
  - `distinctRatingCount <= 2`
- For `10-19` answered Likert items, warn only when:
  - `dominantShare >= 0.85`
  - `distinctRatingCount <= 2`
- For `20+` answered Likert items, warn only when:
  - `dominantShare >= 0.80`
  - `distinctRatingCount <= 2`
- Also warn when at least `2` Likert sections both:
  - have at least `3` answered questions
  - use one score for the whole section

`uniform_section_keys` uses the evaluator form’s section keys, such as `criterion-2`, so future review tooling can trace which sections matched the section-level rule.

## Follow-Up Scope

- Future flagged-evaluation work can build on `nudges_triggered` without changing this payload version.
- A future pass can decide whether `rating_comment_mismatch` should also be recomputed and persisted on the backend.
- Admin review pages are still not backed by a real persisted flagged-evaluation module in the current implementation.
