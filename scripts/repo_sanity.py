#!/usr/bin/env python3
from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ALLOWED_VENV = Path('apps/backend/.venv')
SKIP_DIRS = {
    '.git',
    '.mypy_cache',
    '.pyre',
    '.pytest_cache',
    '.ruff_cache',
    '.turbo',
    '.vite',
    '__pycache__',
    'build',
    'coverage',
    'dist',
    'node_modules',
}


def find_unexpected_venvs(root: Path, allowed_venv: Path = ALLOWED_VENV) -> list[Path]:
    unexpected: list[Path] = []

    for current_root, dirnames, filenames in os.walk(root, topdown=True, followlinks=False):
        current_path = Path(current_root)
        next_dirnames: list[str] = []

        for dirname in dirnames:
            candidate = current_path / dirname
            relative_candidate = candidate.relative_to(root)

            if dirname == '.venv':
                if relative_candidate != allowed_venv:
                    unexpected.append(candidate)
                continue

            if dirname in SKIP_DIRS:
                continue

            next_dirnames.append(dirname)

        dirnames[:] = next_dirnames

        if '.venv' in filenames:
            candidate = current_path / '.venv'
            relative_candidate = candidate.relative_to(root)
            if relative_candidate != allowed_venv:
                unexpected.append(candidate)

    return sorted(set(unexpected), key=lambda path: path.relative_to(root).as_posix())


def main() -> int:
    unexpected = find_unexpected_venvs(ROOT)
    if not unexpected:
        print('repo-sanity passed')
        return 0

    print(
        'repo-sanity failed: unexpected .venv paths detected. '
        'The only supported repo-local backend virtual environment path is apps/backend/.venv.',
        file=sys.stderr,
    )
    for path in unexpected:
        print(f'- {path.relative_to(ROOT)}', file=sys.stderr)
    print(
        'Remove the unexpected path(s), then recreate the backend environment with '
        '`make bootstrap-backend` or `make setup`.',
        file=sys.stderr,
    )
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
