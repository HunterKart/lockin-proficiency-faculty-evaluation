from __future__ import annotations

import logging
import math
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy import String, case, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.responses import error_response
from app.core.config import get_settings
from app.core.timezone import now
from app.db.session import get_session
from app.jobs.evaluations import (
    cancel_period_lifecycle_jobs,
    cancel_period_notification_jobs,
    ensure_period_lifecycle_jobs,
    ensure_period_notification_jobs,
    queue_assignment_notification_job,
)
from app.models.academic import Modality, SchoolTerm, SchoolYear, TermSemester
from app.models.audit_log import AuditLog
from app.models.evaluations import (
    AssignmentState,
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationTemplate,
    IntendedEvaluator,
    PeriodState,
    TemplateMode,
)
from app.models.role import RoleName
from app.models.user import User
from app.schemas.evaluations.assignments import (
    AssignmentArchiveRequest,
    AssignmentAuditEvent,
    AssignmentBatchCreateRequest,
    AssignmentBatchCreateResponse,
    AssignmentBatchPreview,
    AssignmentBatchSlotRead,
    AssignmentBatchValidateRequest,
    AssignmentCreateRequest,
    AssignmentDetail,
    AssignmentListSummary,
    AssignmentMetaResponse,
    AssignmentPage,
    AssignmentPagination,
    AssignmentReplaceRequest,
    AssignmentSummary,
    AssignmentTemplateRead,
    AssignmentValidateRequest,
    TemplateUsageFilterContext,
    TemplateUsagePeriod,
    TemplateUsageResponse,
    VersionedActionRequest,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.evaluations.assignment_lifecycle import (
    AssignmentAuditAction,
    AssignmentLifecycleConflictError,
    AssignmentLifecycleService,
    build_assignment_audit_log,
    ensure_assignment_edit_allowed,
    ensure_assignment_version,
)
from app.services.evaluations.assignment_notifications import (
    ASSIGNMENT_NOTIFICATION_SCHEDULED,
    ASSIGNMENT_NOTIFICATION_UPDATED,
)
from app.services.evaluations.assignment_usage import (
    AssignmentUsageService,
    TemplateUsageNotFoundError,
)
from app.services.evaluations.assignments import (
    AssignmentConflictError,
    AssignmentsService,
    AssignmentTemplateEligibilityError,
    AssignmentValidationError,
    normalize_assignment_record_datetime,
)
from app.services.evaluations.recurring_plans import AssignmentBatchPlanningService
from app.services.queue.core import QueueJobError

router = APIRouter()
periods_router = APIRouter(prefix='/periods', tags=['Evaluation Periods'])
templates_router = APIRouter(prefix='/templates', tags=['Evaluation Templates'])
logger = logging.getLogger(__name__)

SessionUser = Annotated[User, Depends(require_session_user)]

_STATE_SEARCH_ALIASES: dict[str, PeriodState] = {
    'closed': PeriodState.ENDED,
}
_ASSESSMENT_SEARCH_ALIASES: dict[str, str] = {
    'midterm': 'midterm',
    'midterms': 'midterm',
    'final': 'final',
    'finals': 'final',
}
_ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE = 'Archive Assignment'
_ROLE_ORDER = {
    IntendedEvaluator.STUDENT.value: 0,
    IntendedEvaluator.DEPARTMENT_HEAD.value: 1,
    IntendedEvaluator.SHARED.value: 2,
}
_SEMESTER_SORT_ORDER = {
    TermSemester.SUMMER.value: 0,
    TermSemester.SECOND.value: 1,
    TermSemester.FIRST.value: 2,
}
_ASSESSMENT_SORT_ORDER = {
    'final': 0,
    'midterm': 1,
}


def get_assignments_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AssignmentsService:
    return AssignmentsService(session=session, settings=get_settings())


def get_assignment_lifecycle_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AssignmentLifecycleService:
    return AssignmentLifecycleService(session=session, settings=get_settings())


def get_assignment_usage_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AssignmentUsageService:
    return AssignmentUsageService(session=session, settings=get_settings())


def get_assignment_batch_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AssignmentBatchPlanningService:
    return AssignmentBatchPlanningService(session=session, settings=get_settings())


async def _ensure_admin_access(
    *,
    request: Request,
    session: AsyncSession,
    user: User,
) -> Response | None:
    roles = await fetch_role_names(session, user.id)
    if RoleName.UNIVERSITY_ADMIN not in roles:
        request_id = getattr(request.state, 'request_id', None)
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to manage evaluation periods.',
            request_id=request_id,
        )
    return None


async def _validate_assignment_payload(
    *,
    service: AssignmentsService,
    university_id: int,
    payload: AssignmentValidateRequest,
    lock_overlap: bool,
    exclude_period_id: int | None = None,
    enforce_live_start_rules: bool = True,
    enforce_anchor_year: bool = True,
) -> tuple[SchoolTerm, Modality, Any, Any]:
    term = await service.validate_school_year_term(
        university_id=university_id,
        school_year_id=payload.school_year_id,
        term_id=payload.term_id,
    )
    modality = await service.validate_modality(modality_id=payload.modality_id)
    window = service.normalize_window(
        start_at=payload.start_at,
        end_at=payload.end_at,
        enforce_live_start_rules=enforce_live_start_rules,
    )
    if enforce_anchor_year:
        service.validate_term_anchor_year(term=term, window=window)
    pinned_template_setup = await service.pin_template_setup(
        university_id=university_id,
        template_setup=payload.template_setup,
    )
    occupied_slot_period = await service.find_slot_occupied_period(
        university_id=university_id,
        term_id=payload.term_id,
        assessment_period=payload.assessment_period,
        exclude_period_id=exclude_period_id,
        lock=lock_overlap,
    )
    if occupied_slot_period is not None:
        raise AssignmentConflictError(
            'This semester and assessment period already has a scheduled assignment.',
            code='ASSIGNMENT_SLOT_OCCUPIED',
            meta={
                'conflicting_period_id': occupied_slot_period.id,
                'assessment_period': payload.assessment_period,
            },
        )
    overlapping_period = await service.find_same_term_window_conflict(
        university_id=university_id,
        term_id=payload.term_id,
        start_at=window.start_at,
        end_at=window.end_at,
        exclude_period_id=exclude_period_id,
        lock=lock_overlap,
    )
    if overlapping_period is not None:
        raise AssignmentConflictError(
            'This schedule overlaps an existing scheduled or active assignment.',
            code='ASSIGNMENT_WINDOW_OVERLAP',
            meta={'conflicting_period_id': overlapping_period.id},
        )
    return term, modality, window, pinned_template_setup


def _format_school_year_label(period: EvaluationPeriod) -> str:
    school_year = period.term.school_year if period.term is not None else None
    if school_year is None:
        return 'Unknown school year'
    return f'AY {school_year.year_start} - {school_year.year_end}'


def _format_semester(period: EvaluationPeriod) -> str:
    if period.term is None:
        return 'Unknown semester'
    return (
        period.term.semester.value
        if hasattr(period.term.semester, 'value')
        else str(period.term.semester)
    )


def _format_modality_label(period: EvaluationPeriod) -> str:
    if period.modality is None:
        return f'Modality {period.modality_id}'
    return (
        period.modality.name.value
        if hasattr(period.modality.name, 'value')
        else str(period.modality.name)
    )


def _role_sort_key(binding: EvaluationPeriodTemplate) -> tuple[int, int]:
    role = (
        binding.evaluator_role.value
        if hasattr(binding.evaluator_role, 'value')
        else str(binding.evaluator_role)
    )
    return (_ROLE_ORDER.get(role, 99), binding.template_id)


def _serialize_template(binding: EvaluationPeriodTemplate) -> AssignmentTemplateRead:
    template_version_number = (
        int(binding.template_version.version_number)
        if binding.template_version is not None
        else int(binding.template.version)
    )
    return AssignmentTemplateRead(
        template_id=binding.template_id,
        template_name=binding.template.name,
        intended_evaluator=binding.template.intended_evaluator,
        template_version_id=binding.template_version_id,
        template_version_number=template_version_number,
    )


def _snapshot_template_setup(period: EvaluationPeriod) -> dict[str, Any] | None:
    summary_snapshot = (
        period.summary_snapshot if isinstance(period.summary_snapshot, dict) else None
    )
    template_setup = summary_snapshot.get('template_setup') if summary_snapshot else None
    return template_setup if isinstance(template_setup, dict) else None


def _serialize_template_setup(period: EvaluationPeriod) -> dict[str, Any]:
    bindings = sorted(period.assignments, key=_role_sort_key)
    if not bindings:
        snapshot_template_setup = _snapshot_template_setup(period)
        if snapshot_template_setup is not None:
            return snapshot_template_setup
        raise ValueError(f'Evaluation period {period.id} has no template bindings.')

    by_role = {
        (
            binding.evaluator_role.value
            if hasattr(binding.evaluator_role, 'value')
            else str(binding.evaluator_role)
        ): binding
        for binding in bindings
    }

    if period.template_mode is TemplateMode.SHARED:
        shared_binding = by_role.get(IntendedEvaluator.STUDENT.value) or bindings[0]
        return {
            'mode': 'shared',
            'shared_template': _serialize_template(shared_binding).model_dump(mode='json'),
        }

    snapshot_template_setup = _snapshot_template_setup(period)
    if (
        isinstance(snapshot_template_setup, dict)
        and snapshot_template_setup.get('mode') == 'separate'
    ):
        return snapshot_template_setup

    student_binding = by_role.get(IntendedEvaluator.STUDENT.value)
    department_head_binding = by_role.get(IntendedEvaluator.DEPARTMENT_HEAD.value)
    fallback_binding = student_binding or department_head_binding or bindings[0]
    return {
        'mode': 'separate',
        'student_template': _serialize_template(student_binding or fallback_binding).model_dump(
            mode='json'
        ),
        'department_head_template': _serialize_template(
            department_head_binding or fallback_binding
        ).model_dump(mode='json'),
    }


def _serialize_assignment_summary(period: EvaluationPeriod) -> AssignmentSummary:
    school_year = period.term.school_year if period.term is not None else None
    school_year_id = school_year.id if school_year is not None else 0
    return AssignmentSummary(
        id=period.id,
        school_year_id=school_year_id,
        school_year_label=_format_school_year_label(period),
        term_id=period.term_id,
        semester=_format_semester(period),
        modality_id=period.modality_id,
        modality_label=_format_modality_label(period),
        assessment_period=period.assessment_period,
        state=period.state,
        notification_enabled=period.notification_enabled,
        version=period.version,
        start_at=normalize_assignment_record_datetime(period.start_at),
        end_at=normalize_assignment_record_datetime(period.end_at),
        template_setup=_serialize_template_setup(period),
    )


def _serialize_assignment_batch_preview(
    preview: Any,
) -> AssignmentBatchPreview:
    template_binding = next(
        binding
        for binding in preview.template_setup.bindings
        if binding.evaluator_role is IntendedEvaluator.STUDENT
    )
    return AssignmentBatchPreview(
        start_school_year_id=preview.start_school_year.id,
        start_school_year_label=(
            f'AY {preview.start_school_year.year_start} - {preview.start_school_year.year_end}'
        ),
        academic_year_count=preview.academic_year_count,
        covered_span_label=preview.covered_span_label,
        modality_id=preview.modality.id,
        modality_label=(
            preview.modality.name.value
            if hasattr(preview.modality.name, 'value')
            else str(preview.modality.name)
        ),
        notification_enabled=preview.notification_enabled,
        template=template_binding.to_read_model(),
        covered_school_years=[year.to_snapshot() for year in preview.covered_school_years],
        auto_created_school_years=[
            year.to_snapshot() for year in preview.covered_school_years if year.auto_created
        ],
        slots=[
            AssignmentBatchSlotRead(
                semester=slot.semester.value,
                assessment_period=slot.assessment_period,
                assessment_label=slot.assessment_label,
                first_start_at=slot.window.start_at,
                first_end_at=slot.window.end_at,
            )
            for slot in preview.slots
        ],
        enabled_slot_count=len(preview.slots),
        generated_assignment_count=len(preview.generated_assignments),
    )


def _actor_name(user: User | None) -> str | None:
    if user is None:
        return None
    full_name = f'{user.first_name or ""} {user.last_name or ""}'.strip()
    if full_name:
        return full_name
    return user.username


def _serialize_audit_event(log: AuditLog) -> AssignmentAuditEvent:
    details = log.details if isinstance(log.details, dict) else None
    label = (
        details.get('title')
        if details and isinstance(details.get('title'), str)
        else log.action.replace('_', ' ').title()
    )
    return AssignmentAuditEvent(
        id=log.id,
        action=log.action,
        label=label,
        actor_name=_actor_name(log.user),
        happened_at=log.timestamp,
        details=details,
    )


async def _serialize_assignment_detail(
    period: EvaluationPeriod,
    *,
    lifecycle: AssignmentLifecycleService,
    audit_events: list[AssignmentAuditEvent],
) -> AssignmentDetail:
    summary = _serialize_assignment_summary(period)
    flags = await lifecycle.get_assignment_action_flags(period=period)
    return AssignmentDetail(
        **summary.model_dump(),
        created_at=period.created_at,
        updated_at=period.updated_at,
        can_edit=flags.can_edit,
        can_archive=flags.can_archive,
        can_restore=flags.can_restore,
        audit_events=audit_events,
    )


def _build_search_clause(search_term: str):
    normalized = search_term.strip().lower()
    if not normalized:
        return None

    pattern = f'%{normalized}%'
    clauses = [
        func.lower(cast(SchoolYear.year_start, String)).like(pattern),
        func.lower(cast(SchoolYear.year_end, String)).like(pattern),
        func.lower(cast(SchoolTerm.semester, String)).like(pattern),
        func.lower(cast(Modality.name, String)).like(pattern),
        func.lower(EvaluationPeriod.assessment_period).like(pattern),
        func.lower(cast(EvaluationPeriod.state, String)).like(pattern),
        func.lower(cast(EvaluationPeriod.term_id, String)).like(pattern),
        EvaluationPeriod.assignments.any(
            EvaluationPeriodTemplate.template.has(func.lower(EvaluationTemplate.name).like(pattern))
        ),
    ]

    assessment_alias = _ASSESSMENT_SEARCH_ALIASES.get(normalized)
    if assessment_alias is not None:
        clauses.append(EvaluationPeriod.assessment_period == assessment_alias)

    state_alias = _STATE_SEARCH_ALIASES.get(normalized)
    if state_alias is not None:
        clauses.append(EvaluationPeriod.state == state_alias)

    return or_(*clauses)


def _searchable_period_ids_stmt(
    *,
    university_id: int,
    state: str,
    role: str,
    school_year_id: int | None,
    term_id: int | None,
    modality_id: int | None,
    assessment_period: str | None,
    template_id: int | None,
    search_term: str | None,
):
    stmt = (
        select(EvaluationPeriod.id)
        .join(EvaluationPeriod.term)
        .join(SchoolTerm.school_year)
        .join(EvaluationPeriod.modality)
        .where(EvaluationPeriod.university_id == university_id)
    )

    if state != 'all':
        stmt = stmt.where(EvaluationPeriod.state == PeriodState(state))
    if role != 'all':
        stmt = stmt.where(
            EvaluationPeriod.assignments.any(
                EvaluationPeriodTemplate.evaluator_role == IntendedEvaluator(role)
            )
        )
    if school_year_id is not None:
        stmt = stmt.where(SchoolTerm.school_year_id == school_year_id)
    if term_id is not None:
        stmt = stmt.where(EvaluationPeriod.term_id == term_id)
    if modality_id is not None:
        stmt = stmt.where(EvaluationPeriod.modality_id == modality_id)
    if assessment_period is not None:
        stmt = stmt.where(EvaluationPeriod.assessment_period == assessment_period)
    if template_id is not None:
        stmt = stmt.where(
            EvaluationPeriod.assignments.any(EvaluationPeriodTemplate.template_id == template_id)
        )
    if search_term:
        clause = _build_search_clause(search_term)
        if clause is not None:
            stmt = stmt.where(clause)

    return stmt


def _assignment_list_order_clauses() -> tuple[Any, ...]:
    semester_rank = case(
        *(
            (cast(SchoolTerm.semester, String) == semester, rank)
            for semester, rank in _SEMESTER_SORT_ORDER.items()
        ),
        else_=99,
    )
    assessment_rank = case(
        *(
            (EvaluationPeriod.assessment_period == period, rank)
            for period, rank in _ASSESSMENT_SORT_ORDER.items()
        ),
        else_=99,
    )
    return (
        SchoolYear.year_start.desc(),
        SchoolYear.year_end.desc(),
        semester_rank.asc(),
        assessment_rank.asc(),
        EvaluationPeriod.start_at.desc(),
        EvaluationPeriod.id.desc(),
    )


def _assignment_python_sort_key(period: EvaluationPeriod) -> tuple[Any, ...]:
    school_year = period.term.school_year if period.term is not None else None
    semester = _format_semester(period)
    return (
        -(school_year.year_start if school_year is not None else 0),
        -(school_year.year_end if school_year is not None else 0),
        _SEMESTER_SORT_ORDER.get(semester, 99),
        _ASSESSMENT_SORT_ORDER.get(period.assessment_period, 99),
        -normalize_assignment_record_datetime(period.start_at).timestamp(),
        -period.id,
    )


async def _load_assignment_list_summary(
    *,
    session: AsyncSession,
    university_id: int,
) -> AssignmentListSummary:
    summary_stmt = (
        select(
            func.count(EvaluationPeriod.id),
            func.sum(case((EvaluationPeriod.state == PeriodState.SCHEDULED, 1), else_=0)),
            func.sum(case((EvaluationPeriod.state == PeriodState.ACTIVE, 1), else_=0)),
            func.sum(case((EvaluationPeriod.state == PeriodState.ENDED, 1), else_=0)),
            func.sum(case((EvaluationPeriod.state == PeriodState.ARCHIVED, 1), else_=0)),
        )
        .select_from(EvaluationPeriod)
        .where(EvaluationPeriod.university_id == university_id)
    )
    summary_row = (await session.execute(summary_stmt)).one()
    return AssignmentListSummary(
        total=int(summary_row[0] or 0),
        scheduled=int(summary_row[1] or 0),
        active=int(summary_row[2] or 0),
        ended=int(summary_row[3] or 0),
        archived=int(summary_row[4] or 0),
    )


async def _load_period(
    *,
    session: AsyncSession,
    university_id: int | None,
    period_id: int,
    lock: bool = False,
) -> EvaluationPeriod | None:
    stmt = (
        select(EvaluationPeriod)
        .options(
            selectinload(EvaluationPeriod.assignments).selectinload(
                EvaluationPeriodTemplate.template
            ),
            selectinload(EvaluationPeriod.assignments).selectinload(
                EvaluationPeriodTemplate.template_version
            ),
            selectinload(EvaluationPeriod.term).selectinload(SchoolTerm.school_year),
            selectinload(EvaluationPeriod.modality),
        )
        .where(
            EvaluationPeriod.university_id == university_id,
            EvaluationPeriod.id == period_id,
        )
    )
    if lock:
        stmt = stmt.with_for_update()
    return await session.scalar(stmt)


def _assignment_not_found_response(
    *,
    request: Request,
    message: str = 'The selected assignment could not be found.',
) -> Response:
    return error_response(
        status_code=status.HTTP_404_NOT_FOUND,
        code='ASSIGNMENT_NOT_FOUND',
        message=message,
        request_id=getattr(request.state, 'request_id', None),
    )


def _schedule_period_lifecycle_jobs_after_commit(
    *,
    period: EvaluationPeriod,
    request_id: str | None,
) -> None:
    try:
        ensure_period_lifecycle_jobs(period=period, request_id=request_id)
    except QueueJobError as exc:  # pragma: no cover - defensive logging path
        logger.warning(
            'evaluation_assignment.lifecycle_schedule_failed',
            extra={
                'period_id': period.id,
                'request_id': request_id,
                'reason': str(exc),
            },
        )


def _cancel_period_lifecycle_jobs_after_commit(
    *,
    period_id: int,
    request_id: str | None,
) -> None:
    try:
        cancel_period_lifecycle_jobs(period_id=period_id)
    except QueueJobError as exc:  # pragma: no cover - defensive logging path
        logger.warning(
            'evaluation_assignment.lifecycle_cancel_failed',
            extra={
                'period_id': period_id,
                'request_id': request_id,
                'reason': str(exc),
            },
        )


def _schedule_period_notification_jobs_after_commit(
    *,
    period: EvaluationPeriod,
    request_id: str | None,
    immediate_action: str | None = None,
    actor_user_id: int | None = None,
) -> None:
    try:
        ensure_period_notification_jobs(period=period, request_id=request_id)
    except QueueJobError as exc:  # pragma: no cover - defensive logging path
        logger.warning(
            'evaluation_assignment.notification_schedule_failed',
            extra={
                'period_id': period.id,
                'request_id': request_id,
                'reason': str(exc),
            },
        )

    if immediate_action is None:
        return

    try:
        queue_assignment_notification_job(
            period=period,
            action_type=immediate_action,
            actor_user_id=actor_user_id,
            request_id=request_id,
        )
    except QueueJobError as exc:  # pragma: no cover - defensive logging path
        logger.warning(
            'evaluation_assignment.notification_enqueue_failed',
            extra={
                'period_id': period.id,
                'action_type': immediate_action,
                'request_id': request_id,
                'reason': str(exc),
            },
        )


def _cancel_period_notification_jobs_after_commit(
    *,
    period_id: int,
    request_id: str | None,
) -> None:
    try:
        cancel_period_notification_jobs(period_id=period_id)
    except QueueJobError as exc:  # pragma: no cover - defensive logging path
        logger.warning(
            'evaluation_assignment.notification_cancel_failed',
            extra={
                'period_id': period_id,
                'request_id': request_id,
                'reason': str(exc),
            },
        )


def _build_assignment_signature(period: EvaluationPeriod) -> dict[str, Any]:
    school_year = period.term.school_year if period.term is not None else None
    return {
        'state': period.state.value if hasattr(period.state, 'value') else str(period.state),
        'school_year_id': school_year.id if school_year is not None else None,
        'term_id': period.term_id,
        'modality_id': period.modality_id,
        'assessment_period': period.assessment_period,
        'start_at': period.start_at.isoformat(),
        'end_at': period.end_at.isoformat(),
        'notification_enabled': period.notification_enabled,
        'template_setup': _serialize_template_setup(period),
    }


def _changed_assignment_fields(
    *,
    before_signature: dict[str, Any],
    after_signature: dict[str, Any],
) -> list[str]:
    return [
        field
        for field in (
            'school_year_id',
            'term_id',
            'modality_id',
            'assessment_period',
            'start_at',
            'end_at',
            'template_setup',
            'notification_enabled',
            'state',
        )
        if before_signature.get(field) != after_signature.get(field)
    ]


def _sync_period_template_bindings(
    *,
    period: EvaluationPeriod,
    assigned_by: int,
    pinned_template_setup: Any,
) -> tuple[int, ...]:
    existing_by_role = {binding.evaluator_role: binding for binding in period.assignments}
    touched_template_ids: set[int] = {binding.template_id for binding in period.assignments}

    for pinned_binding in pinned_template_setup.bindings:
        touched_template_ids.add(pinned_binding.template.id)
        existing_binding = existing_by_role.get(pinned_binding.evaluator_role)
        if existing_binding is None:
            period.assignments.append(
                EvaluationPeriodTemplate(
                    period_id=period.id,
                    template_id=pinned_binding.template.id,
                    template_version_id=pinned_binding.template_version.id,
                    evaluator_role=pinned_binding.evaluator_role,
                    assigned_state=AssignmentState.SCHEDULED,
                    assigned_by=assigned_by,
                )
            )
            existing_binding = period.assignments[-1]
        else:
            existing_binding.template_id = pinned_binding.template.id
            existing_binding.template_version_id = pinned_binding.template_version.id
            existing_binding.assigned_state = AssignmentState.SCHEDULED
            existing_binding.released_at = None
            existing_binding.assigned_by = assigned_by

        existing_binding.template = pinned_binding.template
        existing_binding.template_version = pinned_binding.template_version

    return tuple(sorted(touched_template_ids))


async def _load_assignment_audit_events(
    *,
    session: AsyncSession,
    period_id: int,
) -> list[AssignmentAuditEvent]:
    stmt = (
        select(AuditLog)
        .options(selectinload(AuditLog.user))
        .where(
            AuditLog.target_entity == 'evaluation_period',
            AuditLog.target_id == period_id,
            AuditLog.action.in_(
                [
                    AssignmentAuditAction.CREATED.value,
                    AssignmentAuditAction.UPDATED.value,
                    AssignmentAuditAction.ARCHIVED.value,
                    AssignmentAuditAction.RESTORED.value,
                ]
            ),
        )
        .order_by(AuditLog.timestamp.desc(), AuditLog.id.desc())
    )
    rows = (await session.execute(stmt)).scalars().all()
    return [_serialize_audit_event(row) for row in rows]


@periods_router.get('/meta', response_model=AssignmentMetaResponse)
async def get_period_meta(
    request: Request,
    user: SessionUser,
    service: AssignmentsService = Depends(get_assignments_service),  # noqa: B008
) -> AssignmentMetaResponse | Response:
    access_denied = await _ensure_admin_access(
        request=request,
        session=service.session,
        user=user,
    )
    if access_denied is not None:
        return access_denied
    settings = service.settings
    current_time = now().replace(second=0, microsecond=0)
    template_availability = await service.get_scheduling_template_availability(
        university_id=user.university_id,
    )
    planner_occupancy = await service.get_planner_occupancy(university_id=user.university_id)
    return AssignmentMetaResponse(
        server_now=current_time,
        min_window_days=settings.evaluation_min_window_days,
        max_window_days=settings.evaluation_max_window_days,
        allowed_assessment_periods=list(settings.evaluation_allowed_assessment_periods),
        min_start_lead_hours=settings.evaluation_min_start_lead_hours,
        action_lock_minutes=settings.evaluation_assignment_action_lock_minutes,
        default_start_time=settings.evaluation_default_start_time,
        default_end_time=settings.evaluation_default_end_time,
        min_end_offset_days=settings.evaluation_min_end_offset_days,
        default_notification_enabled=settings.evaluation_default_notification_enabled,
        planner_occupancy={
            'occupied_slots': list(planner_occupancy.occupied_slots),
            'occupied_windows': list(planner_occupancy.occupied_windows),
        },
        template_availability=template_availability.to_meta_dict(),
    )


@periods_router.post('/validate', status_code=status.HTTP_204_NO_CONTENT)
async def validate_period(
    request: Request,
    user: SessionUser,
    payload: AssignmentValidateRequest,
    service: AssignmentsService = Depends(get_assignments_service),  # noqa: B008
) -> Response:
    access_denied = await _ensure_admin_access(request=request, session=service.session, user=user)
    if access_denied is not None:
        return access_denied

    request_id = getattr(request.state, 'request_id', None)

    try:
        await _validate_assignment_payload(
            service=service,
            university_id=user.university_id,
            payload=payload,
            lock_overlap=False,
            enforce_anchor_year=True,
        )
    except AssignmentTemplateEligibilityError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )
    except AssignmentConflictError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )
    except AssignmentValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )

    return Response(status_code=status.HTTP_204_NO_CONTENT)


@periods_router.post('/batch/validate', response_model=AssignmentBatchPreview)
async def validate_period_batch(
    request: Request,
    user: SessionUser,
    payload: AssignmentBatchValidateRequest,
    service: AssignmentBatchPlanningService = Depends(get_assignment_batch_service),  # noqa: B008
) -> AssignmentBatchPreview | Response:
    access_denied = await _ensure_admin_access(request=request, session=service.session, user=user)
    if access_denied is not None:
        return access_denied

    request_id = getattr(request.state, 'request_id', None)
    try:
        preview = await service.preview_batch(
            university_id=user.university_id,
            payload=payload,
        )
    except AssignmentTemplateEligibilityError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )
    except AssignmentConflictError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )
    except AssignmentValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )

    return _serialize_assignment_batch_preview(preview)


@periods_router.get('', response_model=AssignmentPage)
async def list_periods(
    request: Request,
    user: SessionUser,
    state: Annotated[str, Query(pattern='^(scheduled|active|ended|archived|all)$')] = 'all',
    role: Annotated[str, Query(pattern='^(student|department_head|all)$')] = 'all',
    school_year_id: Annotated[int | None, Query(ge=1)] = None,
    term_id: Annotated[int | None, Query(ge=1)] = None,
    modality_id: Annotated[int | None, Query(ge=1)] = None,
    assessment_period: Annotated[str | None, Query(pattern='^(midterm|final)$')] = None,
    template_id: Annotated[int | None, Query(ge=1)] = None,
    q: Annotated[str | None, Query(max_length=120)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AssignmentPage | Response:
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied

    summary = await _load_assignment_list_summary(
        session=session,
        university_id=user.university_id,
    )
    base_stmt = _searchable_period_ids_stmt(
        university_id=user.university_id,
        state=state,
        role=role,
        school_year_id=school_year_id,
        term_id=term_id,
        modality_id=modality_id,
        assessment_period=assessment_period,
        template_id=template_id,
        search_term=q,
    )
    total_items = await session.scalar(select(func.count()).select_from(base_stmt.subquery())) or 0
    total_pages = math.ceil(total_items / page_size) if total_items > 0 else 0

    page_ids = (
        (
            await session.execute(
                base_stmt.order_by(*_assignment_list_order_clauses())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        )
        .scalars()
        .all()
    )

    if not page_ids:
        return AssignmentPage(
            data=[],
            pagination=AssignmentPagination(
                page=page,
                page_size=page_size,
                total_items=total_items,
                total_pages=total_pages,
            ),
            summary=summary,
        )

    result = await session.execute(
        select(EvaluationPeriod)
        .options(
            selectinload(EvaluationPeriod.assignments).selectinload(
                EvaluationPeriodTemplate.template
            ),
            selectinload(EvaluationPeriod.assignments).selectinload(
                EvaluationPeriodTemplate.template_version
            ),
            selectinload(EvaluationPeriod.term).selectinload(SchoolTerm.school_year),
            selectinload(EvaluationPeriod.modality),
        )
        .where(EvaluationPeriod.id.in_(page_ids))
    )
    periods = {period.id: period for period in result.scalars().unique().all()}
    data = [_serialize_assignment_summary(periods[period_id]) for period_id in page_ids]

    return AssignmentPage(
        data=data,
        pagination=AssignmentPagination(
            page=page,
            page_size=page_size,
            total_items=total_items,
            total_pages=total_pages,
        ),
        summary=summary,
    )


@periods_router.post('', response_model=AssignmentDetail, status_code=status.HTTP_201_CREATED)
async def create_period(
    request: Request,
    user: SessionUser,
    payload: AssignmentCreateRequest,
    service: AssignmentsService = Depends(get_assignments_service),  # noqa: B008
    lifecycle: AssignmentLifecycleService = Depends(get_assignment_lifecycle_service),  # noqa: B008
) -> AssignmentDetail | Response:
    access_denied = await _ensure_admin_access(request=request, session=service.session, user=user)
    if access_denied is not None:
        return access_denied

    request_id = getattr(request.state, 'request_id', None)
    settings = service.settings

    if payload.confirmation_phrase != settings.evaluation_assignment_confirmation_phrase:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='ASSIGNMENT_CONFIRMATION_INVALID',
            message='The confirmation phrase did not match.',
            request_id=request_id,
        )

    try:
        term, modality, window, pinned_template_setup = await _validate_assignment_payload(
            service=service,
            university_id=user.university_id,
            payload=payload,
            lock_overlap=True,
            enforce_anchor_year=True,
        )
    except AssignmentTemplateEligibilityError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )
    except AssignmentConflictError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )
    except AssignmentValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )

    summary_snapshot = service.build_summary_snapshot(
        term=term,
        modality=modality,
        assessment_period=payload.assessment_period,
        window=window,
        notification_enabled=payload.notification_enabled,
        template_setup=pinned_template_setup,
    )

    period = EvaluationPeriod(
        university_id=user.university_id,
        term_id=payload.term_id,
        modality_id=payload.modality_id,
        assessment_period=summary_snapshot['assessment_period'],
        state=PeriodState.SCHEDULED,
        start_at=window.start_at,
        end_at=window.end_at,
        template_mode=pinned_template_setup.mode,
        notification_enabled=payload.notification_enabled,
        version=1,
        summary_snapshot=summary_snapshot,
        created_by=user.id,
        updated_by=user.id,
    )
    service.session.add(period)
    await service.session.flush()

    for binding in pinned_template_setup.bindings:
        service.session.add(
            EvaluationPeriodTemplate(
                period_id=period.id,
                template_id=binding.template.id,
                template_version_id=binding.template_version.id,
                evaluator_role=binding.evaluator_role,
                assigned_state=AssignmentState.SCHEDULED,
                assigned_by=user.id,
            )
        )
    await service.session.flush()

    await lifecycle.recalculate_template_lock_state(
        university_id=user.university_id,
        template_ids=[binding.template.id for binding in pinned_template_setup.bindings],
    )

    audit_log = build_assignment_audit_log(
        action=AssignmentAuditAction.CREATED,
        period=period,
        actor_user_id=user.id,
        ip_address=request.client.host if request.client is not None else None,
        after_summary=summary_snapshot,
        extra_details={'notification_enabled': payload.notification_enabled},
    )
    service.session.add(audit_log)
    await service.session.commit()
    _schedule_period_lifecycle_jobs_after_commit(period=period, request_id=request_id)
    _schedule_period_notification_jobs_after_commit(
        period=period,
        request_id=request_id,
        immediate_action=(
            ASSIGNMENT_NOTIFICATION_SCHEDULED if period.notification_enabled else None
        ),
        actor_user_id=user.id,
    )

    created_period = await _load_period(
        session=service.session,
        university_id=user.university_id,
        period_id=period.id,
    )
    if created_period is None:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='ASSIGNMENT_NOT_FOUND',
            message='The created assignment could not be loaded.',
            request_id=request_id,
        )
    audit_events = await _load_assignment_audit_events(session=service.session, period_id=period.id)
    return await _serialize_assignment_detail(
        created_period,
        lifecycle=lifecycle,
        audit_events=audit_events,
    )


@periods_router.post(
    '/batch',
    response_model=AssignmentBatchCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_period_batch(
    request: Request,
    user: SessionUser,
    payload: AssignmentBatchCreateRequest,
    service: AssignmentBatchPlanningService = Depends(get_assignment_batch_service),  # noqa: B008
    lifecycle: AssignmentLifecycleService = Depends(get_assignment_lifecycle_service),  # noqa: B008
) -> AssignmentBatchCreateResponse | Response:
    access_denied = await _ensure_admin_access(request=request, session=service.session, user=user)
    if access_denied is not None:
        return access_denied

    request_id = getattr(request.state, 'request_id', None)
    if payload.confirmation_phrase != 'SCHEDULE MULTIPLE':
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='ASSIGNMENT_CONFIRMATION_INVALID',
            message='The confirmation phrase did not match.',
            request_id=request_id,
        )

    try:
        created = await service.create_batch(
            university_id=user.university_id,
            actor_user_id=user.id,
            payload=payload,
        )
    except AssignmentTemplateEligibilityError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )
    except AssignmentConflictError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )
    except AssignmentValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )

    for period, generated in zip(
        created.created_periods,
        created.preview.generated_assignments,
        strict=True,
    ):
        service.session.add(
            build_assignment_audit_log(
                action=AssignmentAuditAction.CREATED,
                period=period,
                actor_user_id=user.id,
                ip_address=request.client.host if request.client is not None else None,
                after_summary=generated.summary_snapshot,
                extra_details={
                    'notification_enabled': created.preview.notification_enabled,
                    'generated_by_batch': True,
                },
            )
        )

    await lifecycle.recalculate_template_lock_state(
        university_id=user.university_id,
        template_ids=list(created.touched_template_ids),
    )
    await service.session.commit()
    for period in created.created_periods:
        _schedule_period_lifecycle_jobs_after_commit(period=period, request_id=request_id)
        _schedule_period_notification_jobs_after_commit(period=period, request_id=request_id)

    result = await service.session.execute(
        select(EvaluationPeriod)
        .options(
            selectinload(EvaluationPeriod.assignments).selectinload(
                EvaluationPeriodTemplate.template
            ),
            selectinload(EvaluationPeriod.assignments).selectinload(
                EvaluationPeriodTemplate.template_version
            ),
            selectinload(EvaluationPeriod.term).selectinload(SchoolTerm.school_year),
            selectinload(EvaluationPeriod.modality),
        )
        .where(EvaluationPeriod.id.in_([period.id for period in created.created_periods]))
    )
    loaded_periods = list(result.scalars().unique().all())
    loaded_periods.sort(key=_assignment_python_sort_key)
    return AssignmentBatchCreateResponse(
        data=[_serialize_assignment_summary(period) for period in loaded_periods]
    )


@periods_router.get('/{period_id}', response_model=AssignmentDetail)
async def get_period(
    request: Request,
    user: SessionUser,
    period_id: int,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    lifecycle: AssignmentLifecycleService = Depends(get_assignment_lifecycle_service),  # noqa: B008
) -> AssignmentDetail | Response:
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied

    period = await _load_period(
        session=session,
        university_id=user.university_id,
        period_id=period_id,
    )
    if period is None:
        return _assignment_not_found_response(request=request)

    audit_events = await _load_assignment_audit_events(session=session, period_id=period_id)
    return await _serialize_assignment_detail(
        period,
        lifecycle=lifecycle,
        audit_events=audit_events,
    )


@periods_router.put('/{period_id}', response_model=AssignmentDetail)
async def update_period(
    request: Request,
    user: SessionUser,
    period_id: int,
    payload: AssignmentReplaceRequest,
    service: AssignmentsService = Depends(get_assignments_service),  # noqa: B008
    lifecycle: AssignmentLifecycleService = Depends(get_assignment_lifecycle_service),  # noqa: B008
) -> AssignmentDetail | Response:
    access_denied = await _ensure_admin_access(
        request=request,
        session=service.session,
        user=user,
    )
    if access_denied is not None:
        return access_denied

    request_id = getattr(request.state, 'request_id', None)
    period = await _load_period(
        session=service.session,
        university_id=user.university_id,
        period_id=period_id,
        lock=True,
    )
    if period is None:
        return _assignment_not_found_response(request=request)

    before_signature = _build_assignment_signature(period)

    try:
        ensure_assignment_version(period, expected_version=payload.version)
        ensure_assignment_edit_allowed(
            period,
            action_lock_minutes=service.settings.evaluation_assignment_action_lock_minutes,
        )
        term, modality, window, pinned_template_setup = await _validate_assignment_payload(
            service=service,
            university_id=user.university_id,
            payload=payload,
            lock_overlap=True,
            exclude_period_id=period.id,
            enforce_live_start_rules=False,
            enforce_anchor_year=False,
        )
    except AssignmentLifecycleConflictError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )
    except AssignmentTemplateEligibilityError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )
    except AssignmentConflictError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )
    except AssignmentValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )

    summary_snapshot = service.build_summary_snapshot(
        term=term,
        modality=modality,
        assessment_period=payload.assessment_period,
        window=window,
        notification_enabled=payload.notification_enabled,
        template_setup=pinned_template_setup,
    )

    period.term_id = payload.term_id
    period.term = term
    period.modality_id = payload.modality_id
    period.modality = modality
    period.assessment_period = summary_snapshot['assessment_period']
    period.start_at = window.start_at
    period.end_at = window.end_at
    period.template_mode = pinned_template_setup.mode
    period.notification_enabled = payload.notification_enabled
    period.summary_snapshot = summary_snapshot
    period.updated_by = user.id
    period.version += 1

    touched_template_ids = _sync_period_template_bindings(
        period=period,
        assigned_by=user.id,
        pinned_template_setup=pinned_template_setup,
    )
    await service.session.flush()
    await lifecycle.recalculate_template_lock_state(
        university_id=user.university_id,
        template_ids=touched_template_ids,
    )

    after_signature = _build_assignment_signature(period)
    service.session.add(
        build_assignment_audit_log(
            action=AssignmentAuditAction.UPDATED,
            period=period,
            actor_user_id=user.id,
            ip_address=request.client.host if request.client is not None else None,
            before_summary=before_signature,
            after_summary=after_signature,
            changed_fields=_changed_assignment_fields(
                before_signature=before_signature,
                after_signature=after_signature,
            ),
        )
    )
    await service.session.commit()
    _schedule_period_lifecycle_jobs_after_commit(period=period, request_id=request_id)
    _schedule_period_notification_jobs_after_commit(
        period=period,
        request_id=request_id,
        immediate_action=ASSIGNMENT_NOTIFICATION_UPDATED if period.notification_enabled else None,
        actor_user_id=user.id,
    )

    updated_period = await _load_period(
        session=service.session,
        university_id=user.university_id,
        period_id=period.id,
    )
    if updated_period is None:
        return _assignment_not_found_response(
            request=request,
            message='The updated assignment could not be loaded.',
        )

    audit_events = await _load_assignment_audit_events(session=service.session, period_id=period.id)
    return await _serialize_assignment_detail(
        updated_period,
        lifecycle=lifecycle,
        audit_events=audit_events,
    )


@periods_router.post('/{period_id}/archive', response_model=AssignmentDetail)
async def archive_period(
    request: Request,
    user: SessionUser,
    period_id: int,
    payload: AssignmentArchiveRequest,
    service: AssignmentsService = Depends(get_assignments_service),  # noqa: B008
    lifecycle: AssignmentLifecycleService = Depends(get_assignment_lifecycle_service),  # noqa: B008
) -> AssignmentDetail | Response:
    access_denied = await _ensure_admin_access(
        request=request,
        session=service.session,
        user=user,
    )
    if access_denied is not None:
        return access_denied

    request_id = getattr(request.state, 'request_id', None)
    period = await _load_period(
        session=service.session,
        university_id=user.university_id,
        period_id=period_id,
        lock=True,
    )
    if period is None:
        return _assignment_not_found_response(request=request)

    if payload.confirmation_phrase.strip() != _ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='ASSIGNMENT_ARCHIVE_CONFIRMATION_INVALID',
            message='The archive confirmation phrase did not match.',
            request_id=request_id,
        )

    before_signature = _build_assignment_signature(period)

    try:
        ensure_assignment_version(period, expected_version=payload.version)
        await lifecycle.apply_period_transition(period=period, to_state=PeriodState.ARCHIVED)
    except AssignmentLifecycleConflictError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )

    period.updated_by = user.id
    period.version += 1
    await service.session.flush()

    after_signature = _build_assignment_signature(period)
    service.session.add(
        build_assignment_audit_log(
            action=AssignmentAuditAction.ARCHIVED,
            period=period,
            actor_user_id=user.id,
            ip_address=request.client.host if request.client is not None else None,
            before_summary=before_signature,
            after_summary=after_signature,
            changed_fields=_changed_assignment_fields(
                before_signature=before_signature,
                after_signature=after_signature,
            ),
        )
    )
    await service.session.commit()
    _cancel_period_lifecycle_jobs_after_commit(period_id=period.id, request_id=request_id)
    _cancel_period_notification_jobs_after_commit(period_id=period.id, request_id=request_id)

    archived_period = await _load_period(
        session=service.session,
        university_id=user.university_id,
        period_id=period.id,
    )
    if archived_period is None:
        return _assignment_not_found_response(
            request=request,
            message='The archived assignment could not be loaded.',
        )

    audit_events = await _load_assignment_audit_events(session=service.session, period_id=period.id)
    return await _serialize_assignment_detail(
        archived_period,
        lifecycle=lifecycle,
        audit_events=audit_events,
    )


@periods_router.post('/{period_id}/restore', response_model=AssignmentDetail)
async def restore_period(
    request: Request,
    user: SessionUser,
    period_id: int,
    payload: VersionedActionRequest,
    service: AssignmentsService = Depends(get_assignments_service),  # noqa: B008
    lifecycle: AssignmentLifecycleService = Depends(get_assignment_lifecycle_service),  # noqa: B008
) -> AssignmentDetail | Response:
    access_denied = await _ensure_admin_access(
        request=request,
        session=service.session,
        user=user,
    )
    if access_denied is not None:
        return access_denied

    request_id = getattr(request.state, 'request_id', None)
    period = await _load_period(
        session=service.session,
        university_id=user.university_id,
        period_id=period_id,
        lock=True,
    )
    if period is None:
        return _assignment_not_found_response(request=request)

    before_signature = _build_assignment_signature(period)

    try:
        ensure_assignment_version(period, expected_version=payload.version)
        await lifecycle.ensure_restore_allowed(period=period)
        await lifecycle.apply_period_transition(period=period, to_state=PeriodState.SCHEDULED)
    except AssignmentLifecycleConflictError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code=exc.code,
            message=str(exc),
            request_id=request_id,
            meta=exc.meta,
        )

    period.updated_by = user.id
    period.version += 1
    await service.session.flush()

    after_signature = _build_assignment_signature(period)
    service.session.add(
        build_assignment_audit_log(
            action=AssignmentAuditAction.RESTORED,
            period=period,
            actor_user_id=user.id,
            ip_address=request.client.host if request.client is not None else None,
            before_summary=before_signature,
            after_summary=after_signature,
            changed_fields=_changed_assignment_fields(
                before_signature=before_signature,
                after_signature=after_signature,
            ),
        )
    )
    await service.session.commit()
    _schedule_period_lifecycle_jobs_after_commit(period=period, request_id=request_id)
    _schedule_period_notification_jobs_after_commit(period=period, request_id=request_id)

    restored_period = await _load_period(
        session=service.session,
        university_id=user.university_id,
        period_id=period.id,
    )
    if restored_period is None:
        return _assignment_not_found_response(
            request=request,
            message='The restored assignment could not be loaded.',
        )

    audit_events = await _load_assignment_audit_events(session=service.session, period_id=period.id)
    return await _serialize_assignment_detail(
        restored_period,
        lifecycle=lifecycle,
        audit_events=audit_events,
    )


@templates_router.get('/{template_id}/usage', response_model=TemplateUsageResponse)
async def template_usage(
    request: Request,
    user: SessionUser,
    template_id: int,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    usage_service: AssignmentUsageService = Depends(get_assignment_usage_service),  # noqa: B008
) -> TemplateUsageResponse | Response:
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied

    request_id = getattr(request.state, 'request_id', None)
    try:
        usage = await usage_service.get_template_usage(
            university_id=user.university_id,
            template_id=template_id,
        )
    except TemplateUsageNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='The selected template could not be found.',
            request_id=request_id,
        )

    return TemplateUsageResponse(
        template_id=usage.template_id,
        scheduled_count=usage.scheduled_count,
        active_count=usage.active_count,
        periods=[
            TemplateUsagePeriod(
                period_id=item.period.id,
                period_version=item.period.version,
                school_year_label=_format_school_year_label(item.period),
                semester=_format_semester(item.period),
                modality_label=_format_modality_label(item.period),
                assessment_period=item.period.assessment_period,
                state=item.period.state,
                start_at=normalize_assignment_record_datetime(item.period.start_at),
                end_at=normalize_assignment_record_datetime(item.period.end_at),
                template_mode=(
                    item.period.template_mode.value
                    if hasattr(item.period.template_mode, 'value')
                    else str(item.period.template_mode)
                ),
                affected_roles=list(item.affected_roles),
                pinned_template_version_id=item.pinned_template_version_id,
                pinned_template_version_number=item.pinned_template_version_number,
                cascade_eligible=item.cascade_eligible,
                cascade_lock_message=item.cascade_lock_message,
            )
            for item in usage.periods
        ],
        filter_context=TemplateUsageFilterContext(template_id=usage.template_id),
    )


router.include_router(periods_router)
router.include_router(templates_router)

__all__ = ['router']
