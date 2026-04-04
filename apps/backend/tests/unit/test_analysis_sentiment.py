from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
import torch
from app.services.evaluations.analysis_sentiment import (
    AnalysisSentimentReleaseError,
    PrimarySentimentInferenceService,
    resolve_model_release_path,
)

BACKEND_ROOT = Path(__file__).resolve().parents[2]
STAGED_RELEASE_PATH = (
    BACKEND_ROOT
    / 'models'
    / 'sentiment'
    / 'releases'
    / 'hunterkart-proficiency-xlm-roberta-sentiment-analysis'
)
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


class _TokenizerSpy:
    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []

    def __call__(
        self,
        text: str,
        *,
        truncation: bool,
        max_length: int,
        return_tensors: str,
    ) -> dict[str, torch.Tensor]:
        self.calls.append(
            {
                'text': text,
                'truncation': truncation,
                'max_length': max_length,
                'return_tensors': return_tensors,
            }
        )
        return {
            'input_ids': torch.tensor([[101, 102, 103]], dtype=torch.long),
            'attention_mask': torch.tensor([[1, 1, 1]], dtype=torch.long),
        }


class _ModelSpy:
    def __init__(self, logits: list[float], *, num_labels: int = 3) -> None:
        self.logits = torch.tensor([logits], dtype=torch.float32)
        self.eval_called = False
        self.config = SimpleNamespace(num_labels=num_labels)

    def eval(self) -> None:
        self.eval_called = True

    def __call__(self, **inputs: torch.Tensor) -> SimpleNamespace:
        assert 'input_ids' in inputs
        return SimpleNamespace(logits=self.logits)


def _write_fake_release(
    tmp_path: Path,
    *,
    label_map: dict[str, object] | None = None,
    config: dict[str, object] | None = None,
    manifest: dict[str, object] | None = None,
    training_config_text: str | None = None,
) -> Path:
    release_path = tmp_path / 'fake-release'
    release_path.mkdir()

    (release_path / 'label_map.json').write_text(
        json.dumps(
            label_map
            or {
                'labels': ['negative', 'neutral', 'positive'],
                'label_to_id': {'negative': 0, 'neutral': 1, 'positive': 2},
            }
        ),
        encoding='utf-8',
    )
    (release_path / 'config.json').write_text(
        json.dumps(
            config
            or {
                'id2label': {'0': 'negative', '1': 'neutral', '2': 'positive'},
                'label2id': {'negative': 0, 'neutral': 1, 'positive': 2},
            }
        ),
        encoding='utf-8',
    )
    (release_path / 'artifact-manifest.json').write_text(
        json.dumps(
            manifest
            or {
                'labels': ['negative', 'neutral', 'positive'],
                'label_to_id': {'negative': 0, 'neutral': 1, 'positive': 2},
                'training_config': {'max_length': 256},
            }
        ),
        encoding='utf-8',
    )
    (release_path / 'training_config.yaml').write_text(
        training_config_text or 'max_length: 256\n',
        encoding='utf-8',
    )

    for filename in _REQUIRED_RELEASE_FILES:
        target = release_path / filename
        if target.exists():
            continue
        target.write_text('{}', encoding='utf-8')

    return release_path


def test_resolve_model_release_path_uses_backend_relative_root() -> None:
    settings = SimpleNamespace(
        analysis_pipeline_model_root='models/sentiment/releases',
        analysis_pipeline_model_release_name='hunterkart-proficiency-xlm-roberta-sentiment-analysis',
    )

    assert resolve_model_release_path(settings=settings) == STAGED_RELEASE_PATH


def test_resolve_model_release_path_rejects_slash_form_identifier() -> None:
    settings = SimpleNamespace(
        analysis_pipeline_model_root='models/sentiment/releases',
        analysis_pipeline_model_release_name='hunterkart/proficiency-xlm-roberta-sentiment-analysis',
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='staged local release name, not a path',
    ):
        resolve_model_release_path(settings=settings)


def test_loader_rejects_missing_required_release_file(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)
    (release_path / 'tokenizer.json').unlink()

    with pytest.raises(AnalysisSentimentReleaseError, match='Missing: tokenizer.json'):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_required_path_that_is_not_a_file(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)
    (release_path / 'tokenizer.json').unlink()
    (release_path / 'tokenizer.json').mkdir()

    with pytest.raises(AnalysisSentimentReleaseError, match='Missing: tokenizer.json'):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_malformed_label_map_metadata(tmp_path: Path) -> None:
    release_path = _write_fake_release(
        tmp_path,
        label_map={
            'labels': ['negative', 'neutral', 'positive'],
            'label_to_id': {'negative': 0, 'neutral': 1},
        },
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='label_map.json label_to_id must match the declared labels order',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_invalid_config_json(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)
    (release_path / 'config.json').write_text('{', encoding='utf-8')

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='config.json is not valid JSON',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_metadata_drift_from_label_map(tmp_path: Path) -> None:
    release_path = _write_fake_release(
        tmp_path,
        manifest={
            'labels': ['positive', 'neutral', 'negative'],
            'label_to_id': {'positive': 0, 'neutral': 1, 'negative': 2},
            'training_config': {'max_length': 256},
        },
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='artifact-manifest.json label order drifted from label_map.json',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_config_label_drift_from_label_map(tmp_path: Path) -> None:
    release_path = _write_fake_release(
        tmp_path,
        config={
            'id2label': {'0': 'positive', '1': 'neutral', '2': 'negative'},
            'label2id': {'positive': 0, 'neutral': 1, 'negative': 2},
        },
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='config.json label mapping drifted from label_map.json',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_training_config_max_length_drift(tmp_path: Path) -> None:
    release_path = _write_fake_release(
        tmp_path,
        training_config_text='max_length: 128\n',
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='training_config.yaml max_length must remain 256',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_invalid_training_config_yaml(tmp_path: Path) -> None:
    release_path = _write_fake_release(
        tmp_path,
        training_config_text='max_length: [256\n',
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='training_config.yaml is not valid YAML',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_model_num_labels_drift(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='Model config num_labels drifted from label_map.json',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7], num_labels=4),
        )


def test_loader_rejects_tokenizer_load_failures(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)

    def _raise_tokenizer(*args: Any, **kwargs: Any) -> _TokenizerSpy:
        raise ValueError('bad tokenizer payload')

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='Failed to load the staged sentiment tokenizer',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=_raise_tokenizer,
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_model_load_failures(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)

    def _raise_model(*args: Any, **kwargs: Any) -> _ModelSpy:
        raise ValueError('bad model payload')

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='Failed to load the staged sentiment model',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=_raise_model,
        )


def test_infer_uses_label_map_authority_and_enforces_max_length_256(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)
    tokenizer = _TokenizerSpy()
    model = _ModelSpy([0.2, 0.1, 3.2])
    service = PrimarySentimentInferenceService(
        release_path=release_path,
        tokenizer_loader=lambda *args, **kwargs: tokenizer,
        model_loader=lambda *args, **kwargs: model,
    )

    result = service.infer('The response text can be any length; truncation is a runtime concern.')

    assert model.eval_called is True
    assert tokenizer.calls == [
        {
            'text': 'The response text can be any length; truncation is a runtime concern.',
            'truncation': True,
            'max_length': 256,
            'return_tensors': 'pt',
        }
    ]
    assert result.primary_sentiment_label == 'positive'
    assert result.primary_confidence_score == pytest.approx(
        result.primary_sentiment_distribution['positive']
    )
    assert list(result.primary_sentiment_distribution) == ['positive', 'neutral', 'negative']
    assert sum(result.primary_sentiment_distribution.values()) == pytest.approx(1.0)


def test_infer_rejects_unexpected_logits_shape(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)
    tokenizer = _TokenizerSpy()

    class _BadShapeModel(_ModelSpy):
        def __init__(self) -> None:
            super().__init__([0.2, 0.1, 3.2])
            self.logits = torch.tensor([[[0.2, 0.1, 3.2]]], dtype=torch.float32)

    service = PrimarySentimentInferenceService(
        release_path=release_path,
        tokenizer_loader=lambda *args, **kwargs: tokenizer,
        model_loader=lambda *args, **kwargs: _BadShapeModel(),
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='Model logits shape does not match the primary sentiment contract',
    ):
        service.infer('shape mismatch')


def test_staged_release_produces_primary_output_shape() -> None:
    service = PrimarySentimentInferenceService(release_path=STAGED_RELEASE_PATH)

    result = service.infer(
        'This faculty member explains concepts clearly and keeps the class engaging.'
    )

    assert result.primary_sentiment_label in {'negative', 'neutral', 'positive'}
    assert 0.0 <= result.primary_confidence_score <= 1.0
    assert list(result.primary_sentiment_distribution) == ['positive', 'neutral', 'negative']
    assert set(result.primary_sentiment_distribution) == {'positive', 'neutral', 'negative'}
    assert sum(result.primary_sentiment_distribution.values()) == pytest.approx(1.0)
