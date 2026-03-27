from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import Enum
from typing import Any

from sqlalchemy import func, select

from app.core.timezone import ensure_timezone, now
from app.models.audit_log import AuditLog
from app.models.evaluations import (
    AssignmentState,
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationSubmission,
    EvaluationTask,
    EvaluationTemplate,
    PeriodState,
    TemplateStatus,
)
from app.services.evaluations.assignments import normalize_assignment_record_datetime
from app.services.evaluations.base import BaseEvaluationService

ASSIGNMENT_TARGET_ENTITY = 'evaluation_period'
_DEFAULT_SYSTEM_IP = '0.0.0.0'
_ACTIVE_BINDING_STATES = (AssignmentState.SCHEDULED, AssignmentState.ACTIVE)


class AssignmentAuditAction(str, Enum):
    CREATED = 'EVALUATION_ASSIGNMENT_CREATED'
    UPDATED = 'EVALUATION_ASSIGNMENT_UPDATED'
    ARCHIVED = 'EVALUATION_ASSIGNMENT_ARCHIVED'
    RESTORED = 'EVALUATION_ASSIGNMENT_RESTORED'


@dataclass(frozen=True, slots=True)
class AssignmentAuditCopy:
    title: str
    description: str


ASSIGNMENT_AUDIT_COPY: dict[AssignmentAuditAction, AssignmentAuditCopy] = {
    AssignmentAuditAction.CREATED: AssignmentAuditCopy(
        title='Assignment created',
        description='A new evaluation assignment was scheduled.',
    ),
    AssignmentAuditAction.UPDATED: AssignmentAuditCopy(
        title='Assignment updated',
        description='An evaluation assignment was updated before start.',
    ),
    AssignmentAuditAction.ARCHIVED: AssignmentAuditCopy(
        title='Assignment archived',
        description='A scheduled evaluation assignment was archived before start.',
    ),
    AssignmentAuditAction.RESTORED: AssignmentAuditCopy(
        title='Assignment restored',
        description='An archived evaluation assignment was restored.',
    ),
}


@dataclass(frozen=True, slots=True)
class AssignmentActionFlags:
    can_edit: bool
    can_archive: bool
    can_restore: bool


@dataclass(frozen=True, slots=True)
class RestoreGuardStatus:
    has_tasks: bool
    has_submissions: bool

    @property
    def can_restore(self) -> bool:
        return not self.has_tasks and not self.has_submissions

    def to_meta(self) -> dict[str, bool]:
        return {
            'has_tasks': self.has_tasks,
            'has_submissions': self.has_submissions,
        }


@dataclass(frozen=True, slots=True)
class TemplateLockRecalculationResult:
    template_ids: tuple[int, ...]
    assigned_template_ids: tuple[int, ...]
    released_template_ids: tuple[int, ...]


@dataclass(frozen=True, slots=True)
class TemplateActionState:
    can_edit: bool
    can_archive: bool
    edit_lock_message: str | None
    archive_lock_message: str | None


@dataclass(frozen=True, slots=True)
class TemplateCascadeEligibility:
    eligible: bool
    lock_message: str | None


class AssignmentLifecycleConflictError(Exception):
    """Raised when a lifecycle transition is not currently valid."""

    def __init__(
        self,
        message: str,
        *,
        code: str = 'ASSIGNMENT_LIFECYCLE_CONFLICT',
        meta: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.meta = meta


class AssignmentRestoreGuardError(AssignmentLifecycleConflictError):
    """Raised when restore is blocked by downstream activity."""

    def __init__(self, guard: RestoreGuardStatus) -> None:
        super().__init__(
            'Archived assignments cannot be restored after downstream tasks or submissions exist.',
            code='ASSIGNMENT_RESTORE_BLOCKED',
            meta=guard.to_meta(),
        )
        self.guard = guard


def lifecycle_reference_time(reference_time: datetime | None = None) -> datetime:
    return ensure_timezone(reference_time or now())


def action_lock_cutoff(
    period: EvaluationPeriod,
    *,
    action_lock_minutes: int,
) -> datetime:
    return normalize_assignment_record_datetime(period.start_at) - timedelta(
        minutes=action_lock_minutes
    )


def derive_binding_state(period_state: PeriodState) -> AssignmentState:
    if period_state is PeriodState.SCHEDULED:
        return AssignmentState.SCHEDULED
    if period_state is PeriodState.ACTIVE:
        return AssignmentState.ACTIVE
    return AssignmentState.RELEASED


def derive_assignment_action_flags(
    period: EvaluationPeriod,
    *,
    action_lock_minutes: int = 0,
    reference_time: datetime | None = None,
) -> AssignmentActionFlags:
    current_time = lifecycle_reference_time(reference_time)
    is_before_action_lock = current_time < action_lock_cutoff(
        period,
        action_lock_minutes=action_lock_minutes,
    )
    is_pre_start = normalize_assignment_record_datetime(period.start_at) > current_time
    can_edit = period.state is PeriodState.SCHEDULED and is_before_action_lock
    can_archive = period.state is PeriodState.SCHEDULED and is_before_action_lock
    can_restore = period.state is PeriodState.ARCHIVED and is_pre_start
    return AssignmentActionFlags(
        can_edit=can_edit,
        can_archive=can_archive,
        can_restore=can_restore,
    )


def ensure_assignment_version(
    period: EvaluationPeriod,
    *,
    expected_version: int,
) -> None:
    if period.version != expected_version:
        raise AssignmentLifecycleConflictError(
            'This assignment was changed by another admin. Refresh and try again.',
            code='ASSIGNMENT_VERSION_CONFLICT',
            meta={'current_version': period.version},
        )


def ensure_assignment_edit_allowed(
    period: EvaluationPeriod,
    *,
    action_lock_minutes: int = 0,
    reference_time: datetime | None = None,
) -> None:
    flags = derive_assignment_action_flags(
        period,
        action_lock_minutes=action_lock_minutes,
        reference_time=reference_time,
    )
    if not flags.can_edit:
        raise AssignmentLifecycleConflictError(
            'Only scheduled assignments that are more than '
            f'{action_lock_minutes} minutes away from start can be edited.',
            code='ASSIGNMENT_UPDATE_BLOCKED',
        )


def derive_template_action_state(
    *,
    template_status: TemplateStatus,
    live_periods: Sequence[EvaluationPeriod],
    action_lock_minutes: int,
    reference_time: datetime | None = None,
) -> TemplateActionState:
    if template_status is TemplateStatus.ARCHIVED:
        return TemplateActionState(
            can_edit=False,
            can_archive=False,
            edit_lock_message='Edit unavailable while this template is archived. Restore it first.',
            archive_lock_message='Archive unavailable because this template is already archived.',
        )

    if not live_periods:
        return TemplateActionState(
            can_edit=True,
            can_archive=True,
            edit_lock_message=None,
            archive_lock_message=None,
        )

    archive_lock_message = 'Archive unavailable while this template is in use.'
    if any(period.state is PeriodState.ACTIVE for period in live_periods):
        return TemplateActionState(
            can_edit=False,
            can_archive=False,
            edit_lock_message='Edit unavailable while a linked assignment is active.',
            archive_lock_message=archive_lock_message,
        )

    if any(
        not derive_assignment_action_flags(
            period,
            action_lock_minutes=action_lock_minutes,
            reference_time=reference_time,
        ).can_edit
        for period in live_periods
    ):
        return TemplateActionState(
            can_edit=False,
            can_archive=False,
            edit_lock_message=(
                'Edit unavailable within '
                f'{action_lock_minutes} minutes of a linked assignment start.'
            ),
            archive_lock_message=archive_lock_message,
        )

    return TemplateActionState(
        can_edit=True,
        can_archive=False,
        edit_lock_message=None,
        archive_lock_message=archive_lock_message,
    )


def derive_template_cascade_eligibility(
    period: EvaluationPeriod,
    *,
    action_lock_minutes: int,
    reference_time: datetime | None = None,
) -> TemplateCascadeEligibility:
    flags = derive_assignment_action_flags(
        period,
        action_lock_minutes=action_lock_minutes,
        reference_time=reference_time,
    )
    if flags.can_edit:
        return TemplateCascadeEligibility(eligible=True, lock_message=None)

    if period.state is PeriodState.ACTIVE:
        return TemplateCascadeEligibility(
            eligible=False,
            lock_message='Active assignments keep using the current version.',
        )
    if period.state is PeriodState.SCHEDULED:
        return TemplateCascadeEligibility(
            eligible=False,
            lock_message=(
                'Assignments starting within '
                f'{action_lock_minutes} minutes keep using the current version.'
            ),
        )
    if period.state is PeriodState.ARCHIVED:
        return TemplateCascadeEligibility(
            eligible=False,
            lock_message='Archived assignments keep using the saved version.',
        )
    return TemplateCascadeEligibility(
        eligible=False,
        lock_message='Past assignments keep using the saved version.',
    )


def transition_period_state(
    period: EvaluationPeriod,
    *,
    to_state: PeriodState,
    action_lock_minutes: int = 0,
    reference_time: datetime | None = None,
) -> PeriodState:
    current_time = lifecycle_reference_time(reference_time)
    start_at = normalize_assignment_record_datetime(period.start_at)
    end_at = normalize_assignment_record_datetime(period.end_at)

    if to_state is PeriodState.ARCHIVED:
        if period.state is not PeriodState.SCHEDULED or current_time >= action_lock_cutoff(
            period, action_lock_minutes=action_lock_minutes
        ):
            raise AssignmentLifecycleConflictError(
                'Only scheduled assignments that are more than '
                f'{action_lock_minutes} minutes away from start can be archived.',
                code='ASSIGNMENT_ARCHIVE_BLOCKED',
            )
    elif to_state is PeriodState.SCHEDULED:
        if period.state is not PeriodState.ARCHIVED or start_at <= current_time:
            raise AssignmentLifecycleConflictError(
                'Only archived pre-start assignments can be restored to scheduled.',
                code='ASSIGNMENT_RESTORE_STATE_INVALID',
            )
    elif to_state is PeriodState.ACTIVE:
        if period.state is not PeriodState.SCHEDULED or current_time < start_at:
            raise AssignmentLifecycleConflictError(
                'Assignments can become active only after their scheduled start time.',
                code='ASSIGNMENT_ACTIVATION_BLOCKED',
            )
    elif to_state is PeriodState.ENDED:
        if period.state is not PeriodState.ACTIVE or current_time < end_at:
            raise AssignmentLifecycleConflictError(
                'Assignments can end only after their configured end time.',
                code='ASSIGNMENT_END_BLOCKED',
            )

    period.state = to_state
    return to_state


def sync_assignment_binding_states(
    period: EvaluationPeriod,
    *,
    effective_at: datetime | None = None,
) -> tuple[int, ...]:
    timestamp = lifecycle_reference_time(effective_at)
    next_binding_state = derive_binding_state(period.state)
    template_ids: set[int] = set()

    for binding in period.assignments:
        template_ids.add(binding.template_id)
        binding.assigned_state = next_binding_state
        if next_binding_state is AssignmentState.RELEASED:
            if binding.released_at is None:
                binding.released_at = timestamp
            if binding.assigned_at is None:
                binding.assigned_at = timestamp
            continue

        binding.released_at = None
        if binding.assigned_at is None:
            binding.assigned_at = timestamp

    return tuple(sorted(template_ids))


def build_assignment_audit_details(
    *,
    action: AssignmentAuditAction,
    before_summary: Mapping[str, Any] | None = None,
    after_summary: Mapping[str, Any] | None = None,
    changed_fields: Sequence[str] | None = None,
    extra_details: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    copy = ASSIGNMENT_AUDIT_COPY[action]
    details: dict[str, Any] = {
        'title': copy.title,
        'description': copy.description,
    }

    if before_summary is not None:
        details['before'] = dict(before_summary)
    if after_summary is not None:
        details['after'] = dict(after_summary)
    if changed_fields:
        details['changed_fields'] = list(dict.fromkeys(changed_fields))
    if extra_details:
        details.update(dict(extra_details))
    return details


def build_assignment_audit_log(
    *,
    action: AssignmentAuditAction,
    period: EvaluationPeriod,
    actor_user_id: int | None,
    ip_address: str | None,
    before_summary: Mapping[str, Any] | None = None,
    after_summary: Mapping[str, Any] | None = None,
    changed_fields: Sequence[str] | None = None,
    extra_details: Mapping[str, Any] | None = None,
) -> AuditLog:
    return AuditLog(
        university_id=period.university_id,
        actor_user_id=actor_user_id,
        action=action.value,
        target_entity=ASSIGNMENT_TARGET_ENTITY,
        target_id=period.id,
        details=build_assignment_audit_details(
            action=action,
            before_summary=before_summary,
            after_summary=after_summary,
            changed_fields=changed_fields,
            extra_details=extra_details,
        ),
        ip_address=(ip_address or '').strip() or _DEFAULT_SYSTEM_IP,
    )


class AssignmentLifecycleService(BaseEvaluationService):
    """Lifecycle helpers shared by assignment writes and scheduler jobs."""

    async def get_assignment_action_flags(
        self,
        *,
        period: EvaluationPeriod,
        reference_time: datetime | None = None,
    ) -> AssignmentActionFlags:
        flags = derive_assignment_action_flags(
            period,
            action_lock_minutes=self.settings.evaluation_assignment_action_lock_minutes,
            reference_time=reference_time,
        )
        if not flags.can_restore:
            return flags

        guard = await self.get_restore_guard_status(period_id=period.id)
        return AssignmentActionFlags(
            can_edit=flags.can_edit,
            can_archive=flags.can_archive,
            can_restore=guard.can_restore,
        )

    async def get_restore_guard_status(self, *, period_id: int) -> RestoreGuardStatus:
        task_count = await self.session.scalar(
            select(func.count(EvaluationTask.id)).where(EvaluationTask.period_id == period_id)
        )
        submission_count = await self.session.scalar(
            select(func.count(EvaluationSubmission.id)).where(
                EvaluationSubmission.period_id == period_id
            )
        )
        return RestoreGuardStatus(
            has_tasks=bool(task_count),
            has_submissions=bool(submission_count),
        )

    async def ensure_restore_allowed(
        self,
        *,
        period: EvaluationPeriod,
        reference_time: datetime | None = None,
    ) -> RestoreGuardStatus:
        current_time = lifecycle_reference_time(reference_time)
        if (
            period.state is not PeriodState.ARCHIVED
            or normalize_assignment_record_datetime(period.start_at) <= current_time
        ):
            raise AssignmentLifecycleConflictError(
                'Only archived pre-start assignments can be restored.',
                code='ASSIGNMENT_RESTORE_STATE_INVALID',
            )

        guard = await self.get_restore_guard_status(period_id=period.id)
        if not guard.can_restore:
            raise AssignmentRestoreGuardError(guard)
        return guard

    async def recalculate_template_lock_state(
        self,
        *,
        university_id: int,
        template_ids: Sequence[int],
        effective_at: datetime | None = None,
    ) -> TemplateLockRecalculationResult:
        unique_ids = tuple(
            sorted({int(template_id) for template_id in template_ids if template_id})
        )
        if not unique_ids:
            return TemplateLockRecalculationResult(
                template_ids=(),
                assigned_template_ids=(),
                released_template_ids=(),
            )

        timestamp = lifecycle_reference_time(effective_at)
        result = await self.session.execute(
            select(EvaluationPeriodTemplate.template_id)
            .join(EvaluationPeriod, EvaluationPeriodTemplate.period_id == EvaluationPeriod.id)
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationPeriodTemplate.template_id.in_(unique_ids),
                EvaluationPeriodTemplate.assigned_state.in_(_ACTIVE_BINDING_STATES),
            )
            .group_by(EvaluationPeriodTemplate.template_id)
        )
        assigned_ids = {int(template_id) for template_id in result.scalars().all()}
        released_ids: list[int] = []

        templates = (
            (
                await self.session.execute(
                    select(EvaluationTemplate).where(
                        EvaluationTemplate.university_id == university_id,
                        EvaluationTemplate.id.in_(unique_ids),
                    )
                )
            )
            .scalars()
            .all()
        )

        for template in templates:
            if template.id in assigned_ids:
                template.status = TemplateStatus.ASSIGNED
                if template.locked_at is None:
                    template.locked_at = timestamp
                continue

            if template.status is TemplateStatus.ASSIGNED:
                template.status = TemplateStatus.ACTIVE
                template.locked_at = None
                released_ids.append(template.id)

        await self.session.flush()

        return TemplateLockRecalculationResult(
            template_ids=unique_ids,
            assigned_template_ids=tuple(sorted(assigned_ids)),
            released_template_ids=tuple(sorted(released_ids)),
        )

    async def apply_period_transition(
        self,
        *,
        period: EvaluationPeriod,
        to_state: PeriodState,
        reference_time: datetime | None = None,
    ) -> TemplateLockRecalculationResult:
        transition_period_state(
            period,
            to_state=to_state,
            action_lock_minutes=self.settings.evaluation_assignment_action_lock_minutes,
            reference_time=reference_time,
        )
        template_ids = sync_assignment_binding_states(period, effective_at=reference_time)
        return await self.recalculate_template_lock_state(
            university_id=period.university_id,
            template_ids=template_ids,
            effective_at=reference_time,
        )


__all__ = [
    'ASSIGNMENT_AUDIT_COPY',
    'ASSIGNMENT_TARGET_ENTITY',
    'AssignmentActionFlags',
    'AssignmentAuditAction',
    'AssignmentAuditCopy',
    'AssignmentLifecycleConflictError',
    'AssignmentLifecycleService',
    'AssignmentRestoreGuardError',
    'RestoreGuardStatus',
    'TemplateLockRecalculationResult',
    'action_lock_cutoff',
    'build_assignment_audit_details',
    'build_assignment_audit_log',
    'derive_assignment_action_flags',
    'derive_binding_state',
    'derive_template_action_state',
    'derive_template_cascade_eligibility',
    'ensure_assignment_edit_allowed',
    'ensure_assignment_version',
    'lifecycle_reference_time',
    'sync_assignment_binding_states',
    'TemplateActionState',
    'TemplateCascadeEligibility',
    'transition_period_state',
]
