from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

MODULE_PATH = Path(__file__).resolve().parents[4] / 'scripts' / 'repo_sanity.py'
MODULE_SPEC = importlib.util.spec_from_file_location('repo_sanity', MODULE_PATH)
assert MODULE_SPEC is not None
assert MODULE_SPEC.loader is not None
repo_sanity = importlib.util.module_from_spec(MODULE_SPEC)
sys.modules[MODULE_SPEC.name] = repo_sanity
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


def test_tracked_layout_rejects_legacy_roots_and_real_env_files() -> None:
    tracked_paths = ['apps/backend/app/main.py', 'backend/.env', 'frontend/src/App.tsx']
    roots = {'apps', 'backend', 'frontend'}

    findings = repo_sanity.tracked_layout_findings(tracked_paths, roots)

    assert any(
        'Tracked layout must use apps/backend and apps/frontend only' in finding
        for finding in findings
    )
    assert any('Tracked environment file detected' in finding for finding in findings)
    assert any(
        'Legacy tracked root is not allowed anymore: backend/' in finding for finding in findings
    )


def test_tracked_layout_rejects_misplaced_frontend_code() -> None:
    tracked_paths = [
        'apps/backend/app/main.py',
        'apps/frontend/src/App.tsx',
        'scripts/oops.ts',
    ]
    roots = {'apps'}

    findings = repo_sanity.tracked_layout_findings(tracked_paths, roots)

    assert findings == ['Frontend code files must live under apps/frontend/: scripts/oops.ts']


def test_tracked_layout_allows_gitattributes_root_file() -> None:
    tracked_paths = [
        '.gitattributes',
        'apps/backend/app/main.py',
        'apps/frontend/src/App.tsx',
    ]
    roots = {'apps'}

    findings = repo_sanity.tracked_layout_findings(tracked_paths, roots)

    assert findings == []


def test_workspace_settings_findings_accepts_expected_backend_terminal_profile(
    tmp_path: Path,
) -> None:
    settings_path = tmp_path / '.vscode' / 'settings.json'
    settings_path.parent.mkdir(parents=True)
    settings_path.write_text(
        """
{
  "python.defaultInterpreterPath": "${workspaceFolder}/apps/backend/.venv",
  "python-envs.pythonProjects": [
    {
      "path": "${workspaceFolder}/apps/backend",
      "envManager": "ms-python.python:venv",
      "packageManager": "ms-python.python:pip"
    }
  ],
  "python-envs.workspaceSearchPaths": ["${workspaceFolder}/apps/backend/.venv"],
  "python-envs.terminal.autoActivationType": "command",
  "python.analysis.extraPaths": ["${workspaceFolder}/apps/backend"],
  "terminal.integrated.profiles.linux": {
    "Proficiency Backend (.venv)": {
      "path": "/bin/bash",
      "args": ["--rcfile", "${workspaceFolder}/scripts/vscode-backend-terminal-rc.sh", "-i"],
      "overrideName": true,
      "icon": "python"
    }
  },
  "terminal.integrated.defaultProfile.linux": "Proficiency Backend (.venv)"
}
""".strip(),
        encoding='utf-8',
    )
    (tmp_path / 'scripts').mkdir()
    (tmp_path / 'scripts' / 'vscode-backend-terminal-rc.sh').write_text(
        '#!/usr/bin/env bash\n',
        encoding='utf-8',
    )

    assert repo_sanity.workspace_settings_findings(tmp_path) == []


def test_workspace_settings_findings_requires_backend_terminal_profile_defaults(
    tmp_path: Path,
) -> None:
    settings_path = tmp_path / '.vscode' / 'settings.json'
    settings_path.parent.mkdir(parents=True)
    settings_path.write_text(
        """
{
  "python.defaultInterpreterPath": "${workspaceFolder}/apps/backend/.venv",
  "python-envs.pythonProjects": [],
  "python-envs.workspaceSearchPaths": ["${workspaceFolder}/apps/backend/.venv"],
  "python-envs.terminal.autoActivationType": "command",
  "python.analysis.extraPaths": ["${workspaceFolder}/apps/backend"],
  "terminal.integrated.profiles.linux": {},
  "terminal.integrated.defaultProfile.linux": "bash"
}
""".strip(),
        encoding='utf-8',
    )

    findings = repo_sanity.workspace_settings_findings(tmp_path)

    assert any('tracked Python project' in finding for finding in findings)
    assert any('tracked Linux backend terminal profile' in finding for finding in findings)
    assert any('defaultProfile.linux' in finding for finding in findings)
    assert any(
        'Missing required backend terminal activation script' in finding for finding in findings
    )


def test_existing_stale_paths_detects_opposite_layout_artifacts(tmp_path: Path) -> None:
    (tmp_path / 'backend').mkdir()
    (tmp_path / 'backend/.env').write_text('SECRET_KEY=abc', encoding='utf-8')
    (tmp_path / 'frontend').mkdir()
    (tmp_path / 'frontend/node_modules').mkdir()

    stale_paths = repo_sanity.existing_stale_paths(repo_sanity.APPS_LAYOUT, root=tmp_path)

    assert [path.relative_to(tmp_path).as_posix() for path in stale_paths] == [
        'backend/.env',
        'frontend/node_modules',
    ]


def test_cleanup_stale_paths_removes_only_ignored_targets(tmp_path: Path) -> None:
    stale_file = tmp_path / 'backend/.env'
    stale_dir = tmp_path / 'frontend/node_modules'

    stale_file.parent.mkdir(parents=True, exist_ok=True)
    stale_file.write_text('SECRET_KEY=abc', encoding='utf-8')
    stale_dir.mkdir(parents=True, exist_ok=True)

    removed, skipped = repo_sanity.cleanup_stale_paths(
        [stale_file, stale_dir],
        root=tmp_path,
        ignore_checker=lambda path: path == 'backend/.env',
    )

    assert removed == ['backend/.env']
    assert skipped == ['frontend/node_modules']
    assert not stale_file.exists()
    assert stale_dir.exists()

    stale_dir.rmdir()
    stale_dir.parent.rmdir()
