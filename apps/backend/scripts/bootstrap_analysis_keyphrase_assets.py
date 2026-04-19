from __future__ import annotations

import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))


def load_settings():
    from app.core.config import Settings

    env_path = BACKEND_ROOT / '.env'
    if env_path.is_file():
        return Settings(_env_file=env_path)
    return Settings(_env_file=None)


def ensure_analysis_keyphrase_assets(
    settings,
    *,
    validate_assets=None,
) -> bool:
    from app.services.evaluations.analysis_keyphrases import (
        AnalysisKeyphraseService,
        AnalysisKeyphraseSpacyModelError,
    )

    validate_assets = validate_assets or AnalysisKeyphraseService.validate_runtime_assets

    try:
        validate_assets(settings=settings)
    except AnalysisKeyphraseSpacyModelError as exc:
        raise RuntimeError(
            'The configured spaCy model is missing from the backend environment. '
            'Reinstall backend dependencies or rebuild the backend image.'
        ) from exc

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
