from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest
from app.core.config import Settings
from app.services.evaluations.analysis_keyphrases import (
    AnalysisKeyphraseEmbedderAssetError,
    AnalysisKeyphraseSpacyModelError,
)

MODULE_PATH = (
    Path(__file__).resolve().parents[2] / 'scripts' / 'bootstrap_analysis_keyphrase_assets.py'
)
MODULE_SPEC = importlib.util.spec_from_file_location(
    'bootstrap_analysis_keyphrase_assets',
    MODULE_PATH,
)
assert MODULE_SPEC is not None
assert MODULE_SPEC.loader is not None
bootstrap_analysis_keyphrase_assets = importlib.util.module_from_spec(MODULE_SPEC)
MODULE_SPEC.loader.exec_module(bootstrap_analysis_keyphrase_assets)


def test_ensure_analysis_keyphrase_assets_skips_bootstrap_when_assets_are_ready() -> None:
    calls: list[str] = []

    def _validate_assets(*, settings: Settings) -> None:
        calls.append(str(settings.analysis_pipeline_keybert_model_name))

    provisioned = bootstrap_analysis_keyphrase_assets.ensure_analysis_keyphrase_assets(
        Settings(_env_file=None),
        validate_assets=_validate_assets,
    )

    assert provisioned is False
    assert calls == ['sentence-transformers/paraphrase-xlm-r-multilingual-v1']


def test_ensure_analysis_keyphrase_assets_provisions_and_revalidates() -> None:
    validation_calls = 0
    recorded: dict[str, list[str]] = {'models': [], 'spacy': []}

    def _validate_assets(*, settings: Settings) -> None:
        nonlocal validation_calls
        validation_calls += 1
        if validation_calls == 1:
            raise AnalysisKeyphraseEmbedderAssetError('missing')

    def _sentence_transformer_factory(*, model_name: str) -> object:
        recorded['models'].append(model_name)
        return object()

    provisioned = bootstrap_analysis_keyphrase_assets.ensure_analysis_keyphrase_assets(
        Settings(_env_file=None),
        validate_assets=_validate_assets,
        sentence_transformer_factory=_sentence_transformer_factory,
    )

    assert provisioned is True
    assert validation_calls == 2
    assert recorded == {
        'models': ['sentence-transformers/paraphrase-xlm-r-multilingual-v1'],
        'spacy': [],
    }


def test_ensure_analysis_keyphrase_assets_raises_when_post_bootstrap_validation_still_fails() -> (
    None
):
    def _validate_assets(*, settings: Settings) -> None:
        _ = settings
        raise AnalysisKeyphraseEmbedderAssetError('still missing')

    with pytest.raises(RuntimeError, match='runtime validation still failed'):
        bootstrap_analysis_keyphrase_assets.ensure_analysis_keyphrase_assets(
            Settings(_env_file=None),
            validate_assets=_validate_assets,
            sentence_transformer_factory=lambda *, model_name: object(),
        )


def test_ensure_analysis_keyphrase_assets_raises_when_spacy_model_is_missing() -> None:
    def _validate_assets(*, settings: Settings) -> None:
        _ = settings
        raise AnalysisKeyphraseSpacyModelError('missing spacy model')

    with pytest.raises(RuntimeError, match='spaCy model is missing'):
        bootstrap_analysis_keyphrase_assets.ensure_analysis_keyphrase_assets(
            Settings(_env_file=None),
            validate_assets=_validate_assets,
        )
