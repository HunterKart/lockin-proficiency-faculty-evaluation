from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parents[4] / 'scripts' / 'secret_scan.py'
MODULE_SPEC = importlib.util.spec_from_file_location('secret_scan', MODULE_PATH)
assert MODULE_SPEC is not None
assert MODULE_SPEC.loader is not None
secret_scan = importlib.util.module_from_spec(MODULE_SPEC)
sys.modules[MODULE_SPEC.name] = secret_scan
MODULE_SPEC.loader.exec_module(secret_scan)


def test_scan_text_allows_known_placeholders() -> None:
    findings = secret_scan.scan_text(
        'apps/backend/.env.example',
        'SECRET_KEY=change-me-locally\nMAIL_PASSWORD=your-app-password\n',
    )

    assert findings == []


def test_scan_text_flags_real_secret_assignments() -> None:
    findings = secret_scan.scan_text(
        'apps/backend/.env.example',
        'SECRET_KEY=0123456789abcdef0123456789abcdef\n',
    )

    assert len(findings) == 1
    assert findings[0].message == 'SECRET_KEY looks like a real secret value.'


def test_scan_text_flags_high_signal_tokens() -> None:
    token = 'AIza' + 'SyAg123456789012345678901234567890'
    findings = secret_scan.scan_text(
        'README.md',
        f'token = "{token}"\n',
    )

    assert len(findings) == 1
    assert findings[0].message == 'Google API key detected.'


def test_scan_text_allows_compose_style_variable_passthrough() -> None:
    findings = secret_scan.scan_text(
        'infra/docker-compose.dokploy.yml',
        'SECRET_KEY: ${SECRET_KEY}\nMAIL_PASSWORD: ${MAIL_PASSWORD}\n',
    )

    assert findings == []


def test_scan_text_allows_angle_bracket_placeholder_with_shell_continuation() -> None:
    findings = secret_scan.scan_text(
        'docs/manual-qa/example.md',
        'GEMINI_API_KEY=<your-gemini-developer-api-key> \\\n',
    )

    assert findings == []


def test_scan_text_allows_gemini_pool_placeholder_arrays() -> None:
    findings = secret_scan.scan_text(
        'apps/backend/.env.example',
        (
            'GEMINI_API_KEYS_SENTIMENT=["<sentiment-gemini-key-1>","<sentiment-gemini-key-2>"]\n'
            'GEMINI_API_KEYS_AI_SUGGESTIONS=["<ai-suggestions-gemini-key-1>"]\n'
        ),
    )

    assert findings == []
