from __future__ import annotations

import os
import subprocess
import textwrap
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[4]
SCRIPT_PATH = REPO_ROOT / '.specify' / 'scripts' / 'bash' / 'update-agent-context.sh'
AGENT_TEMPLATE_PATH = REPO_ROOT / '.specify' / 'templates' / 'agent-file-template.md'


def _build_plan(
    *,
    project_type: str = 'web-service',
    structure_decision: str | None = None,
) -> str:
    lines = [
        '# Implementation Plan: Demo Feature',
        '',
        '**Language/Version**: Python 3.12',
        '**Primary Dependencies**: FastAPI',
        '**Storage**: N/A',
        '**Testing**: pytest',
        '**Target Platform**: Linux server',
        f'**Project Type**: {project_type}',
        '**Performance Goals**: N/A',
        '**Constraints**: N/A',
        '**Scale/Scope**: N/A',
        '',
    ]

    if structure_decision is not None:
        lines.append(f'**Structure Decision**: {structure_decision}')

    lines.append('')
    return '\n'.join(lines)


def _render_agent_context(
    tmp_path: Path,
    *,
    project_type: str = 'web-service',
    structure_decision: str | None = None,
    repo_dirs: tuple[str, ...] = (),
) -> str:
    repo_root = tmp_path / 'sample-repo'
    plan_path = repo_root / 'specs' / '001-demo' / 'plan.md'
    template_path = repo_root / '.specify' / 'templates' / 'agent-file-template.md'
    output_path = repo_root / 'AGENTS.generated.md'
    temp_path = repo_root / 'AGENTS.generated.tmp'

    plan_path.parent.mkdir(parents=True)
    template_path.parent.mkdir(parents=True)
    plan_path.write_text(
        _build_plan(project_type=project_type, structure_decision=structure_decision),
        encoding='utf-8',
    )
    template_path.write_text(AGENT_TEMPLATE_PATH.read_text(encoding='utf-8'), encoding='utf-8')

    for relative_path in repo_dirs:
        (repo_root / relative_path).mkdir(parents=True)

    command = textwrap.dedent(
        f'''
        set -euo pipefail
        source "{SCRIPT_PATH}"
        REPO_ROOT="$TEST_REPO_ROOT"
        CURRENT_BRANCH="001-demo"
        NEW_PLAN="$TEST_PLAN_PATH"
        TEMPLATE_FILE="$TEST_TEMPLATE_PATH"
        NEW_LANG=""
        NEW_FRAMEWORK=""
        NEW_DB=""
        NEW_PROJECT_TYPE=""
        NEW_STRUCTURE_DECISION=""
        parse_plan_data "$NEW_PLAN" >/dev/null
        create_new_agent_file \
          "$TEST_OUTPUT_PATH" \
          "$TEST_TEMP_PATH" \
          "sample-repo" \
          "2026-03-11" >/dev/null
        cat "$TEST_TEMP_PATH"
        '''
    )

    env = os.environ.copy()
    env.update(
        {
            'TEST_REPO_ROOT': str(repo_root),
            'TEST_PLAN_PATH': str(plan_path),
            'TEST_TEMPLATE_PATH': str(template_path),
            'TEST_OUTPUT_PATH': str(output_path),
            'TEST_TEMP_PATH': str(temp_path),
        }
    )

    completed = subprocess.run(
        ['bash', '-lc', command],
        check=True,
        capture_output=True,
        text=True,
        env=env,
    )
    return completed.stdout


def _extract_project_structure(rendered: str) -> str:
    _, remainder = rendered.split('## Project Structure\n\n```text\n', 1)
    structure, _ = remainder.split('\n```', 1)
    return structure.strip()


@pytest.mark.parametrize(
    ('structure_decision', 'expected'),
    [
        (
            'Use `apps/backend` + `apps/frontend` for the web layout.',
            'apps/backend/\napps/frontend/\ntests/',
        ),
        (
            'Use `backend` + `frontend` for the web layout.',
            'backend/\nfrontend/\ntests/',
        ),
        (
            'Use `src/backend` + `src/frontend` for the web layout.',
            'src/backend/\nsrc/frontend/\ntests/',
        ),
    ],
)
def test_create_new_agent_file_uses_structure_decision_for_supported_web_layouts(
    tmp_path: Path,
    structure_decision: str,
    expected: str,
) -> None:
    rendered = _render_agent_context(tmp_path, structure_decision=structure_decision)

    assert _extract_project_structure(rendered) == expected


@pytest.mark.parametrize(
    ('repo_dirs', 'expected'),
    [
        (('apps/backend', 'apps/frontend'), 'apps/backend/\napps/frontend/\ntests/'),
        (('backend', 'frontend'), 'backend/\nfrontend/\ntests/'),
        (('src/backend', 'src/frontend'), 'src/backend/\nsrc/frontend/\ntests/'),
    ],
)
def test_create_new_agent_file_detects_supported_web_layouts_from_repo(
    tmp_path: Path,
    repo_dirs: tuple[str, ...],
    expected: str,
) -> None:
    rendered = _render_agent_context(tmp_path, repo_dirs=repo_dirs)

    assert _extract_project_structure(rendered) == expected


def test_structure_decision_overrides_detected_repo_layout(tmp_path: Path) -> None:
    rendered = _render_agent_context(
        tmp_path,
        structure_decision='Use `backend` + `frontend` for the web layout.',
        repo_dirs=('apps/backend', 'apps/frontend'),
    )

    assert _extract_project_structure(rendered) == 'backend/\nfrontend/\ntests/'


def test_create_new_agent_file_falls_back_to_generic_supported_web_layouts(
    tmp_path: Path,
) -> None:
    rendered = _render_agent_context(
        tmp_path,
        structure_decision=(
            '[Document the selected structure and reference the real directories captured '
            'above. For web apps, name exactly one layout using the real directory pair.]'
        ),
    )

    assert _extract_project_structure(rendered) == (
        '# Supported web layouts (choose one)\n'
        'apps/backend/\n'
        'apps/frontend/\n'
        '\n'
        'backend/\n'
        'frontend/\n'
        '\n'
        'src/backend/\n'
        'src/frontend/\n'
        '\n'
        'tests/'
    )


def test_create_new_agent_file_keeps_non_web_projects_on_src_tests_layout(
    tmp_path: Path,
) -> None:
    rendered = _render_agent_context(tmp_path, project_type='library')

    assert _extract_project_structure(rendered) == 'src/\ntests/'
