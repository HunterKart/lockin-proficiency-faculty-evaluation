"""Shared security models for verification services."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(slots=True)
class VerificationOutcome:
    passed: bool
    error: str | None = None
