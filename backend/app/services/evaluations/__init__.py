from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings


@dataclass(slots=True)
class BaseEvaluationService:
    """Common dependency container for evaluation domain services."""

    session: AsyncSession
    settings: Settings


class TemplatesService(BaseEvaluationService):
    """Business logic for creating and managing evaluation templates."""

    async def list_templates(self, *, status: str | None = None) -> list[Any]:
        """Return templates filtered by lifecycle tab."""
        raise NotImplementedError

    async def create_template(self, payload: dict[str, Any]) -> Any:
        """Persist a new template draft/active state per FR-002–FR-004."""
        raise NotImplementedError

    async def update_template(self, template_id: int, payload: dict[str, Any]) -> Any:
        """Update a template with optimistic-locking + lifecycle transitions."""
        raise NotImplementedError

    async def archive_template(self, template_id: int, *, confirmed: bool) -> None:
        """Archive a template by starting the soft-delete countdown."""
        raise NotImplementedError


class PeriodsService(BaseEvaluationService):
    """Handles evaluation periods and template assignments."""

    async def list_periods(self, *, state: str | None = None) -> list[Any]:
        raise NotImplementedError

    async def create_period(self, payload: dict[str, Any]) -> Any:
        raise NotImplementedError

    async def update_period(self, period_id: int, payload: dict[str, Any]) -> Any:
        raise NotImplementedError

    async def cancel_period(self, period_id: int) -> None:
        raise NotImplementedError


class TasksService(BaseEvaluationService):
    """Generates and retrieves evaluator tasks."""

    async def generate_tasks_for_period(self, period_id: int) -> int:
        """Return number of tasks created for logging/monitoring."""
        raise NotImplementedError

    async def list_pending_tasks(
        self,
        *,
        evaluator_id: int,
        role: str | None = None,
    ) -> list[Any]:
        raise NotImplementedError

    async def mark_started(self, task_id: int) -> None:
        raise NotImplementedError


class SubmissionsService(BaseEvaluationService):
    """Stores submissions and exposes evaluator history."""

    async def submit(self, task_id: int, payload: dict[str, Any]) -> Any:
        raise NotImplementedError

    async def list_history(self, *, evaluator_id: int, filters: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    async def get_submission(self, submission_id: int) -> Any:
        raise NotImplementedError


@dataclass(slots=True)
class EvaluationServices:
    """Convenience bundle returned by dependency providers."""

    templates: TemplatesService
    periods: PeriodsService
    tasks: TasksService
    submissions: SubmissionsService


def build_evaluation_services(
    session: AsyncSession,
    settings: Settings | None = None,
) -> EvaluationServices:
    """Factory used by FastAPI dependencies."""

    resolved_settings = settings or get_settings()
    return EvaluationServices(
        templates=TemplatesService(session=session, settings=resolved_settings),
        periods=PeriodsService(session=session, settings=resolved_settings),
        tasks=TasksService(session=session, settings=resolved_settings),
        submissions=SubmissionsService(session=session, settings=resolved_settings),
    )


__all__ = [
    'EvaluationServices',
    'PeriodsService',
    'SubmissionsService',
    'TasksService',
    'TemplatesService',
    'build_evaluation_services',
]
