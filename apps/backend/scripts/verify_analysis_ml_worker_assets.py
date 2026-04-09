from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))


def load_settings():
    from app.core.config import Settings

    env_path = BACKEND_ROOT / '.env'
    if env_path.is_file():
        return Settings(_env_file=env_path)
    return Settings(_env_file=None)


def verify_analysis_ml_worker_assets(
    settings: Any,
    *,
    primary_service_factory=None,
    keyphrase_runtime_validator=None,
) -> None:
    from app.services.evaluations.analysis_keyphrases import (
        AnalysisKeyphraseAssetError,
        AnalysisKeyphraseService,
    )
    from app.services.evaluations.analysis_sentiment import (
        AnalysisSentimentError,
        PrimarySentimentInferenceService,
    )

    primary_service_factory = (
        primary_service_factory or PrimarySentimentInferenceService.from_settings
    )
    keyphrase_runtime_validator = (
        keyphrase_runtime_validator or AnalysisKeyphraseService.validate_runtime_assets
    )

    try:
        primary_service_factory(settings=settings)
    except AnalysisSentimentError as exc:
        raise RuntimeError(
            'The staged sentiment runtime is not ready for analysis-ml worker startup.'
        ) from exc
    except Exception as exc:  # pragma: no cover - dependency/runtime surface varies
        raise RuntimeError(
            'Analysis-ml worker failed to initialize the staged sentiment runtime.'
        ) from exc

    try:
        keyphrase_runtime_validator(settings=settings)
    except AnalysisKeyphraseAssetError as exc:
        raise RuntimeError(
            'The configured KeyBERT or spaCy assets are not ready for analysis-ml worker startup.'
        ) from exc
    except Exception as exc:  # pragma: no cover - dependency/runtime surface varies
        raise RuntimeError(
            'Analysis-ml worker failed to initialize the local keyphrase runtime assets.'
        ) from exc

    print(
        'analysis-ml worker assets verified '
        f'(release={settings.analysis_pipeline_model_release_name}, '
        f'keybert={settings.analysis_pipeline_keybert_model_name}, '
        f'spacy={settings.analysis_pipeline_spacy_model_name})'
    )


def main() -> int:
    try:
        verify_analysis_ml_worker_assets(load_settings())
    except Exception as exc:
        print(f'Analysis-ml worker asset check failed: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
