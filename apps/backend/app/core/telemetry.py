"""Telemetry utilities for privacy-preserving identifiers."""

from __future__ import annotations

import hmac
from hashlib import sha256


def stable_hash(value: str, *, secret: str, context: str = '') -> str:
    """Return a stable HMAC hash for logging/metrics."""

    payload = value.encode('utf-8')
    key = f'{context}:{secret}'.encode()
    digest = hmac.new(key, payload, sha256).hexdigest()
    return digest[:32]
