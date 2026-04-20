from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parents[4] / 'scripts' / 'bootstrap_git_lfs.py'
MODULE_SPEC = importlib.util.spec_from_file_location('bootstrap_git_lfs', MODULE_PATH)
assert MODULE_SPEC is not None
assert MODULE_SPEC.loader is not None
bootstrap_git_lfs = importlib.util.module_from_spec(MODULE_SPEC)
sys.modules[MODULE_SPEC.name] = bootstrap_git_lfs
MODULE_SPEC.loader.exec_module(bootstrap_git_lfs)


def _completed(
    args: tuple[str, ...],
    *,
    returncode: int = 0,
    stdout: str = '',
    stderr: str = '',
) -> subprocess.CompletedProcess[str]:
    return subprocess.CompletedProcess(['git', *args], returncode, stdout, stderr)


def test_main_initializes_and_pulls_staged_lfs_assets(
    monkeypatch,
    capsys,
) -> None:
    calls: list[tuple[str, ...]] = []
    responses = {
        ('--version',): _completed(('--version',), stdout='git version 2.49.0\n'),
        ('lfs', 'version'): _completed(('lfs', 'version'), stdout='git-lfs/3.7.1\n'),
        ('lfs', 'install'): _completed(('lfs', 'install'), stdout='Git LFS initialized.\n'),
        (
            'lfs',
            'pull',
            f'--include={bootstrap_git_lfs.LFS_INCLUDE_PATH}',
            '--exclude=',
        ): _completed(('lfs', 'pull'), stdout=''),
    }

    def fake_run_git_command(*args: str) -> subprocess.CompletedProcess[str]:
        calls.append(args)
        return responses[args]

    monkeypatch.setattr(bootstrap_git_lfs, 'run_git_command', fake_run_git_command)

    exit_code = bootstrap_git_lfs.main()
    captured = capsys.readouterr()

    assert exit_code == 0
    assert calls == [
        ('--version',),
        ('lfs', 'version'),
        ('lfs', 'install'),
        (
            'lfs',
            'pull',
            f'--include={bootstrap_git_lfs.LFS_INCLUDE_PATH}',
            '--exclude=',
        ),
    ]
    assert 'Checking Git LFS Availability' in captured.out
    assert 'Found git-lfs/3.7.1' in captured.out
    assert 'Initializing Git LFS' in captured.out
    assert 'Fetching Staged Model Assets' in captured.out
    assert bootstrap_git_lfs.STAGED_MODEL_RELEASE_ROOT in captured.out
    assert captured.err == ''


def test_main_fails_with_readable_guidance_when_git_lfs_is_missing(
    monkeypatch,
    capsys,
) -> None:
    calls: list[tuple[str, ...]] = []
    responses = {
        ('--version',): _completed(('--version',), stdout='git version 2.49.0\n'),
        ('lfs', 'version'): _completed(
            ('lfs', 'version'),
            returncode=1,
            stderr="git: 'lfs' is not a git command. See 'git --help'.\n",
        ),
    }

    def fake_run_git_command(*args: str) -> subprocess.CompletedProcess[str]:
        calls.append(args)
        return responses[args]

    monkeypatch.setattr(bootstrap_git_lfs, 'run_git_command', fake_run_git_command)

    exit_code = bootstrap_git_lfs.main()
    captured = capsys.readouterr()

    assert exit_code == 1
    assert calls == [
        ('--version',),
        ('lfs', 'version'),
    ]
    assert captured.out == ''
    assert 'Git LFS Is Required' in captured.err
    assert 'sudo apt install -y git-lfs' in captured.err
    assert 'brew install git-lfs' in captured.err
    assert 'https://git-lfs.com/' in captured.err
    assert 'make bootstrap' in captured.err


def test_main_reports_pull_failures_with_actionable_output(
    monkeypatch,
    capsys,
) -> None:
    responses = {
        ('--version',): _completed(('--version',), stdout='git version 2.49.0\n'),
        ('lfs', 'version'): _completed(('lfs', 'version'), stdout='git-lfs/3.7.1\n'),
        ('lfs', 'install'): _completed(('lfs', 'install'), stdout='Git LFS initialized.\n'),
        (
            'lfs',
            'pull',
            f'--include={bootstrap_git_lfs.LFS_INCLUDE_PATH}',
            '--exclude=',
        ): _completed(
            ('lfs', 'pull'),
            returncode=2,
            stderr='batch response: repository not found\n',
        ),
    }

    def fake_run_git_command(*args: str) -> subprocess.CompletedProcess[str]:
        return responses[args]

    monkeypatch.setattr(bootstrap_git_lfs, 'run_git_command', fake_run_git_command)

    exit_code = bootstrap_git_lfs.main()
    captured = capsys.readouterr()

    assert exit_code == 1
    assert 'Fetching Staged Model Assets Failed' in captured.err
    assert 'git lfs pull' in captured.err
    assert 'batch response: repository not found' in captured.err
    assert 'make bootstrap' in captured.err


def test_main_continues_when_git_lfs_install_hits_existing_hook(
    monkeypatch,
    capsys,
) -> None:
    calls: list[tuple[str, ...]] = []
    responses = {
        ('--version',): _completed(('--version',), stdout='git version 2.49.0\n'),
        ('lfs', 'version'): _completed(('lfs', 'version'), stdout='git-lfs/3.7.1\n'),
        ('lfs', 'install'): _completed(
            ('lfs', 'install'),
            returncode=2,
            stderr=(
                'Hook already exists: pre-push\n'
                'Run `git lfs update --manual` for instructions on how to merge hooks.\n'
                'Run `git lfs update --force` to overwrite your hook.\n'
            ),
        ),
        ('lfs', 'install', '--skip-repo'): _completed(
            ('lfs', 'install', '--skip-repo'),
            stdout='Git LFS initialized.\n',
        ),
        (
            'lfs',
            'pull',
            f'--include={bootstrap_git_lfs.LFS_INCLUDE_PATH}',
            '--exclude=',
        ): _completed(('lfs', 'pull'), stdout=''),
    }

    def fake_run_git_command(*args: str) -> subprocess.CompletedProcess[str]:
        calls.append(args)
        return responses[args]

    monkeypatch.setattr(bootstrap_git_lfs, 'run_git_command', fake_run_git_command)

    exit_code = bootstrap_git_lfs.main()
    captured = capsys.readouterr()

    assert exit_code == 0
    assert calls == [
        ('--version',),
        ('lfs', 'version'),
        ('lfs', 'install'),
        ('lfs', 'install', '--skip-repo'),
        (
            'lfs',
            'pull',
            f'--include={bootstrap_git_lfs.LFS_INCLUDE_PATH}',
            '--exclude=',
        ),
    ]
    assert 'Initializing Git LFS' in captured.out
    assert 'without modifying repository hooks' in captured.out
    assert 'future reruns of `make bootstrap`' in captured.out
    assert 'git lfs update --manual' in captured.out
    assert 'git lfs update --force' in captured.out
    assert 'Fetching Staged Model Assets' in captured.out
    assert captured.err == ''
