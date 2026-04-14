from __future__ import annotations

import json
import logging
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from time import perf_counter
from typing import Any, Protocol

import yaml

from app.core.timezone import ensure_timezone, now
from app.services.evaluations.gemini_pool import (
    GEMINI_POOL_SENTIMENT,
    GeminiApiKeyPool,
    GeminiCooldownStore,
    classify_gemini_retry,
)

_BACKEND_ROOT = Path(__file__).resolve().parents[3]
_REQUIRED_RELEASE_FILES = (
    'artifact-manifest.json',
    'config.json',
    'label_map.json',
    'metrics.json',
    'model.safetensors',
    'special_tokens_map.json',
    'tokenizer.json',
    'tokenizer_config.json',
    'training_config.yaml',
)
_CANONICAL_LABELS = ('negative', 'neutral', 'positive')
_PROBABILITY_OUTPUT_ORDER = ('positive', 'neutral', 'negative')
_RUNTIME_MAX_LENGTH = 256
_GEMINI_SENTIMENT_PROMPT_TEMPLATE = (
    'You are a sentiment scoring function.\n'
    'Analyze the input text and return only a JSON object with exactly three keys: '
    '"positive", "neutral", and "negative".\n'
    'Each value must be a float between 0.0 and 1.0.\n'
    'The three values must sum to 1.0.\n'
    'If the input text is empty or whitespace-only, return {"positive": 0.0, "neutral": 1.0, '
    '"negative": 0.0}.\n'
    'Do not return any other keys, text, explanation, markdown, or code fences.\n'
    'Input text:\n'
    '<<<INPUT_TEXT>>>\n'
    'Output format:\n'
    '{"positive": <float>, "neutral": <float>, "negative": <float>}'
)
_GEMINI_NEUTRAL_DISTRIBUTION = {
    'positive': 0.0,
    'neutral': 1.0,
    'negative': 0.0,
}
_GEMINI_RESPONSE_JSON_SCHEMA = {
    'type': 'object',
    'properties': {
        'positive': {'type': 'number', 'minimum': 0.0, 'maximum': 1.0},
        'neutral': {'type': 'number', 'minimum': 0.0, 'maximum': 1.0},
        'negative': {'type': 'number', 'minimum': 0.0, 'maximum': 1.0},
    },
    'required': ['positive', 'neutral', 'negative'],
    'additionalProperties': False,
}
_PROBABILITY_SUM_TOLERANCE = 1e-6

logger = logging.getLogger(__name__)


def _build_gemini_client(*, api_key: str | None) -> Any:
    from google import genai

    return genai.Client(api_key=api_key)


def _build_gemini_generate_content_config() -> Any:
    from google.genai import types

    return types.GenerateContentConfig(
        response_mime_type='application/json',
        response_json_schema=_GEMINI_RESPONSE_JSON_SCHEMA,
    )


def _load_auto_tokenizer() -> Any:
    from transformers import AutoTokenizer

    return AutoTokenizer


def _load_auto_model() -> Any:
    from transformers import AutoModelForSequenceClassification

    return AutoModelForSequenceClassification


def _load_torch() -> Any:
    import torch

    return torch


class _Tokenizer(Protocol):
    def encode(
        self,
        text: str,
        *,
        add_special_tokens: bool = True,
        truncation: bool = False,
        max_length: int | None = None,
    ) -> list[int]: ...

    def decode(
        self,
        token_ids: list[int],
        *,
        skip_special_tokens: bool = False,
        clean_up_tokenization_spaces: bool = True,
    ) -> str: ...

    def __call__(
        self,
        text: str,
        *,
        truncation: bool,
        max_length: int,
        return_tensors: str,
    ) -> dict[str, Any]: ...


class _SequenceClassificationModel(Protocol):
    config: Any

    def eval(self) -> None: ...

    def __call__(self, **inputs: Any) -> Any: ...


@dataclass(frozen=True, slots=True)
class PrimarySentimentInferenceResult:
    primary_sentiment_label: str
    primary_confidence_score: float
    primary_sentiment_distribution: dict[str, float]


@dataclass(frozen=True, slots=True)
class PreparedPrimarySentimentText:
    text: str
    truncated: bool


@dataclass(frozen=True, slots=True)
class GeminiSentimentInferenceResult:
    sentiment_label: str
    confidence_score: float
    sentiment_distribution: dict[str, float]


@dataclass(frozen=True, slots=True)
class AuthoritativeSentimentResult:
    primary_sentiment_label: str
    primary_confidence_score: float
    primary_sentiment_distribution: dict[str, float]
    sentiment_label: str
    confidence_score: float
    sentiment_distribution: dict[str, float]
    analysis_source: str
    low_confidence: bool


@dataclass(frozen=True, slots=True)
class _ReleaseMetadata:
    label_order: tuple[str, ...]


class AnalysisSentimentError(RuntimeError):
    """Base error for staged sentiment-model loading and inference."""


class AnalysisSentimentReleaseError(AnalysisSentimentError):
    """Raised when the staged release payload is missing or malformed."""


class GeminiSentimentError(AnalysisSentimentError):
    """Base error for Gemini fallback failures."""

    def __init__(self, message: str, *, error_category: str) -> None:
        super().__init__(message)
        self.error_category = error_category


class GeminiSentimentContractError(GeminiSentimentError):
    """Raised when Gemini returns a payload outside the required JSON contract."""


def build_gemini_sentiment_prompt(text: str) -> str:
    return _GEMINI_SENTIMENT_PROMPT_TEMPLATE.replace('<<<INPUT_TEXT>>>', text)


def neutral_gemini_sentiment_result() -> GeminiSentimentInferenceResult:
    return GeminiSentimentInferenceResult(
        sentiment_label='neutral',
        confidence_score=_GEMINI_NEUTRAL_DISTRIBUTION['neutral'],
        sentiment_distribution=dict(_GEMINI_NEUTRAL_DISTRIBUTION),
    )


def should_route_to_gemini_fallback(
    *,
    settings: Any,
    primary_confidence_score: float,
) -> bool:
    threshold = float(settings.analysis_pipeline_primary_confidence_threshold)
    return bool(settings.analysis_pipeline_gemini_enabled and primary_confidence_score < threshold)


def resolve_model_release_path(*, settings: Any) -> Path:
    model_root = Path(settings.analysis_pipeline_model_root)
    if not model_root.is_absolute():
        model_root = _BACKEND_ROOT / model_root

    release_name = str(settings.analysis_pipeline_model_release_name).strip()
    release_name_path = Path(release_name)
    if (
        not release_name
        or release_name_path.name != release_name
        or release_name_path != Path(release_name_path.name)
    ):
        raise AnalysisSentimentReleaseError(
            'The active analysis model locator must be a staged local release name, not a path.'
        )
    return model_root / release_name


def _read_json(path: Path) -> dict[str, Any]:
    try:
        raw = json.loads(path.read_text(encoding='utf-8'))
    except FileNotFoundError as exc:
        raise AnalysisSentimentReleaseError(
            f'Missing required staged sentiment file: {path.name}.'
        ) from exc
    except json.JSONDecodeError as exc:
        raise AnalysisSentimentReleaseError(
            f'Staged sentiment metadata file {path.name} is not valid JSON.'
        ) from exc
    if not isinstance(raw, dict):
        raise AnalysisSentimentReleaseError(
            f'Staged sentiment metadata file {path.name} must contain a JSON object.'
        )
    return raw


def _read_yaml(path: Path) -> dict[str, Any]:
    try:
        raw = yaml.safe_load(path.read_text(encoding='utf-8'))
    except FileNotFoundError as exc:
        raise AnalysisSentimentReleaseError(
            f'Missing required staged sentiment file: {path.name}.'
        ) from exc
    except yaml.YAMLError as exc:
        raise AnalysisSentimentReleaseError(
            f'Staged sentiment metadata file {path.name} is not valid YAML.'
        ) from exc
    if not isinstance(raw, dict):
        raise AnalysisSentimentReleaseError(
            f'Staged sentiment metadata file {path.name} must contain a mapping.'
        )
    return raw


def _normalize_label_map(path: Path) -> tuple[str, ...]:
    payload = _read_json(path)
    labels = payload.get('labels')
    label_to_id = payload.get('label_to_id')
    if not isinstance(labels, list) or not all(isinstance(label, str) for label in labels):
        raise AnalysisSentimentReleaseError('label_map.json must define a string labels list.')
    if not isinstance(label_to_id, dict) or not all(
        isinstance(label, str) and isinstance(index, int) for label, index in label_to_id.items()
    ):
        raise AnalysisSentimentReleaseError(
            'label_map.json must define a string-to-int label_to_id mapping.'
        )

    label_order = tuple(labels)
    if label_order != _CANONICAL_LABELS:
        raise AnalysisSentimentReleaseError(
            'label_map.json labels must match the canonical label contract.'
        )
    expected_mapping = {label: index for index, label in enumerate(label_order)}
    if label_to_id != expected_mapping:
        raise AnalysisSentimentReleaseError(
            'label_map.json label_to_id must match the declared labels order.'
        )
    return label_order


def _normalize_label_mapping_from_config(path: Path) -> tuple[str, ...]:
    payload = _read_json(path)
    id2label = payload.get('id2label')
    label2id = payload.get('label2id')
    if not isinstance(id2label, dict) or not isinstance(label2id, dict):
        raise AnalysisSentimentReleaseError(
            f'{path.name} must define id2label and label2id mappings.'
        )

    normalized: list[str] = []
    for index in range(len(_CANONICAL_LABELS)):
        value = id2label.get(str(index))
        if not isinstance(value, str):
            raise AnalysisSentimentReleaseError(
                f'{path.name} id2label must include string keys for every label index.'
            )
        normalized.append(value)

    label_order = tuple(normalized)
    expected_mapping = {label: index for index, label in enumerate(label_order)}
    if label2id != expected_mapping:
        raise AnalysisSentimentReleaseError(
            f'{path.name} label2id must match its id2label mapping.'
        )
    return label_order


def _normalize_label_mapping_from_manifest(path: Path) -> tuple[str, ...]:
    payload = _read_json(path)
    labels = payload.get('labels')
    label_to_id = payload.get('label_to_id')
    training_config = payload.get('training_config')
    if not isinstance(labels, list) or not all(isinstance(label, str) for label in labels):
        raise AnalysisSentimentReleaseError(
            'artifact-manifest.json must define a string labels list.'
        )
    if not isinstance(label_to_id, dict) or not all(
        isinstance(label, str) and isinstance(index, int) for label, index in label_to_id.items()
    ):
        raise AnalysisSentimentReleaseError(
            'artifact-manifest.json must define a string-to-int label_to_id mapping.'
        )
    if not isinstance(training_config, dict):
        raise AnalysisSentimentReleaseError(
            'artifact-manifest.json must define a training_config mapping.'
        )
    if training_config.get('max_length') != _RUNTIME_MAX_LENGTH:
        raise AnalysisSentimentReleaseError(
            'artifact-manifest.json training_config.max_length must remain 256.'
        )

    label_order = tuple(labels)
    expected_mapping = {label: index for index, label in enumerate(label_order)}
    if label_to_id != expected_mapping:
        raise AnalysisSentimentReleaseError(
            'artifact-manifest.json label_to_id must match the declared labels order.'
        )
    return label_order


def _validate_training_config(path: Path) -> None:
    payload = _read_yaml(path)
    if payload.get('max_length') != _RUNTIME_MAX_LENGTH:
        raise AnalysisSentimentReleaseError('training_config.yaml max_length must remain 256.')


def _validate_required_release_files(release_path: Path) -> None:
    if not release_path.exists():
        raise AnalysisSentimentReleaseError(
            f'Staged sentiment release path does not exist: {release_path}'
        )
    if not release_path.is_dir():
        raise AnalysisSentimentReleaseError(
            f'Staged sentiment release path is not a directory: {release_path}'
        )
    missing_files = [
        filename for filename in _REQUIRED_RELEASE_FILES if not (release_path / filename).is_file()
    ]
    if missing_files:
        missing_files_str = ', '.join(missing_files)
        raise AnalysisSentimentReleaseError(
            f'Staged sentiment release is incomplete. Missing: {missing_files_str}.'
        )


def _load_release_metadata(release_path: Path) -> _ReleaseMetadata:
    _validate_required_release_files(release_path)
    label_order = _normalize_label_map(release_path / 'label_map.json')
    manifest_label_order = _normalize_label_mapping_from_manifest(
        release_path / 'artifact-manifest.json'
    )
    config_label_order = _normalize_label_mapping_from_config(release_path / 'config.json')
    _validate_training_config(release_path / 'training_config.yaml')

    if manifest_label_order != label_order:
        raise AnalysisSentimentReleaseError(
            'artifact-manifest.json label order drifted from label_map.json.'
        )
    if config_label_order != label_order:
        raise AnalysisSentimentReleaseError(
            'config.json label mapping drifted from label_map.json.'
        )

    return _ReleaseMetadata(label_order=label_order)


class PrimarySentimentInferenceService:
    def __init__(
        self,
        *,
        release_path: Path,
        tokenizer_loader: Any | None = None,
        model_loader: Any | None = None,
    ) -> None:
        self.release_path = release_path
        self.max_length = _RUNTIME_MAX_LENGTH
        self._metadata = _load_release_metadata(release_path)
        self._tokenizer_loader = tokenizer_loader or _load_auto_tokenizer().from_pretrained
        self._model_loader = model_loader or _load_auto_model().from_pretrained
        try:
            self._tokenizer: _Tokenizer = self._tokenizer_loader(
                release_path,
                local_files_only=True,
            )
        except Exception as exc:  # pragma: no cover - transformers error surface varies
            raise AnalysisSentimentReleaseError(
                f'Failed to load the staged sentiment tokenizer from {release_path}.'
            ) from exc
        try:
            self._model: _SequenceClassificationModel = self._model_loader(
                release_path,
                local_files_only=True,
            )
        except Exception as exc:  # pragma: no cover - transformers error surface varies
            raise AnalysisSentimentReleaseError(
                f'Failed to load the staged sentiment model from {release_path}.'
            ) from exc
        model_num_labels = getattr(self._model.config, 'num_labels', None)
        if model_num_labels != len(self._metadata.label_order):
            raise AnalysisSentimentReleaseError(
                'Model config num_labels drifted from label_map.json.'
            )
        self._model.eval()

    @classmethod
    def from_settings(cls, *, settings: Any) -> PrimarySentimentInferenceService:
        return cls(release_path=resolve_model_release_path(settings=settings))

    def prepare_text(self, text: str) -> PreparedPrimarySentimentText:
        token_ids = self._tokenizer.encode(text, add_special_tokens=True)
        if len(token_ids) <= self.max_length:
            return PreparedPrimarySentimentText(text=text, truncated=False)

        truncated_text = self._tokenizer.decode(
            token_ids[: self.max_length],
            skip_special_tokens=True,
            clean_up_tokenization_spaces=False,
        ).strip()
        return PreparedPrimarySentimentText(text=truncated_text, truncated=True)

    def infer(self, text: str) -> PrimarySentimentInferenceResult:
        torch = _load_torch()
        encoded = self._tokenizer(
            text,
            truncation=True,
            max_length=self.max_length,
            return_tensors='pt',
        )
        with torch.no_grad():
            outputs = self._model(**encoded)
            logits = outputs.logits

        if (
            logits.ndim != 2
            or logits.shape[0] != 1
            or logits.shape[1] != len(self._metadata.label_order)
        ):
            raise AnalysisSentimentReleaseError(
                'Model logits shape does not match the primary sentiment contract.'
            )
        probabilities_tensor = torch.nn.functional.softmax(logits, dim=-1)[0]

        probabilities_by_label = {
            label: float(probabilities_tensor[index].item())
            for index, label in enumerate(self._metadata.label_order)
        }
        winning_index = int(torch.argmax(probabilities_tensor, dim=-1).item())
        winning_label = self._metadata.label_order[winning_index]

        return PrimarySentimentInferenceResult(
            primary_sentiment_label=winning_label,
            primary_confidence_score=probabilities_by_label[winning_label],
            primary_sentiment_distribution={
                label: probabilities_by_label[label] for label in _PROBABILITY_OUTPUT_ORDER
            },
        )


class GeminiSentimentFallbackService:
    def __init__(
        self,
        *,
        api_key: str | None,
        api_keys: list[str] | tuple[str, ...] | None = None,
        model_name: str,
        pool_name: str = GEMINI_POOL_SENTIMENT,
        client_factory: Any | None = None,
        config_factory: Any | None = None,
        cooldown_store: GeminiCooldownStore | None = None,
    ) -> None:
        self.model_name = model_name
        self.pool_name = pool_name
        self._client_factory = client_factory or _build_gemini_client
        self._config_factory = config_factory or _build_gemini_generate_content_config
        self._cooldown_store = cooldown_store or GeminiCooldownStore.default()
        configured_api_keys = [
            key.strip() for key in (api_keys or []) if isinstance(key, str) and key.strip()
        ]
        if not configured_api_keys and isinstance(api_key, str) and api_key.strip():
            configured_api_keys = [api_key.strip()]
        self._api_keys = tuple(configured_api_keys)
        self._clients: dict[str, Any] = {}

    @classmethod
    def from_settings(cls, *, settings: Any) -> GeminiSentimentFallbackService:
        pool = GeminiApiKeyPool.from_settings(
            settings=settings,
            pool_name=GEMINI_POOL_SENTIMENT,
        )
        return cls(
            api_key=None,
            api_keys=pool.api_keys,
            model_name=settings.analysis_pipeline_gemini_model,
            pool_name=pool.pool_name,
            cooldown_store=GeminiCooldownStore.default(),
        )

    def infer(
        self,
        text: str,
        *,
        metadata: Mapping[str, object] | None = None,
    ) -> GeminiSentimentInferenceResult:
        if not text.strip():
            return neutral_gemini_sentiment_result()
        if not self._api_keys:
            raise GeminiSentimentError(
                'Gemini API key is not configured.',
                error_category='missing_api_key',
            )

        reference_time = ensure_timezone(now())
        available_keys = self._cooldown_store.available_api_keys(
            pool_name=self.pool_name,
            api_keys=self._api_keys,
            reference_time=reference_time,
        )
        if not available_keys:
            raise GeminiSentimentError(
                'Gemini sentiment pool is cooling down.',
                error_category='cooldown_active',
            )

        last_retryable_error: Exception | None = None
        total_keys = len(available_keys)
        for attempt_index, api_key in enumerate(available_keys, start=1):
            started_at = perf_counter()
            response: Any | None = None
            try:
                response = self._get_client(api_key=api_key).models.generate_content(
                    model=self.model_name,
                    contents=build_gemini_sentiment_prompt(text),
                    config=self._config_factory(),
                )
                payload = self._extract_payload(response)
                result = self._normalize_payload(payload)
            except GeminiSentimentError as exc:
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
                directive = classify_gemini_retry(
                    exc,
                    reference_time=reference_time,
                )
                if directive.cooldown_until is not None:
                    self._cooldown_store.set_key_cooldown(
                        pool_name=self.pool_name,
                        api_key=api_key,
                        cooldown_until=directive.cooldown_until,
                    )
                if directive.pool_cooldown_until is not None:
                    self._cooldown_store.set_pool_cooldown(
                        pool_name=self.pool_name,
                        cooldown_until=directive.pool_cooldown_until,
                    )
                self._log_request(
                    metadata=metadata,
                    outcome='failed',
                    latency_ms=self._latency_ms(started_at),
                    response=response,
                    error_category=directive.error_category,
                    exception_type=type(exc).__name__,
                    exception_message=str(exc),
                    attempt_index=attempt_index,
                    total_keys=total_keys,
                    retry_next_key=attempt_index < total_keys and directive.retry_next_key,
                    cooldown_until=directive.cooldown_until or directive.pool_cooldown_until,
                )
                if directive.pool_cooldown_until is not None:
                    raise GeminiSentimentError(
                        'Gemini sentiment pool is cooling down.',
                        error_category='cooldown_active',
                    ) from exc
                retry_next_key = attempt_index < total_keys and directive.retry_next_key
                if retry_next_key:
                    last_retryable_error = exc
                    continue
                raise GeminiSentimentError(
                    'Gemini sentiment request failed.',
                    error_category=directive.error_category,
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

        raise GeminiSentimentError(
            'Gemini sentiment request failed.',
            error_category='client_error',
        ) from last_retryable_error

    def _get_client(self, *, api_key: str) -> Any:
        client = self._clients.get(api_key)
        if client is None:
            try:
                client = self._client_factory(api_key=api_key)
            except Exception as exc:
                raise GeminiSentimentError(
                    'Gemini client initialization failed.',
                    error_category='client_initialization_failed',
                ) from exc
            self._clients[api_key] = client
        return client

    def _extract_payload(self, response: Any) -> object:
        if isinstance(response.parsed, dict):
            return response.parsed
        response_text = response.text
        if not isinstance(response_text, str) or not response_text.strip():
            raise GeminiSentimentContractError(
                'Gemini response text is empty.',
                error_category='empty_response',
            )
        try:
            return json.loads(response_text)
        except json.JSONDecodeError as exc:
            raise GeminiSentimentContractError(
                'Gemini response is not valid JSON.',
                error_category='invalid_json',
            ) from exc

    def _normalize_payload(self, payload: object) -> GeminiSentimentInferenceResult:
        if not isinstance(payload, dict):
            raise GeminiSentimentContractError(
                'Gemini payload must be a JSON object.',
                error_category='non_object_payload',
            )
        if set(payload) != set(_PROBABILITY_OUTPUT_ORDER):
            raise GeminiSentimentContractError(
                'Gemini payload must contain exactly positive, neutral, and negative keys.',
                error_category='invalid_keys',
            )

        normalized_distribution: dict[str, float] = {}
        for label in _PROBABILITY_OUTPUT_ORDER:
            value = payload[label]
            if isinstance(value, bool) or not isinstance(value, int | float):
                raise GeminiSentimentContractError(
                    f'Gemini payload value for {label} must be numeric.',
                    error_category='invalid_value_type',
                )
            numeric_value = float(value)
            if not 0.0 <= numeric_value <= 1.0:
                raise GeminiSentimentContractError(
                    f'Gemini payload value for {label} must be between 0.0 and 1.0.',
                    error_category='out_of_range_value',
                )
            normalized_distribution[label] = numeric_value

        probability_sum = sum(normalized_distribution.values())
        if abs(probability_sum - 1.0) > _PROBABILITY_SUM_TOLERANCE:
            raise GeminiSentimentContractError(
                'Gemini payload probabilities must sum to 1.0.',
                error_category='invalid_probability_sum',
            )

        winning_label = max(
            _PROBABILITY_OUTPUT_ORDER,
            key=lambda label: normalized_distribution[label],
        )
        return GeminiSentimentInferenceResult(
            sentiment_label=winning_label,
            confidence_score=normalized_distribution[winning_label],
            sentiment_distribution=normalized_distribution,
        )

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
        cooldown_until: datetime | None = None,
    ) -> None:
        log_fields: dict[str, object] = {
            'event': 'analysis_gemini_sentiment_fallback',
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
            if response.response_id:
                log_fields['response_id'] = response.response_id
            if response.model_version:
                log_fields['model_version'] = response.model_version
            if response.usage_metadata is not None:
                usage_metadata = response.usage_metadata
                for field_name, log_key in (
                    ('prompt_token_count', 'prompt_token_count'),
                    ('candidates_token_count', 'candidates_token_count'),
                    ('total_token_count', 'total_token_count'),
                ):
                    value = getattr(usage_metadata, field_name, None)
                    if value is not None:
                        log_fields[log_key] = value
        if error_category:
            log_fields['error_category'] = error_category
        if exception_type:
            log_fields['exception_type'] = exception_type
        if exception_message:
            log_fields['exception_message'] = exception_message
        if retry_next_key:
            log_fields['retry_next_key'] = True
        if cooldown_until is not None:
            log_fields['cooldown_until'] = cooldown_until.isoformat()
        log_method = logger.info if outcome == 'success' else logger.warning
        analysis_target = 'response'
        if metadata is not None:
            raw_target = metadata.get('analysis_target')
            if isinstance(raw_target, str) and raw_target.strip():
                analysis_target = raw_target.strip()

        message = f'Gemini sentiment fallback {outcome} ({analysis_target})'
        if error_category:
            message = f'{message}: {error_category}'
        if exception_type:
            message = f'{message} [{exception_type}]'
        if exception_message:
            message = f'{message} {exception_message.strip()}'
        message = f'{message} (pool={self.pool_name} key={attempt_index}/{total_keys})'
        if cooldown_until is not None:
            message = f'{message} cooldown until {cooldown_until.isoformat()}'
        if retry_next_key:
            message = f'{message} retrying next key'
        log_method(f'{message}.', extra=log_fields)

    def _latency_ms(self, started_at: float) -> int:
        return int((perf_counter() - started_at) * 1000)


class AuthoritativeSentimentService:
    def __init__(
        self,
        *,
        settings: Any,
        primary_service: PrimarySentimentInferenceService,
        gemini_service: GeminiSentimentFallbackService | None = None,
    ) -> None:
        self._settings = settings
        self._primary_service = primary_service
        self._gemini_service = gemini_service

    @classmethod
    def from_settings(cls, *, settings: Any) -> AuthoritativeSentimentService:
        return cls(
            settings=settings,
            primary_service=PrimarySentimentInferenceService.from_settings(settings=settings),
            gemini_service=(
                GeminiSentimentFallbackService.from_settings(settings=settings)
                if settings.analysis_pipeline_gemini_enabled
                else None
            ),
        )

    def prepare_text(self, text: str) -> PreparedPrimarySentimentText:
        return self._primary_service.prepare_text(text)

    def analyze(
        self,
        text: str,
        *,
        metadata: Mapping[str, object] | None = None,
    ) -> AuthoritativeSentimentResult:
        primary_result = self._primary_service.infer(text)
        if not should_route_to_gemini_fallback(
            settings=self._settings,
            primary_confidence_score=primary_result.primary_confidence_score,
        ):
            return self._build_result(
                primary=primary_result,
                authoritative=GeminiSentimentInferenceResult(
                    sentiment_label=primary_result.primary_sentiment_label,
                    confidence_score=primary_result.primary_confidence_score,
                    sentiment_distribution=primary_result.primary_sentiment_distribution,
                ),
                analysis_source='primary',
                low_confidence=False,
            )

        if self._gemini_service is None:
            return self._build_result(
                primary=primary_result,
                authoritative=GeminiSentimentInferenceResult(
                    sentiment_label=primary_result.primary_sentiment_label,
                    confidence_score=primary_result.primary_confidence_score,
                    sentiment_distribution=primary_result.primary_sentiment_distribution,
                ),
                analysis_source='primary',
                low_confidence=False,
            )

        try:
            authoritative_result = self._gemini_service.infer(text, metadata=metadata)
        except GeminiSentimentError:
            return self._build_result(
                primary=primary_result,
                authoritative=GeminiSentimentInferenceResult(
                    sentiment_label=primary_result.primary_sentiment_label,
                    confidence_score=primary_result.primary_confidence_score,
                    sentiment_distribution=primary_result.primary_sentiment_distribution,
                ),
                analysis_source='primary_fallback',
                low_confidence=True,
            )

        return self._build_result(
            primary=primary_result,
            authoritative=authoritative_result,
            analysis_source='gemini',
            low_confidence=False,
        )

    def _build_result(
        self,
        *,
        primary: PrimarySentimentInferenceResult,
        authoritative: GeminiSentimentInferenceResult,
        analysis_source: str,
        low_confidence: bool,
    ) -> AuthoritativeSentimentResult:
        return AuthoritativeSentimentResult(
            primary_sentiment_label=primary.primary_sentiment_label,
            primary_confidence_score=primary.primary_confidence_score,
            primary_sentiment_distribution=primary.primary_sentiment_distribution,
            sentiment_label=authoritative.sentiment_label,
            confidence_score=authoritative.confidence_score,
            sentiment_distribution=authoritative.sentiment_distribution,
            analysis_source=analysis_source,
            low_confidence=low_confidence,
        )


__all__ = [
    'AuthoritativeSentimentResult',
    'AuthoritativeSentimentService',
    'GeminiSentimentContractError',
    'GeminiSentimentError',
    'GeminiSentimentFallbackService',
    'GeminiSentimentInferenceResult',
    'PreparedPrimarySentimentText',
    'PrimarySentimentInferenceResult',
    'PrimarySentimentInferenceService',
    'build_gemini_sentiment_prompt',
    'neutral_gemini_sentiment_result',
    'should_route_to_gemini_fallback',
]
