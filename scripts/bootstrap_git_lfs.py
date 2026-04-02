#!/usr/bin/env python3
from __future__ import annotations

import subprocess
import sys
from pathlib import Path
from typing import TextIO

ROOT = Path(__file__).resolve().parents[1]
LFS_INCLUDE_PATH = 'apps/backend/models/sentiment/releases/**'
STAGED_MODEL_RELEASE_ROOT = 'apps/backend/models/sentiment/releases/'
DIVIDER = '=' * 72


def emit_block(title: str, lines: list[str], *, stream: TextIO | None = None) -> None:
    output = sys.stdout if stream is None else stream
    print(DIVIDER, file=output)
    print(f'==> {title}', file=output)
    print(DIVIDER, file=output)
    for line in lines:
        print(line, file=output)
    print(file=output)


def run_git_command(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ['git', *args],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )


def completed_output(completed: subprocess.CompletedProcess[str]) -> list[str]:
    lines: list[str] = []
    if completed.stdout.strip():
        lines.extend(completed.stdout.strip().splitlines())
    if completed.stderr.strip():
        lines.extend(completed.stderr.strip().splitlines())
    return lines


def missing_git_lines() -> list[str]:
    return [
        'Git is required before make bootstrap can continue.',
        '',
        'Install Git for your environment, open a new terminal if needed, and rerun:',
        '  make bootstrap',
        '',
        'Ubuntu / WSL2',
        '  sudo apt install -y git',
        '',
        'macOS',
        '  xcode-select --install',
        '',
        'Windows',
        '  Install Git for Windows, then reopen your terminal so `git --version` works.',
    ]


def missing_git_lfs_lines(problem_lines: list[str]) -> list[str]:
    lines = [
        'Git LFS is required before make bootstrap can finish.',
        (
            'This repository stages the approved sentiment-model release under '
            f'`{STAGED_MODEL_RELEASE_ROOT}`, and bootstrap now fetches that payload automatically.'
        ),
        '',
        'Install Git LFS for your environment, open a new terminal if needed, and rerun:',
        '  make bootstrap',
        '',
        'Ubuntu / WSL2',
        '  sudo apt install -y git-lfs',
        '',
        'macOS',
        '  brew install git-lfs',
        '',
        'Windows',
        '  Install or update Git for Windows so `git lfs version` works in a new terminal,',
        '  or install Git LFS directly from https://git-lfs.com/.',
    ]
    if problem_lines:
        lines.extend(['', 'Current error:'])
        lines.extend(problem_lines)
    return lines


def command_failure_lines(
    *,
    action: str,
    command: list[str],
    completed: subprocess.CompletedProcess[str],
) -> list[str]:
    lines = [
        f'{action} did not complete successfully.',
        f"Command: {' '.join(command)}",
    ]
    output_lines = completed_output(completed)
    if output_lines:
        lines.extend(['', 'Command output:'])
        lines.extend(output_lines)
    else:
        lines.extend(['', 'No additional command output was returned.'])
    lines.extend(['', 'Resolve the issue above and rerun:', '  make bootstrap'])
    return lines


def main() -> int:
    try:
        git_version = run_git_command('--version')
    except FileNotFoundError:
        emit_block('Git Is Required', missing_git_lines(), stream=sys.stderr)
        return 1

    if git_version.returncode != 0:
        emit_block('Git Is Required', missing_git_lines(), stream=sys.stderr)
        return 1

    git_lfs_version = run_git_command('lfs', 'version')
    if git_lfs_version.returncode != 0:
        emit_block(
            'Git LFS Is Required',
            missing_git_lfs_lines(completed_output(git_lfs_version)),
            stream=sys.stderr,
        )
        return 1

    emit_block(
        'Checking Git LFS Availability',
        [
            git_version.stdout.strip(),
            f'Found {git_lfs_version.stdout.strip()}',
        ],
    )

    install_result = run_git_command('lfs', 'install')
    if install_result.returncode != 0:
        emit_block(
            'Git LFS Initialization Failed',
            command_failure_lines(
                action='Initializing Git LFS',
                command=['git', 'lfs', 'install'],
                completed=install_result,
            ),
            stream=sys.stderr,
        )
        return 1

    emit_block(
        'Initializing Git LFS',
        completed_output(install_result) or ['Git LFS is initialized for this machine and repository.'],
    )

    pull_command = ['git', 'lfs', 'pull', f'--include={LFS_INCLUDE_PATH}', '--exclude=']
    pull_result = run_git_command(
        'lfs',
        'pull',
        f'--include={LFS_INCLUDE_PATH}',
        '--exclude=',
    )
    if pull_result.returncode != 0:
        emit_block(
            'Fetching Staged Model Assets Failed',
            command_failure_lines(
                action='Fetching staged model assets',
                command=pull_command,
                completed=pull_result,
            ),
            stream=sys.stderr,
        )
        return 1

    emit_block(
        'Fetching Staged Model Assets',
        completed_output(pull_result)
        or [f'Staged model assets are ready under `{STAGED_MODEL_RELEASE_ROOT}`.'],
    )
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
