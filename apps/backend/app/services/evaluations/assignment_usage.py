from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.models.academic import SchoolTerm
from app.models.evaluations import EvaluationPeriod, EvaluationPeriodTemplate, EvaluationTemplate
from app.services.evaluations.base import BaseEvaluationService


class TemplateUsageNotFoundError(Exception):
    """Raised when the requested template is not available for the current tenant."""


@dataclass(slots=True, frozen=True)
class TemplateUsageResult:
    template_id: int
    periods: tuple[EvaluationPeriod, ...]

    @property
    def scheduled_count(self) -> int:
        return sum(1 for period in self.periods if period.state.value == 'scheduled')

    @property
    def active_count(self) -> int:
        return sum(1 for period in self.periods if period.state.value == 'active')


class AssignmentUsageService(BaseEvaluationService):
    """Aggregates assignment usage for one evaluation template."""

    async def get_template_usage(
        self,
        *,
        university_id: int,
        template_id: int,
    ) -> TemplateUsageResult:
        template = await self.session.scalar(
            select(EvaluationTemplate.id).where(
                EvaluationTemplate.university_id == university_id,
                EvaluationTemplate.id == template_id,
            )
        )
        if template is None:
            raise TemplateUsageNotFoundError

        stmt = (
            select(EvaluationPeriod)
            .join(
                EvaluationPeriodTemplate, EvaluationPeriodTemplate.period_id == EvaluationPeriod.id
            )
            .options(
                selectinload(EvaluationPeriod.term).selectinload(SchoolTerm.school_year),
                selectinload(EvaluationPeriod.modality),
            )
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationPeriodTemplate.template_id == template_id,
            )
            .order_by(EvaluationPeriod.start_at.desc(), EvaluationPeriod.id.desc())
        )
        periods = (await self.session.execute(stmt)).scalars().unique().all()
        return TemplateUsageResult(template_id=template_id, periods=tuple(periods))


__all__ = [
    'AssignmentUsageService',
    'TemplateUsageNotFoundError',
    'TemplateUsageResult',
]
