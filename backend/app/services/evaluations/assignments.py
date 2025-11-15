from __future__ import annotations

import math
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Select, func, select
from sqlalchemy.orm import selectinload

from app.core.timezone import ensure_timezone, now
from app.models.evaluations import (
    AssignmentState,
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationTemplate,
    IntendedEvaluator,
    PeriodState,
    TemplateStatus,
)
from app.schemas.evaluations.assignments import (
    PeriodCreateRequest,
    PeriodSummarySnapshot,
    PeriodTemplateAssignmentRead,
    PeriodUpdateRequest,
    TemplateAssignmentInput,
)
from app.services.evaluations.base import BaseEvaluationService
from app.services.evaluations.template_usage import TemplateUsageResult, TemplateUsageService
from app.services.evaluations.templates import TemplateNotFoundError
from app.services.evaluations.utils import format_term_label


class PeriodError(Exception):
    """Base exception for evaluation period issues."""


class PeriodNotFoundError(PeriodError):
    """Raised when a period cannot be located."""


class PeriodWindowError(PeriodError):
    """Raised when scheduling windows are invalid."""


class PeriodStateError(PeriodError):
    """Raised when a mutation is attempted in an invalid period state."""


class TemplateAssignmentError(PeriodError):
    """Raised when a template cannot be assigned."""


class TemplateMismatchError(TemplateAssignmentError):
    """Raised when template intended evaluator does not match the selected role."""


@dataclass(slots=True)
class PaginationData:
    page: int
    page_size: int
    total_items: int

    @property
    def total_pages(self) -> int:
        if self.total_items == 0:
            return 0
        return math.ceil(self.total_items / max(1, self.page_size))


@dataclass(slots=True)
class PeriodListResult:
    periods: list[EvaluationPeriod]
    pagination: PaginationData


@dataclass(slots=True)
class PreparedAssignment:
    role: IntendedEvaluator
    template_id: int
    template: EvaluationTemplate
    force_mismatch: bool = False


class AssignmentsService(BaseEvaluationService):
    """Business logic for managing evaluation periods + template assignments."""

    def __init__(self, *args, usage_service: TemplateUsageService | None = None, **kwargs):
        super().__init__(*args, **kwargs)
        self._usage_service = usage_service or TemplateUsageService(
            session=self.session,
            settings=self.settings,
        )

    async def list_periods(
        self,
        *,
        university_id: int,
        state: PeriodState | None,
        term_id: int | None,
        page: int,
        page_size: int,
    ) -> PeriodListResult:
        filters = [EvaluationPeriod.university_id == university_id]
        if state is not None:
            filters.append(EvaluationPeriod.state == state)
        if term_id is not None:
            filters.append(EvaluationPeriod.term_id == term_id)

        total_stmt = select(func.count()).select_from(EvaluationPeriod).where(*filters)
        total_items = await self.session.scalar(total_stmt) or 0

        page = max(1, page)
        page_size = max(10, min(page_size, 100))
        offset_value = (page - 1) * page_size

        stmt = (
            select(EvaluationPeriod)
            .options(
                selectinload(EvaluationPeriod.assignments).selectinload(
                    EvaluationPeriodTemplate.template
                )
            )
            .where(*filters)
            .order_by(EvaluationPeriod.start_at.desc())
            .offset(offset_value)
            .limit(page_size)
        )
        rows = await self.session.execute(stmt)
        periods = [row[0] for row in rows.all()]
        return PeriodListResult(
            periods=periods,
            pagination=PaginationData(page=page, page_size=page_size, total_items=total_items),
        )

    async def get_period(self, *, university_id: int, period_id: int) -> EvaluationPeriod:
        stmt: Select[tuple[EvaluationPeriod]] = (
            select(EvaluationPeriod)
            .options(
                selectinload(EvaluationPeriod.assignments).selectinload(
                    EvaluationPeriodTemplate.template
                )
            )
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationPeriod.id == period_id,
            )
        )
        result = await self.session.execute(stmt)
        period = result.scalar_one_or_none()
        if period is None:
            raise PeriodNotFoundError(f'Period {period_id} not found for tenant.')
        return period

    async def create_period(
        self,
        *,
        university_id: int,
        user_id: int,
        payload: PeriodCreateRequest,
    ) -> EvaluationPeriod:
        self._validate_window(payload.start_at, payload.end_at, require_future=True)
        assignments = await self._prepare_assignments(
            university_id=university_id,
            assignment_inputs=payload.template_assignments,
            allow_cross_role_templates=payload.allow_cross_role_templates,
        )

        period = EvaluationPeriod(
            university_id=university_id,
            term_id=payload.term_id,
            assessment_period=payload.assessment_period,
            state=PeriodState.SCHEDULED,
            start_at=ensure_timezone(payload.start_at),
            end_at=ensure_timezone(payload.end_at),
            summary_snapshot=None,
            created_by=user_id,
            updated_by=user_id,
        )
        self.session.add(period)
        await self.session.flush()

        created_assignments: list[EvaluationPeriodTemplate] = []
        for assignment in assignments:
            record = EvaluationPeriodTemplate(
                period_id=period.id,
                template_id=assignment.template_id,
                evaluator_role=assignment.role,
                assigned_state=AssignmentState.SCHEDULED,
                assigned_by=user_id,
                assigned_at=ensure_timezone(payload.start_at),
            )
            record.template = assignment.template
            self.session.add(record)
            created_assignments.append(record)

        await self.session.flush()
        await self._lock_templates(assignments=assignments, locked_at=period.start_at)
        snapshot = self._build_summary_snapshot(period, created_assignments)
        period.summary_snapshot = snapshot.model_dump(mode='json')
        await self.session.commit()
        await self.session.refresh(period)
        return await self.get_period(university_id=university_id, period_id=period.id)

    async def update_period(
        self,
        *,
        university_id: int,
        user_id: int,
        period_id: int,
        payload: PeriodUpdateRequest,
    ) -> EvaluationPeriod:
        period = await self.get_period(university_id=university_id, period_id=period_id)
        if period.state != PeriodState.SCHEDULED:
            raise PeriodStateError('Only scheduled periods can be edited.')

        start_at = ensure_timezone(payload.start_at) if payload.start_at else period.start_at
        end_at = ensure_timezone(payload.end_at) if payload.end_at else period.end_at
        self._validate_window(start_at, end_at, require_future=False)
        period.start_at = start_at
        period.end_at = end_at
        period.updated_by = user_id

        assignment_inputs = payload.template_assignments or []
        if assignment_inputs:
            assignments = await self._prepare_assignments(
                university_id=university_id,
                assignment_inputs=assignment_inputs,
                allow_cross_role_templates=False,
            )
            await self._apply_assignment_changes(
                period=period,
                assignments=assignments,
                user_id=user_id,
            )

        if payload.unassign_templates:
            await self._unassign_roles(
                period=period,
                roles=payload.unassign_templates,
            )

        snapshot = self._build_summary_snapshot(period, period.assignments)
        period.summary_snapshot = snapshot.model_dump(mode='json')
        await self.session.commit()
        return await self.get_period(university_id=university_id, period_id=period_id)

    async def cancel_period(
        self,
        *,
        university_id: int,
        period_id: int,
    ) -> None:
        period = await self.get_period(university_id=university_id, period_id=period_id)
        if period.state != PeriodState.SCHEDULED:
            raise PeriodStateError('Only scheduled periods can be cancelled.')

        template_ids = [assignment.template_id for assignment in period.assignments]
        await self.session.delete(period)
        await self.session.flush()
        await self._refresh_templates(template_ids)
        await self.session.commit()

    async def get_template_usage(
        self,
        *,
        university_id: int,
        template_id: int,
    ) -> TemplateUsageResult:
        return await self._usage_service.get_usage(
            university_id=university_id, template_id=template_id
        )

    def _validate_window(
        self,
        start_at: datetime,
        end_at: datetime,
        *,
        require_future: bool,
    ) -> None:
        start = ensure_timezone(start_at)
        end = ensure_timezone(end_at)
        if end <= start:
            raise PeriodWindowError('Evaluation periods must end after they start.')
        if require_future and start <= now():
            raise PeriodWindowError('Evaluation periods must start in the future.')

    async def _prepare_assignments(
        self,
        *,
        university_id: int,
        assignment_inputs: Iterable[TemplateAssignmentInput],
        allow_cross_role_templates: bool,
    ) -> list[PreparedAssignment]:
        prepared: list[PreparedAssignment] = []
        seen_roles: set[IntendedEvaluator] = set()
        for assignment in assignment_inputs:
            role = assignment.role
            if role in seen_roles:
                raise TemplateAssignmentError(f'Role {role} cannot be assigned twice.')
            seen_roles.add(role)
            template = await self.session.get(EvaluationTemplate, assignment.template_id)
            if template is None or template.university_id != university_id:
                raise TemplateNotFoundError('Template not found for assignment.')
            if template.status not in {TemplateStatus.ACTIVE, TemplateStatus.ASSIGNED}:
                raise TemplateAssignmentError('Only active templates can be assigned.')
            if (
                template.intended_evaluator != role
                and not allow_cross_role_templates
                and not assignment.force_mismatch
            ):
                raise TemplateMismatchError(
                    f'Template {template.code} is labeled for {template.intended_evaluator}.'
                )
            prepared.append(
                PreparedAssignment(
                    role=role,
                    template_id=template.id,
                    template=template,
                    force_mismatch=assignment.force_mismatch,
                )
            )
        return prepared

    async def _lock_templates(
        self,
        *,
        assignments: Iterable[PreparedAssignment],
        locked_at: datetime,
    ) -> None:
        for assignment in assignments:
            template = assignment.template
            template.status = TemplateStatus.ASSIGNED
            template.locked_at = locked_at
        await self.session.flush()

    async def _refresh_templates(self, template_ids: Iterable[int]) -> None:
        ids = list(dict.fromkeys(template_ids))
        if not ids:
            return
        stmt = (
            select(
                EvaluationPeriodTemplate.template_id,
                func.min(EvaluationPeriod.start_at),
            )
            .join(EvaluationPeriod, EvaluationPeriod.id == EvaluationPeriodTemplate.period_id)
            .where(
                EvaluationPeriodTemplate.template_id.in_(ids),
                EvaluationPeriod.state.in_([PeriodState.SCHEDULED, PeriodState.ACTIVE]),
            )
            .group_by(EvaluationPeriodTemplate.template_id)
        )
        usage = await self.session.execute(stmt)
        usage_map = {row[0]: row[1] for row in usage.all()}
        for template_id in ids:
            template = await self.session.get(EvaluationTemplate, template_id)
            if template is None:
                continue
            if template_id not in usage_map:
                template.status = TemplateStatus.ACTIVE
                template.locked_at = None
            else:
                template.status = TemplateStatus.ASSIGNED
                template.locked_at = usage_map[template_id]
        await self.session.flush()

    def _build_summary_snapshot(
        self,
        period: EvaluationPeriod,
        assignments: Iterable[EvaluationPeriodTemplate],
    ) -> PeriodSummarySnapshot:
        summary_assignments: list[PeriodTemplateAssignmentRead] = []
        for assignment in assignments:
            template_name = assignment.template.name if assignment.template else None
            intended = assignment.template.intended_evaluator if assignment.template else None
            summary_assignments.append(
                PeriodTemplateAssignmentRead(
                    role=assignment.evaluator_role,
                    template_id=assignment.template_id,
                    template_name=template_name,
                    intended_evaluator=intended,
                    state=assignment.assigned_state,
                    warnings=[],
                )
            )
        return PeriodSummarySnapshot(
            term_label=format_term_label(period.term_id),
            assessment_period=period.assessment_period,
            start_at=period.start_at,
            end_at=period.end_at,
            assignments=summary_assignments,
        )

    async def _apply_assignment_changes(
        self,
        *,
        period: EvaluationPeriod,
        assignments: Iterable[PreparedAssignment],
        user_id: int,
    ) -> None:
        existing_map = {assignment.evaluator_role: assignment for assignment in period.assignments}
        updated_ids: list[int] = []
        for assignment in assignments:
            record = existing_map.get(assignment.role)
            if record is None:
                record = EvaluationPeriodTemplate(
                    period_id=period.id,
                    evaluator_role=assignment.role,
                    template_id=assignment.template_id,
                    assigned_state=AssignmentState.SCHEDULED,
                    assigned_by=user_id,
                    assigned_at=period.start_at,
                )
                self.session.add(record)
                period.assignments.append(record)
                original_id = None
            else:
                original_id = record.template_id
                record.template_id = assignment.template_id
                record.assigned_by = user_id
                record.assigned_at = period.start_at
            record.template = assignment.template
            updated_ids.append(record.template_id)
            if original_id and original_id != record.template_id:
                updated_ids.append(original_id)
        await self.session.flush()
        await self._refresh_templates(updated_ids)

    async def _unassign_roles(
        self,
        *,
        period: EvaluationPeriod,
        roles: Iterable[IntendedEvaluator],
    ) -> None:
        if period.state != PeriodState.SCHEDULED:
            raise PeriodStateError('Assignments can only be removed when the period is scheduled.')
        removed_ids: list[int] = []
        for role in roles:
            target = next(
                (
                    assignment
                    for assignment in period.assignments
                    if assignment.evaluator_role == role
                ),
                None,
            )
            if target is None:
                continue
            removed_ids.append(target.template_id)
            await self.session.delete(target)
            period.assignments.remove(target)
        await self.session.flush()
        await self._refresh_templates(removed_ids)
