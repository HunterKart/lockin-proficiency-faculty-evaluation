#!/usr/bin/env python3
from __future__ import annotations

import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

SKIP_PATHS = set()

TEXT_EXTENSIONS_TO_SKIP = {
    '.csv',
    '.docx',
    '.jpg',
    '.jpeg',
    '.pdf',
    '.png',
    '.svg',
    '.xlsx',
}

SENSITIVE_KEYS = (
    'SECRET_KEY',
    'MAIL_PASSWORD',
    'GEMINI_API_KEY',
    'TURNSTILE_SECRET_KEY',
)

ASSIGNMENT_RE = re.compile(
    r'^[ \t]*(?P<key>'
    + '|'.join(SENSITIVE_KEYS)
    + r')[ \t]*[:=][ \t]*(?P<value>[^\n\r#]+?)[ \t]*$',
    flags=re.MULTILINE,
)

TOKEN_PATTERNS = {
    'Google API key': re.compile(r'AIza[0-9A-Za-z\-_]{20,}'),
    'GitHub token': re.compile(r'gh[pousr]_[A-Za-z0-9_]{20,}'),
    'GitHub fine-grained PAT': re.compile(r'github_pat_[A-Za-z0-9_]{20,}'),
    'OpenAI key': re.compile(r'sk-(?:live|proj|test)-[A-Za-z0-9]{20,}'),
}

SAFE_EXACT_VALUES = {
    '',
    'change-me',
    'change-me-locally',
    'current-key',
    'fixed-secret',
    'legacy-key',
    'test-secret',
    'your-app-password',
    'your_secret_key',
}


@dataclass(frozen=True)
class Finding:
    path: str
    line_number: int
    message: str


def git_tracked_files() -> list[str]:
    completed = subprocess.run(
        ['git', 'ls-files', '-z'],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    return [entry for entry in completed.stdout.split('\0') if entry]


def normalize_value(value: str) -> str:
    normalized = value.strip().rstrip(',').strip()
    if normalized.endswith('\\'):
        normalized = normalized[:-1].rstrip()
    normalized = normalized.strip('\'"`')
    return normalized


def is_safe_value(value: str) -> bool:
    normalized = normalize_value(value)
    lowered = normalized.lower()

    if normalized in SAFE_EXACT_VALUES:
        return True
    if not normalized:
        return True
    if normalized.startswith('<') and normalized.endswith('>'):
        return True
    if normalized.startswith('${') and normalized.endswith('}'):
        return True
    if normalized.startswith('${{') and normalized.endswith('}}'):
        return True
    if normalized.endswith('...'):
        return True
    if lowered.startswith('your-') or lowered.startswith('your_'):
        return True
    if lowered.startswith('set-') or lowered.startswith('prod-') or lowered.startswith('staging-'):
        return True
    if normalized.startswith('settings.') or normalized.startswith('os.getenv('):
        return True

    return False


def iter_assignment_findings(path: str, text: str) -> list[Finding]:
    findings: list[Finding] = []
    for match in ASSIGNMENT_RE.finditer(text):
        line_number = text[: match.start()].count('\n') + 1
        value = match.group('value')
        if is_safe_value(value):
            continue
        findings.append(
            Finding(
                path=path,
                line_number=line_number,
                message=f'{match.group("key")} looks like a real secret value.',
            )
        )
    return findings


def iter_token_findings(path: str, text: str) -> list[Finding]:
    findings: list[Finding] = []
    for line_number, line in enumerate(text.splitlines(), start=1):
        for label, pattern in TOKEN_PATTERNS.items():
            if pattern.search(line):
                findings.append(
                    Finding(
                        path=path,
                        line_number=line_number,
                        message=f'{label} detected.',
                    )
                )
    return findings


def read_text_if_supported(path: Path) -> str | None:
    if path.suffix.lower() in TEXT_EXTENSIONS_TO_SKIP:
        return None
    try:
        return path.read_text(encoding='utf-8')
    except (OSError, UnicodeDecodeError):
        return None


def scan_text(path: str, text: str) -> list[Finding]:
    findings = iter_assignment_findings(path, text)
    findings.extend(iter_token_findings(path, text))
    return findings


def scan_repository() -> list[Finding]:
    findings: list[Finding] = []
    for tracked_path in git_tracked_files():
        if tracked_path in SKIP_PATHS:
            continue
        text = read_text_if_supported(ROOT / tracked_path)
        if text is None:
            continue
        findings.extend(scan_text(tracked_path, text))
    return findings


def main() -> int:
    findings = scan_repository()
    if findings:
        print('secret-scan failed:')
        for finding in findings:
            print(f'- {finding.path}:{finding.line_number}: {finding.message}')
        return 1

    print('secret-scan passed.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
