from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.models.academic import SchoolTerm
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationTemplate,
    IntendedEvaluator,
)
from app.services.evaluations.assignment_lifecycle import derive_template_cascade_eligibility
from app.services.evaluations.base import BaseEvaluationService


class TemplateUsageNotFoundError(Exception):
    """Raised when the requested template is not available for the current tenant."""


@dataclass(slots=True, frozen=True)
class TemplateUsagePeriodRow:
    period: EvaluationPeriod
    affected_roles: tuple[str, ...]
    pinned_template_version_id: int
    pinned_template_version_number: int
    cascade_eligible: bool
    cascade_lock_message: str | None


@dataclass(slots=True, frozen=True)
class TemplateUsageResult:
    template_id: int
    periods: tuple[TemplateUsagePeriodRow, ...]

    @property
    def scheduled_count(self) -> int:
        return sum(1 for item in self.periods if item.period.state.value == 'scheduled')

    @property
    def active_count(self) -> int:
        return sum(1 for item in self.periods if item.period.state.value == 'active')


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
                selectinload(EvaluationPeriod.assignments).selectinload(
                    EvaluationPeriodTemplate.template_version
                ),
            )
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationPeriodTemplate.template_id == template_id,
            )
            .order_by(EvaluationPeriod.start_at.desc(), EvaluationPeriod.id.desc())
        )
        periods = (await self.session.execute(stmt)).scalars().unique().all()
        usage_rows: list[TemplateUsagePeriodRow] = []
        for period in periods:
            relevant_bindings = [
                binding for binding in period.assignments if binding.template_id == template_id
            ]
            if not relevant_bindings:
                continue

            cascade_eligibility = derive_template_cascade_eligibility(
                period,
                action_lock_minutes=self.settings.evaluation_assignment_action_lock_minutes,
            )
            representative_binding = relevant_bindings[0]
            version_number = (
                int(representative_binding.template_version.version_number)
                if representative_binding.template_version is not None
                else 0
            )
            affected_roles = sorted(
                {
                    binding.evaluator_role.value
                    if hasattr(binding.evaluator_role, 'value')
                    else str(binding.evaluator_role)
                    for binding in relevant_bindings
                },
                key=lambda role: (
                    0
                    if role == IntendedEvaluator.STUDENT.value
                    else 1
                    if role == IntendedEvaluator.DEPARTMENT_HEAD.value
                    else 99
                ),
            )
            usage_rows.append(
                TemplateUsagePeriodRow(
                    period=period,
                    affected_roles=tuple(affected_roles),
                    pinned_template_version_id=representative_binding.template_version_id,
                    pinned_template_version_number=version_number,
                    cascade_eligible=cascade_eligibility.eligible,
                    cascade_lock_message=cascade_eligibility.lock_message,
                )
            )

        return TemplateUsageResult(template_id=template_id, periods=tuple(usage_rows))


__all__ = [
    'AssignmentUsageService',
    'TemplateUsageNotFoundError',
    'TemplateUsagePeriodRow',
    'TemplateUsageResult',
]
