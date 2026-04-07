from __future__ import annotations

import math
from collections import Counter
from datetime import datetime
from typing import Any

from app.core.timezone import PREFERRED_TIMEZONE, ensure_timezone
from app.schemas.evaluations.execution import (
    EvaluationDraftResponseInput,
    EvaluationQuestionSnapshot,
    EvaluationTemplateSnapshot,
)

LIKERT_QUESTION_TYPE = 'likert'
OPEN_ENDED_QUESTION_TYPE = 'open_ended'
MIN_FAST_COMPLETION_SECONDS = 30
MAX_FAST_COMPLETION_SECONDS = 60


def normalize_execution_datetime(value: datetime) -> datetime:
    """Normalize evaluation execution timestamps into Manila time.

    Evaluation execution timestamps originate from browser ISO payloads and backend-generated
    `now()` values. If a database driver returns one of those instants without tzinfo, treat it as
    UTC before converting it to the application's preferred timezone.
    """

    return ensure_timezone(value, target=PREFERRED_TIMEZONE)


def normalize_optional_execution_datetime(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return normalize_execution_datetime(value)


def compute_fast_completion_threshold_seconds(
    *,
    rating_question_count: int,
    required_open_question_count: int,
    optional_open_question_count: int,
    minimum_seconds: int = MIN_FAST_COMPLETION_SECONDS,
    maximum_seconds: int = MAX_FAST_COMPLETION_SECONDS,
) -> int:
    threshold = 10 + rating_question_count * 0.9
    threshold += required_open_question_count * 7
    threshold += optional_open_question_count * 4
    rounded_threshold = int(math.floor(threshold + 0.5))
    return max(
        minimum_seconds,
        min(maximum_seconds, rounded_threshold),
    )


def detect_submission_nudges(
    *,
    template: EvaluationTemplateSnapshot,
    responses: list[EvaluationDraftResponseInput],
    started_at: datetime | None,
    submitted_at: datetime,
) -> dict[str, Any] | None:
    normalized_started_at = normalize_optional_execution_datetime(started_at)
    normalized_submitted_at = normalize_execution_datetime(submitted_at)
    likert_questions = sorted(
        (question for question in template.questions if question.type == LIKERT_QUESTION_TYPE),
        key=lambda question: question.order_index,
    )
    response_by_question = {response.question_id: response for response in responses}
    codes: list[str] = []
    details: dict[str, Any] = {}

    rating_question_count = len(likert_questions)
    required_open_question_count = sum(
        1
        for question in template.questions
        if question.type == OPEN_ENDED_QUESTION_TYPE and question.is_required
    )
    optional_open_question_count = sum(
        1
        for question in template.questions
        if question.type == OPEN_ENDED_QUESTION_TYPE and not question.is_required
    )
    fast_completion_threshold_seconds = compute_fast_completion_threshold_seconds(
        rating_question_count=rating_question_count,
        required_open_question_count=required_open_question_count,
        optional_open_question_count=optional_open_question_count,
    )
    elapsed_seconds = max(
        0,
        int(
            (
                normalized_submitted_at - (normalized_started_at or normalized_submitted_at)
            ).total_seconds()
        ),
    )
    if elapsed_seconds < fast_completion_threshold_seconds:
        codes.append('fast_completion')
        details['fast_completion'] = {
            'elapsed_seconds': elapsed_seconds,
            'threshold_seconds': fast_completion_threshold_seconds,
        }

    answered_likert = [
        (question, response_by_question[question.id].likert_value)
        for question in likert_questions
        if question.id in response_by_question
        and response_by_question[question.id].likert_value is not None
    ]
    repetitive_ratings_detail = _detect_repetitive_ratings(
        answered_likert,
        likert_questions=likert_questions,
    )
    if repetitive_ratings_detail is not None:
        codes.append('identical_ratings')
        details['identical_ratings'] = repetitive_ratings_detail

    if not codes:
        return None

    return {
        'version': 1,
        'codes': codes,
        'details': details,
    }


def _detect_repetitive_ratings(
    answered_likert: list[tuple[EvaluationQuestionSnapshot, int | None]],
    *,
    likert_questions: list[EvaluationQuestionSnapshot],
) -> dict[str, Any] | None:
    answered_values = [int(value) for _question, value in answered_likert if value is not None]
    answered_likert_count = len(answered_values)
    if answered_likert_count < 4:
        return None

    distinct_rating_count = len(set(answered_values))
    rating_frequency = Counter(answered_values)
    dominant_frequency = max(rating_frequency.values())
    dominant_share = round(dominant_frequency / answered_likert_count, 4)

    section_values: dict[str, list[int]] = {}
    section_order: list[str] = []
    answered_value_by_question = {
        question.id: int(value) for question, value in answered_likert if value is not None
    }
    for index, question in enumerate(likert_questions):
        value = answered_value_by_question.get(question.id)
        if value is None:
            continue
        section_key = _likert_section_key(question, index)
        if section_key not in section_values:
            section_values[section_key] = []
            section_order.append(section_key)
        section_values[section_key].append(value)

    uniform_section_keys = [
        section_key
        for section_key in section_order
        if len(section_values[section_key]) >= 3 and len(set(section_values[section_key])) == 1
    ]

    trigger_reason: str | None = None
    if distinct_rating_count == 1:
        trigger_reason = 'global_uniform'
    elif len(uniform_section_keys) >= 2:
        trigger_reason = 'uniform_sections'
    elif distinct_rating_count <= 2 and dominant_share >= _dominance_threshold(
        answered_likert_count
    ):
        trigger_reason = 'global_dominance'

    if trigger_reason is None:
        return None

    return {
        'answered_likert_count': answered_likert_count,
        'distinct_rating_count': distinct_rating_count,
        'dominant_share': dominant_share,
        'trigger_reason': trigger_reason,
        'uniform_section_keys': uniform_section_keys,
    }


def _dominance_threshold(answered_likert_count: int) -> float:
    if answered_likert_count <= 9:
        return 0.9
    if answered_likert_count <= 19:
        return 0.85
    return 0.8


def _likert_section_key(question: EvaluationQuestionSnapshot, index: int) -> str:
    if question.criterion_id is not None:
        return f'criterion-{question.criterion_id}'
    return f'group-{question.id}-{index + 1}'
