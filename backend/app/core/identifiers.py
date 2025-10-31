"""Normalization helpers for user-provided account identifiers."""

from __future__ import annotations

import re
import unicodedata

_PLUS = '+'


def normalize_email(raw: str) -> str:
    """Normalize an email address for consistent limiter keys.

    Rules:
    - Trim leading/trailing whitespace
    - Apply Unicode NFC normalization
    - Lowercase the full address
    - Convert domain to punycode before casing to avoid duplicates
    """

    candidate = unicodedata.normalize('NFC', raw.strip())
    if '@' not in candidate:
        return candidate.lower()

    local_part, domain = candidate.rsplit('@', 1)
    try:
        ascii_domain = domain.encode('idna').decode('ascii')
    except UnicodeError:
        ascii_domain = domain

    normalized = f'{local_part}@{ascii_domain}'
    return normalized.lower()


E164_CLEAN_PATTERN = re.compile(r'[^0-9+]')


def normalize_phone(raw: str) -> str:
    """Normalize phone numbers to E.164 where possible."""

    candidate = E164_CLEAN_PATTERN.sub('', raw)
    if candidate.startswith('00'):
        candidate = _PLUS + candidate[2:]
    if not candidate.startswith(_PLUS):
        candidate = _PLUS + candidate.lstrip('0')
    return candidate
