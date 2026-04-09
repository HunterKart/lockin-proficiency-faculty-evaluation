from __future__ import annotations

import sys
from collections.abc import Callable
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


def cache_sentence_transformer(*, model_name: str) -> Any:
    from sentence_transformers import SentenceTransformer

    return SentenceTransformer(model_name)


def ensure_analysis_keyphrase_assets(
    settings,
    *,
    validate_assets: Callable[..., None] | None = None,
    sentence_transformer_factory: Callable[..., Any] | None = None,
) -> bool:
    from app.services.evaluations.analysis_keyphrases import (
        AnalysisKeyphraseEmbedderAssetError,
        AnalysisKeyphraseService,
        AnalysisKeyphraseSpacyModelError,
    )

    validate_assets = validate_assets or AnalysisKeyphraseService.validate_runtime_assets
    sentence_transformer_factory = sentence_transformer_factory or cache_sentence_transformer

    try:
        validate_assets(settings=settings)
    except AnalysisKeyphraseSpacyModelError as exc:
        raise RuntimeError(
            'The configured spaCy model is missing from the backend environment. '
            'Reinstall backend dependencies or rebuild the backend image.'
        ) from exc
    except AnalysisKeyphraseEmbedderAssetError:
        model_name = str(settings.analysis_pipeline_keybert_model_name)
        print(f'Provisioning analysis keyphrase assets for {model_name}...')
        try:
            sentence_transformer_factory(model_name=model_name)
        except Exception as exc:  # pragma: no cover - dependency/runtime surface varies
            raise RuntimeError(
                'Failed to cache the configured KeyBERT embedder during bootstrap.'
            ) from exc
        try:
            validate_assets(settings=settings)
        except AnalysisKeyphraseSpacyModelError as exc:
            raise RuntimeError(
                'The configured spaCy model is missing from the backend environment after '
                'KeyBERT cache bootstrap. Reinstall backend dependencies or rebuild the '
                'backend image.'
            ) from exc
        except AnalysisKeyphraseEmbedderAssetError as exc:
            raise RuntimeError(
                'Keyphrase asset bootstrap finished, but runtime validation still failed.'
            ) from exc
        print('Analysis keyphrase assets are ready.')
        return True

    print('Analysis keyphrase assets are already available locally.')
    return False


def main() -> int:
    try:
        ensure_analysis_keyphrase_assets(load_settings())
    except Exception as exc:
        print(f'Analysis keyphrase asset bootstrap failed: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
