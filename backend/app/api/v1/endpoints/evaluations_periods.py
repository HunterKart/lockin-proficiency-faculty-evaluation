from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.evaluations import EvaluationPeriodTemplate, PeriodState
from app.models.role import RoleName
from app.models.user import User
from app.schemas.evaluations.assignments import (
    PaginationMeta,
    PeriodCreateRequest,
    PeriodPage,
    PeriodRead,
    PeriodSummary,
    PeriodSummarySnapshot,
    PeriodTemplateAssignmentRead,
    PeriodUpdateRequest,
    PeriodWindowMeta,
    TemplateUsage,
    TemplateUsagePeriod,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.evaluations import AssignmentsService, build_evaluation_services
from app.services.evaluations.assignments import (
    PeriodError,
    PeriodNotFoundError,
    PeriodOverlapError,
    PeriodStateError,
    PeriodWindowError,
    TemplateAssignmentError,
    TemplateMismatchError,
)
from app.services.evaluations.template_usage import TemplateUsageResult
from app.services.evaluations.templates import TemplateNotFoundError
from app.services.evaluations.utils import build_period_labels

router = APIRouter()
periods_router = APIRouter(prefix='/periods', tags=['Evaluation Periods'])
templates_router = APIRouter(prefix='/templates', tags=['Evaluation Templates'])

SessionUser = Annotated[User, Depends(require_session_user)]


def get_assignments_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AssignmentsService:
    services = build_evaluation_services(session=session)
    return services.periods


async def _ensure_admin_access(
    *,
    request: Request,
    user: User,
    service: AssignmentsService,
):
    roles = await fetch_role_names(service.session, user.id)
    if RoleName.UNIVERSITY_ADMIN not in roles and RoleName.SUPER_ADMIN not in roles:
        request_id = getattr(request.state, 'request_id', None)
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to manage evaluation periods.',
            request_id=request_id,
        )
    return None


def _assignment_warnings(assignment: EvaluationPeriodTemplate) -> list[str]:
    warnings: list[str] = []
    if (
        assignment.template is not None
        and assignment.template.intended_evaluator != assignment.evaluator_role
    ):
        warnings.append('Template intended evaluator differs from assigned role.')
    return warnings


def _to_assignment_read(assignment: EvaluationPeriodTemplate) -> PeriodTemplateAssignmentRead:
    return PeriodTemplateAssignmentRead.model_validate(
        {
            'role': assignment.evaluator_role,
            'template_id': assignment.template_id,
            'template_name': assignment.template.name if assignment.template else None,
            'intended_evaluator': (
                assignment.template.intended_evaluator if assignment.template else None
            ),
            'state': assignment.assigned_state,
            'warnings': _assignment_warnings(assignment),
        }
    )


def _parse_snapshot(raw: dict | None) -> PeriodSummarySnapshot | None:
    if not raw:
        return None
    try:
        return PeriodSummarySnapshot.model_validate(raw)
    except ValidationError:
        return None


def _to_period_summary(period) -> PeriodSummary:
    snapshot = _parse_snapshot(period.summary_snapshot)
    assignments = [_to_assignment_read(item) for item in period.assignments]
    if snapshot:
        term_label = snapshot.term_label
        modality_label = snapshot.modality_label
    else:
        term_label, modality_label = build_period_labels(
            term=getattr(period, 'term', None),
            modality=getattr(period, 'modality', None),
            fallback_term_id=period.term_id,
        )
    return PeriodSummary(
        id=period.id,
        term_id=period.term_id,
        term_label=term_label,
        modality_id=period.modality_id,
        modality_label=modality_label,
        assessment_period=period.assessment_period,
        state=period.state,
        start_at=period.start_at,
        end_at=period.end_at,
        template_assignments=assignments,
        summary_snapshot=snapshot,
    )


def _to_period_read(period) -> PeriodRead:
    summary = _to_period_summary(period)
    return PeriodRead.model_validate(summary.model_dump())


def _to_usage_response(result: TemplateUsageResult) -> TemplateUsage:
    periods = [
        TemplateUsagePeriod(
            period_id=row.period_id,
            term_label=row.term_label,
            modality_label=row.modality_label,
            modality_id=row.modality_id,
            assessment_period=row.assessment_period,
            state=row.state,
            evaluator_role=row.evaluator_role,
            start_at=row.start_at,
            end_at=row.end_at,
        )
        for row in result.periods
    ]
    return TemplateUsage(
        template_id=result.template_id,
        active_count=result.active_count,
        scheduled_count=result.scheduled_count,
        periods=periods,
    )


@periods_router.get('/meta', response_model=PeriodWindowMeta)
async def get_period_meta(
    request: Request,
    user: SessionUser,
    service: AssignmentsService = Depends(get_assignments_service),  # noqa: B008
) -> PeriodWindowMeta | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied

    return PeriodWindowMeta(
        min_window_days=service.settings.evaluation_min_window_days,
        max_window_days=service.settings.evaluation_max_window_days,
        max_start_lead_days=service.settings.evaluation_max_start_lead_days,
    )


@periods_router.get('', response_model=PeriodPage)
async def list_periods(
    request: Request,
    user: SessionUser,
    state: Annotated[str | None, Query()] = None,
    term_id: Annotated[int | None, Query()] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=10, le=100)] = 20,
    service: AssignmentsService = Depends(get_assignments_service),  # noqa: B008
) -> PeriodPage | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied

    state_filter: PeriodState | None = None
    if state:
        try:
            state_filter = PeriodState(state)
        except ValueError:
            return error_response(
                status_code=status.HTTP_400_BAD_REQUEST,
                code='PERIOD_FILTER_INVALID',
                message='Invalid period state filter.',
                request_id=getattr(request.state, 'request_id', None),
            )

    result = await service.list_periods(
        university_id=user.university_id,
        state=state_filter,
        term_id=term_id,
        page=page,
        page_size=page_size,
    )
    pagination = PaginationMeta(
        page=result.pagination.page,
        page_size=result.pagination.page_size,
        total_items=result.pagination.total_items,
        total_pages=result.pagination.total_pages,
    )
    summaries = [_to_period_summary(period) for period in result.periods]
    return PeriodPage(data=summaries, pagination=pagination)


@periods_router.post('', response_model=PeriodRead, status_code=status.HTTP_201_CREATED)
async def create_period(
    request: Request,
    user: SessionUser,
    payload: PeriodCreateRequest,
    service: AssignmentsService = Depends(get_assignments_service),  # noqa: B008
) -> PeriodRead | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    try:
        period = await service.create_period(
            university_id=user.university_id,
            user_id=user.id,
            payload=payload,
        )
    except PeriodWindowError as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='PERIOD_WINDOW_INVALID',
            message=str(exc),
            request_id=getattr(request.state, 'request_id', None),
        )
    except PeriodOverlapError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='PERIOD_WINDOW_OVERLAP',
            message=str(exc),
            request_id=getattr(request.state, 'request_id', None),
        )
    except TemplateMismatchError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_ROLE_MISMATCH',
            message=str(exc),
            request_id=getattr(request.state, 'request_id', None),
        )
    except (TemplateAssignmentError, TemplateNotFoundError) as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='TEMPLATE_ASSIGNMENT_INVALID',
            message=str(exc),
            request_id=getattr(request.state, 'request_id', None),
        )
    except PeriodError as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='PERIOD_CONFIGURATION_INVALID',
            message=str(exc),
            request_id=getattr(request.state, 'request_id', None),
        )

    return _to_period_read(period)


@periods_router.get('/{period_id}', response_model=PeriodRead)
async def get_period(
    request: Request,
    user: SessionUser,
    period_id: int,
    service: AssignmentsService = Depends(get_assignments_service),  # noqa: B008
) -> PeriodRead | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    try:
        period = await service.get_period(university_id=user.university_id, period_id=period_id)
    except PeriodNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='PERIOD_NOT_FOUND',
            message='Evaluation period not found.',
            request_id=getattr(request.state, 'request_id', None),
        )
    return _to_period_read(period)


@periods_router.patch('/{period_id}', response_model=PeriodRead)
async def update_period(
    request: Request,
    user: SessionUser,
    period_id: int,
    payload: PeriodUpdateRequest,
    service: AssignmentsService = Depends(get_assignments_service),  # noqa: B008
) -> PeriodRead | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    try:
        period = await service.update_period(
            university_id=user.university_id,
            user_id=user.id,
            period_id=period_id,
            payload=payload,
        )
    except PeriodNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='PERIOD_NOT_FOUND',
            message='Evaluation period not found.',
            request_id=getattr(request.state, 'request_id', None),
        )
    except PeriodStateError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='PERIOD_STATE_INVALID',
            message=str(exc),
            request_id=getattr(request.state, 'request_id', None),
        )
    except PeriodWindowError as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='PERIOD_WINDOW_INVALID',
            message=str(exc),
            request_id=getattr(request.state, 'request_id', None),
        )
    except PeriodOverlapError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='PERIOD_WINDOW_OVERLAP',
            message=str(exc),
            request_id=getattr(request.state, 'request_id', None),
        )
    except TemplateMismatchError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_ROLE_MISMATCH',
            message=str(exc),
            request_id=getattr(request.state, 'request_id', None),
        )
    except (TemplateAssignmentError, TemplateNotFoundError) as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='TEMPLATE_ASSIGNMENT_INVALID',
            message=str(exc),
            request_id=getattr(request.state, 'request_id', None),
        )
    except PeriodError as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='PERIOD_CONFIGURATION_INVALID',
            message=str(exc),
            request_id=getattr(request.state, 'request_id', None),
        )

    return _to_period_read(period)


@periods_router.delete('/{period_id}', status_code=status.HTTP_204_NO_CONTENT)
async def cancel_period(
    request: Request,
    user: SessionUser,
    period_id: int,
    service: AssignmentsService = Depends(get_assignments_service),  # noqa: B008
) -> Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    try:
        await service.cancel_period(university_id=user.university_id, period_id=period_id)
    except PeriodNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='PERIOD_NOT_FOUND',
            message='Evaluation period not found.',
            request_id=getattr(request.state, 'request_id', None),
        )
    except PeriodStateError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='PERIOD_STATE_INVALID',
            message=str(exc),
            request_id=getattr(request.state, 'request_id', None),
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@templates_router.get('/{template_id}/usage', response_model=TemplateUsage)
async def template_usage(
    request: Request,
    user: SessionUser,
    template_id: int,
    service: AssignmentsService = Depends(get_assignments_service),  # noqa: B008
) -> TemplateUsage | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    try:
        usage = await service.get_template_usage(
            university_id=user.university_id,
            template_id=template_id,
        )
    except TemplateNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='Template not found.',
            request_id=getattr(request.state, 'request_id', None),
        )
    return _to_usage_response(usage)


router.include_router(periods_router)
router.include_router(templates_router)

__all__ = ['router']
