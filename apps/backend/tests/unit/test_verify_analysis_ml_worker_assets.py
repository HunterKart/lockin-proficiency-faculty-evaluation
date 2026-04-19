from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest
from app.core.config import Settings
from app.services.evaluations.analysis_keyphrases import AnalysisKeyphraseAssetError
from app.services.evaluations.analysis_sentiment import AnalysisSentimentReleaseError

MODULE_PATH = (
    Path(__file__).resolve().parents[2] / 'scripts' / 'verify_analysis_ml_worker_assets.py'
)
MODULE_SPEC = importlib.util.spec_from_file_location(
    'verify_analysis_ml_worker_assets',
    MODULE_PATH,
)
assert MODULE_SPEC is not None
assert MODULE_SPEC.loader is not None
verify_analysis_ml_worker_assets = importlib.util.module_from_spec(MODULE_SPEC)
MODULE_SPEC.loader.exec_module(verify_analysis_ml_worker_assets)


def test_verify_analysis_ml_worker_assets_validates_sentiment_and_keyphrase_runtime() -> None:
    calls: list[str] = []

    def _primary_service_factory(*, settings: Settings) -> object:
        calls.append(f'release:{settings.analysis_pipeline_model_release_name}')
        return object()

    def _keyphrase_runtime_validator(*, settings: Settings) -> None:
        calls.append(f'spacy:{settings.analysis_pipeline_spacy_model_name}')

    verify_analysis_ml_worker_assets.verify_analysis_ml_worker_assets(
        Settings(_env_file=None),
        primary_service_factory=_primary_service_factory,
        keyphrase_runtime_validator=_keyphrase_runtime_validator,
    )

    assert calls == [
        'release:hunterkart-proficiency-xlm-roberta-sentiment-analysis',
        'spacy:en_core_web_sm',
    ]


def test_verify_analysis_ml_worker_assets_wraps_sentiment_runtime_errors() -> None:
    def _primary_service_factory(*, settings: Settings) -> object:
        _ = settings
        raise AnalysisSentimentReleaseError('missing release')

    with pytest.raises(RuntimeError, match='staged sentiment runtime is not ready'):
        verify_analysis_ml_worker_assets.verify_analysis_ml_worker_assets(
            Settings(_env_file=None),
            primary_service_factory=_primary_service_factory,
        )


def test_verify_analysis_ml_worker_assets_wraps_keyphrase_runtime_errors() -> None:
    def _keyphrase_runtime_validator(*, settings: Settings) -> None:
        _ = settings
        raise AnalysisKeyphraseAssetError('missing keyphrase assets')

    with pytest.raises(RuntimeError, match='keyphrase runtime assets are not ready'):
        verify_analysis_ml_worker_assets.verify_analysis_ml_worker_assets(
            Settings(_env_file=None),
            primary_service_factory=lambda *, settings: object(),
            keyphrase_runtime_validator=_keyphrase_runtime_validator,
        )
