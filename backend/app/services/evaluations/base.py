from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings


@dataclass(slots=True)
class BaseEvaluationService:
    """Provides shared dependencies for evaluation services."""

    session: AsyncSession
    settings: Settings
