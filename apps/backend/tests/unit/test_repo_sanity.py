from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

MODULE_PATH = Path(__file__).resolve().parents[4] / 'scripts' / 'repo_sanity.py'
MODULE_SPEC = importlib.util.spec_from_file_location('repo_sanity', MODULE_PATH)
assert MODULE_SPEC is not None
assert MODULE_SPEC.loader is not None
repo_sanity = importlib.util.module_from_spec(MODULE_SPEC)
MODULE_SPEC.loader.exec_module(repo_sanity)


def test_find_unexpected_venvs_passes_when_no_venv_exists(tmp_path: Path) -> None:
    assert repo_sanity.find_unexpected_venvs(tmp_path) == []


def test_find_unexpected_venvs_allows_backend_venv_only(tmp_path: Path) -> None:
    allowed = tmp_path / 'apps/backend/.venv'
    allowed.mkdir(parents=True)

    assert repo_sanity.find_unexpected_venvs(tmp_path) == []


def test_find_unexpected_venvs_flags_root_level_venv(tmp_path: Path) -> None:
    unexpected = tmp_path / '.venv'
    unexpected.mkdir()

    assert repo_sanity.find_unexpected_venvs(tmp_path) == [unexpected]


def test_find_unexpected_venvs_flags_legacy_backend_location(tmp_path: Path) -> None:
    unexpected = tmp_path / 'backend/.venv'
    unexpected.mkdir(parents=True)

    assert repo_sanity.find_unexpected_venvs(tmp_path) == [unexpected]


def test_find_unexpected_venvs_flags_unexpected_path_even_when_backend_venv_exists(
    tmp_path: Path,
) -> None:
    (tmp_path / 'apps/backend/.venv').mkdir(parents=True)
    unexpected = tmp_path / 'frontend/.venv'
    unexpected.mkdir(parents=True)

    assert repo_sanity.find_unexpected_venvs(tmp_path) == [unexpected]


def test_find_unexpected_venvs_flags_symlink_named_venv(tmp_path: Path) -> None:
    target = tmp_path / 'shared-env'
    target.mkdir()
    symlink = tmp_path / 'tools/.venv'
    symlink.parent.mkdir(parents=True)

    try:
        symlink.symlink_to(target, target_is_directory=True)
    except (NotImplementedError, OSError) as exc:
        pytest.skip(f'symlink creation is not available: {exc}')

    assert repo_sanity.find_unexpected_venvs(tmp_path) == [symlink]
