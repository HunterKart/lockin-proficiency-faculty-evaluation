from __future__ import annotations

import hashlib
import re
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Any

from sqlalchemy import select

from app.models.evaluations import (
    EvaluationSubmission,
    EvaluationSubmissionItem,
    EvaluationTask,
    IntendedEvaluator,
    QuestionType,
)
from app.schemas.evaluations.execution import (
    EvaluationDraftResponseInput,
    EvaluationQuestionIssue,
    EvaluationTemplateSnapshot,
    EvaluationTriggeredRule,
    EvaluationValidationSummary,
)
from app.services.evaluations.base import BaseEvaluationService
from app.services.evaluations.integrity import (
    normalize_execution_datetime,
    normalize_optional_execution_datetime,
)

RULE_TOO_FAST_COMPLETION = 'too_fast_completion'
RULE_STRAIGHT_LINING = 'straight_lining'
RULE_GIBBERISH = 'gibberish'
RULE_PROFANITY = 'profanity'
RULE_SYMBOLS_ONLY = 'symbols_only'
RULE_LOW_INFORMATION = 'low_information'
RULE_EXACT_DUPLICATE = 'exact_duplicate'
RULE_HIGH_SIMILARITY = 'high_similarity'
RULE_REPEATED_PATTERN = 'repeated_pattern'

QUESTION_ISSUE_MEANINGFUL = 'meaningful_feedback_required'
QUESTION_ISSUE_INVALID = 'invalid_text_detected'
QUESTION_ISSUE_SYMBOLS_ONLY = 'avoid_symbols_only'
QUESTION_ISSUE_PROFANITY = 'inappropriate_language_warning'
QUESTION_ISSUE_GENERIC = 'generic_response_warning'

SUBMISSION_FLAG_TOO_FAST = 'TOO_FAST_COMPLETION'
SUBMISSION_FLAG_STRAIGHT_LINING = 'STRAIGHT_LINING_DETECTED'
SUBMISSION_FLAG_SUSPICIOUS = 'SUSPICIOUS_RESPONSE_DETECTED'

RESPONSE_FLAG_GIBBERISH = 'GIBBERISH_DETECTED'
RESPONSE_FLAG_PROFANITY = 'PROFANITY_DETECTED'
RESPONSE_FLAG_SYMBOLS_ONLY = 'SYMBOLS_ONLY_DETECTED'
RESPONSE_FLAG_LOW_INFORMATION = 'LOW_INFORMATION_DETECTED'
RESPONSE_FLAG_EXACT_DUPLICATE = 'EXACT_DUPLICATE'
RESPONSE_FLAG_HIGH_SIMILARITY = 'HIGH_SIMILARITY'

SYMBOL_REPLACEMENTS = str.maketrans({'@': 'a', '0': 'o', '$': 's', '1': 'i'})
AMBIGUOUS_AT_SYMBOL_REPLACEMENTS = str.maketrans({'@': 'u', '0': 'o', '$': 's', '1': 'i'})
KEYBOARD_PATTERNS = (
    'qwerty',
    'asdf',
    'asdfgh',
    'zxcv',
    'zxcvbn',
    'qwer',
    'poiuy',
    'lkjh',
)
TOKEN_PATTERN = re.compile(r"[a-z]+(?:'[a-z]+)?")
NON_SPACE_PATTERN = re.compile(r'\S')
REPEATED_CHARACTER_PATTERN = re.compile(r'(.)\1{3,}')
SPACE_PATTERN = re.compile(r'\s+')
PUNCTUATION_PATTERN = re.compile(r'[^a-z0-9\s]+')
SENTENCE_SPLIT_PATTERN = re.compile(r'[.!?]+')
PROFANITY_NON_LETTER_PATTERN = re.compile(r'[^a-z]+')

COMMON_WORDS = {
    'a',
    'about',
    'after',
    'all',
    'always',
    'an',
    'and',
    'applied',
    'approach',
    'are',
    'as',
    'at',
    'be',
    'because',
    'before',
    'better',
    'but',
    'by',
    'can',
    'class',
    'clear',
    'coaching',
    'concepts',
    'consistent',
    'continue',
    'course',
    'difficult',
    'during',
    'effective',
    'engaging',
    'example',
    'examples',
    'explained',
    'feedback',
    'for',
    'from',
    'gave',
    'good',
    'great',
    'guided',
    'has',
    'helped',
    'helpful',
    'i',
    'improve',
    'improved',
    'in',
    'instructor',
    'is',
    'it',
    'kept',
    'learning',
    'made',
    'material',
    'more',
    'most',
    'my',
    'needs',
    'of',
    'on',
    'organized',
    'our',
    'pace',
    'pacing',
    'patient',
    'practical',
    'practice',
    'prepared',
    'provided',
    'questions',
    'really',
    'response',
    'support',
    'supportive',
    'teaching',
    'teacher',
    'term',
    'than',
    'that',
    'the',
    'their',
    'them',
    'they',
    'this',
    'through',
    'timely',
    'to',
    'understand',
    'use',
    'used',
    'very',
    'was',
    'well',
    'were',
    'what',
    'when',
    'with',
    'explains',
    'okay',
    'fine',
    'classes',
    'clearly',
}

GENERIC_FEEDBACK_TOKENS = {
    'and',
    'class',
    'classes',
    'explains',
    'fine',
    'good',
    'great',
    'instructor',
    'is',
    'nice',
    'okay',
    'ok',
    'teacher',
    'the',
    'well',
}


@dataclass(slots=True)
class _NormalizedTextVariants:
    original_text: str
    general_text: str
    profanity_text: str
    similarity_text: str
    tokens: list[str]
    alphabetic_character_count: int
    non_space_character_count: int
    symbol_character_count: int
    digit_character_count: int
    dictionary_ratio: float
    repeated_patterns: bool
    keyboard_patterns: bool
    no_sentence_structure: bool


@dataclass(slots=True)
class _HistoricalResponseCandidate:
    faculty_id: int
    similarity_text: str
    general_text: str


@dataclass(slots=True)
class SubmissionValidationArtifacts:
    summary: EvaluationValidationSummary
    question_metadata: dict[int, dict[str, Any]]
    legacy_nudges: dict[str, Any] | None


class SubmissionValidationService(BaseEvaluationService):
    async def evaluate_submission(
        self,
        *,
        task: EvaluationTask,
        template: EvaluationTemplateSnapshot,
        responses: list[EvaluationDraftResponseInput],
        started_at,
        submitted_at,
    ) -> SubmissionValidationArtifacts:
        validated_at = normalize_execution_datetime(submitted_at)
        response_by_question = {response.question_id: response for response in responses}
        open_questions = [
            question
            for question in sorted(template.questions, key=lambda item: item.order_index)
            if question.type == QuestionType.OPEN_ENDED.value
            and question.id in response_by_question
        ]
        open_texts = {
            question.id: self._normalize_text_variants(
                response_by_question[question.id].text_value or '',
            )
            for question in open_questions
        }

        previous_candidates: list[_HistoricalResponseCandidate] = []
        if task.evaluator_role is IntendedEvaluator.STUDENT and open_questions:
            previous_candidates = await self._load_similarity_candidates(task=task)

        triggered_rules: list[EvaluationTriggeredRule] = []
        question_issues: dict[int, list[EvaluationQuestionIssue]] = defaultdict(list)
        question_rule_map: dict[int, list[EvaluationTriggeredRule]] = defaultdict(list)

        fast_completion_rule = self._detect_fast_completion(
            template=template,
            responses=responses,
            started_at=started_at,
            submitted_at=submitted_at,
        )
        if fast_completion_rule is not None:
            triggered_rules.append(fast_completion_rule)

        straight_lining_rule = self._detect_straight_lining(
            template=template,
            responses=responses,
        )
        if straight_lining_rule is not None:
            triggered_rules.append(straight_lining_rule)

        for question in open_questions:
            text_variants = open_texts[question.id]
            response_rules = self._detect_response_rules(
                question_id=question.id,
                text_variants=text_variants,
                previous_candidates=previous_candidates,
            )
            for rule in response_rules:
                triggered_rules.append(rule)
                question_rule_map[question.id].append(rule)
                question_issue = self._build_question_issue(rule)
                if question_issue is not None:
                    question_issues[question.id].append(question_issue)

        total_score = sum(rule.score for rule in triggered_rules if rule.action != 'log')
        outcome = self._determine_outcome(triggered_rules=triggered_rules, total_score=total_score)
        submission_flags = self._build_submission_flags(triggered_rules=triggered_rules)
        summary = EvaluationValidationSummary(
            outcome=outcome,
            total_score=total_score,
            submission_flags=submission_flags,
            triggered_rules=triggered_rules,
            question_issues=dict(question_issues),
            validated_at=validated_at,
        )

        question_metadata: dict[int, dict[str, Any]] = {}
        for question in open_questions:
            text_variants = open_texts[question.id]
            rules = question_rule_map.get(question.id, [])
            question_metadata[question.id] = self._build_question_metadata(
                question_id=question.id,
                rules=rules,
                text_variants=text_variants,
                validated_at=validated_at,
            )

        return SubmissionValidationArtifacts(
            summary=summary,
            question_metadata=question_metadata,
            legacy_nudges=self._build_legacy_nudges(triggered_rules=triggered_rules),
        )

    async def _load_similarity_candidates(
        self,
        *,
        task: EvaluationTask,
    ) -> list[_HistoricalResponseCandidate]:
        rows = await self.session.execute(
            select(EvaluationSubmission.faculty_id, EvaluationSubmissionItem.text_value)
            .join(
                EvaluationSubmissionItem,
                EvaluationSubmission.id == EvaluationSubmissionItem.submission_id,
            )
            .where(
                EvaluationSubmission.period_id == task.period_id,
                EvaluationSubmission.evaluator_id == task.evaluator_id,
                EvaluationSubmission.evaluator_role == task.evaluator_role,
                EvaluationSubmission.faculty_id != task.faculty_id,
                EvaluationSubmissionItem.response_type == QuestionType.OPEN_ENDED,
                EvaluationSubmissionItem.text_value.is_not(None),
            )
        )
        candidates: list[_HistoricalResponseCandidate] = []
        for faculty_id, text_value in rows:
            if not text_value:
                continue
            normalized = self._normalize_text_variants(text_value)
            if not normalized.similarity_text:
                continue
            candidates.append(
                _HistoricalResponseCandidate(
                    faculty_id=int(faculty_id),
                    similarity_text=normalized.similarity_text,
                    general_text=normalized.general_text,
                )
            )
        return candidates

    def _detect_fast_completion(
        self,
        *,
        template: EvaluationTemplateSnapshot,
        responses: list[EvaluationDraftResponseInput],
        started_at,
        submitted_at,
    ) -> EvaluationTriggeredRule | None:
        normalized_started_at = normalize_optional_execution_datetime(started_at)
        normalized_submitted_at = normalize_execution_datetime(submitted_at)
        if normalized_started_at is None:
            return None
        if normalized_started_at >= normalized_submitted_at:
            return None
        threshold_seconds = self.settings.evaluation_validation_min_completion_seconds
        elapsed_seconds = max(
            0,
            int((normalized_submitted_at - normalized_started_at).total_seconds()),
        )
        if elapsed_seconds >= threshold_seconds:
            return None
        return self._build_rule(
            code=RULE_TOO_FAST_COMPLETION,
            scope='submission',
            action='warn',
            score=2,
            override=False,
            question_id=None,
            message='This evaluation was completed much faster than expected.',
            metadata={
                'elapsed_seconds': elapsed_seconds,
                'threshold_seconds': threshold_seconds,
                'target': 'header',
            },
        )

    def _detect_straight_lining(
        self,
        *,
        template: EvaluationTemplateSnapshot,
        responses: list[EvaluationDraftResponseInput],
    ) -> EvaluationTriggeredRule | None:
        likert_questions = sorted(
            (question for question in template.questions if question.type == 'likert'),
            key=lambda question: question.order_index,
        )
        response_by_question = {response.question_id: response for response in responses}
        answered = [
            (question, int(response_by_question[question.id].likert_value))
            for question in likert_questions
            if question.id in response_by_question
            and response_by_question[question.id].likert_value is not None
        ]
        answered_values = [value for _question, value in answered]
        answered_count = len(answered_values)
        if answered_count < 4:
            return None

        distinct_rating_count = len(set(answered_values))
        dominant_share = round(max(Counter(answered_values).values()) / answered_count, 4)
        sections: dict[str, list[int]] = defaultdict(list)
        for index, (question, value) in enumerate(answered):
            section_key = (
                f'criterion-{question.criterion_id}'
                if question.criterion_id is not None
                else f'group-{question.id}-{index + 1}'
            )
            sections[section_key].append(value)
        uniform_section_keys = [
            section_key
            for section_key, section_values in sections.items()
            if len(section_values) >= 3 and len(set(section_values)) == 1
        ]
        trigger_reason: str | None = None
        if distinct_rating_count == 1:
            trigger_reason = 'global_uniform'
        elif len(uniform_section_keys) >= 2:
            trigger_reason = 'uniform_sections'
        elif distinct_rating_count <= 2 and dominant_share >= self._uniformity_threshold(
            answered_count
        ):
            trigger_reason = 'global_dominance'
        if trigger_reason is None:
            return None
        return self._build_rule(
            code=RULE_STRAIGHT_LINING,
            scope='submission',
            action='warn',
            score=2,
            override=False,
            question_id=None,
            message='Your ratings follow a very repetitive pattern.',
            metadata={
                'answered_likert_count': answered_count,
                'distinct_rating_count': distinct_rating_count,
                'dominant_share': dominant_share,
                'trigger_reason': trigger_reason,
                'uniform_section_keys': uniform_section_keys,
                'target': 'ratings',
            },
        )

    def _detect_response_rules(
        self,
        *,
        question_id: int,
        text_variants: _NormalizedTextVariants,
        previous_candidates: list[_HistoricalResponseCandidate],
    ) -> list[EvaluationTriggeredRule]:
        rules: list[EvaluationTriggeredRule] = []

        if self._is_symbols_only(text_variants):
            content_mode = (
                'numeric_only'
                if (
                    text_variants.digit_character_count > 0
                    and text_variants.symbol_character_count == 0
                )
                else 'symbols_only'
                if (
                    text_variants.symbol_character_count > 0
                    and text_variants.digit_character_count == 0
                )
                else 'symbols_or_numeric_only'
            )
            rules.append(
                self._build_rule(
                    code=RULE_SYMBOLS_ONLY,
                    scope='response',
                    action='block',
                    score=4,
                    override=True,
                    question_id=question_id,
                    message='Responses made only of symbols or numbers are not allowed.',
                    metadata={
                        'content_mode': content_mode,
                        'symbol_ratio': self._symbol_ratio(text_variants),
                    },
                )
            )
            return rules

        gibberish_rule = self._detect_gibberish(
            question_id=question_id, text_variants=text_variants
        )
        if gibberish_rule is not None:
            rules.append(gibberish_rule)

        profanity_rule = self._detect_profanity(
            question_id=question_id, text_variants=text_variants
        )
        if profanity_rule is not None:
            rules.append(profanity_rule)

        low_information_rule = self._detect_low_information(
            question_id=question_id,
            text_variants=text_variants,
        )
        if low_information_rule is not None:
            rules.append(low_information_rule)

        similarity_rules = self._detect_similarity(
            question_id=question_id,
            text_variants=text_variants,
            previous_candidates=previous_candidates,
        )
        rules.extend(similarity_rules)
        return rules

    def _detect_gibberish(
        self,
        *,
        question_id: int,
        text_variants: _NormalizedTextVariants,
    ) -> EvaluationTriggeredRule | None:
        symbol_ratio = self._symbol_ratio(text_variants)
        mixed_symbol_noise_threshold = min(
            self.settings.evaluation_validation_symbol_ratio_threshold,
            0.3,
        )
        noisy_token_present = self._has_noisy_token(text_variants.tokens)
        low_dictionary_ratio = (
            text_variants.dictionary_ratio
            < self.settings.evaluation_validation_word_ratio_threshold
        )
        repeated_patterns = text_variants.repeated_patterns
        keyboard_patterns = text_variants.keyboard_patterns
        no_sentence_structure = text_variants.no_sentence_structure
        mixed_quality_content = (
            noisy_token_present
            and len(text_variants.tokens) >= 4
            and text_variants.dictionary_ratio
            >= max(
                self.settings.evaluation_validation_word_ratio_threshold,
                0.4,
            )
        )
        symbol_heavy_noise = (
            text_variants.alphabetic_character_count > 0
            and symbol_ratio >= mixed_symbol_noise_threshold
            and low_dictionary_ratio
            and (repeated_patterns or len(text_variants.tokens) <= 2 or keyboard_patterns)
        )
        unreadable_text = (
            keyboard_patterns
            or (low_dictionary_ratio and repeated_patterns)
            or (low_dictionary_ratio and no_sentence_structure)
            or symbol_heavy_noise
        )
        if not unreadable_text and not mixed_quality_content:
            return None
        classification = 'block' if unreadable_text and not mixed_quality_content else 'warn'
        return self._build_rule(
            code=RULE_GIBBERISH,
            scope='response',
            action='block' if classification == 'block' else 'warn',
            score=4 if classification == 'block' else 2,
            override=classification == 'block',
            question_id=question_id,
            message='Please replace this response with clear, meaningful feedback.',
            metadata={
                'classification': classification,
                'unreadable_text': unreadable_text,
                'mixed_quality_content': mixed_quality_content,
                'low_dictionary_ratio': low_dictionary_ratio,
                'dictionary_ratio': round(text_variants.dictionary_ratio, 4),
                'symbol_ratio': symbol_ratio,
                'mixed_symbol_noise_threshold': mixed_symbol_noise_threshold,
                'noisy_token_present': noisy_token_present,
                'repeated_patterns': repeated_patterns,
                'keyboard_patterns': keyboard_patterns,
                'no_sentence_structure': no_sentence_structure,
                'symbol_heavy_noise': symbol_heavy_noise,
            },
        )

    def _detect_profanity(
        self,
        *,
        question_id: int,
        text_variants: _NormalizedTextVariants,
    ) -> EvaluationTriggeredRule | None:
        profanity_texts = self._profanity_text_candidates(text_variants)
        matches = sorted(
            {
                term
                for term in (
                    *self.settings.evaluation_validation_mild_profanity_terms,
                    *self.settings.evaluation_validation_severe_profanity_terms,
                )
                if term
                and any(
                    self._contains_masked_profanity(profanity_text, term)
                    for profanity_text in profanity_texts
                )
            }
        )
        if not matches:
            return None
        return self._build_rule(
            code=RULE_PROFANITY,
            scope='response',
            action='block',
            score=3,
            override=True,
            question_id=question_id,
            message='Please remove inappropriate language before submitting.',
            metadata={
                'severity': 'block',
                'matches': matches,
            },
        )

    def _profanity_text_candidates(self, text_variants: _NormalizedTextVariants) -> tuple[str, ...]:
        return (
            text_variants.profanity_text,
            text_variants.general_text.translate(AMBIGUOUS_AT_SYMBOL_REPLACEMENTS),
        )

    def _contains_masked_profanity(self, text: str, term: str) -> bool:
        normalized_term = PROFANITY_NON_LETTER_PATTERN.sub('', term.lower())
        if len(normalized_term) < 3:
            return False

        patterns = [self._build_profanity_pattern(normalized_term)]
        if len(normalized_term) >= 4:
            patterns.extend(
                self._build_profanity_pattern(
                    normalized_term[:index] + normalized_term[index + 1 :]
                )
                for index in range(1, len(normalized_term) - 1)
            )

        return any(re.search(pattern, text) for pattern in patterns)

    def _build_profanity_pattern(self, normalized_term: str) -> str:
        return r'[\W_]*'.join(re.escape(character) for character in normalized_term)

    def _detect_low_information(
        self,
        *,
        question_id: int,
        text_variants: _NormalizedTextVariants,
    ) -> EvaluationTriggeredRule | None:
        general_text = text_variants.general_text
        tokens = text_variants.tokens
        token_counts = Counter(tokens)
        unique_token_count = len(set(tokens))
        repeated_sentence = self._has_repeated_sentence(general_text)
        # Avoid false positives from repeated short function words (e.g. "is", "the").
        repeated_short_token = any(
            count >= 3 and len(token) <= 3 and token not in COMMON_WORDS
            for token, count in token_counts.items()
        )
        repetitive_token_pattern = len(tokens) >= 6 and (
            unique_token_count <= max(2, len(tokens) // 4)
            or max(token_counts.values(), default=0) / len(tokens) >= 0.5
        )
        generic_feedback = self._is_generic_feedback(
            tokens=tokens,
            dictionary_ratio=text_variants.dictionary_ratio,
        )
        normalized_low_information_phrases = {
            self._normalize_text_variants(phrase).general_text
            for phrase in self.settings.evaluation_validation_low_information_phrases
            if phrase
        }
        matches_phrase = general_text in normalized_low_information_phrases
        low_information = (
            matches_phrase
            or (len(tokens) >= 3 and unique_token_count <= 2)
            or repeated_short_token
            or repetitive_token_pattern
            or repeated_sentence
            or generic_feedback
        )
        if not low_information:
            return None
        if generic_feedback:
            classification_reason = 'generic_feedback'
        elif repeated_sentence or repetitive_token_pattern or repeated_short_token:
            classification_reason = 'repetitive_content'
        else:
            classification_reason = 'low_information'
        return self._build_rule(
            code=RULE_LOW_INFORMATION,
            scope='response',
            action='warn',
            score=2,
            override=False,
            question_id=question_id,
            message='Please provide more specific, meaningful feedback.',
            metadata={
                'matches_phrase': matches_phrase,
                'token_count': len(tokens),
                'unique_token_count': unique_token_count,
                'repeated_short_token': repeated_short_token,
                'repeated_sentence': repeated_sentence,
                'repetitive_token_pattern': repetitive_token_pattern,
                'generic_feedback': generic_feedback,
                'classification_reason': classification_reason,
            },
        )

    def _detect_similarity(
        self,
        *,
        question_id: int,
        text_variants: _NormalizedTextVariants,
        previous_candidates: list[_HistoricalResponseCandidate],
    ) -> list[EvaluationTriggeredRule]:
        if not previous_candidates or not text_variants.similarity_text:
            return []

        exact_matches = [
            candidate
            for candidate in previous_candidates
            if candidate.similarity_text == text_variants.similarity_text
        ]
        if exact_matches:
            rules = [
                self._build_rule(
                    code=RULE_EXACT_DUPLICATE,
                    scope='response',
                    action='warn',
                    score=2,
                    override=False,
                    question_id=question_id,
                    message=(
                        'This response matches feedback you already used for another faculty '
                        'evaluation in this period.'
                    ),
                    metadata={
                        'matched_faculty_ids': sorted(
                            {candidate.faculty_id for candidate in exact_matches}
                        ),
                    },
                )
            ]
            repeated_pattern_rule = self._build_repeated_pattern_rule(
                question_id=question_id,
                matched_faculty_ids={candidate.faculty_id for candidate in exact_matches},
            )
            if repeated_pattern_rule is not None:
                rules.append(repeated_pattern_rule)
            return rules

        scored_matches = [
            (
                candidate,
                SequenceMatcher(
                    None,
                    text_variants.similarity_text,
                    candidate.similarity_text,
                ).ratio(),
            )
            for candidate in previous_candidates
        ]
        high_similarity_matches = [
            (candidate, ratio)
            for candidate, ratio in scored_matches
            if ratio >= self.settings.evaluation_validation_similarity_threshold
        ]
        if not high_similarity_matches:
            return []
        best_candidate, best_ratio = max(high_similarity_matches, key=lambda item: item[1])
        rules = [
            self._build_rule(
                code=RULE_HIGH_SIMILARITY,
                scope='response',
                action='warn',
                score=1,
                override=False,
                question_id=question_id,
                message=(
                    'This response is very similar to feedback you already used for another '
                    'faculty evaluation in this period.'
                ),
                metadata={
                    'matched_faculty_ids': sorted(
                        {candidate.faculty_id for candidate, _ratio in high_similarity_matches}
                    ),
                    'similarity_ratio': round(best_ratio, 4),
                    'best_match_faculty_id': best_candidate.faculty_id,
                },
            )
        ]
        repeated_pattern_rule = self._build_repeated_pattern_rule(
            question_id=question_id,
            matched_faculty_ids={
                candidate.faculty_id for candidate, _ratio in high_similarity_matches
            },
        )
        if repeated_pattern_rule is not None:
            rules.append(repeated_pattern_rule)
        return rules

    def _build_repeated_pattern_rule(
        self,
        *,
        question_id: int,
        matched_faculty_ids: set[int],
    ) -> EvaluationTriggeredRule | None:
        if len(matched_faculty_ids) < 2:
            return None
        return self._build_rule(
            code=RULE_REPEATED_PATTERN,
            scope='response',
            action='log',
            score=0,
            override=False,
            question_id=question_id,
            message='This response repeats the same pattern across multiple faculty evaluations.',
            metadata={
                'matched_faculty_ids': sorted(matched_faculty_ids),
                'matched_faculty_count': len(matched_faculty_ids) + 1,
            },
        )

    def _build_question_issue(
        self,
        rule: EvaluationTriggeredRule,
    ) -> EvaluationQuestionIssue | None:
        if rule.question_id is None or rule.action == 'log':
            return None
        if rule.code == RULE_SYMBOLS_ONLY:
            return EvaluationQuestionIssue(
                code=QUESTION_ISSUE_SYMBOLS_ONLY,
                message='Avoid using symbols or numbers only. Please enter meaningful text.',
                severity='block',
                rule_code=rule.code,
            )
        if rule.code == RULE_GIBBERISH:
            return EvaluationQuestionIssue(
                code=QUESTION_ISSUE_INVALID,
                message=(
                    'Invalid or meaningless text was detected. Please rewrite this response '
                    'clearly.'
                ),
                severity='block' if rule.action == 'block' else 'warn',
                rule_code=rule.code,
            )
        if rule.code == RULE_PROFANITY:
            return EvaluationQuestionIssue(
                code=QUESTION_ISSUE_PROFANITY,
                message='Please remove inappropriate language from this response.',
                severity='block',
                rule_code=rule.code,
            )
        if rule.code == RULE_LOW_INFORMATION:
            return EvaluationQuestionIssue(
                code=QUESTION_ISSUE_GENERIC,
                message=(
                    'Generic or repetitive feedback is not very helpful. '
                    'Please add specific details.'
                ),
                severity='warn',
                rule_code=rule.code,
            )
        if rule.code in {RULE_EXACT_DUPLICATE, RULE_HIGH_SIMILARITY}:
            return EvaluationQuestionIssue(
                code=QUESTION_ISSUE_MEANINGFUL,
                message=(
                    'This answer is too similar to a previous response. Please make it '
                    'specific to this faculty.'
                ),
                severity='warn',
                rule_code=rule.code,
            )
        return None

    def _build_question_metadata(
        self,
        *,
        question_id: int,
        rules: list[EvaluationTriggeredRule],
        text_variants: _NormalizedTextVariants,
        validated_at,
    ) -> dict[str, Any]:
        response_flags: list[str] = []
        for rule in rules:
            if rule.code == RULE_GIBBERISH:
                response_flags.append(RESPONSE_FLAG_GIBBERISH)
            elif rule.code == RULE_PROFANITY:
                response_flags.append(RESPONSE_FLAG_PROFANITY)
            elif rule.code == RULE_SYMBOLS_ONLY:
                response_flags.append(RESPONSE_FLAG_SYMBOLS_ONLY)
            elif rule.code == RULE_LOW_INFORMATION:
                response_flags.append(RESPONSE_FLAG_LOW_INFORMATION)
            elif rule.code == RULE_EXACT_DUPLICATE:
                response_flags.append(RESPONSE_FLAG_EXACT_DUPLICATE)
            elif rule.code == RULE_HIGH_SIMILARITY:
                response_flags.append(RESPONSE_FLAG_HIGH_SIMILARITY)

        total_score = sum(rule.score for rule in rules if rule.action != 'log')
        if any(rule.action == 'block' for rule in rules):
            outcome = 'block'
        elif any(rule.action == 'warn' for rule in rules):
            outcome = 'warn'
        else:
            outcome = 'allow'
        return {
            'question_id': question_id,
            'outcome': outcome,
            'score': total_score,
            'response_flags': response_flags,
            'triggered_rules': [rule.model_dump(mode='json') for rule in rules],
            'fingerprints': {
                'general_text_sha1': self._fingerprint(text_variants.general_text),
                'profanity_text_sha1': self._fingerprint(text_variants.profanity_text),
                'similarity_text_sha1': self._fingerprint(text_variants.similarity_text),
            },
            'validated_at': normalize_execution_datetime(validated_at).isoformat(),
        }

    def _build_submission_flags(
        self,
        *,
        triggered_rules: list[EvaluationTriggeredRule],
    ) -> list[str]:
        flags: list[str] = []
        rule_codes = {rule.code for rule in triggered_rules}
        if RULE_TOO_FAST_COMPLETION in rule_codes:
            flags.append(SUBMISSION_FLAG_TOO_FAST)
        if RULE_STRAIGHT_LINING in rule_codes:
            flags.append(SUBMISSION_FLAG_STRAIGHT_LINING)
        if any(rule.scope == 'response' for rule in triggered_rules):
            flags.append(SUBMISSION_FLAG_SUSPICIOUS)
        return flags

    def _determine_outcome(
        self,
        *,
        triggered_rules: list[EvaluationTriggeredRule],
        total_score: int,
    ) -> str:
        if any(rule.action == 'block' for rule in triggered_rules):
            return 'block'
        if any(rule.action == 'warn' for rule in triggered_rules):
            return 'warn'
        return 'allow'

    def _build_legacy_nudges(
        self,
        *,
        triggered_rules: list[EvaluationTriggeredRule],
    ) -> dict[str, Any] | None:
        codes: list[str] = []
        details: dict[str, Any] = {}
        for rule in triggered_rules:
            if rule.code == RULE_TOO_FAST_COMPLETION:
                codes.append('fast_completion')
                details['fast_completion'] = {
                    'elapsed_seconds': rule.metadata.get('elapsed_seconds'),
                    'threshold_seconds': rule.metadata.get('threshold_seconds'),
                }
            elif rule.code == RULE_STRAIGHT_LINING:
                codes.append('identical_ratings')
                details['identical_ratings'] = {
                    'answered_likert_count': rule.metadata.get('answered_likert_count'),
                    'distinct_rating_count': rule.metadata.get('distinct_rating_count'),
                    'dominant_share': rule.metadata.get('dominant_share'),
                    'trigger_reason': rule.metadata.get('trigger_reason'),
                    'uniform_section_keys': rule.metadata.get('uniform_section_keys', []),
                }
        if not codes:
            return None
        return {
            'version': 1,
            'codes': codes,
            'details': details,
        }

    def _build_rule(
        self,
        *,
        code: str,
        scope: str,
        action: str,
        score: int,
        override: bool,
        question_id: int | None,
        message: str,
        metadata: dict[str, Any],
    ) -> EvaluationTriggeredRule:
        return EvaluationTriggeredRule(
            code=code,
            scope=scope,
            action=action,
            score=score,
            override=override,
            question_id=question_id,
            message=message,
            acknowledgement_code=self._acknowledgement_code(code=code, question_id=question_id)
            if action == 'warn'
            else None,
            metadata=metadata,
        )

    def _normalize_text_variants(self, text_value: str) -> _NormalizedTextVariants:
        without_invisible = ''.join(
            character
            for character in unicodedata.normalize('NFKC', text_value)
            if not unicodedata.category(character).startswith('C')
        )
        lowercased = without_invisible.lower().strip()
        general_text = SPACE_PATTERN.sub(' ', lowercased).strip()
        profanity_text = general_text.translate(SYMBOL_REPLACEMENTS)
        similarity_text = PUNCTUATION_PATTERN.sub(' ', general_text)
        similarity_text = SPACE_PATTERN.sub(' ', similarity_text).strip()
        tokens = TOKEN_PATTERN.findall(general_text)
        alphabetic_character_count = sum(character.isalpha() for character in general_text)
        non_space_characters = NON_SPACE_PATTERN.findall(general_text)
        digit_character_count = sum(character.isdigit() for character in non_space_characters)
        symbol_character_count = sum(
            not character.isalpha() and not character.isdigit()
            for character in non_space_characters
        )
        dictionary_matches = sum(token in COMMON_WORDS for token in tokens)
        dictionary_ratio = dictionary_matches / len(tokens) if tokens else 0.0
        repeated_patterns = self._has_repeated_patterns(tokens=tokens, general_text=general_text)
        keyboard_patterns = any(pattern in profanity_text for pattern in KEYBOARD_PATTERNS)
        no_sentence_structure = len(tokens) >= 4 and not any(
            punctuation in general_text for punctuation in '.!?'
        )
        return _NormalizedTextVariants(
            original_text=text_value,
            general_text=general_text,
            profanity_text=profanity_text,
            similarity_text=similarity_text,
            tokens=tokens,
            alphabetic_character_count=alphabetic_character_count,
            non_space_character_count=len(non_space_characters),
            symbol_character_count=symbol_character_count,
            digit_character_count=digit_character_count,
            dictionary_ratio=dictionary_ratio,
            repeated_patterns=repeated_patterns,
            keyboard_patterns=keyboard_patterns,
            no_sentence_structure=no_sentence_structure,
        )

    def _has_repeated_patterns(self, *, tokens: list[str], general_text: str) -> bool:
        if REPEATED_CHARACTER_PATTERN.search(general_text):
            return True
        for token in tokens:
            if len(token) < 12:
                continue
            unique_character_ratio = len(set(token)) / len(token)
            if unique_character_ratio <= 0.35:
                return True
        token_counter = Counter(tokens)
        return any(count >= 3 for count in token_counter.values())

    def _has_noisy_token(self, tokens: list[str]) -> bool:
        for token in tokens:
            if len(token) < 10:
                continue
            unique_character_ratio = len(set(token)) / len(token)
            if unique_character_ratio <= 0.45:
                return True
        return False

    def _has_repeated_sentence(self, general_text: str) -> bool:
        sentence_parts = [
            sentence.strip()
            for sentence in SENTENCE_SPLIT_PATTERN.split(general_text)
            if sentence.strip()
        ]
        return len(sentence_parts) >= 2 and len(set(sentence_parts)) == 1

    def _is_generic_feedback(self, *, tokens: list[str], dictionary_ratio: float) -> bool:
        if not 4 <= len(tokens) <= 10:
            return False
        if dictionary_ratio < 0.6:
            return False
        return set(tokens).issubset(GENERIC_FEEDBACK_TOKENS)

    def _is_symbols_only(self, text_variants: _NormalizedTextVariants) -> bool:
        if text_variants.alphabetic_character_count > 0:
            return False
        return (
            self._symbol_ratio(text_variants)
            >= self.settings.evaluation_validation_symbol_ratio_threshold
        )

    def _symbol_ratio(self, text_variants: _NormalizedTextVariants) -> float:
        if text_variants.non_space_character_count == 0:
            return 0.0
        return round(
            (text_variants.symbol_character_count + text_variants.digit_character_count)
            / text_variants.non_space_character_count,
            4,
        )

    def _uniformity_threshold(self, answered_count: int) -> float:
        if answered_count <= 9:
            return self.settings.evaluation_validation_uniformity_threshold_short
        if answered_count <= 19:
            return self.settings.evaluation_validation_uniformity_threshold_medium
        return self.settings.evaluation_validation_uniformity_threshold_long

    def _fingerprint(self, value: str) -> str | None:
        if not value:
            return None
        return hashlib.sha1(value.encode('utf-8'), usedforsecurity=False).hexdigest()

    def _acknowledgement_code(self, *, code: str, question_id: int | None) -> str:
        if question_id is None:
            return code
        return f'{code}:{question_id}'


def acknowledged_warning_codes(validation: EvaluationValidationSummary) -> list[str]:
    return sorted(
        rule.acknowledgement_code
        for rule in validation.triggered_rules
        if rule.action == 'warn' and rule.acknowledgement_code
    )


__all__ = [
    'SubmissionValidationArtifacts',
    'SubmissionValidationService',
    'acknowledged_warning_codes',
]
