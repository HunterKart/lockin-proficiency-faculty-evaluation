from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import joinedload

from app.models.academic import SchoolTerm
from app.models.evaluations import (
    AssignmentState,
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationTemplate,
    IntendedEvaluator,
    PeriodState,
)
from app.services.evaluations.base import BaseEvaluationService
from app.services.evaluations.templates import TemplateNotFoundError
from app.services.evaluations.utils import build_period_labels


@dataclass(slots=True)
class TemplateUsagePeriodRow:
    period_id: int
    term_label: str
    modality_label: str
    modality_id: int
    assessment_period: str
    state: PeriodState
    evaluator_role: IntendedEvaluator
    start_at: datetime
    end_at: datetime


@dataclass(slots=True)
class TemplateUsageResult:
    template_id: int
    active_count: int
    scheduled_count: int
    periods: list[TemplateUsagePeriodRow]


class TemplateUsageService(BaseEvaluationService):
    """Aggregates how templates are referenced across evaluation periods."""

    async def get_usage(
        self,
        *,
        university_id: int,
        template_id: int,
    ) -> TemplateUsageResult:
        template = await self.session.get(EvaluationTemplate, template_id)
        if template is None or template.university_id != university_id:
            raise TemplateNotFoundError(f'Template {template_id} not found for tenant.')

        stmt = (
            select(EvaluationPeriodTemplate, EvaluationPeriod)
            .join(EvaluationPeriod, EvaluationPeriod.id == EvaluationPeriodTemplate.period_id)
            .options(
                joinedload(EvaluationPeriodTemplate.template),
                joinedload(EvaluationPeriod.term).joinedload(SchoolTerm.school_year),
                joinedload(EvaluationPeriod.modality),
            )
            .where(
                EvaluationPeriodTemplate.template_id == template_id,
                EvaluationPeriod.university_id == university_id,
            )
            .order_by(EvaluationPeriod.start_at.desc())
        )
        rows = await self.session.execute(stmt)
        periods: list[TemplateUsagePeriodRow] = []
        active_count = 0
        scheduled_count = 0
        for assignment, period in rows:
            if assignment.assigned_state == AssignmentState.ACTIVE:
                active_count += 1
            elif assignment.assigned_state == AssignmentState.SCHEDULED:
                scheduled_count += 1
            term_label, modality_label = build_period_labels(
                term=period.term,
                modality=period.modality,
                fallback_term_id=period.term_id,
            )
            periods.append(
                TemplateUsagePeriodRow(
                    period_id=period.id,
                    term_label=term_label,
                    modality_label=modality_label,
                    modality_id=period.modality_id,
                    assessment_period=period.assessment_period,
                    state=period.state,
                    evaluator_role=assignment.evaluator_role,
                    start_at=period.start_at,
                    end_at=period.end_at,
                )
            )

        return TemplateUsageResult(
            template_id=template_id,
            active_count=active_count,
            scheduled_count=scheduled_count,
            periods=periods,
        )
