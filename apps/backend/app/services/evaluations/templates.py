from __future__ import annotations

import io
import math
from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal
from typing import Any
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZipFile

from sqlalchemy import case, delete, func, or_, select
from sqlalchemy.orm import selectinload

from app.core.timezone import ensure_timezone, now
from app.models.academic import Modality, SchoolTerm
from app.models.evaluations import (
    AssignmentState,
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    PeriodState,
    QuestionType,
    TemplateCriterion,
    TemplateMode,
    TemplateQuestion,
    TemplateStatus,
)
from app.schemas.evaluations.templates import (
    TemplateArchiveRequest,
    TemplateAssignmentCascadeRequest,
    TemplateCreateRequest,
    TemplatesBatchActionFailure,
    TemplatesBatchArchiveRequest,
    TemplatesBatchArchiveResponse,
    TemplatesBatchExportRequest,
    TemplatesBatchUnarchiveRequest,
    TemplatesBatchUnarchiveResponse,
    TemplateUpdateRequest,
)
from app.services.evaluations.assignment_lifecycle import (
    AssignmentAuditAction,
    TemplateActionState,
    build_assignment_audit_log,
    derive_template_action_state,
    derive_template_cascade_eligibility,
)
from app.services.evaluations.assignments import normalize_assignment_record_datetime
from app.services.evaluations.base import BaseEvaluationService
from app.services.evaluations.template_exporter import ExportResult, TemplateExporter

ARCHIVE_CONFIRMATION_SUFFIX = 'ARCHIVE TEMPLATE'
SOFT_DELETE_DAYS = 30
WEIGHT_TARGET = Decimal('100.00')
WEIGHT_TOLERANCE = Decimal('0.01')
MAX_OPEN_ENDED = 5
MIN_CRITERIA = 2
MAX_CRITERIA = 10
MIN_LIKERT_PER_CRITERION = 2
MAX_LIKERT_PER_CRITERION = 25
BATCH_LIMIT = 50


class TemplateError(Exception):
    """Base error for template operations."""


class TemplateValidationError(TemplateError):
    """Raised when the payload fails business validation rules."""


class TemplateNameConflict(TemplateError):
    """Raised when a template name already exists for the university."""


class TemplateNotFoundError(TemplateError):
    """Raised when a template cannot be located for the tenant."""


class TemplateVersionConflict(TemplateError):
    """Raised when optimistic-lock version checking fails."""


class TemplateLockedError(TemplateError):
    """Raised when lifecycle status prevents modifications."""


class TemplateCascadeConflictError(TemplateError):
    """Raised when cascade target validation fails at save time."""

    def __init__(
        self,
        message: str,
        *,
        code: str = 'TEMPLATE_CASCADE_CONFLICT',
        meta: dict[str, object] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.meta = meta


class TemplateArchiveConfirmationError(TemplateError):
    """Raised when the typed archival confirmation phrase does not match."""

    def __init__(self, expected_phrase: str) -> None:
        super().__init__(expected_phrase)
        self.expected_phrase = expected_phrase


def build_archive_confirmation_phrase(template: EvaluationTemplate) -> str:
    return f'{template.code}-Archive-Confirm'


@dataclass(slots=True)
class TemplateSummaryRow:
    template: EvaluationTemplate
    active_assignments: int
    scheduled_assignments: int
    action_state: TemplateActionState


@dataclass(slots=True)
class PaginationData:
    page: int
    page_size: int
    total_items: int

    @property
    def total_pages(self) -> int:
        if self.page_size <= 0 or self.total_items == 0:
            return 0
        return math.ceil(self.total_items / self.page_size)


@dataclass(slots=True)
class TemplateListSummaryData:
    total: int
    draft: int
    active: int
    assigned: int
    archived: int


@dataclass(slots=True)
class TemplateListResult:
    items: list[TemplateSummaryRow]
    pagination: PaginationData
    summary: TemplateListSummaryData


@dataclass(slots=True)
class PreparedTemplateStructure:
    criteria: list[TemplateCriterion]
    questions: list[TemplateQuestion]
    activation_ready: bool
    activation_blockers: list[str]


def _assessment_label(value: str) -> str:
    labels = {
        'midterm': 'Midterm',
        'final': 'Final',
    }
    return labels.get(value, value.replace('_', ' ').title())


def _school_year_label(term: SchoolTerm | None) -> str:
    if term is None or term.school_year is None:
        return 'Unknown school year'
    return f'AY {term.school_year.year_start} - {term.school_year.year_end}'


def _semester_label(term: SchoolTerm | None) -> str:
    if term is None:
        return 'Unknown semester'
    return term.semester.value if hasattr(term.semester, 'value') else str(term.semester)


def _modality_label(modality: Modality | None, modality_id: int) -> str:
    if modality is None:
        return f'Modality {modality_id}'
    return modality.name.value if hasattr(modality.name, 'value') else str(modality.name)


def _role_order(value: str) -> int:
    return {
        IntendedEvaluator.STUDENT.value: 0,
        IntendedEvaluator.DEPARTMENT_HEAD.value: 1,
        IntendedEvaluator.SHARED.value: 2,
    }.get(value, 99)


class TemplatesService(BaseEvaluationService):
    """Business logic for listing and mutating evaluation templates."""

    async def list_templates(
        self,
        *,
        university_id: int,
        status_filter: TemplateStatus | None,
        intended: IntendedEvaluator | None,
        search: str | None,
        page: int,
        page_size: int,
    ) -> TemplateListResult:
        page = max(1, page)
        page_size = max(1, min(page_size, 100))
        summary_stmt = (
            select(
                func.count(EvaluationTemplate.id),
                func.sum(case((EvaluationTemplate.status == TemplateStatus.DRAFT, 1), else_=0)),
                func.sum(case((EvaluationTemplate.status == TemplateStatus.ACTIVE, 1), else_=0)),
                func.sum(case((EvaluationTemplate.status == TemplateStatus.ASSIGNED, 1), else_=0)),
                func.sum(case((EvaluationTemplate.status == TemplateStatus.ARCHIVED, 1), else_=0)),
            )
            .select_from(EvaluationTemplate)
            .where(EvaluationTemplate.university_id == university_id)
        )
        summary_row = (await self.session.execute(summary_stmt)).one()
        summary = TemplateListSummaryData(
            total=int(summary_row[0] or 0),
            draft=int(summary_row[1] or 0),
            active=int(summary_row[2] or 0),
            assigned=int(summary_row[3] or 0),
            archived=int(summary_row[4] or 0),
        )

        filters: list = [EvaluationTemplate.university_id == university_id]
        if status_filter is not None:
            filters.append(EvaluationTemplate.status == status_filter)
        if intended is not None:
            filters.append(EvaluationTemplate.intended_evaluator == intended)
        if search:
            norm = f'%{search.lower()}%'
            filters.append(
                or_(
                    func.lower(EvaluationTemplate.name).like(norm),
                    func.lower(EvaluationTemplate.code).like(norm),
                )
            )

        total_stmt = select(func.count()).select_from(EvaluationTemplate).where(*filters)
        total_items = await self.session.scalar(total_stmt) or 0

        assignment_counts = (
            select(
                EvaluationPeriodTemplate.template_id.label('template_id'),
                func.count(
                    func.distinct(
                        case(
                            (
                                EvaluationPeriodTemplate.assigned_state == AssignmentState.ACTIVE,
                                EvaluationPeriodTemplate.period_id,
                            ),
                        )
                    )
                ).label('active_count'),
                func.count(
                    func.distinct(
                        case(
                            (
                                EvaluationPeriodTemplate.assigned_state
                                == AssignmentState.SCHEDULED,
                                EvaluationPeriodTemplate.period_id,
                            ),
                        )
                    )
                ).label('scheduled_count'),
            )
            .group_by(EvaluationPeriodTemplate.template_id)
            .subquery()
        )

        offset_value = (page - 1) * page_size
        stmt = (
            select(
                EvaluationTemplate,
                assignment_counts.c.active_count,
                assignment_counts.c.scheduled_count,
            )
            .outerjoin(
                assignment_counts,
                assignment_counts.c.template_id == EvaluationTemplate.id,
            )
            .where(*filters)
            .order_by(EvaluationTemplate.updated_at.desc())
            .offset(offset_value)
            .limit(page_size)
        )

        rows = await self.session.execute(stmt)
        row_results = rows.all()
        templates = [row[0] for row in row_results]
        action_state_by_id = await self._get_template_action_states(
            university_id=university_id,
            templates=templates,
        )
        items: list[TemplateSummaryRow] = []
        for template, active_count, scheduled_count in (
            (row[0], row[1], row[2]) for row in row_results
        ):
            items.append(
                TemplateSummaryRow(
                    template=template,
                    active_assignments=int(active_count or 0),
                    scheduled_assignments=int(scheduled_count or 0),
                    action_state=action_state_by_id[template.id],
                )
            )

        return TemplateListResult(
            items=items,
            pagination=PaginationData(page=page, page_size=page_size, total_items=total_items),
            summary=summary,
        )

    async def get_template(
        self,
        *,
        university_id: int,
        template_id: int,
    ) -> EvaluationTemplate:
        stmt = (
            select(EvaluationTemplate)
            .options(
                selectinload(EvaluationTemplate.criteria),
                selectinload(EvaluationTemplate.questions),
            )
            .where(
                EvaluationTemplate.university_id == university_id,
                EvaluationTemplate.id == template_id,
            )
        )
        result = await self.session.execute(stmt)
        template = result.scalar_one_or_none()
        if template is None:
            raise TemplateNotFoundError
        self._attach_activation_status(template)
        action_state = await self._get_template_action_state(
            university_id=university_id,
            template=template,
        )
        self._attach_action_state(template, action_state)
        return template

    def _attach_action_state(
        self,
        template: EvaluationTemplate,
        action_state: TemplateActionState,
    ) -> None:
        template.can_edit = action_state.can_edit
        template.can_archive = action_state.can_archive
        template.edit_lock_message = action_state.edit_lock_message
        template.archive_lock_message = action_state.archive_lock_message

    async def _load_live_periods_by_template_id(
        self,
        *,
        university_id: int,
        template_ids: list[int],
        lock: bool = False,
    ) -> dict[int, list[EvaluationPeriod]]:
        if not template_ids:
            return {}

        stmt = (
            select(EvaluationPeriodTemplate.template_id, EvaluationPeriod)
            .join(EvaluationPeriod, EvaluationPeriodTemplate.period_id == EvaluationPeriod.id)
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationPeriodTemplate.template_id.in_(template_ids),
                EvaluationPeriod.state.in_((PeriodState.SCHEDULED, PeriodState.ACTIVE)),
            )
        )
        if lock:
            stmt = stmt.with_for_update()

        result = await self.session.execute(stmt)
        periods_by_template_id: dict[int, list[EvaluationPeriod]] = {
            template_id: [] for template_id in template_ids
        }
        seen_pairs: set[tuple[int, int]] = set()
        for template_id, period in result.all():
            key = (int(template_id), period.id)
            if key in seen_pairs:
                continue
            seen_pairs.add(key)
            periods_by_template_id[int(template_id)].append(period)
        return periods_by_template_id

    async def _get_template_action_states(
        self,
        *,
        university_id: int,
        templates: list[EvaluationTemplate],
        lock: bool = False,
    ) -> dict[int, TemplateActionState]:
        if not templates:
            return {}

        template_ids = [template.id for template in templates]
        live_periods_by_template_id = await self._load_live_periods_by_template_id(
            university_id=university_id,
            template_ids=template_ids,
            lock=lock,
        )
        return {
            template.id: derive_template_action_state(
                template_status=template.status,
                live_periods=live_periods_by_template_id.get(template.id, []),
                action_lock_minutes=self.settings.evaluation_assignment_action_lock_minutes,
            )
            for template in templates
        }

    async def _get_template_action_state(
        self,
        *,
        university_id: int,
        template: EvaluationTemplate,
        lock: bool = False,
    ) -> TemplateActionState:
        states = await self._get_template_action_states(
            university_id=university_id,
            templates=[template],
            lock=lock,
        )
        return states[template.id]

    def _build_period_template_setup_snapshot(
        self,
        *,
        period: EvaluationPeriod,
    ) -> dict[str, Any] | None:
        bindings = sorted(
            period.assignments,
            key=lambda binding: _role_order(
                binding.evaluator_role.value
                if hasattr(binding.evaluator_role, 'value')
                else str(binding.evaluator_role)
            ),
        )
        if not bindings:
            return None

        prior_summary = period.summary_snapshot if isinstance(period.summary_snapshot, dict) else {}
        prior_setup = (
            prior_summary.get('template_setup') if isinstance(prior_summary, dict) else None
        )
        if not isinstance(prior_setup, dict):
            prior_setup = {}

        def build_binding_snapshot(
            binding: EvaluationPeriodTemplate,
            *,
            prior_key: str,
        ) -> dict[str, Any]:
            prior_binding = prior_setup.get(prior_key)
            legacy_backfill_used = False
            if isinstance(prior_binding, dict):
                legacy_backfill_used = bool(prior_binding.get('legacy_backfill_used', False))

            version_number = (
                int(binding.template_version.version_number)
                if binding.template_version is not None
                else 0
            )
            template_name = (
                binding.template.name
                if binding.template is not None
                else f'Template {binding.template_id}'
            )
            intended = (
                binding.template.intended_evaluator.value
                if binding.template is not None
                else (
                    binding.evaluator_role.value
                    if hasattr(binding.evaluator_role, 'value')
                    else str(binding.evaluator_role)
                )
            )
            return {
                'template_id': binding.template_id,
                'template_name': template_name,
                'intended_evaluator': intended,
                'template_version_id': binding.template_version_id,
                'template_version_number': version_number,
                'legacy_backfill_used': legacy_backfill_used,
            }

        by_role = {binding.evaluator_role: binding for binding in bindings}
        if period.template_mode is TemplateMode.SHARED:
            shared_binding = by_role.get(IntendedEvaluator.STUDENT) or bindings[0]
            return {
                'mode': 'shared',
                'shared_template': build_binding_snapshot(
                    shared_binding,
                    prior_key='shared_template',
                ),
            }

        student_binding = by_role.get(IntendedEvaluator.STUDENT) or bindings[0]
        department_head_binding = (
            by_role.get(IntendedEvaluator.DEPARTMENT_HEAD)
            or by_role.get(IntendedEvaluator.STUDENT)
            or bindings[0]
        )
        return {
            'mode': 'separate',
            'student_template': build_binding_snapshot(
                student_binding,
                prior_key='student_template',
            ),
            'department_head_template': build_binding_snapshot(
                department_head_binding,
                prior_key='department_head_template',
            ),
        }

    def _build_period_summary_snapshot(self, *, period: EvaluationPeriod) -> dict[str, Any]:
        existing_snapshot = (
            dict(period.summary_snapshot) if isinstance(period.summary_snapshot, dict) else {}
        )
        template_setup = self._build_period_template_setup_snapshot(period=period)
        template_mode = (
            period.template_mode.value
            if hasattr(period.template_mode, 'value')
            else str(period.template_mode)
        )

        existing_snapshot.update(
            {
                'school_year_label': _school_year_label(period.term),
                'semester': _semester_label(period.term),
                'modality_label': _modality_label(period.modality, period.modality_id),
                'assessment_period': period.assessment_period,
                'assessment_period_label': _assessment_label(period.assessment_period),
                'start_at': normalize_assignment_record_datetime(period.start_at).isoformat(),
                'end_at': normalize_assignment_record_datetime(period.end_at).isoformat(),
                'template_mode': template_mode,
                'notification_enabled': period.notification_enabled,
                'template_setup': template_setup,
            }
        )
        return existing_snapshot

    def _normalize_assignment_cascade(
        self,
        assignment_cascade: TemplateAssignmentCascadeRequest | None,
    ) -> tuple[str, dict[int, int]]:
        if assignment_cascade is None or assignment_cascade.mode == 'keep_existing':
            return ('keep_existing', {})

        targets = assignment_cascade.period_targets or []
        if not targets:
            return ('keep_existing', {})

        normalized_targets: dict[int, int] = {}
        for target in targets:
            if target.period_id in normalized_targets:
                raise TemplateValidationError(
                    'Assignment cascade targets must be unique per linked assignment.'
                )
            normalized_targets[target.period_id] = target.version
        return ('cascade_selected', normalized_targets)

    async def _apply_assignment_cascade(
        self,
        *,
        university_id: int,
        template: EvaluationTemplate,
        new_version: EvaluationTemplateVersion,
        assignment_cascade: TemplateAssignmentCascadeRequest | None,
        user_id: int,
    ) -> tuple[int, ...]:
        cascade_mode, cascade_targets = self._normalize_assignment_cascade(assignment_cascade)
        if cascade_mode == 'keep_existing' or not cascade_targets:
            return ()

        target_period_ids = list(cascade_targets)
        stmt = (
            select(EvaluationPeriod)
            .options(
                selectinload(EvaluationPeriod.term).selectinload(SchoolTerm.school_year),
                selectinload(EvaluationPeriod.modality),
                selectinload(EvaluationPeriod.assignments).selectinload(
                    EvaluationPeriodTemplate.template
                ),
                selectinload(EvaluationPeriod.assignments).selectinload(
                    EvaluationPeriodTemplate.template_version
                ),
            )
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationPeriod.id.in_(target_period_ids),
                EvaluationPeriod.assignments.any(
                    EvaluationPeriodTemplate.template_id == template.id
                ),
            )
            .with_for_update()
        )
        periods = (await self.session.execute(stmt)).scalars().unique().all()
        found_period_ids = {period.id for period in periods}
        missing_period_ids = sorted(set(target_period_ids) - found_period_ids)
        if missing_period_ids:
            raise TemplateCascadeConflictError(
                'One or more linked assignments changed. Refresh and try again.',
                code='TEMPLATE_CASCADE_STALE_SELECTION',
                meta={'period_ids': missing_period_ids},
            )

        updated_period_ids: list[int] = []
        for period in periods:
            expected_version = cascade_targets[period.id]
            if period.version != expected_version:
                raise TemplateCascadeConflictError(
                    'One or more linked assignments changed. Refresh and try again.',
                    code='TEMPLATE_CASCADE_STALE_SELECTION',
                    meta={
                        'period_id': period.id,
                        'expected_version': expected_version,
                        'current_version': period.version,
                    },
                )

            cascade_eligibility = derive_template_cascade_eligibility(
                period,
                action_lock_minutes=self.settings.evaluation_assignment_action_lock_minutes,
            )
            if not cascade_eligibility.eligible:
                raise TemplateCascadeConflictError(
                    cascade_eligibility.lock_message
                    or 'This linked assignment can no longer adopt the new version.',
                    code='TEMPLATE_CASCADE_TARGET_LOCKED',
                    meta={'period_id': period.id},
                )

            affected_bindings = [
                binding for binding in period.assignments if binding.template_id == template.id
            ]
            if not affected_bindings:
                raise TemplateCascadeConflictError(
                    'One or more linked assignments changed. Refresh and try again.',
                    code='TEMPLATE_CASCADE_STALE_SELECTION',
                    meta={'period_id': period.id},
                )

            before_summary = (
                dict(period.summary_snapshot) if isinstance(period.summary_snapshot, dict) else None
            )
            for binding in affected_bindings:
                binding.template = template
                binding.template_version = new_version
                binding.template_version_id = new_version.id

            period.version += 1
            period.updated_by = user_id
            after_summary = self._build_period_summary_snapshot(period=period)
            period.summary_snapshot = after_summary

            affected_roles = sorted(
                {
                    binding.evaluator_role.value
                    if hasattr(binding.evaluator_role, 'value')
                    else str(binding.evaluator_role)
                    for binding in affected_bindings
                },
                key=_role_order,
            )
            audit_log = build_assignment_audit_log(
                action=AssignmentAuditAction.UPDATED,
                period=period,
                actor_user_id=user_id,
                ip_address=None,
                before_summary=before_summary,
                after_summary=after_summary,
                changed_fields=['template_setup'],
                extra_details={
                    'update_source': 'template_cascade',
                    'template_id': template.id,
                    'template_version_id': new_version.id,
                    'template_version_number': int(new_version.version_number),
                    'affected_roles': affected_roles,
                },
            )
            self.session.add(audit_log)
            updated_period_ids.append(period.id)

        return tuple(sorted(updated_period_ids))

    async def _ensure_unique_name(
        self,
        *,
        university_id: int,
        name: str,
        exclude_template_id: int | None = None,
    ) -> None:
        normalized = name.strip()
        stmt = select(EvaluationTemplate.id).where(
            EvaluationTemplate.university_id == university_id,
            func.lower(EvaluationTemplate.name) == normalized.lower(),
        )
        if exclude_template_id is not None:
            stmt = stmt.where(EvaluationTemplate.id != exclude_template_id)
        exists = await self.session.scalar(stmt.limit(1))
        if exists is not None:
            raise TemplateNameConflict('Template name already exists. Choose a different name.')

    async def is_name_available(
        self,
        *,
        university_id: int,
        name: str,
        exclude_template_id: int | None = None,
    ) -> bool:
        normalized = name.strip()
        if not normalized:
            return False
        stmt = select(EvaluationTemplate.id).where(
            EvaluationTemplate.university_id == university_id,
            func.lower(EvaluationTemplate.name) == normalized.lower(),
        )
        if exclude_template_id is not None:
            stmt = stmt.where(EvaluationTemplate.id != exclude_template_id)
        exists = await self.session.scalar(stmt.limit(1))
        return exists is None

    async def create_template(
        self,
        *,
        university_id: int,
        user_id: int,
        payload: TemplateCreateRequest,
    ) -> EvaluationTemplate:
        allow_partial = payload.intent == 'save_draft'
        normalized_name = payload.name.strip()
        await self._ensure_unique_name(university_id=university_id, name=normalized_name)
        structure = self._prepare_structure(payload, allow_partial=allow_partial)
        template = EvaluationTemplate(
            university_id=university_id,
            code=self._generate_code(),
            name=normalized_name,
            intended_evaluator=payload.intended_evaluator,
            likert_scale=payload.likert_scale,
            status=(
                TemplateStatus.DRAFT
                if allow_partial
                else TemplateStatus.ACTIVE
                if structure.activation_ready
                else TemplateStatus.DRAFT
            ),
            version=1,
            created_by=user_id,
            updated_by=user_id,
        )
        template.criteria = structure.criteria
        template.questions = structure.questions
        self.session.add(template)
        await self.session.flush()
        await self._create_version_snapshot(template)
        await self.session.commit()
        return await self.get_template(university_id=university_id, template_id=template.id)

    async def update_template(
        self,
        *,
        university_id: int,
        template_id: int,
        user_id: int,
        payload: TemplateUpdateRequest,
    ) -> EvaluationTemplate:
        template = await self._get_template_for_update(university_id, template_id)
        if template is None:
            raise TemplateNotFoundError
        if template.version != payload.version:
            raise TemplateVersionConflict
        action_state = await self._get_template_action_state(
            university_id=university_id,
            template=template,
            lock=True,
        )
        if not action_state.can_edit:
            raise TemplateLockedError(
                action_state.edit_lock_message or 'Template edits are not available right now.'
            )

        live_periods_by_template_id = await self._load_live_periods_by_template_id(
            university_id=university_id,
            template_ids=[template.id],
            lock=True,
        )
        has_live_assignments = bool(live_periods_by_template_id.get(template.id))
        if has_live_assignments and payload.intent == 'save_draft':
            raise TemplateLockedError('Save as draft unavailable while this template is assigned.')
        if has_live_assignments and payload.intended_evaluator != template.intended_evaluator:
            raise TemplateLockedError("Audience can't be changed after this template is assigned.")

        allow_partial = payload.intent == 'save_draft' and not has_live_assignments
        normalized_name = payload.name.strip()
        await self._ensure_unique_name(
            university_id=university_id,
            name=normalized_name,
            exclude_template_id=template.id,
        )
        structure = self._prepare_structure(payload, allow_partial=allow_partial)
        if has_live_assignments and not structure.activation_ready:
            raise TemplateValidationError('Assigned templates must remain activation-ready.')

        template.name = normalized_name
        template.intended_evaluator = payload.intended_evaluator
        template.likert_scale = payload.likert_scale
        template.status = (
            TemplateStatus.ASSIGNED
            if has_live_assignments
            else TemplateStatus.DRAFT
            if allow_partial
            else TemplateStatus.ACTIVE
            if structure.activation_ready
            else TemplateStatus.DRAFT
        )
        template.locked_at = now() if has_live_assignments else None
        template.version += 1
        template.updated_by = user_id
        await self.session.execute(
            delete(TemplateQuestion).where(TemplateQuestion.template_id == template.id)
        )
        await self.session.execute(
            delete(TemplateCriterion).where(TemplateCriterion.template_id == template.id)
        )
        for criterion in structure.criteria:
            criterion.template_id = template.id
            self.session.add(criterion)
        for question in structure.questions:
            question.template_id = template.id
            self.session.add(question)
        await self.session.flush()
        await self.session.refresh(template, attribute_names=['criteria', 'questions'])
        version_snapshot = await self._create_version_snapshot(template)
        if has_live_assignments:
            await self._apply_assignment_cascade(
                university_id=university_id,
                template=template,
                new_version=version_snapshot,
                assignment_cascade=payload.assignment_cascade,
                user_id=user_id,
            )
        await self.session.commit()
        return await self.get_template(university_id=university_id, template_id=template.id)

    async def archive_template(
        self,
        *,
        university_id: int,
        template_id: int,
        user_id: int,
        payload: TemplateArchiveRequest,
    ) -> None:
        template = await self._get_template_for_update(university_id, template_id)
        if template is None:
            raise TemplateNotFoundError
        action_state = await self._get_template_action_state(
            university_id=university_id,
            template=template,
            lock=True,
        )
        if not action_state.can_archive:
            raise TemplateLockedError(
                action_state.archive_lock_message or 'Archive is not available for this template.'
            )
        expected_phrase = build_archive_confirmation_phrase(template)
        if payload.confirmation_phrase.strip() != expected_phrase:
            raise TemplateArchiveConfirmationError(expected_phrase)
        template.status = TemplateStatus.ARCHIVED
        template.soft_delete_expires_at = now() + timedelta(days=SOFT_DELETE_DAYS)
        template.locked_at = None
        template.updated_by = user_id
        self.session.add(template)
        await self.session.commit()

    async def unarchive_template(
        self,
        *,
        university_id: int,
        template_id: int,
        user_id: int,
    ) -> None:
        template = await self._get_template_for_update(university_id, template_id)
        if template is None:
            raise TemplateNotFoundError
        if template.status != TemplateStatus.ARCHIVED:
            raise TemplateLockedError('Only archived templates can be unarchived.')
        if template.soft_delete_expires_at is None:
            raise TemplateLockedError('This template can no longer be unarchived.')
        expires_at = ensure_timezone(template.soft_delete_expires_at)
        if expires_at < now():
            raise TemplateLockedError('This template can no longer be unarchived.')
        template.status = TemplateStatus.DRAFT
        template.soft_delete_expires_at = None
        template.updated_by = user_id
        self.session.add(template)
        await self.session.commit()

    async def export_templates_batch(
        self,
        *,
        university_id: int,
        payload: TemplatesBatchExportRequest,
        exporter: TemplateExporter,
    ) -> ExportResult:
        self._validate_batch_ids(payload.template_ids)
        if len(payload.template_ids) > BATCH_LIMIT:
            raise TemplateValidationError(
                f'Cannot export more than {BATCH_LIMIT} templates at once.'
            )

        query = (
            select(EvaluationTemplate)
            .options(
                selectinload(EvaluationTemplate.criteria),
                selectinload(EvaluationTemplate.questions),
            )
            .where(
                EvaluationTemplate.university_id == university_id,
                EvaluationTemplate.id.in_(payload.template_ids),
            )
        )
        result = await self.session.execute(query)
        templates = result.scalars().all()
        found_ids = {template.id for template in templates}
        missing = set(payload.template_ids) - found_ids
        if missing:
            raise TemplateNotFoundError

        buffer = io.BytesIO()
        names: list[str] = []
        with ZipFile(buffer, mode='w', compression=ZIP_DEFLATED) as archive:
            for template in templates:
                export = exporter.export_template(template, fmt=payload.format)
                archive.writestr(export.filename, export.payload)
                names.append(export.filename.rsplit('.', 1)[0])

        archive_name = self._build_archive_name(names)
        return ExportResult(
            filename=archive_name,
            content_type='application/zip',
            payload=buffer.getvalue(),
        )

    async def archive_templates_batch(
        self,
        *,
        university_id: int,
        user_id: int,
        payload: TemplatesBatchArchiveRequest,
    ) -> TemplatesBatchArchiveResponse:
        expected_phrase = self.build_batch_archive_phrase(payload.template_ids)
        if payload.confirmation_phrase.strip() != expected_phrase:
            raise TemplateArchiveConfirmationError(expected_phrase)

        stmt = (
            select(EvaluationTemplate)
            .where(
                EvaluationTemplate.university_id == university_id,
                EvaluationTemplate.id.in_(payload.template_ids),
            )
            .with_for_update()
        )
        rows = await self.session.execute(stmt)
        templates = rows.scalars().all()
        found_ids = {template.id for template in templates}
        missing = set(payload.template_ids) - found_ids
        if missing:
            raise TemplateNotFoundError

        action_state_by_id = await self._get_template_action_states(
            university_id=university_id,
            templates=templates,
            lock=True,
        )
        for template in templates:
            action_state = action_state_by_id[template.id]
            if not action_state.can_archive:
                raise TemplateLockedError(
                    action_state.archive_lock_message
                    or 'Archive is not available for this template selection.'
                )

        archived: list[int] = []
        for template in templates:
            template.status = TemplateStatus.ARCHIVED
            template.soft_delete_expires_at = now() + timedelta(days=SOFT_DELETE_DAYS)
            template.locked_at = None
            template.updated_by = user_id
            archived.append(template.id)

        self.session.add_all(templates)
        await self.session.commit()
        return TemplatesBatchArchiveResponse(archived=archived, failed=[])

    async def unarchive_templates_batch(
        self,
        *,
        university_id: int,
        user_id: int,
        payload: TemplatesBatchUnarchiveRequest,
    ) -> TemplatesBatchUnarchiveResponse:
        self._validate_batch_ids(payload.template_ids)
        if len(payload.template_ids) > BATCH_LIMIT:
            raise TemplateValidationError(
                f'Cannot unarchive more than {BATCH_LIMIT} templates at once.'
            )
        stmt = (
            select(EvaluationTemplate)
            .where(
                EvaluationTemplate.university_id == university_id,
                EvaluationTemplate.id.in_(payload.template_ids),
            )
            .with_for_update()
        )
        rows = await self.session.execute(stmt)
        templates = rows.scalars().all()

        unarchived: list[int] = []
        failed: list[TemplatesBatchActionFailure] = []
        found_ids = {template.id for template in templates}
        missing = set(payload.template_ids) - found_ids
        for missing_id in missing:
            failed.append(TemplatesBatchActionFailure(id=missing_id, reason='Template not found.'))

        for template in templates:
            if template.status != TemplateStatus.ARCHIVED:
                failed.append(
                    TemplatesBatchActionFailure(id=template.id, reason='Template is not archived.')
                )
                continue
            if template.soft_delete_expires_at is None:
                failed.append(
                    TemplatesBatchActionFailure(
                        id=template.id, reason='This template can no longer be unarchived.'
                    )
                )
                continue
            expires_at = ensure_timezone(template.soft_delete_expires_at)
            if expires_at < now():
                failed.append(
                    TemplatesBatchActionFailure(
                        id=template.id, reason='This template can no longer be unarchived.'
                    )
                )
                continue
            template.status = TemplateStatus.DRAFT
            template.soft_delete_expires_at = None
            template.updated_by = user_id
            unarchived.append(template.id)

        self.session.add_all(templates)
        await self.session.commit()
        return TemplatesBatchUnarchiveResponse(unarchived=unarchived, failed=failed)

    async def _get_template_for_update(
        self,
        university_id: int,
        template_id: int,
    ) -> EvaluationTemplate | None:
        stmt = (
            select(EvaluationTemplate)
            .options(
                selectinload(EvaluationTemplate.criteria),
                selectinload(EvaluationTemplate.questions),
            )
            .where(
                EvaluationTemplate.university_id == university_id,
                EvaluationTemplate.id == template_id,
            )
            .with_for_update()
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def _create_version_snapshot(
        self,
        template: EvaluationTemplate,
    ) -> EvaluationTemplateVersion:
        payload = {
            'name': template.name,
            'intended_evaluator': template.intended_evaluator.value,
            'likert_scale': template.likert_scale.value,
            'criteria': [
                {
                    'id': criterion.id,
                    'order_index': criterion.order_index,
                    'title': criterion.title,
                    'description': criterion.description,
                    'weight_pct': float(criterion.weight_pct),
                }
                for criterion in template.criteria
            ],
            'questions': [
                {
                    'id': question.id,
                    'criterion_id': question.criterion_id,
                    'type': question.type.value,
                    'prompt': question.prompt,
                    'placeholder': question.placeholder,
                    'is_required': question.is_required,
                    'order_index': question.order_index,
                }
                for question in template.questions
            ],
        }
        snapshot = EvaluationTemplateVersion(
            template_id=template.id,
            version_number=template.version,
            payload=payload,
        )
        self.session.add(snapshot)
        await self.session.flush()
        return snapshot

    def _prepare_structure(
        self,
        payload: TemplateCreateRequest | TemplateUpdateRequest,
        *,
        allow_partial: bool = False,
    ) -> PreparedTemplateStructure:
        criteria_count = len(payload.criteria)
        if criteria_count < MIN_CRITERIA or criteria_count > MAX_CRITERIA:
            raise TemplateValidationError(
                f'Criteria must be between {MIN_CRITERIA} and {MAX_CRITERIA} entries.'
            )
        total_weight = Decimal('0')
        seen_orders: set[int] = set()
        criterion_lookup: dict[int, TemplateCriterion] = {}
        question_counts: dict[int, int] = {}
        criteria: list[TemplateCriterion] = []

        for idx, data in enumerate(payload.criteria):
            if data.order_index in seen_orders:
                raise TemplateValidationError('Criterion order_index values must be unique.')
            seen_orders.add(data.order_index)

            weight = Decimal(str(data.weight_pct))
            if weight <= 0:
                raise TemplateValidationError('Criterion weight must be greater than zero.')
            total_weight += weight

            criterion = TemplateCriterion(
                order_index=data.order_index,
                title=data.title.strip(),
                description=(data.description or '').strip() or None,
                weight_pct=float(weight.quantize(Decimal('0.01'))),
            )
            criteria.append(criterion)
            key = data.id if data.id is not None else -(idx + 1)
            criterion_lookup[key] = criterion
            question_counts[key] = 0

        if not allow_partial and abs(total_weight - WEIGHT_TARGET) > WEIGHT_TOLERANCE:
            raise TemplateValidationError('Criterion weights must total 100%.')

        questions: list[TemplateQuestion] = []
        seen_question_orders: set[int] = set()
        open_ended_count = 0
        activation_ready = True

        for question in payload.questions:
            if question.order_index in seen_question_orders:
                raise TemplateValidationError('Question order_index values must be unique.')
            seen_question_orders.add(question.order_index)

            normalized_prompt = question.prompt.strip()
            if not normalized_prompt:
                if allow_partial:
                    activation_ready = False
                else:
                    raise TemplateValidationError('Question prompt is required.')

            model = TemplateQuestion(
                type=question.type,
                prompt=normalized_prompt,
                placeholder=(question.placeholder or '').strip() or None,
                is_required=question.is_required,
                order_index=question.order_index,
            )

            if question.type == QuestionType.LIKERT:
                if question.criterion_id is None:
                    raise TemplateValidationError('Likert questions must reference a criterion.')
                criterion = criterion_lookup.get(question.criterion_id)
                if criterion is None:
                    raise TemplateValidationError('Invalid criterion reference for question.')
                model.criterion = criterion
                count = question_counts.get(question.criterion_id, 0) + 1
                if count > MAX_LIKERT_PER_CRITERION:
                    raise TemplateValidationError(
                        'Likert questions per criterion cannot exceed 25 entries.'
                    )
                question_counts[question.criterion_id] = count
            else:
                open_ended_count += 1
                model.criterion = None

            questions.append(model)

        if open_ended_count > MAX_OPEN_ENDED:
            raise TemplateValidationError('Open-ended questions cannot exceed 5 entries.')

        activation_blockers = self._build_activation_blockers(question_counts, criterion_lookup)
        if activation_blockers:
            activation_ready = False

        return PreparedTemplateStructure(
            criteria=sorted(criteria, key=lambda item: item.order_index),
            questions=sorted(questions, key=lambda item: item.order_index),
            activation_ready=activation_ready,
            activation_blockers=activation_blockers,
        )

    def _generate_code(self) -> str:
        return f'TPL-{uuid4().hex[:6].upper()}'

    def _build_activation_blockers(
        self,
        question_counts: dict[int, int],
        criteria_lookup: dict[int, TemplateCriterion],
    ) -> list[str]:
        blockers: list[str] = []
        for key, criterion in criteria_lookup.items():
            count = question_counts.get(key, 0)
            if count < MIN_LIKERT_PER_CRITERION:
                title = criterion.title or f'Criterion {criterion.order_index + 1}'
                blockers.append(
                    (
                        'Criterion "{title}" requires at least '
                        f'{MIN_LIKERT_PER_CRITERION} Likert questions (currently {count}).'
                    ).format(title=title)
                )
        return blockers

    def _attach_activation_status(self, template: EvaluationTemplate) -> None:
        counts: dict[int, int] = {}
        lookup: dict[int, TemplateCriterion] = {}
        for criterion in template.criteria:
            if criterion.id is None:
                continue
            counts[criterion.id] = 0
            lookup[criterion.id] = criterion
        for question in template.questions:
            if (
                question.type == QuestionType.LIKERT
                and question.criterion_id is not None
                and question.criterion_id in counts
            ):
                counts[question.criterion_id] += 1
        blockers = self._build_activation_blockers(counts, lookup)
        template.activation_blockers = blockers
        template.activation_ready = len(blockers) == 0

    def _validate_batch_ids(self, template_ids: list[int]) -> None:
        if not template_ids:
            raise TemplateValidationError('At least one template id is required.')
        if any(template_id <= 0 for template_id in template_ids):
            raise TemplateValidationError('Template ids must be positive integers.')

    def _build_batch_phrase(self, count: int) -> str:
        words = self._count_to_words(count)
        return f'Archive-Confirm-{words}-Templates'

    def build_batch_archive_phrase(self, template_ids: list[int]) -> str:
        self._validate_batch_ids(template_ids)
        count = len(template_ids)
        if count > BATCH_LIMIT:
            raise TemplateValidationError(
                f'Cannot archive more than {BATCH_LIMIT} templates at once.'
            )
        return self._build_batch_phrase(count)

    def _build_archive_name(self, names: list[str]) -> str:
        base = '-'.join(names[:3]) or 'templates'
        safe = self._safe_name(base)
        if len(names) > 3:
            safe = f'{safe}-and-more'
        max_len = 80 - len('.zip')
        trimmed = safe[:max_len].rstrip('-_')
        return f'{trimmed or "templates"}.zip'

    def _safe_name(self, name: str) -> str:
        return ''.join(char if char.isalnum() or char in ('-', '_') else '_' for char in name)

    def _count_to_words(self, count: int) -> str:
        if count <= 0:
            raise TemplateValidationError('At least one template id is required.')
        if count > BATCH_LIMIT:
            raise TemplateValidationError(
                f'Cannot archive more than {BATCH_LIMIT} templates at once.'
            )
        ones = {
            0: 'Zero',
            1: 'One',
            2: 'Two',
            3: 'Three',
            4: 'Four',
            5: 'Five',
            6: 'Six',
            7: 'Seven',
            8: 'Eight',
            9: 'Nine',
            10: 'Ten',
            11: 'Eleven',
            12: 'Twelve',
            13: 'Thirteen',
            14: 'Fourteen',
            15: 'Fifteen',
            16: 'Sixteen',
            17: 'Seventeen',
            18: 'Eighteen',
            19: 'Nineteen',
        }
        tens = {
            20: 'Twenty',
            30: 'Thirty',
            40: 'Forty',
            50: 'Fifty',
        }
        if count < 20:
            return ones[count]
        tens_value = (count // 10) * 10
        remainder = count % 10
        tens_word = tens.get(tens_value)
        if tens_word is None:
            raise TemplateValidationError('Confirmation phrase is unavailable for this selection.')
        if remainder == 0:
            return tens_word
        return f'{tens_word}-{ones[remainder]}'
