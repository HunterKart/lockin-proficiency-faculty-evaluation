# Evaluator Suspicious-Response Validation

This note documents the current shipped suspicious-response validation flow used during student and department-head evaluation submission.

## Submit Outcomes

- `allow`: the submission is persisted immediately.
- `warn`: the submission is not persisted on the first attempt. The API returns validation metadata and requires the evaluator to submit again with the exact warning acknowledgement codes returned by the server.
- `block`: the submission is rejected until the evaluator edits the flagged responses.

There is no separate flagged-evaluations page. Suspicious indicators are handled inside the Faculty Evaluation workflow and stored as metadata only.

## Validation Scope

Submission-level rules:

- `too_fast_completion`
- `straight_lining`

Open-ended response rules:

- `gibberish`
- `profanity`
- `symbols_only`
- `low_information`
- `exact_duplicate`
- `high_similarity`
- `repeated_pattern` (`log` only)

Cross-faculty similarity detection is limited to the same student, in the same evaluation period, across previously submitted faculty evaluations only. Department-head submissions do not run the cross-faculty similarity checks.

## Scoring And Overrides

- `allow`: total score `0-2`
- `warn`: total score `3-4`
- `block`: total score `5+`

Override rules always block immediately:

- `gibberish`
- `symbols_only`
- severe `profanity`

Rule scores:

- `too_fast_completion`: `warn`, score `2`
- `straight_lining`: `warn`, score `2`
- `gibberish`: `block`, score `4`, override
- mild `profanity`: `warn`, score `2`
- severe `profanity`: `block`, score `3`, override
- `symbols_only`: `block`, score `4`, override
- `low_information`: `warn`, score `2`
- `exact_duplicate`: `warn`, score `2`
- `high_similarity`: `warn`, score `1`
- `repeated_pattern`: `log`, score `0`

## Normalization

The backend owns three normalization variants:

- `general_text`: lowercase, trim, collapse whitespace, remove invisible characters
- `profanity_text`: `general_text` plus symbol substitution (`@ -> a`, `0 -> o`, `$ -> s`, `1 -> i`)
- `similarity_text`: `general_text` plus punctuation stripping for duplicate comparison

## Stored Draft Metadata

During warning and block outcomes, the latest validation snapshot is written into `evaluation_task_drafts.draft_payload`:

```json
{
  "responses": [...],
  "validation_state": {
    "version": 2,
    "outcome": "warn",
    "total_score": 4,
    "submission_flags": ["TOO_FAST_COMPLETION", "SUSPICIOUS_RESPONSE_DETECTED"],
    "triggered_rules": [...],
    "question_issues": {
      "17": [
        {
          "code": "generic_response_warning",
          "message": "Generic feedback is not very helpful. Please add specific details.",
          "severity": "warn",
          "rule_code": "low_information"
        }
      ]
    },
    "validated_at": "2026-04-07T10:00:00+08:00"
  },
  "last_validated_at": "2026-04-07T10:00:00+08:00"
}
```

Any normal draft save clears the previous validation snapshot. Successful submission deletes the draft row.

## Stored Submission Metadata

Successful submissions persist:

- `evaluation_submissions.nudges_triggered`
  - legacy compatibility projection of only `fast_completion` and `identical_ratings`
- `evaluation_submissions.validation_summary`
  - full version `2` validation summary
- `evaluation_submission_items.validation_metadata`
  - per-response metadata including `outcome`, `score`, `response_flags`, `triggered_rules`, `fingerprints`, and `validated_at`

Submission-level stored flags:

- `TOO_FAST_COMPLETION`
- `STRAIGHT_LINING_DETECTED`
- `SUSPICIOUS_RESPONSE_DETECTED`

Response-level stored flags:

- `GIBBERISH_DETECTED`
- `PROFANITY_DETECTED`
- `SYMBOLS_ONLY_DETECTED`
- `LOW_INFORMATION_DETECTED`
- `EXACT_DUPLICATE`
- `HIGH_SIMILARITY`

## Legacy Nudge Payload

`evaluation_submissions.nudges_triggered` stays in place for compatibility and still uses the version `1` shape:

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

Only the two legacy quantitative nudges are projected into this payload. Response-quality rules are stored only in `validation_summary` and `validation_metadata`.
