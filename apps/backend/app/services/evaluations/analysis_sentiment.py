from __future__ import annotations

import json
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import yaml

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

_PRIMARY_SENTIMENT_SERVICE_CACHE: dict[Path, PrimarySentimentInferenceService] = {}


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
    """Raised when staged release payload is missing or malformed."""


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
        except Exception as exc:  # pragma: no cover
            raise AnalysisSentimentReleaseError(
                f'Failed to load staged sentiment tokenizer from {release_path}.'
            ) from exc
        try:
            self._model: _SequenceClassificationModel = self._model_loader(
                release_path,
                local_files_only=True,
            )
        except Exception as exc:  # pragma: no cover
            raise AnalysisSentimentReleaseError(
                f'Failed to load staged sentiment model from {release_path}.'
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

    @classmethod
    def cached_from_settings(cls, *, settings: Any) -> PrimarySentimentInferenceService:
        release_path = resolve_model_release_path(settings=settings)
        cached = _PRIMARY_SENTIMENT_SERVICE_CACHE.get(release_path)
        if cached is None:
            cached = cls(release_path=release_path)
            _PRIMARY_SENTIMENT_SERVICE_CACHE[release_path] = cached
        return cached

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
                'Model logits shape does not match primary sentiment contract.'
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


class AuthoritativeSentimentService:
    def __init__(
        self,
        *,
        settings: Any,
        primary_service: PrimarySentimentInferenceService,
    ) -> None:
        self._settings = settings
        self._primary_service = primary_service

    @classmethod
    def from_settings(cls, *, settings: Any) -> AuthoritativeSentimentService:
        return cls(
            settings=settings,
            primary_service=PrimarySentimentInferenceService.cached_from_settings(
                settings=settings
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
        _ = metadata
        primary_result = self._primary_service.infer(text)
        return AuthoritativeSentimentResult(
            primary_sentiment_label=primary_result.primary_sentiment_label,
            primary_confidence_score=primary_result.primary_confidence_score,
            primary_sentiment_distribution=primary_result.primary_sentiment_distribution,
            sentiment_label=primary_result.primary_sentiment_label,
            confidence_score=primary_result.primary_confidence_score,
            sentiment_distribution=primary_result.primary_sentiment_distribution,
            analysis_source='primary',
            low_confidence=(
                primary_result.primary_confidence_score
                < float(self._settings.analysis_pipeline_primary_confidence_threshold)
            ),
        )


__all__ = [
    'AuthoritativeSentimentResult',
    'AuthoritativeSentimentService',
    'PreparedPrimarySentimentText',
    'PrimarySentimentInferenceResult',
    'PrimarySentimentInferenceService',
]
