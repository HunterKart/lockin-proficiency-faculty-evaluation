from __future__ import annotations

import math
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request, Response, status
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.responses import error_response
from app.core.config import get_settings
from app.db.session import get_session
from app.models.academic import SchoolTerm
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    PeriodState,
)
from app.models.role import RoleName
from app.models.user import User
from app.schemas.evaluations.assignments import (
    PeriodMetaResponse,
    PeriodPage,
    PeriodPaginationMeta,
    PeriodSummary,
    PeriodSummarySnapshot,
    PeriodTemplateAssignment,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names

router = APIRouter()
periods_router = APIRouter(prefix='/periods', tags=['Evaluation Periods'])
templates_router = APIRouter(prefix='/templates', tags=['Evaluation Templates'])

SessionUser = Annotated[User, Depends(require_session_user)]

DISABLED_CODE = 'EVALUATION_ASSIGNMENT_DISABLED'
DISABLED_MESSAGE = (
    'Evaluation Assignment backend logic is temporarily disabled on this branch and '
    'reserved for a backend rewrite.'
)

ASSESSMENT_LABELS: dict[str, str] = {
    'prelim': 'Prelims',
    'midterm': 'Midterms',
    'final': 'Finals',
    'summer': 'Summer',
    'custom': 'Custom',
}

STATE_LABELS: dict[str, str] = {
    'scheduled': 'Scheduled',
    'active': 'Active',
    'ended': 'Closed',
    'archived': 'Archived',
}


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


def _disabled_response(request: Request) -> Response:
    return error_response(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        code=DISABLED_CODE,
        message=DISABLED_MESSAGE,
        request_id=getattr(request.state, 'request_id', None),
    )


def _enum_value(value: object) -> str:
    return value.value if hasattr(value, 'value') else str(value)


def _format_term_label(period: EvaluationPeriod) -> str:
    term = period.term
    if term is None:
        return f'Term {period.term_id}'
    semester_label = _enum_value(term.semester)
    if term.school_year is None:
        return semester_label
    return f'AY {term.school_year.year_start} - {term.school_year.year_end} · {semester_label}'


def _format_modality_label(period: EvaluationPeriod) -> str:
    if period.modality is None:
        return f'Modality {period.modality_id}'
    return _enum_value(period.modality.name)


def _format_assessment_label(value: str) -> str:
    if value in ASSESSMENT_LABELS:
        return ASSESSMENT_LABELS[value]
    return value.replace('_', ' ').title()


def _format_state_label(value: str) -> str:
    if value in STATE_LABELS:
        return STATE_LABELS[value]
    return value.replace('_', ' ').title()


def _serialize_snapshot(raw: object) -> PeriodSummarySnapshot | dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    try:
        return PeriodSummarySnapshot.model_validate(raw)
    except ValidationError:
        return raw


def _matches_period_search(
    *,
    period: EvaluationPeriod,
    term_label: str,
    modality_label: str,
    search_term: str | None,
) -> bool:
    if not search_term:
        return True
    normalized = search_term.strip().lower()
    if not normalized:
        return True

    period_state = _enum_value(period.state)
    values = [
        term_label,
        modality_label,
        period.assessment_period,
        _format_assessment_label(period.assessment_period),
        period_state,
        _format_state_label(period_state),
    ]
    values.extend(
        assignment.template.name
        for assignment in period.assignments
        if assignment.template is not None and assignment.template.name
    )
    return any(normalized in value.lower() for value in values if value)


def _serialize_period(period: EvaluationPeriod) -> PeriodSummary:
    term_label = _format_term_label(period)
    modality_label = _format_modality_label(period)
    semester = _enum_value(period.term.semester) if period.term is not None else None
    school_year = period.term.school_year if period.term is not None else None
    school_year_id = school_year.id if school_year is not None else None
    school_year_label = (
        f'AY {school_year.year_start} - {school_year.year_end}' if school_year is not None else None
    )
    snapshot = _serialize_snapshot(period.summary_snapshot)
    if isinstance(snapshot, PeriodSummarySnapshot):
        template_setup = snapshot.template_setup
    elif isinstance(snapshot, dict):
        template_setup = snapshot.get('template_setup')
    else:
        template_setup = None
    assignments = [
        PeriodTemplateAssignment(
            role=_enum_value(assignment.evaluator_role),
            template_id=assignment.template_id,
            template_name=assignment.template.name if assignment.template is not None else None,
            intended_evaluator=(
                _enum_value(assignment.template.intended_evaluator)
                if assignment.template is not None
                else None
            ),
            state=_enum_value(assignment.assigned_state),
        )
        for assignment in sorted(
            period.assignments,
            key=lambda entry: (
                _enum_value(entry.evaluator_role),
                entry.template_id,
            ),
        )
    ]
    period_state = _enum_value(period.state)
    return PeriodSummary(
        id=period.id,
        term_id=period.term_id,
        term_label=term_label,
        modality_id=period.modality_id,
        modality_label=modality_label,
        assessment_period=period.assessment_period,
        state=period_state,
        start_at=period.start_at,
        end_at=period.end_at,
        template_assignments=assignments,
        summary_snapshot=snapshot,
        school_year_id=school_year_id,
        school_year_label=school_year_label,
        semester=semester,
        notification_enabled=period.notification_enabled,
        version=period.version,
        template_setup=template_setup,
    )


@periods_router.get('/meta', response_model=PeriodMetaResponse)
async def get_period_meta(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> PeriodMetaResponse | Response:
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    settings = get_settings()
    return PeriodMetaResponse(
        min_window_days=settings.evaluation_min_window_days,
        max_window_days=settings.evaluation_max_window_days,
        max_start_lead_days=settings.evaluation_max_start_lead_days,
        allowed_assessment_periods=list(settings.evaluation_allowed_assessment_periods),
        default_notification_enabled=settings.evaluation_default_notification_enabled,
    )


@periods_router.get('', response_model=PeriodPage)
async def list_periods(
    request: Request,
    user: SessionUser,
    state: Annotated[
        str,
        Query(pattern='^(scheduled|active|ended|archived|all)$'),
    ] = 'all',
    school_year_id: Annotated[int | None, Query(ge=1)] = None,
    term_id: Annotated[int | None, Query(ge=1)] = None,
    modality_id: Annotated[int | None, Query(ge=1)] = None,
    assessment_period: Annotated[str | None, Query(pattern='^(midterm|final)$')] = None,
    template_id: Annotated[int | None, Query(ge=1)] = None,
    q: Annotated[str | None, Query(max_length=120)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> PeriodPage | Response:
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied

    stmt = (
        select(EvaluationPeriod)
        .options(
            selectinload(EvaluationPeriod.assignments).selectinload(
                EvaluationPeriodTemplate.template
            ),
            selectinload(EvaluationPeriod.term).selectinload(SchoolTerm.school_year),
            selectinload(EvaluationPeriod.modality),
        )
        .where(EvaluationPeriod.university_id == user.university_id)
        .order_by(EvaluationPeriod.start_at.desc(), EvaluationPeriod.id.desc())
    )
    if state != 'all':
        stmt = stmt.where(EvaluationPeriod.state == PeriodState(state))
    if school_year_id is not None:
        stmt = stmt.join(EvaluationPeriod.term).where(SchoolTerm.school_year_id == school_year_id)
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

    periods = (await session.execute(stmt)).scalars().unique().all()
    serialized = [
        _serialize_period(period)
        for period in periods
        if _matches_period_search(
            period=period,
            term_label=_format_term_label(period),
            modality_label=_format_modality_label(period),
            search_term=q,
        )
    ]
    total_items = len(serialized)
    total_pages = math.ceil(total_items / page_size) if total_items > 0 else 0
    offset = (page - 1) * page_size
    paged_data = serialized[offset : offset + page_size]

    return PeriodPage(
        data=paged_data,
        pagination=PeriodPaginationMeta(
            page=page,
            page_size=page_size,
            total_items=total_items,
            total_pages=total_pages,
        ),
    )


@periods_router.post('')
async def create_period(
    request: Request,
    user: SessionUser,
    payload: dict[str, Any],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    _ = payload
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    return _disabled_response(request)


@periods_router.get('/{period_id}')
async def get_period(
    request: Request,
    user: SessionUser,
    period_id: int,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    _ = period_id
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    return _disabled_response(request)


@periods_router.patch('/{period_id}')
async def update_period(
    request: Request,
    user: SessionUser,
    period_id: int,
    payload: dict[str, Any],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    _ = period_id
    _ = payload
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    return _disabled_response(request)


@periods_router.delete('/{period_id}')
async def cancel_period(
    request: Request,
    user: SessionUser,
    period_id: int,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    _ = period_id
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    return _disabled_response(request)


@templates_router.get('/{template_id}/usage')
async def template_usage(
    request: Request,
    user: SessionUser,
    template_id: int,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    _ = template_id
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    return _disabled_response(request)


router.include_router(periods_router)
router.include_router(templates_router)

__all__ = ['router']
