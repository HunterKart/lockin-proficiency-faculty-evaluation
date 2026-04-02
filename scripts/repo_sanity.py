#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ALLOWED_VENV = Path('apps/backend/.venv')
WORKSPACE_SETTINGS_PATH = Path('.vscode/settings.json')
BACKEND_TERMINAL_PROFILE_NAME = 'Proficiency Backend (.venv)'
BACKEND_TERMINAL_PROFILE = {
    'path': '/bin/bash',
    'args': ['--rcfile', '${workspaceFolder}/scripts/vscode-backend-terminal-rc.sh', '-i'],
    'overrideName': True,
    'icon': 'python',
}
EXPECTED_PYTHON_PROJECT = {
    'path': '${workspaceFolder}/apps/backend',
    'envManager': 'ms-python.python:venv',
    'packageManager': 'ms-python.python:pip',
}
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

APPS_LAYOUT = 'apps'
LEGACY_LAYOUT = 'legacy'

ALLOWED_TOP_LEVEL_DIRS = {
    '.codex',
    '.gemini',
    '.github',
    '.specify',
    '.vscode',
    '.windsurf',
    'apps',
    'docs',
    'helpful-standards',
    'infra',
    'scripts',
    'specs',
}

ALLOWED_ROOT_FILES = {
    '.gitattributes',
    '.gitignore',
    'AGENTS.md',
    'DEVELOPER-SETUP.md',
    'GEMINI.md',
    'Makefile',
    'README.md',
    'pyproject.toml',
}

PYTHON_ALLOWED_PREFIXES = ('apps/backend/', 'scripts/', '.specify/')
FRONTEND_CODE_ALLOWED_PREFIXES = ('apps/frontend/',)
SHELL_ALLOWED_PREFIXES = ('scripts/', '.specify/')
FRONTEND_CODE_SUFFIXES = ('.ts', '.tsx', '.js', '.jsx', '.css')
LEGACY_ROOTS = ('backend', 'frontend')
REQUIRED_APPS_SUBTREES = ('apps/backend/', 'apps/frontend/')

LEGACY_STALE_PATHS = (
    'backend/.env',
    'backend/.env.docker',
    'backend/.venv',
    'backend/node_modules',
    'backend/dist',
    'frontend/.env',
    'frontend/.env.docker',
    'frontend/.venv',
    'frontend/node_modules',
    'frontend/dist',
)

APPS_STALE_PATHS = (
    'apps/backend/.env',
    'apps/backend/.env.docker',
    'apps/backend/.venv',
    'apps/backend/node_modules',
    'apps/backend/dist',
    'apps/frontend/.env',
    'apps/frontend/.env.docker',
    'apps/frontend/.venv',
    'apps/frontend/node_modules',
    'apps/frontend/dist',
)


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


def git_output(*args: str, zero_delimited: bool = False) -> list[str]:
    completed = subprocess.run(
        ['git', *args],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    stdout = completed.stdout
    if zero_delimited:
        return [entry for entry in stdout.split('\0') if entry]
    return [line for line in stdout.splitlines() if line]


def tracked_files() -> list[str]:
    return git_output('ls-files', '-z', zero_delimited=True)


def head_roots() -> set[str]:
    return set(git_output('ls-tree', '--name-only', 'HEAD'))


def detect_layout(roots: set[str]) -> str | None:
    if 'apps' in roots and not ({'backend', 'frontend'} & roots):
        return APPS_LAYOUT
    if {'backend', 'frontend'}.issubset(roots) and 'apps' not in roots:
        return LEGACY_LAYOUT
    return None


def is_blocked_tracked_env_file(path: str) -> bool:
    name = Path(path).name
    if not name.startswith('.env'):
        return False
    if name.endswith('.example') or name.endswith('.template'):
        return False
    return True


def classify_top_level_path(path: str) -> str | None:
    if '/' not in path:
        if path in ALLOWED_ROOT_FILES:
            return None
        return f'Unexpected tracked root file: {path}'

    top_level = path.split('/', 1)[0]
    if top_level not in ALLOWED_TOP_LEVEL_DIRS:
        return f'Unexpected tracked top-level path: {path}'
    return None


def classify_code_placement(path: str) -> str | None:
    if path.endswith('.py') and not path.startswith(PYTHON_ALLOWED_PREFIXES):
        return f'Python files must live under apps/backend/, scripts/, or .specify/: {path}'

    if path.endswith(FRONTEND_CODE_SUFFIXES) and not path.startswith(
        FRONTEND_CODE_ALLOWED_PREFIXES
    ):
        return f'Frontend code files must live under apps/frontend/: {path}'

    if path.endswith('.sh') and not path.startswith(SHELL_ALLOWED_PREFIXES):
        return f'Shell scripts must live under scripts/ or .specify/: {path}'

    return None


def tracked_layout_findings(tracked_paths: list[str], roots: set[str]) -> list[str]:
    findings: list[str] = []
    layout = detect_layout(roots)

    if layout != APPS_LAYOUT:
        findings.append(
            'Tracked layout must use apps/backend and apps/frontend only. '
            'Legacy backend/frontend branches must be rebased before merging.'
        )

    for subtree in REQUIRED_APPS_SUBTREES:
        if not any(path.startswith(subtree) for path in tracked_paths):
            findings.append(f'Missing required tracked subtree: {subtree.rstrip("/")}')

    for root in LEGACY_ROOTS:
        if root in roots:
            findings.append(f'Legacy tracked root is not allowed anymore: {root}/')

    for path in tracked_paths:
        if ':Zone.Identifier' in path:
            findings.append(
                'Tracked Zone.Identifier sidecar detected. Remove the file and keep '
                '*:Zone.Identifier* in .gitignore.'
            )
            continue

        if is_blocked_tracked_env_file(path):
            findings.append(
                'Tracked environment file detected. Keep only example/template env files '
                f'in Git: {path}'
            )

        top_level_issue = classify_top_level_path(path)
        if top_level_issue is not None:
            findings.append(top_level_issue)

        code_issue = classify_code_placement(path)
        if code_issue is not None:
            findings.append(code_issue)

    return findings


def workspace_settings_findings(root: Path = ROOT) -> list[str]:
    settings_path = root / WORKSPACE_SETTINGS_PATH
    if not settings_path.is_file():
        return [f'Missing required workspace settings file: {WORKSPACE_SETTINGS_PATH.as_posix()}']

    try:
        settings = json.loads(settings_path.read_text(encoding='utf-8'))
    except (OSError, ValueError) as exc:
        return [
            'Workspace settings file must be valid JSON: '
            f'{WORKSPACE_SETTINGS_PATH.as_posix()} ({exc})'
        ]

    findings: list[str] = []

    if settings.get('python.defaultInterpreterPath') != '${workspaceFolder}/apps/backend/.venv':
        findings.append(
            'Workspace settings must keep python.defaultInterpreterPath pointed at '
            '${workspaceFolder}/apps/backend/.venv.'
        )

    if settings.get('python-envs.pythonProjects') != [EXPECTED_PYTHON_PROJECT]:
        findings.append(
            'Workspace settings must declare apps/backend as the tracked Python project '
            'using the venv + pip managers.'
        )

    if settings.get('python-envs.workspaceSearchPaths') != [
        '${workspaceFolder}/apps/backend/.venv'
    ]:
        findings.append(
            'Workspace settings must keep python-envs.workspaceSearchPaths pointed at '
            '${workspaceFolder}/apps/backend/.venv.'
        )

    if settings.get('python-envs.terminal.autoActivationType') != 'command':
        findings.append(
            'Workspace settings must keep python-envs.terminal.autoActivationType set to command.'
        )

    if settings.get('python.analysis.extraPaths') != ['${workspaceFolder}/apps/backend']:
        findings.append(
            'Workspace settings must keep python.analysis.extraPaths pointed at '
            '${workspaceFolder}/apps/backend.'
        )

    profiles = settings.get('terminal.integrated.profiles.linux')
    if not isinstance(profiles, dict):
        findings.append('Workspace settings must define terminal.integrated.profiles.linux.')
    elif profiles.get(BACKEND_TERMINAL_PROFILE_NAME) != BACKEND_TERMINAL_PROFILE:
        findings.append(
            'Workspace settings must define the tracked Linux backend terminal profile '
            'that sources scripts/vscode-backend-terminal-rc.sh.'
        )

    if settings.get('terminal.integrated.defaultProfile.linux') != BACKEND_TERMINAL_PROFILE_NAME:
        findings.append(
            'Workspace settings must keep terminal.integrated.defaultProfile.linux set to '
            f'{BACKEND_TERMINAL_PROFILE_NAME}.'
        )

    activation_script = root / 'scripts' / 'vscode-backend-terminal-rc.sh'
    if not activation_script.is_file():
        findings.append(
            'Missing required backend terminal activation script: '
            'scripts/vscode-backend-terminal-rc.sh'
        )

    return findings


def stale_candidates_for_layout(layout: str) -> tuple[str, ...]:
    if layout == APPS_LAYOUT:
        return LEGACY_STALE_PATHS
    if layout == LEGACY_LAYOUT:
        return APPS_STALE_PATHS
    return ()


def existing_stale_paths(layout: str, root: Path = ROOT) -> list[Path]:
    stale_paths: list[Path] = []
    for relative_path in stale_candidates_for_layout(layout):
        candidate = root / relative_path
        if candidate.exists():
            stale_paths.append(candidate)
    return stale_paths


def git_ignored(relative_path: str, *, root: Path = ROOT) -> bool:
    completed = subprocess.run(
        ['git', 'check-ignore', '-q', relative_path],
        cwd=root,
        capture_output=True,
        text=True,
        check=False,
    )
    return completed.returncode == 0


def prune_empty_parents(start: Path, stop: Path) -> None:
    current = start
    while current != stop and current != current.parent:
        try:
            current.rmdir()
        except OSError:
            return
        current = current.parent


def cleanup_stale_paths(
    stale_paths: list[Path],
    *,
    root: Path = ROOT,
    ignore_checker: Callable[[str], bool] | None = None,
) -> tuple[list[str], list[str]]:
    removed: list[str] = []
    skipped: list[str] = []
    checker = ignore_checker or (lambda path: git_ignored(path, root=root))

    for stale_path in stale_paths:
        relative = stale_path.relative_to(root).as_posix()
        if not checker(relative):
            skipped.append(relative)
            continue

        if stale_path.is_dir() and not stale_path.is_symlink():
            shutil.rmtree(stale_path)
        else:
            stale_path.unlink()

        prune_empty_parents(stale_path.parent, root)
        removed.append(relative)

    return removed, skipped


def run_tracked_layout() -> int:
    findings = tracked_layout_findings(tracked_files(), head_roots())
    findings.extend(workspace_settings_findings())
    if findings:
        print('repo-sanity tracked-layout failed:')
        for finding in findings:
            print(f'- {finding}')
        return 1

    print('repo-sanity tracked-layout passed.')
    return 0


def run_workspace_doctor(clean_stale_layout: bool) -> int:
    roots = head_roots()
    layout = detect_layout(roots)
    if layout is None:
        print('workspace-doctor could not determine the current layout family for this worktree.')
        return 1

    stale_paths = existing_stale_paths(layout)
    if not stale_paths:
        stale_family = LEGACY_LAYOUT if layout == APPS_LAYOUT else APPS_LAYOUT
        print(f'workspace-doctor found no stale {stale_family} layout artifacts.')
        return 0

    layout_label = 'legacy backend/frontend' if layout == APPS_LAYOUT else 'apps/'
    print(f'workspace-doctor found stale {layout_label} artifacts in this {layout} worktree:')
    for stale_path in stale_paths:
        print(f'- {stale_path.relative_to(ROOT).as_posix()}')

    if clean_stale_layout:
        removed, skipped = cleanup_stale_paths(stale_paths)
        if removed:
            print('Removed ignored stale layout artifacts:')
            for path in removed:
                print(f'- {path}')
        if skipped:
            print('Skipped non-ignored paths that require manual review:')
            for path in skipped:
                print(f'- {path}')
        return 1 if skipped else 0

    repo_name = ROOT.name
    print('Recommended next steps:')
    print(
        f'- Prefer a separate worktree for old-layout branches, for example: '
        f'git worktree add ../{repo_name}-legacy <legacy-branch>'
    )
    print('- Or clean only the stale ignored layout artifacts with:')
    print('  python3 scripts/repo_sanity.py workspace-doctor --clean-stale-layout')
    return 1


def run_repo_local() -> int:
    if run_tracked_layout() != 0:
        return 1

    unexpected = find_unexpected_venvs(ROOT)
    if unexpected:
        print(
            'repo-sanity local check failed: unexpected .venv paths detected. '
            'The only supported repo-local backend virtual environment path is '
            'apps/backend/.venv.',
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

    print('repo-sanity local .venv check passed.')
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description='Repository structure and workspace sanity checks.'
    )
    subparsers = parser.add_subparsers(dest='command')

    subparsers.add_parser(
        'tracked-layout',
        help='Validate tracked repository structure and layout.',
    )

    workspace_doctor = subparsers.add_parser(
        'workspace-doctor',
        help='Detect stale ignored files left behind by switching between layout families.',
    )
    workspace_doctor.add_argument(
        '--clean-stale-layout',
        action='store_true',
        help='Delete only stale ignored layout-specific files and directories.',
    )

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.command is None:
        return run_repo_local()
    if args.command == 'tracked-layout':
        return run_tracked_layout()
    if args.command == 'workspace-doctor':
        return run_workspace_doctor(args.clean_stale_layout)

    parser.error(f'Unsupported command: {args.command}')
    return 2


if __name__ == '__main__':
    raise SystemExit(main())
