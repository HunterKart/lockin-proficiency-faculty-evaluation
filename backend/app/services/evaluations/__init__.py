from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings

from .assignments import AssignmentsService
from .base import BaseEvaluationService
from .templates import TemplatesService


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
    periods: AssignmentsService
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
        periods=AssignmentsService(session=session, settings=resolved_settings),
        tasks=TasksService(session=session, settings=resolved_settings),
        submissions=SubmissionsService(session=session, settings=resolved_settings),
    )


__all__ = [
    'BaseEvaluationService',
    'EvaluationServices',
    'AssignmentsService',
    'SubmissionsService',
    'TasksService',
    'TemplatesService',
    'build_evaluation_services',
]
