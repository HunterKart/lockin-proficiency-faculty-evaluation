from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest
from app.core.config import Settings
from app.services.evaluations.analysis_keyphrases import (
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
        calls.append(str(settings.analysis_pipeline_spacy_model_name))

    provisioned = bootstrap_analysis_keyphrase_assets.ensure_analysis_keyphrase_assets(
        Settings(_env_file=None),
        validate_assets=_validate_assets,
    )

    assert provisioned is False
    assert calls == ['en_core_web_sm']


def test_ensure_analysis_keyphrase_assets_raises_when_spacy_model_is_missing() -> None:
    def _validate_assets(*, settings: Settings) -> None:
        _ = settings
        raise AnalysisKeyphraseSpacyModelError('missing spacy model')

    with pytest.raises(RuntimeError, match='spaCy model is missing'):
        bootstrap_analysis_keyphrase_assets.ensure_analysis_keyphrase_assets(
            Settings(_env_file=None),
            validate_assets=_validate_assets,
        )
