from __future__ import annotations

import json
import logging
from collections.abc import Mapping
from dataclasses import dataclass
from hashlib import sha256
from html import escape
from math import ceil
from time import perf_counter
from typing import Any

from pydantic import ValidationError
from sqlalchemy import func, select

from app.core.timezone import now
from app.models.evaluations_ai_suggestions import (
    AISuggestionActorRole,
    EvaluationAISuggestionRun,
)
from app.models.evaluations_ai_suggestions import (
    AISuggestionScopeMode as SavedRunScopeMode,
)
from app.models.evaluations_analysis import EvaluationAnalysisQualitativeResponse
from app.models.role import Role, RoleName
from app.models.user import User
from app.models.user_role import UserRole
from app.schemas.evaluations.ai_suggestions import (
    AISuggestionResult,
    AISuggestionSavedRunDetail,
    AISuggestionSavedRunListResponse,
    AISuggestionSavedRunPagination,
    AISuggestionSavedRunSnapshot,
    AISuggestionSavedRunStatus,
    AISuggestionSavedRunStatusFilter,
    AISuggestionSavedRunSummary,
    AISuggestionScopeMode,
    AISuggestionsSavedSuggestionRef,
    DepartmentHeadAISuggestionFacultyOption,
    DepartmentHeadAISuggestionFacultyOptionsResponse,
    DepartmentHeadAISuggestionsGenerateRequest,
    DepartmentHeadAISuggestionsGenerateResponse,
    DepartmentHeadAISuggestionsListScope,
    DepartmentHeadAISuggestionsReadinessRequest,
    DepartmentHeadAISuggestionsReadinessResponse,
    DepartmentHeadAISuggestionsScopeMetadata,
    FacultyAISuggestionsGenerateRequest,
    FacultyAISuggestionsGenerateResponse,
    FacultyAISuggestionsReadinessRequest,
    FacultyAISuggestionsReadinessResponse,
    FacultyAISuggestionsScopeMetadata,
)
from app.schemas.evaluations.analysis_results import (
    AnalysisResultEmptyReason,
    AnalysisResultEmptyState,
    AnalysisResultEvaluatorSource,
    AnalysisResultEvaluatorSourceState,
    AnalysisSubjectOption,
)
from app.services.evaluations.analysis_keyphrases import is_low_signal_keyphrase
from app.services.evaluations.analysis_results import EvaluationAnalysisResultsService
from app.services.evaluations.gemini_pool import (
    GEMINI_POOL_AI_SUGGESTIONS,
    GeminiApiKeyPool,
    should_retry_with_next_gemini_key,
)

logger = logging.getLogger(__name__)

_MAX_PROMPT_COMMENTS = 12
_MAX_COMMENT_CHARS = 280
_MAX_PAGE_SIZE = 100
_AI_SUGGESTIONS_SYSTEM_INSTRUCTION = (
    'You are an academic evaluation coach.\n'
    'Return only valid JSON.\n'
    'Produce coaching-style suggestions only.\n'
    'Focus on actionable teaching improvement.\n'
    'Ground every strength, growth area, and suggestion in recurring evidence provided.\n'
    'Do not speculate about evaluator identity.\n'
    'Do not include student names, department-head identity, or any evaluator metadata.\n'
    'Do not quote comments verbatim unless the quote is short, fully anonymized, and necessary.\n'
    'Always provide exactly 3 strengths, 3 growth_areas, and 3 suggestions.\n'
    'Each item must have non-empty title and description fields.'
)
_AI_SUGGESTIONS_RESPONSE_JSON_SCHEMA = {
    'type': 'object',
    'properties': {
        'summary': {'type': 'string', 'minLength': 1},
        'key_takeaway': {'type': 'string', 'minLength': 1},
        'confidence_percentage': {'type': 'integer', 'minimum': 0, 'maximum': 100},
        'strengths': {
            'type': 'array',
            'minItems': 3,
            'maxItems': 3,
            'items': {
                'type': 'object',
                'properties': {
                    'title': {'type': 'string', 'minLength': 1},
                    'description': {'type': 'string', 'minLength': 1},
                },
                'required': ['title', 'description'],
                'additionalProperties': False,
            },
        },
        'growth_areas': {
            'type': 'array',
            'minItems': 3,
            'maxItems': 3,
            'items': {
                'type': 'object',
                'properties': {
                    'title': {'type': 'string', 'minLength': 1},
                    'description': {'type': 'string', 'minLength': 1},
                },
                'required': ['title', 'description'],
                'additionalProperties': False,
            },
        },
        'suggestions': {
            'type': 'array',
            'minItems': 3,
            'maxItems': 3,
            'items': {
                'type': 'object',
                'properties': {
                    'title': {'type': 'string', 'minLength': 1},
                    'description': {'type': 'string', 'minLength': 1},
                },
                'required': ['title', 'description'],
                'additionalProperties': False,
            },
        },
    },
    'required': [
        'summary',
        'key_takeaway',
        'confidence_percentage',
        'strengths',
        'growth_areas',
        'suggestions',
    ],
    'additionalProperties': False,
}


def _build_gemini_client(*, api_key: str | None) -> Any:
    from google import genai

    return genai.Client(api_key=api_key)


def _build_gemini_generate_content_config() -> Any:
    from google.genai import types

    return types.GenerateContentConfig(
        systemInstruction=_AI_SUGGESTIONS_SYSTEM_INSTRUCTION,
        responseMimeType='application/json',
        responseJsonSchema=_AI_SUGGESTIONS_RESPONSE_JSON_SCHEMA,
        temperature=0.2,
    )


class AISuggestionsError(RuntimeError):
    def __init__(self, message: str, *, error_category: str) -> None:
        super().__init__(message)
        self.error_category = error_category


class AISuggestionsContractError(AISuggestionsError):
    """Raised when Gemini returns a payload outside the required JSON contract."""


class AISuggestionsRequestError(Exception):
    def __init__(
        self,
        *,
        code: str,
        message: str,
        status_code: int,
        meta: dict[str, object] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.meta = meta


class AISuggestionsExportError(RuntimeError):
    """Raised when exporting saved AI suggestions is unavailable."""


class DepartmentHeadAISuggestionsAccessError(Exception):
    def __init__(self, *, code: str, message: str, status_code: int) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


class FacultyAISuggestionsAccessError(Exception):
    def __init__(self, *, code: str, message: str, status_code: int) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


class GeminiAISuggestionsService:
    def __init__(
        self,
        *,
        api_keys: list[str] | tuple[str, ...],
        model_name: str,
        client_factory: Any | None = None,
        config_factory: Any | None = None,
    ) -> None:
        self.model_name = model_name
        self.pool_name = GEMINI_POOL_AI_SUGGESTIONS
        self._api_keys = tuple(
            key.strip() for key in api_keys if isinstance(key, str) and key.strip()
        )
        self._client_factory = client_factory or _build_gemini_client
        self._config_factory = config_factory or _build_gemini_generate_content_config
        self._clients: dict[str, Any] = {}

    @classmethod
    def from_settings(cls, *, settings: Any) -> GeminiAISuggestionsService:
        pool = GeminiApiKeyPool.from_settings(
            settings=settings,
            pool_name=GEMINI_POOL_AI_SUGGESTIONS,
        )
        model_name = getattr(settings, 'gemini_default_model', None) or 'gemini-2.5-flash-lite'
        return cls(api_keys=pool.api_keys, model_name=model_name)

    def generate(
        self,
        *,
        prompt_payload: Mapping[str, object],
        metadata: Mapping[str, object] | None = None,
    ) -> AISuggestionResult:
        if not self._api_keys:
            raise AISuggestionsError(
                'AI Suggestions Gemini API key pool is not configured.',
                error_category='missing_api_key',
            )

        contents = json.dumps(prompt_payload, ensure_ascii=True, sort_keys=True)
        last_retryable_error: Exception | None = None
        total_keys = len(self._api_keys)
        for attempt_index, api_key in enumerate(self._api_keys, start=1):
            started_at = perf_counter()
            response: Any | None = None
            try:
                response = self._get_client(api_key=api_key).models.generate_content(
                    model=self.model_name,
                    contents=contents,
                    config=self._config_factory(),
                )
                payload = self._extract_payload(response)
                result = AISuggestionResult.model_validate(payload)
            except ValidationError as exc:
                self._log_request(
                    metadata=metadata,
                    outcome='failed',
                    latency_ms=self._latency_ms(started_at),
                    response=response,
                    error_category='invalid_contract',
                    exception_type=type(exc).__name__,
                    exception_message=str(exc),
                    attempt_index=attempt_index,
                    total_keys=total_keys,
                )
                raise AISuggestionsContractError(
                    'AI Suggestions Gemini payload does not match the required response schema.',
                    error_category='invalid_contract',
                ) from exc
            except AISuggestionsError as exc:
                self._log_request(
                    metadata=metadata,
                    outcome='failed',
                    latency_ms=self._latency_ms(started_at),
                    response=response,
                    error_category=exc.error_category,
                    exception_type=type(exc).__name__,
                    exception_message=str(exc),
                    attempt_index=attempt_index,
                    total_keys=total_keys,
                )
                raise
            except Exception as exc:
                retry_next_key = attempt_index < total_keys and should_retry_with_next_gemini_key(
                    exc
                )
                self._log_request(
                    metadata=metadata,
                    outcome='failed',
                    latency_ms=self._latency_ms(started_at),
                    response=response,
                    error_category='client_error',
                    exception_type=type(exc).__name__,
                    exception_message=str(exc),
                    attempt_index=attempt_index,
                    total_keys=total_keys,
                    retry_next_key=retry_next_key,
                )
                if retry_next_key:
                    last_retryable_error = exc
                    continue
                raise AISuggestionsError(
                    'AI Suggestions generation failed.',
                    error_category='client_error',
                ) from exc

            self._log_request(
                metadata=metadata,
                outcome='success',
                latency_ms=self._latency_ms(started_at),
                response=response,
                attempt_index=attempt_index,
                total_keys=total_keys,
            )
            return result

        raise AISuggestionsError(
            'AI Suggestions generation failed.',
            error_category='client_error',
        ) from last_retryable_error

    def _get_client(self, *, api_key: str) -> Any:
        client = self._clients.get(api_key)
        if client is None:
            try:
                client = self._client_factory(api_key=api_key)
            except Exception as exc:  # pragma: no cover
                raise AISuggestionsError(
                    'AI Suggestions Gemini client initialization failed.',
                    error_category='client_initialization_failed',
                ) from exc
            self._clients[api_key] = client
        return client

    def _extract_payload(self, response: Any) -> object:
        if isinstance(getattr(response, 'parsed', None), dict):
            return response.parsed
        response_text = getattr(response, 'text', None)
        if not isinstance(response_text, str) or not response_text.strip():
            raise AISuggestionsContractError(
                'AI Suggestions Gemini response text is empty.',
                error_category='empty_response',
            )
        normalized = response_text.strip()
        if normalized.startswith('```'):
            normalized = normalized.strip('`').strip()
            if normalized.startswith('json'):
                normalized = normalized[4:].strip()
        try:
            return json.loads(normalized)
        except json.JSONDecodeError as exc:
            raise AISuggestionsContractError(
                'AI Suggestions Gemini response is not valid JSON.',
                error_category='invalid_json',
            ) from exc

    def _log_request(
        self,
        *,
        metadata: Mapping[str, object] | None,
        outcome: str,
        latency_ms: int,
        response: Any | None,
        attempt_index: int,
        total_keys: int,
        error_category: str | None = None,
        exception_type: str | None = None,
        exception_message: str | None = None,
        retry_next_key: bool = False,
    ) -> None:
        log_fields: dict[str, object] = {
            'event': 'ai_suggestions_generation',
            'pool_name': self.pool_name,
            'model_name': self.model_name,
            'attempt_count': attempt_index,
            'key_count': total_keys,
            'outcome': outcome,
            'latency_ms': latency_ms,
        }
        if metadata:
            log_fields.update(dict(metadata))
        if response is not None:
            response_id = getattr(response, 'response_id', None)
            if response_id:
                log_fields['response_id'] = response_id
            model_version = getattr(response, 'model_version', None)
            if model_version:
                log_fields['model_version'] = model_version
        if error_category:
            log_fields['error_category'] = error_category
        if exception_type:
            log_fields['exception_type'] = exception_type
        if exception_message:
            log_fields['exception_message'] = exception_message
        if retry_next_key:
            log_fields['retry_next_key'] = True
        log_method = logger.info if outcome == 'success' else logger.warning
        log_method('AI suggestions generation %s.', outcome, extra=log_fields)

    def _latency_ms(self, started_at: float) -> int:
        return int((perf_counter() - started_at) * 1000)


@dataclass(frozen=True, slots=True)
class _PromptEvidenceItem:
    prompt: str | None
    text: str
    sentiment_label: str | None
    qualitative_score: float | None
    keyphrases: list[str]


@dataclass(frozen=True, slots=True)
class AISuggestionsExportResult:
    filename: str
    content_type: str
    payload: bytes


class _BaseAISuggestionsService(EvaluationAnalysisResultsService):
    def __init__(
        self,
        *,
        session,
        settings,
        generator: GeminiAISuggestionsService | None = None,
    ) -> None:
        super().__init__(session=session, settings=settings)
        self._generator = generator or GeminiAISuggestionsService.from_settings(settings=settings)

    async def _resolve_period_meta(
        self,
        *,
        university_id: int,
        period_id: int | None,
        timeframe_id: int | None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
    ):
        selection = await self._resolve_selection_for_university(
            university_id=university_id,
            period_id=period_id,
            timeframe_id=timeframe_id,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        return self._build_selection_period_metadata(selection), selection

    def _selection_run_ids(self, *, selection) -> list[int]:
        return sorted(
            int(resolved.run.id) for resolved in selection.resolved_runs if resolved.run is not None
        )

    def _selection_anchor_run_id(self, *, selection) -> int:
        if selection.anchor.run is None:
            raise AISuggestionsRequestError(
                code='AI_SUGGESTIONS_SELECTION_UNAVAILABLE',
                message='No completed analysis run is available for the selected filters.',
                status_code=409,
            )
        return int(selection.anchor.run.id)

    def _selector_components_from_payload(
        self,
        *,
        payload,
    ) -> dict[str, object]:
        if payload.period_id is not None or payload.timeframe_id is not None:
            return {
                'selector_type': 'exact',
                'period_id': int(payload.period_id) if payload.period_id is not None else None,
                'timeframe_id': (
                    int(payload.timeframe_id) if payload.timeframe_id is not None else None
                ),
                'school_year_label': None,
                'semester': None,
                'assessment_period': None,
            }
        return {
            'selector_type': 'rollup',
            'period_id': None,
            'timeframe_id': None,
            'school_year_label': payload.school_year_label,
            'semester': payload.semester,
            'assessment_period': payload.assessment_period,
        }

    def _storage_selector_values_from_payload(
        self,
        *,
        payload,
    ) -> tuple[int | None, int | None]:
        return (
            int(payload.period_id) if payload.period_id is not None else None,
            int(payload.timeframe_id) if payload.timeframe_id is not None else None,
        )

    def _template_detail_selection_kwargs(
        self,
        *,
        payload,
        selection,
    ) -> dict[str, object]:
        if payload.period_id is not None or payload.timeframe_id is not None:
            timeframe_id = (
                int(selection.anchor.run.timeframe_id)
                if (
                    selection.anchor.run is not None
                    and selection.anchor.run.timeframe_id is not None
                )
                else None
            )
            return {
                'timeframe_id': timeframe_id,
                'school_year_label': None,
                'semester': None,
                'assessment_period': None,
            }
        return {
            'timeframe_id': None,
            'school_year_label': payload.school_year_label,
            'semester': payload.semester,
            'assessment_period': payload.assessment_period,
        }

    def _build_prompt_payload(
        self,
        *,
        scope_label: str,
        target_user: User,
        period,
        respondent_count: int,
        template_detail,
        evidence_rows: list[_PromptEvidenceItem],
        selected_subject: AnalysisSubjectOption | None = None,
    ) -> dict[str, object]:
        criteria_sections: list[dict[str, object]] = []
        for section in template_detail.collections.sections:
            criteria_sections.append(
                {
                    'section_label': section.label,
                    'evaluator_source': section.evaluator_source,
                    'criteria': [
                        {
                            'title': criterion.title,
                            'description': criterion.description,
                            'average_score': criterion.average_score,
                            'question_metrics': [
                                {
                                    'prompt': question.prompt,
                                    'average_score': question.average_score,
                                    'response_count': question.response_count,
                                }
                                for question in criterion.questions
                            ],
                        }
                        for criterion in section.criteria
                    ],
                }
            )
        return {
            'analysis_target': {
                'scope': scope_label,
                'faculty_name': self._display_name(target_user),
                'department_name': template_detail.scope.department_name,
                'period': {
                    'period_label': period.period_label,
                    'school_year_label': period.school_year_label,
                    'semester': period.semester,
                    'assessment_period': period.assessment_period,
                },
                'subject': (
                    {
                        'subject_id': selected_subject.subject_id,
                        'subject_code': selected_subject.subject_code,
                        'subject_name': selected_subject.subject_name,
                    }
                    if selected_subject is not None
                    else None
                ),
                'respondent_count': respondent_count,
            },
            'summary_metrics': {
                'overall_numerical_score': template_detail.summary.overall_numerical_score,
                'qualitative_score': template_detail.summary.qualitative_score,
                'overall_evaluation_score': template_detail.summary.overall_evaluation_score,
                'dominant_sentiment': template_detail.summary.dominant_sentiment,
                'sentiment_distribution': [
                    {
                        'label': item.label,
                        'count': item.count,
                        'percentage': item.percentage,
                    }
                    for item in template_detail.summary.sentiment_distribution
                ],
            },
            'criteria_sections': criteria_sections,
            'comment_evidence': [
                {
                    'prompt': item.prompt,
                    'comment_excerpt': item.text,
                    'sentiment_label': item.sentiment_label,
                    'qualitative_score': item.qualitative_score,
                    'keyphrases': item.keyphrases,
                }
                for item in evidence_rows
            ],
        }

    def _prompt_evidence_rows(
        self,
        qualitative_rows: list[EvaluationAnalysisQualitativeResponse],
        *,
        subject_id: int | None = None,
    ) -> list[_PromptEvidenceItem]:
        items: list[_PromptEvidenceItem] = []
        for row in qualitative_rows:
            if row.skipped:
                continue
            if subject_id is not None:
                submission_subject_id = getattr(row.submission, 'subject_id', None)
                if int(submission_subject_id or 0) != int(subject_id):
                    continue
            text = row.raw_text.strip()
            if not text:
                continue
            items.append(
                _PromptEvidenceItem(
                    prompt=getattr(row.submission_item, 'question_prompt', None),
                    text=text[:_MAX_COMMENT_CHARS].strip(),
                    sentiment_label=(
                        row.sentiment_label.value if row.sentiment_label is not None else None
                    ),
                    qualitative_score=self._as_float(row.qualitative_score),
                    keyphrases=[
                        keyphrase.normalized_keyphrase or keyphrase.keyphrase_text
                        for keyphrase in row.keyphrases
                        if (keyphrase.normalized_keyphrase or keyphrase.keyphrase_text).strip()
                        and not is_low_signal_keyphrase(
                            keyphrase.normalized_keyphrase or keyphrase.keyphrase_text
                        )
                    ],
                )
            )
            if len(items) >= _MAX_PROMPT_COMMENTS:
                break
        return items

    def _build_filter_fingerprint(self, *, components: Mapping[str, object]) -> str:
        canonical_payload = json.dumps(components, sort_keys=True, separators=(',', ':'))
        return sha256(canonical_payload.encode('utf-8')).hexdigest()

    async def _raise_if_duplicate_run_exists(
        self,
        *,
        actor_role: AISuggestionActorRole,
        generated_by_user_id: int,
        filter_fingerprint: str,
        confirm_regenerate: bool,
    ) -> None:
        if confirm_regenerate:
            return

        existing = await self.session.scalar(
            select(EvaluationAISuggestionRun)
            .where(
                EvaluationAISuggestionRun.generated_by_user_id == generated_by_user_id,
                EvaluationAISuggestionRun.actor_role == actor_role,
                EvaluationAISuggestionRun.filter_fingerprint == filter_fingerprint,
            )
            .order_by(
                EvaluationAISuggestionRun.created_at.desc(),
                EvaluationAISuggestionRun.id.desc(),
            )
            .limit(1)
        )
        if existing is None:
            return

        raise AISuggestionsRequestError(
            code='AI_SUGGESTIONS_DUPLICATE_FILTER_EXISTS',
            message=(
                'A saved AI suggestion already exists for the selected '
                'filters and matched analysis results.'
            ),
            status_code=409,
            meta={
                'saved_run_id': int(existing.id),
                'generated_at': existing.created_at.isoformat(),
                'filter_context_label': existing.filter_context_label,
                'status': (
                    AISuggestionSavedRunStatus.ARCHIVED.value
                    if existing.archived_at is not None
                    else AISuggestionSavedRunStatus.ACTIVE.value
                ),
            },
        )

    async def _save_generated_run(
        self,
        *,
        actor_role: AISuggestionActorRole,
        generated_by_user_id: int,
        generated_for_user_id: int,
        university_id: int,
        scope_mode: SavedRunScopeMode,
        period_id: int | None,
        timeframe_id: int | None,
        analysis_run_id: int,
        subject_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
        filter_fingerprint: str,
        filter_context_label: str,
        respondent_count: int,
        scope: DepartmentHeadAISuggestionsScopeMetadata | FacultyAISuggestionsScopeMetadata,
        period,
        selected_subject: AnalysisSubjectOption | None,
        suggestion_result: AISuggestionResult,
    ) -> AISuggestionsSavedSuggestionRef:
        generated_at = now()
        snapshot = AISuggestionSavedRunSnapshot(
            scope=DepartmentHeadAISuggestionsScopeMetadata.model_validate(
                scope.model_dump(mode='json')
            ),
            period=period,
            selected_subject=selected_subject,
            respondent_count=respondent_count,
            filter_context_label=filter_context_label,
            evaluator_source=AnalysisResultEvaluatorSourceState(selected=evaluator_source),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            suggestion_result=suggestion_result,
        )
        record = EvaluationAISuggestionRun(
            university_id=university_id,
            generated_by_user_id=generated_by_user_id,
            generated_for_user_id=generated_for_user_id,
            actor_role=actor_role,
            scope_mode=scope_mode,
            period_id=period_id,
            timeframe_id=timeframe_id,
            analysis_run_id=analysis_run_id,
            subject_id=subject_id,
            evaluator_source=evaluator_source.value,
            filter_fingerprint=filter_fingerprint,
            filter_context_label=filter_context_label,
            respondent_count=respondent_count,
            model_name=str(getattr(self._generator, 'model_name', 'unknown')),
            snapshot_payload=snapshot.model_dump(mode='json'),
            created_at=generated_at,
            updated_at=generated_at,
        )
        self.session.add(record)
        await self.session.flush()
        await self.session.commit()
        return AISuggestionsSavedSuggestionRef(id=int(record.id), generated_at=generated_at)

    async def _get_saved_run_or_raise(
        self,
        *,
        actor_role: AISuggestionActorRole,
        user_id: int,
        run_id: int,
    ) -> EvaluationAISuggestionRun:
        record = await self.session.scalar(
            select(EvaluationAISuggestionRun).where(
                EvaluationAISuggestionRun.id == run_id,
                EvaluationAISuggestionRun.generated_by_user_id == user_id,
                EvaluationAISuggestionRun.actor_role == actor_role,
            )
        )
        if record is None:
            raise AISuggestionsRequestError(
                code='AI_SUGGESTIONS_RUN_NOT_FOUND',
                message='The saved AI suggestion could not be found.',
                status_code=404,
            )
        return record

    def _saved_run_status(self, record: EvaluationAISuggestionRun) -> AISuggestionSavedRunStatus:
        if record.archived_at is not None:
            return AISuggestionSavedRunStatus.ARCHIVED
        return AISuggestionSavedRunStatus.ACTIVE

    def _snapshot_from_record(
        self, record: EvaluationAISuggestionRun
    ) -> AISuggestionSavedRunSnapshot:
        return AISuggestionSavedRunSnapshot.model_validate(record.snapshot_payload)

    def _to_saved_run_summary(
        self, record: EvaluationAISuggestionRun
    ) -> AISuggestionSavedRunSummary:
        snapshot = self._snapshot_from_record(record)
        return AISuggestionSavedRunSummary(
            id=int(record.id),
            status=self._saved_run_status(record),
            generated_at=record.created_at,
            archived_at=record.archived_at,
            scope=snapshot.scope,
            period=snapshot.period,
            selected_subject=snapshot.selected_subject,
            respondent_count=snapshot.respondent_count,
            filter_context_label=snapshot.filter_context_label,
            evaluator_source=snapshot.evaluator_source,
            summary=snapshot.suggestion_result.summary,
            confidence_percentage=snapshot.suggestion_result.confidence_percentage,
            can_archive=record.archived_at is None,
            can_delete=record.archived_at is not None,
        )

    def _to_saved_run_detail(self, record: EvaluationAISuggestionRun) -> AISuggestionSavedRunDetail:
        snapshot = self._snapshot_from_record(record)
        return AISuggestionSavedRunDetail(
            id=int(record.id),
            status=self._saved_run_status(record),
            generated_at=record.created_at,
            archived_at=record.archived_at,
            model_name=record.model_name,
            scope=snapshot.scope,
            period=snapshot.period,
            selected_subject=snapshot.selected_subject,
            respondent_count=snapshot.respondent_count,
            filter_context_label=snapshot.filter_context_label,
            evaluator_source=snapshot.evaluator_source,
            empty_state=snapshot.empty_state,
            suggestion_result=snapshot.suggestion_result,
            can_archive=record.archived_at is None,
            can_delete=record.archived_at is not None,
        )

    async def _list_saved_runs(
        self,
        *,
        actor_role: AISuggestionActorRole,
        user_id: int,
        page: int,
        page_size: int,
        status: AISuggestionSavedRunStatusFilter,
        scope: DepartmentHeadAISuggestionsListScope | None = None,
    ) -> AISuggestionSavedRunListResponse:
        normalized_page = max(page, 1)
        normalized_page_size = max(1, min(page_size, _MAX_PAGE_SIZE))
        filters = [
            EvaluationAISuggestionRun.generated_by_user_id == user_id,
            EvaluationAISuggestionRun.actor_role == actor_role,
        ]
        if status == AISuggestionSavedRunStatusFilter.ACTIVE:
            filters.append(EvaluationAISuggestionRun.archived_at.is_(None))
        elif status == AISuggestionSavedRunStatusFilter.ARCHIVED:
            filters.append(EvaluationAISuggestionRun.archived_at.is_not(None))

        if scope == DepartmentHeadAISuggestionsListScope.SELF:
            filters.append(EvaluationAISuggestionRun.scope_mode == SavedRunScopeMode.SELF)
        elif scope == DepartmentHeadAISuggestionsListScope.FACULTY:
            filters.append(EvaluationAISuggestionRun.scope_mode == SavedRunScopeMode.FACULTY)

        base_stmt = select(EvaluationAISuggestionRun).where(*filters)
        total_items = (
            await self.session.scalar(select(func.count()).select_from(base_stmt.subquery()))
        ) or 0
        total_pages = ceil(total_items / normalized_page_size) if total_items > 0 else 0
        items = (
            await self.session.scalars(
                base_stmt.order_by(
                    EvaluationAISuggestionRun.created_at.desc(),
                    EvaluationAISuggestionRun.id.desc(),
                )
                .offset((normalized_page - 1) * normalized_page_size)
                .limit(normalized_page_size)
            )
        ).all()

        return AISuggestionSavedRunListResponse(
            data=[self._to_saved_run_summary(item) for item in items],
            pagination=AISuggestionSavedRunPagination(
                page=normalized_page,
                page_size=normalized_page_size,
                total_items=total_items,
                total_pages=total_pages,
            ),
            filters={
                'status': status,
                'scope': scope,
            },
        )

    async def _archive_saved_run(
        self,
        *,
        actor_role: AISuggestionActorRole,
        user_id: int,
        run_id: int,
    ) -> AISuggestionSavedRunDetail:
        record = await self._get_saved_run_or_raise(
            actor_role=actor_role,
            user_id=user_id,
            run_id=run_id,
        )
        if record.archived_at is not None:
            raise AISuggestionsRequestError(
                code='AI_SUGGESTIONS_ALREADY_ARCHIVED',
                message='This saved AI suggestion is already archived.',
                status_code=409,
            )
        archived_at = now()
        record.archived_at = archived_at
        record.archived_by_user_id = user_id
        record.updated_at = archived_at
        self.session.add(record)
        await self.session.flush()
        await self.session.commit()
        return self._to_saved_run_detail(record)

    async def _delete_saved_run(
        self,
        *,
        actor_role: AISuggestionActorRole,
        user_id: int,
        run_id: int,
    ) -> None:
        record = await self._get_saved_run_or_raise(
            actor_role=actor_role,
            user_id=user_id,
            run_id=run_id,
        )
        if record.archived_at is None:
            raise AISuggestionsRequestError(
                code='AI_SUGGESTIONS_DELETE_REQUIRES_ARCHIVE',
                message='Archive the saved AI suggestion before deleting it permanently.',
                status_code=409,
            )
        await self.session.delete(record)
        await self.session.commit()

    async def _export_saved_run_pdf(
        self,
        *,
        actor_role: AISuggestionActorRole,
        user_id: int,
        run_id: int,
    ) -> AISuggestionsExportResult:
        try:
            from weasyprint import HTML  # type: ignore
        except ImportError as exc:  # pragma: no cover - dependency missing
            raise AISuggestionsExportError('PDF export is unavailable. Contact support.') from exc

        record = await self._get_saved_run_or_raise(
            actor_role=actor_role,
            user_id=user_id,
            run_id=run_id,
        )
        detail = self._to_saved_run_detail(record)
        html = HTML(string=self._build_saved_run_pdf_html(actor_role=actor_role, detail=detail))
        pdf_bytes = html.write_pdf()
        return AISuggestionsExportResult(
            filename=self._saved_run_export_filename(actor_role=actor_role, run_id=run_id),
            content_type='application/pdf',
            payload=pdf_bytes,
        )

    def _saved_run_export_filename(self, *, actor_role: AISuggestionActorRole, run_id: int) -> str:
        return f'ai-suggestions-{actor_role.value}-{run_id}.pdf'

    def _format_pdf_label(self, value: str | None, fallback: str = 'Not available') -> str:
        if value is None or not value.strip():
            return fallback
        return value.strip()

    def _humanize_evaluator_source(self, value: str) -> str:
        mapping = {
            'combined': 'Combined',
            'student': 'Students',
            'department_head': 'Department Head',
        }
        return mapping.get(value, value.replace('_', ' ').title())

    def _render_pdf_items(self, *, title: str, items) -> str:
        blocks = []
        for item in items:
            blocks.append(
                f'<li><strong>{escape(item.title)}</strong><p>{escape(item.description)}</p></li>'
            )
        return (
            f'<section class="group"><h2>{escape(title)}</h2><ol>{"".join(blocks)}</ol></section>'
        )

    def _build_saved_run_pdf_html(
        self,
        *,
        actor_role: AISuggestionActorRole,
        detail: AISuggestionSavedRunDetail,
    ) -> str:
        subject_label = (
            detail.selected_subject.subject_code or detail.selected_subject.subject_name
            if detail.selected_subject is not None
            else 'Overall'
        )
        role_label = 'Faculty' if actor_role == AISuggestionActorRole.FACULTY else 'Department Head'
        scope_label = 'Self' if detail.scope.mode == AISuggestionScopeMode.SELF else 'Faculty'
        generated_at = detail.generated_at.strftime('%b %d, %Y %I:%M %p')
        archived_at = (
            detail.archived_at.strftime('%b %d, %Y %I:%M %p') if detail.archived_at else 'Active'
        )
        metadata_rows = [
            ('Generated', generated_at),
            ('Status', str(detail.status).title()),
            ('Archived', archived_at),
            ('Actor role', role_label),
            ('Scope', scope_label),
            ('Target faculty', detail.scope.faculty_name),
            ('Academic year', self._format_pdf_label(detail.period.school_year_label)),
            ('Semester', self._format_pdf_label(detail.period.semester)),
            (
                'Assessment period',
                self._format_pdf_label(detail.period.assessment_period),
            ),
            ('Subject', subject_label),
            (
                'Evaluator source',
                self._humanize_evaluator_source(detail.evaluator_source.selected),
            ),
            ('Respondents', str(detail.respondent_count)),
            ('Model', detail.model_name),
        ]
        metadata_html = ''.join(
            '<div class="meta-item">'
            f'<span class="meta-label">{escape(label)}</span>'
            f'<span class="meta-value">{escape(value)}</span>'
            '</div>'
            for label, value in metadata_rows
        )
        notice_html = ''
        if detail.period.rollup_notice_message:
            notice_html = (
                '<section class="notice">'
                '<h2>Selection notice</h2>'
                f'<p>{escape(detail.period.rollup_notice_message)}</p>'
                '</section>'
            )
        return f"""
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <style>
      @page {{
        size: A4;
        margin: 18mm;
      }}
      body {{
        color: #1f2937;
        font-family: "Times New Roman", serif;
        font-size: 12px;
        line-height: 1.45;
      }}
      h1 {{
        font-size: 24px;
        margin: 0 0 6px;
      }}
      h2 {{
        font-size: 15px;
        margin: 0 0 8px;
        color: #243b6b;
      }}
      p {{
        margin: 0;
      }}
      .lede {{
        margin-bottom: 16px;
      }}
      .meta-grid {{
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px 12px;
        margin: 14px 0 18px;
      }}
      .meta-item {{
        border: 1px solid #d7deea;
        padding: 8px 10px;
      }}
      .meta-label {{
        display: block;
        color: #5b6472;
        font-size: 10px;
        margin-bottom: 4px;
        text-transform: uppercase;
      }}
      .meta-value {{
        font-size: 12px;
      }}
      .summary,
      .takeaway,
      .notice {{
        border: 1px solid #d7deea;
        padding: 12px;
        margin-bottom: 14px;
      }}
      .takeaway {{
        background: #f6f8fb;
      }}
      .notice {{
        background: #fff8e8;
      }}
      .group {{
        margin-top: 14px;
      }}
      ol {{
        margin: 0;
        padding-left: 18px;
      }}
      li {{
        margin-bottom: 10px;
      }}
      li p {{
        margin-top: 3px;
      }}
    </style>
  </head>
  <body>
    <h1>AI Suggestions</h1>
    <p class="lede">{escape(detail.filter_context_label)}</p>
    <div class="meta-grid">{metadata_html}</div>
    {notice_html}
    <section class="summary">
      <h2>Summary</h2>
      <p>{escape(detail.suggestion_result.summary)}</p>
    </section>
    <section class="takeaway">
      <h2>Key takeaway</h2>
      <p>{escape(detail.suggestion_result.key_takeaway)}</p>
    </section>
    <section class="summary">
      <h2>Confidence</h2>
      <p>
        {detail.suggestion_result.confidence_percentage}% confidence based on
        {detail.respondent_count} analyzed responses.
      </p>
    </section>
    {self._render_pdf_items(title='Strengths', items=detail.suggestion_result.strengths)}
    {self._render_pdf_items(title='Growth areas', items=detail.suggestion_result.growth_areas)}
    {self._render_pdf_items(title='Suggestions', items=detail.suggestion_result.suggestions)}
  </body>
</html>
"""


class DepartmentHeadAISuggestionsService(_BaseAISuggestionsService):
    async def list_faculty_options(
        self,
        *,
        user: User,
    ) -> DepartmentHeadAISuggestionFacultyOptionsResponse:
        department_id = self._require_department_assignment(user)
        rows = (
            await self.session.execute(
                select(User.id, User.first_name, User.last_name)
                .join(UserRole, UserRole.user_id == User.id)
                .join(Role, Role.id == UserRole.role_id)
                .where(
                    User.university_id == user.university_id,
                    User.department_id == department_id,
                    Role.name == RoleName.FACULTY.value,
                )
                .order_by(User.first_name.asc(), User.last_name.asc(), User.id.asc())
            )
        ).all()
        items = [
            DepartmentHeadAISuggestionFacultyOption(
                faculty_id=int(faculty_id),
                faculty_name=f'{first_name} {last_name}'.strip(),
            )
            for faculty_id, first_name, last_name in rows
        ]
        return DepartmentHeadAISuggestionFacultyOptionsResponse(items=items)

    async def list_saved_runs(
        self,
        *,
        user: User,
        page: int,
        page_size: int,
        status: AISuggestionSavedRunStatusFilter,
        scope: DepartmentHeadAISuggestionsListScope,
    ) -> AISuggestionSavedRunListResponse:
        self._require_department_assignment(user)
        return await self._list_saved_runs(
            actor_role=AISuggestionActorRole.DEPARTMENT_HEAD,
            user_id=int(user.id),
            page=page,
            page_size=page_size,
            status=status,
            scope=scope,
        )

    async def get_saved_run_detail(
        self,
        *,
        user: User,
        run_id: int,
    ) -> AISuggestionSavedRunDetail:
        self._require_department_assignment(user)
        record = await self._get_saved_run_or_raise(
            actor_role=AISuggestionActorRole.DEPARTMENT_HEAD,
            user_id=int(user.id),
            run_id=run_id,
        )
        return self._to_saved_run_detail(record)

    async def archive_saved_run(
        self,
        *,
        user: User,
        run_id: int,
    ) -> AISuggestionSavedRunDetail:
        self._require_department_assignment(user)
        return await self._archive_saved_run(
            actor_role=AISuggestionActorRole.DEPARTMENT_HEAD,
            user_id=int(user.id),
            run_id=run_id,
        )

    async def delete_saved_run(
        self,
        *,
        user: User,
        run_id: int,
    ) -> None:
        self._require_department_assignment(user)
        await self._delete_saved_run(
            actor_role=AISuggestionActorRole.DEPARTMENT_HEAD,
            user_id=int(user.id),
            run_id=run_id,
        )

    async def export_saved_run_pdf(
        self,
        *,
        user: User,
        run_id: int,
    ) -> AISuggestionsExportResult:
        self._require_department_assignment(user)
        return await self._export_saved_run_pdf(
            actor_role=AISuggestionActorRole.DEPARTMENT_HEAD,
            user_id=int(user.id),
            run_id=run_id,
        )

    async def get_department_head_readiness(
        self,
        *,
        user: User,
        payload: DepartmentHeadAISuggestionsReadinessRequest,
    ) -> DepartmentHeadAISuggestionsReadinessResponse:
        self._require_department_assignment(user)
        (
            target_user,
            scope,
            period_meta,
            selection,
            filter_context_label,
        ) = await self._prepare_department_head_context(user=user, payload=payload)
        return await self._build_department_head_readiness_response(
            target_user=target_user,
            scope=scope,
            period_meta=period_meta,
            selection=selection,
            filter_context_label=filter_context_label,
            evaluator_source=payload.evaluator_source,
        )

    async def generate_department_head_suggestions(
        self,
        *,
        user: User,
        payload: DepartmentHeadAISuggestionsGenerateRequest,
    ) -> DepartmentHeadAISuggestionsGenerateResponse:
        self._require_department_assignment(user)
        (
            target_user,
            scope,
            period_meta,
            selection,
            filter_context_label,
        ) = await self._prepare_department_head_context(
            user=user,
            payload=DepartmentHeadAISuggestionsReadinessRequest(
                scope=payload.scope,
                period_id=payload.period_id,
                timeframe_id=payload.timeframe_id,
                school_year_label=payload.school_year_label,
                semester=payload.semester,
                assessment_period=payload.assessment_period,
                faculty_id=payload.faculty_id,
                evaluator_source=payload.evaluator_source,
            ),
        )
        if not selection.resolved_runs:
            readiness = await self._build_department_head_readiness_response(
                target_user=target_user,
                scope=scope,
                period_meta=period_meta,
                selection=selection,
                filter_context_label=filter_context_label,
                evaluator_source=payload.evaluator_source,
            )
            return DepartmentHeadAISuggestionsGenerateResponse.model_validate(
                readiness.model_dump(mode='json')
            )

        fingerprint = self._build_filter_fingerprint(
            components={
                'actor_role': AISuggestionActorRole.DEPARTMENT_HEAD.value,
                'generated_by_user_id': int(user.id),
                'generated_for_user_id': int(target_user.id),
                'scope_mode': payload.scope.value,
                **self._selector_components_from_payload(payload=payload),
                'matched_run_ids': self._selection_run_ids(selection=selection),
                'subject_id': None,
                'evaluator_source': payload.evaluator_source.value,
            }
        )
        await self._raise_if_duplicate_run_exists(
            actor_role=AISuggestionActorRole.DEPARTMENT_HEAD,
            generated_by_user_id=int(user.id),
            filter_fingerprint=fingerprint,
            confirm_regenerate=payload.confirm_regenerate,
        )
        readiness = await self._build_department_head_readiness_response(
            target_user=target_user,
            scope=scope,
            period_meta=period_meta,
            selection=selection,
            filter_context_label=filter_context_label,
            evaluator_source=payload.evaluator_source,
        )
        if readiness.empty_state.is_empty:
            return DepartmentHeadAISuggestionsGenerateResponse.model_validate(
                readiness.model_dump(mode='json')
            )

        respondent_count = readiness.respondent_count
        qualitative_rows = await self._load_selection_qualitative_rows_for_scope(
            selection=selection,
            faculty_id=int(target_user.id),
            evaluator_source=payload.evaluator_source,
        )
        evidence_rows = self._prompt_evidence_rows(qualitative_rows)

        faculty_scope = await self._build_faculty_scope(user=target_user)
        template_detail = await self._build_template_detail_for_faculty_scope(
            scope=faculty_scope,
            university_id=user.university_id,
            faculty_id=int(target_user.id),
            evaluator_source=payload.evaluator_source,
            subject_id=None,
            **self._template_detail_selection_kwargs(payload=payload, selection=selection),
        )
        suggestion_result = self._generator.generate(
            prompt_payload=self._build_prompt_payload(
                scope_label=payload.scope.value,
                target_user=target_user,
                period=period_meta,
                respondent_count=respondent_count,
                template_detail=template_detail,
                evidence_rows=evidence_rows,
            ),
            metadata={
                'target_user_id': int(target_user.id),
                'scope_mode': payload.scope.value,
                'evaluator_source': payload.evaluator_source.value,
                **self._selector_components_from_payload(payload=payload),
                'matched_run_ids': self._selection_run_ids(selection=selection),
            },
        )
        response = DepartmentHeadAISuggestionsGenerateResponse(
            scope=scope,
            period=period_meta,
            respondent_count=respondent_count,
            filter_context_label=filter_context_label,
            evaluator_source=readiness.evaluator_source,
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            suggestion_result=suggestion_result,
        )
        response.saved_suggestion = await self._save_generated_run(
            actor_role=AISuggestionActorRole.DEPARTMENT_HEAD,
            generated_by_user_id=int(user.id),
            generated_for_user_id=int(target_user.id),
            university_id=int(user.university_id),
            scope_mode=SavedRunScopeMode(payload.scope.value),
            period_id=self._storage_selector_values_from_payload(payload=payload)[0],
            timeframe_id=self._storage_selector_values_from_payload(payload=payload)[1],
            analysis_run_id=self._selection_anchor_run_id(selection=selection),
            subject_id=None,
            evaluator_source=payload.evaluator_source,
            filter_fingerprint=fingerprint,
            filter_context_label=filter_context_label,
            respondent_count=respondent_count,
            scope=scope,
            period=period_meta,
            selected_subject=None,
            suggestion_result=suggestion_result,
        )
        return response

    async def _prepare_department_head_context(
        self,
        *,
        user: User,
        payload: DepartmentHeadAISuggestionsReadinessRequest,
    ) -> tuple[
        User,
        DepartmentHeadAISuggestionsScopeMetadata,
        object,
        object,
        str,
    ]:
        target_user = await self._resolve_target_user(user=user, payload=payload)
        scope = DepartmentHeadAISuggestionsScopeMetadata(
            mode=payload.scope,
            faculty_id=int(target_user.id),
            faculty_name=self._display_name(target_user),
        )
        period_meta, resolved = await self._resolve_period_meta(
            university_id=user.university_id,
            period_id=payload.period_id,
            timeframe_id=payload.timeframe_id,
            school_year_label=payload.school_year_label,
            semester=payload.semester,
            assessment_period=payload.assessment_period,
        )
        filter_context_label = self._build_filter_context_label(
            scope=payload.scope,
            user=target_user,
            period=period_meta,
        )
        return target_user, scope, period_meta, resolved, filter_context_label

    async def _build_department_head_readiness_response(
        self,
        *,
        target_user: User,
        scope: DepartmentHeadAISuggestionsScopeMetadata,
        period_meta,
        selection,
        filter_context_label: str,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> DepartmentHeadAISuggestionsReadinessResponse:
        available_evaluator_sources = await self._available_evaluator_sources_for_selection(
            selection=selection,
            faculty_ids=[int(target_user.id)],
        )
        if not selection.resolved_runs:
            return DepartmentHeadAISuggestionsReadinessResponse(
                scope=scope,
                period=period_meta,
                respondent_count=0,
                filter_context_label=filter_context_label,
                evaluator_source=self._build_evaluator_source_state(
                    evaluator_source,
                    available=available_evaluator_sources,
                ),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
            )

        qualitative_rows = await self._load_selection_qualitative_rows_for_scope(
            selection=selection,
            faculty_id=int(target_user.id),
            evaluator_source=evaluator_source,
        )
        evidence_rows = self._prompt_evidence_rows(qualitative_rows)
        respondent_count = await self._selection_response_count(
            selection=selection,
            faculty_ids=[int(target_user.id)],
            evaluator_source=evaluator_source,
        )
        if not evidence_rows or respondent_count <= 0:
            return DepartmentHeadAISuggestionsReadinessResponse(
                scope=scope,
                period=period_meta,
                respondent_count=max(respondent_count, 0),
                filter_context_label=filter_context_label,
                evaluator_source=self._build_evaluator_source_state(
                    evaluator_source,
                    available=available_evaluator_sources,
                ),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
            )

        return DepartmentHeadAISuggestionsReadinessResponse(
            scope=scope,
            period=period_meta,
            respondent_count=respondent_count,
            filter_context_label=filter_context_label,
            evaluator_source=self._build_evaluator_source_state(
                evaluator_source,
                available=available_evaluator_sources,
            ),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
        )

    async def _resolve_target_user(
        self,
        *,
        user: User,
        payload: DepartmentHeadAISuggestionsGenerateRequest
        | DepartmentHeadAISuggestionsReadinessRequest,
    ) -> User:
        if payload.scope == AISuggestionScopeMode.SELF:
            return user

        assert payload.faculty_id is not None
        target_user = await self.session.get(User, payload.faculty_id)
        if (
            target_user is None
            or int(target_user.university_id) != int(user.university_id)
            or int(target_user.department_id or 0) != int(user.department_id or 0)
        ):
            raise DepartmentHeadAISuggestionsAccessError(
                code='AI_SUGGESTIONS_FACULTY_UNAVAILABLE',
                message='The selected faculty member is not available in your department.',
                status_code=404,
            )

        role_names = {
            role_name
            for (role_name,) in (
                await self.session.execute(
                    select(Role.name)
                    .join(UserRole, UserRole.role_id == Role.id)
                    .where(UserRole.user_id == target_user.id)
                )
            ).all()
        }
        if RoleName.FACULTY.value not in role_names:
            raise DepartmentHeadAISuggestionsAccessError(
                code='AI_SUGGESTIONS_FACULTY_UNAVAILABLE',
                message='The selected faculty member is not available in your department.',
                status_code=404,
            )
        return target_user

    def _require_department_assignment(self, user: User) -> int:
        if user.department_id is None:
            raise DepartmentHeadAISuggestionsAccessError(
                code='AI_SUGGESTIONS_SCOPE_UNAVAILABLE',
                message='Your account is not assigned to a department AI Suggestions scope.',
                status_code=409,
            )
        return int(user.department_id)

    def _build_filter_context_label(
        self,
        *,
        scope: AISuggestionScopeMode,
        user: User,
        period,
    ) -> str:
        scope_label = 'Self' if scope == AISuggestionScopeMode.SELF else self._display_name(user)
        parts = [
            scope_label,
            period.school_year_label,
            period.semester,
            period.assessment_period,
        ]
        return ' · '.join(part for part in parts if isinstance(part, str) and part.strip())


class FacultyAISuggestionsService(_BaseAISuggestionsService):
    async def list_saved_runs(
        self,
        *,
        user: User,
        page: int,
        page_size: int,
        status: AISuggestionSavedRunStatusFilter,
    ) -> AISuggestionSavedRunListResponse:
        return await self._list_saved_runs(
            actor_role=AISuggestionActorRole.FACULTY,
            user_id=int(user.id),
            page=page,
            page_size=page_size,
            status=status,
        )

    async def get_saved_run_detail(
        self,
        *,
        user: User,
        run_id: int,
    ) -> AISuggestionSavedRunDetail:
        record = await self._get_saved_run_or_raise(
            actor_role=AISuggestionActorRole.FACULTY,
            user_id=int(user.id),
            run_id=run_id,
        )
        return self._to_saved_run_detail(record)

    async def get_faculty_readiness(
        self,
        *,
        user: User,
        payload: FacultyAISuggestionsReadinessRequest,
    ) -> FacultyAISuggestionsReadinessResponse:
        (
            scope,
            period_meta,
            selected_subject,
            selection,
            filter_context_label,
        ) = await self._prepare_faculty_context(user=user, payload=payload)
        return await self._build_faculty_readiness_response(
            user=user,
            scope=scope,
            period_meta=period_meta,
            selected_subject=selected_subject,
            selection=selection,
            filter_context_label=filter_context_label,
            evaluator_source=payload.evaluator_source,
        )

    async def archive_saved_run(
        self,
        *,
        user: User,
        run_id: int,
    ) -> AISuggestionSavedRunDetail:
        return await self._archive_saved_run(
            actor_role=AISuggestionActorRole.FACULTY,
            user_id=int(user.id),
            run_id=run_id,
        )

    async def delete_saved_run(
        self,
        *,
        user: User,
        run_id: int,
    ) -> None:
        await self._delete_saved_run(
            actor_role=AISuggestionActorRole.FACULTY,
            user_id=int(user.id),
            run_id=run_id,
        )

    async def export_saved_run_pdf(
        self,
        *,
        user: User,
        run_id: int,
    ) -> AISuggestionsExportResult:
        return await self._export_saved_run_pdf(
            actor_role=AISuggestionActorRole.FACULTY,
            user_id=int(user.id),
            run_id=run_id,
        )

    async def generate_faculty_suggestions(
        self,
        *,
        user: User,
        payload: FacultyAISuggestionsGenerateRequest,
    ) -> FacultyAISuggestionsGenerateResponse:
        (
            scope,
            period_meta,
            selected_subject,
            selection,
            filter_context_label,
        ) = await self._prepare_faculty_context(
            user=user,
            payload=FacultyAISuggestionsReadinessRequest(
                period_id=payload.period_id,
                timeframe_id=payload.timeframe_id,
                school_year_label=payload.school_year_label,
                semester=payload.semester,
                assessment_period=payload.assessment_period,
                subject_id=payload.subject_id,
                evaluator_source=payload.evaluator_source,
            ),
        )
        if not selection.resolved_runs:
            readiness = await self._build_faculty_readiness_response(
                user=user,
                scope=scope,
                period_meta=period_meta,
                selected_subject=selected_subject,
                selection=selection,
                filter_context_label=filter_context_label,
                evaluator_source=payload.evaluator_source,
            )
            return FacultyAISuggestionsGenerateResponse.model_validate(
                readiness.model_dump(mode='json')
            )

        fingerprint = self._build_filter_fingerprint(
            components={
                'actor_role': AISuggestionActorRole.FACULTY.value,
                'generated_by_user_id': int(user.id),
                'generated_for_user_id': int(user.id),
                'scope_mode': AISuggestionScopeMode.SELF.value,
                **self._selector_components_from_payload(payload=payload),
                'matched_run_ids': self._selection_run_ids(selection=selection),
                'subject_id': int(selected_subject.subject_id) if selected_subject else None,
                'evaluator_source': payload.evaluator_source.value,
            }
        )
        await self._raise_if_duplicate_run_exists(
            actor_role=AISuggestionActorRole.FACULTY,
            generated_by_user_id=int(user.id),
            filter_fingerprint=fingerprint,
            confirm_regenerate=payload.confirm_regenerate,
        )
        readiness = await self._build_faculty_readiness_response(
            user=user,
            scope=scope,
            period_meta=period_meta,
            selected_subject=selected_subject,
            selection=selection,
            filter_context_label=filter_context_label,
            evaluator_source=payload.evaluator_source,
        )
        if readiness.empty_state.is_empty:
            return FacultyAISuggestionsGenerateResponse.model_validate(
                readiness.model_dump(mode='json')
            )

        respondent_count = readiness.respondent_count
        qualitative_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            faculty_ids=[int(user.id)],
            evaluator_source=payload.evaluator_source,
            subject_id=int(selected_subject.subject_id) if selected_subject is not None else None,
        )
        evidence_rows = self._prompt_evidence_rows(
            qualitative_rows,
            subject_id=int(selected_subject.subject_id) if selected_subject is not None else None,
        )

        faculty_scope = await self._build_faculty_scope(user=user)
        template_detail = await self._build_template_detail_for_faculty_scope(
            scope=faculty_scope,
            university_id=user.university_id,
            faculty_id=int(user.id),
            evaluator_source=payload.evaluator_source,
            subject_id=int(selected_subject.subject_id) if selected_subject is not None else None,
            **self._template_detail_selection_kwargs(payload=payload, selection=selection),
        )
        suggestion_result = self._generator.generate(
            prompt_payload=self._build_prompt_payload(
                scope_label=AISuggestionScopeMode.SELF.value,
                target_user=user,
                period=period_meta,
                respondent_count=respondent_count,
                template_detail=template_detail,
                evidence_rows=evidence_rows,
                selected_subject=selected_subject,
            ),
            metadata={
                'target_user_id': int(user.id),
                'scope_mode': AISuggestionScopeMode.SELF.value,
                'subject_id': int(selected_subject.subject_id) if selected_subject else None,
                'evaluator_source': payload.evaluator_source.value,
                **self._selector_components_from_payload(payload=payload),
                'matched_run_ids': self._selection_run_ids(selection=selection),
            },
        )
        response = FacultyAISuggestionsGenerateResponse(
            scope=scope,
            period=period_meta,
            selected_subject=selected_subject,
            respondent_count=respondent_count,
            filter_context_label=filter_context_label,
            evaluator_source=readiness.evaluator_source,
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            suggestion_result=suggestion_result,
        )
        response.saved_suggestion = await self._save_generated_run(
            actor_role=AISuggestionActorRole.FACULTY,
            generated_by_user_id=int(user.id),
            generated_for_user_id=int(user.id),
            university_id=int(user.university_id),
            scope_mode=SavedRunScopeMode.SELF,
            period_id=self._storage_selector_values_from_payload(payload=payload)[0],
            timeframe_id=self._storage_selector_values_from_payload(payload=payload)[1],
            analysis_run_id=self._selection_anchor_run_id(selection=selection),
            subject_id=int(selected_subject.subject_id) if selected_subject else None,
            evaluator_source=payload.evaluator_source,
            filter_fingerprint=fingerprint,
            filter_context_label=filter_context_label,
            respondent_count=respondent_count,
            scope=scope,
            period=period_meta,
            selected_subject=selected_subject,
            suggestion_result=suggestion_result,
        )
        return response

    async def _prepare_faculty_context(
        self,
        *,
        user: User,
        payload: FacultyAISuggestionsReadinessRequest,
    ) -> tuple[
        FacultyAISuggestionsScopeMetadata,
        object,
        AnalysisSubjectOption | None,
        object,
        str,
    ]:
        scope = FacultyAISuggestionsScopeMetadata(
            faculty_id=int(user.id),
            faculty_name=self._display_name(user),
        )
        period_meta, resolved = await self._resolve_period_meta(
            university_id=user.university_id,
            period_id=payload.period_id,
            timeframe_id=payload.timeframe_id,
            school_year_label=payload.school_year_label,
            semester=payload.semester,
            assessment_period=payload.assessment_period,
        )
        selected_subject = await self._resolve_selected_subject(
            university_id=user.university_id,
            faculty_id=int(user.id),
            period_id=payload.period_id,
            timeframe_id=payload.timeframe_id,
            school_year_label=payload.school_year_label,
            semester=payload.semester,
            assessment_period=payload.assessment_period,
            subject_id=payload.subject_id,
        )
        if payload.subject_id is not None and selected_subject is None:
            raise FacultyAISuggestionsAccessError(
                code='AI_SUGGESTIONS_SUBJECT_UNAVAILABLE',
                message='The selected subject is not available for this faculty period.',
                status_code=404,
            )
        filter_context_label = self._build_filter_context_label(
            period=period_meta,
            selected_subject=selected_subject,
        )
        return scope, period_meta, selected_subject, resolved, filter_context_label

    async def _build_faculty_readiness_response(
        self,
        *,
        user: User,
        scope: FacultyAISuggestionsScopeMetadata,
        period_meta,
        selected_subject: AnalysisSubjectOption | None,
        selection,
        filter_context_label: str,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> FacultyAISuggestionsReadinessResponse:
        available_evaluator_sources = await self._available_evaluator_sources_for_selection(
            selection=selection,
            faculty_ids=[int(user.id)],
            subject_id=int(selected_subject.subject_id) if selected_subject is not None else None,
        )
        if not selection.resolved_runs:
            return FacultyAISuggestionsReadinessResponse(
                scope=scope,
                period=period_meta,
                selected_subject=selected_subject,
                respondent_count=0,
                filter_context_label=filter_context_label,
                evaluator_source=self._build_evaluator_source_state(
                    evaluator_source,
                    available=available_evaluator_sources,
                ),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
            )

        qualitative_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            faculty_ids=[int(user.id)],
            evaluator_source=evaluator_source,
            subject_id=int(selected_subject.subject_id) if selected_subject is not None else None,
        )
        evidence_rows = self._prompt_evidence_rows(
            qualitative_rows,
            subject_id=int(selected_subject.subject_id) if selected_subject is not None else None,
        )
        respondent_count = await self._selection_response_count(
            selection=selection,
            faculty_ids=[int(user.id)],
            evaluator_source=evaluator_source,
            subject_id=int(selected_subject.subject_id) if selected_subject is not None else None,
        )
        if not evidence_rows or respondent_count <= 0:
            return FacultyAISuggestionsReadinessResponse(
                scope=scope,
                period=period_meta,
                selected_subject=selected_subject,
                respondent_count=max(respondent_count, 0),
                filter_context_label=filter_context_label,
                evaluator_source=self._build_evaluator_source_state(
                    evaluator_source,
                    available=available_evaluator_sources,
                ),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
            )

        return FacultyAISuggestionsReadinessResponse(
            scope=scope,
            period=period_meta,
            selected_subject=selected_subject,
            respondent_count=respondent_count,
            filter_context_label=filter_context_label,
            evaluator_source=self._build_evaluator_source_state(
                evaluator_source,
                available=available_evaluator_sources,
            ),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
        )

    async def _resolve_selected_subject(
        self,
        *,
        university_id: int,
        faculty_id: int,
        period_id: int | None,
        timeframe_id: int | None,
        school_year_label: str | None,
        semester: str | None,
        assessment_period: str | None,
        subject_id: int | None,
    ) -> AnalysisSubjectOption | None:
        if subject_id is None:
            return None
        selection = await self._resolve_selection_for_university(
            university_id=university_id,
            period_id=period_id,
            timeframe_id=timeframe_id,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        subject_options = await self._subject_options_for_faculty_selection(
            selection=selection,
            faculty_id=faculty_id,
        )
        return next(
            (option for option in subject_options if int(option.subject_id) == int(subject_id)),
            None,
        )

    def _build_filter_context_label(
        self,
        *,
        period,
        selected_subject: AnalysisSubjectOption | None,
    ) -> str:
        parts = [
            period.school_year_label,
            period.semester,
            period.assessment_period,
            (
                selected_subject.subject_code or selected_subject.subject_name
                if selected_subject is not None
                else 'Overall'
            ),
        ]
        return ' · '.join(part for part in parts if isinstance(part, str) and part.strip())
