"""Normalization helpers for user-provided account identifiers."""

from __future__ import annotations

import re
import unicodedata

_PLUS = '+'
USERNAME_MIN_LENGTH = 8
USERNAME_MAX_LENGTH = 25
USERNAME_PATTERN = re.compile(r'^[a-z0-9](?:[a-z0-9.-]{6,23})[a-z0-9]$')
SCHOOL_ID_PATTERN = re.compile(r'^[A-Za-z0-9_-]+$')
NUMERIC_TOKEN_PATTERN = re.compile(r'^[0-9]+$')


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


def normalize_school_id(raw: str, *, max_length: int = 100) -> str:
    """Normalize and validate a university/school identifier."""

    normalized = (raw or '').strip()
    if not normalized:
        raise ValueError('University/School ID is required.')
    if len(normalized) > max_length:
        raise ValueError(f'University/School ID must be {max_length} characters or fewer.')
    if not SCHOOL_ID_PATTERN.fullmatch(normalized):
        raise ValueError(
            'University/School ID may contain letters, numbers, underscores, and hyphens only.'
        )
    return normalized


def normalize_person_name(raw: str, *, field_label: str, max_length: int = 50) -> str:
    """Normalize and validate person names using Unicode alphabetic characters."""

    normalized = ' '.join((raw or '').split())
    if not normalized:
        raise ValueError(f'{field_label} is required.')
    if len(normalized) > max_length:
        raise ValueError(f'{field_label} must be {max_length} characters or fewer.')
    if any(not token.isalpha() for token in normalized.split(' ')):
        raise ValueError(f'{field_label} must contain letters and spaces only.')
    return normalized


def _sanitize_username_token(raw: str) -> str:
    token = (raw or '').strip().lower()
    token = re.sub(r'[^a-z0-9]+', '', token)
    return token


def _sanitize_username_value(raw: str) -> str:
    normalized = (raw or '').strip().lower()
    normalized = re.sub(r'\s+', '-', normalized)
    normalized = re.sub(r'[^a-z0-9.-]', '', normalized)
    normalized = re.sub(r'-{2,}', '-', normalized)
    normalized = re.sub(r'\.{2,}', '.', normalized)
    return normalized.strip('.-')


def _username_padding_seed(acronym_token: str, school_token: str) -> str:
    # Avoid repeating short numeric school IDs (e.g. "2" -> "...222").
    if school_token and NUMERIC_TOKEN_PATTERN.fullmatch(school_token):
        return '0'
    return acronym_token or 'user'


def derive_username_from_acronym_school_id(acronym: str, school_id: str) -> str:
    """Derive a deterministic 8-25 character username from acronym and school ID."""

    acronym_token = _sanitize_username_token(acronym) or 'user'
    school_token = _sanitize_username_token(school_id)
    candidate = _sanitize_username_value(f'{acronym_token}-{school_token}')

    if len(candidate) > USERNAME_MAX_LENGTH:
        max_school_length = max(1, USERNAME_MAX_LENGTH - len(acronym_token) - 1)
        if len(school_token) > max_school_length:
            if max_school_length >= 6:
                prefix_length = max_school_length - 3
                school_token = f'{school_token[:prefix_length]}{school_token[-3:]}'
            else:
                school_token = school_token[:max_school_length]
        candidate = _sanitize_username_value(f'{acronym_token}-{school_token}')
        candidate = candidate[:USERNAME_MAX_LENGTH].rstrip('.-')

    if len(candidate) < USERNAME_MIN_LENGTH:
        seed = _username_padding_seed(acronym_token, school_token)
        index = 0
        while len(candidate) < USERNAME_MIN_LENGTH:
            candidate += seed[index % len(seed)]
            index += 1

    candidate = candidate[:USERNAME_MAX_LENGTH].rstrip('.-')
    if len(candidate) < USERNAME_MIN_LENGTH:
        candidate = candidate.ljust(USERNAME_MIN_LENGTH, '0')

    if not USERNAME_PATTERN.fullmatch(candidate):
        raise ValueError('Unable to derive a valid username from University/School ID.')

    return candidate
