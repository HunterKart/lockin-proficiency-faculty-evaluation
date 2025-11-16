from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.evaluations import IntendedEvaluator, TemplateStatus
from app.models.role import RoleName
from app.models.user import User
from app.schemas.evaluations.templates import (
    PaginationMeta,
    TemplateArchiveRequest,
    TemplateAssignedCounts,
    TemplateCreateRequest,
    TemplatePage,
    TemplateRead,
    TemplateSummary,
    TemplateUpdateRequest,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.evaluations import TemplatesService, build_evaluation_services
from app.services.evaluations.templates import (
    TemplateArchiveConfirmationError,
    TemplateListResult,
    TemplateLockedError,
    TemplateNotFoundError,
    TemplateSummaryRow,
    TemplateValidationError,
    TemplateVersionConflict,
)

router = APIRouter(prefix='/templates', tags=['Evaluation Templates'])

SessionUser = Annotated[User, Depends(require_session_user)]


def get_templates_service(session: AsyncSession = Depends(get_session)) -> TemplatesService:  # noqa: B008
    services = build_evaluation_services(session=session)
    return services.templates


def _to_summary(row: TemplateSummaryRow) -> TemplateSummary:
    counts = TemplateAssignedCounts(
        active=row.active_assignments,
        scheduled=row.scheduled_assignments,
    )
    return TemplateSummary.model_validate(
        {
            'id': row.template.id,
            'code': row.template.code,
            'name': row.template.name,
            'intended_evaluator': row.template.intended_evaluator,
            'status': row.template.status,
            'likert_scale': row.template.likert_scale,
            'version': row.template.version,
            'created_at': row.template.created_at,
            'updated_at': row.template.updated_at,
            'assigned_counts': counts,
        }
    )


async def _ensure_admin_access(
    *,
    request: Request,
    user: User,
    service: TemplatesService,
):
    roles = await fetch_role_names(service.session, user.id)
    if RoleName.UNIVERSITY_ADMIN not in roles and RoleName.SUPER_ADMIN not in roles:
        request_id = getattr(request.state, 'request_id', None)
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to manage evaluation templates.',
            request_id=request_id,
        )
    return None


@router.get('', response_model=TemplatePage)
async def list_templates(
    request: Request,
    user: SessionUser,
    status_filter: Annotated[str, Query(alias='status')] = 'all',
    intended_evaluator: Annotated[
        IntendedEvaluator | None, Query(alias='intended_evaluator')
    ] = None,
    q: Annotated[str | None, Query(max_length=120)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=10, le=100)] = 25,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplatePage | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied

    request_id = getattr(request.state, 'request_id', None)
    status_value: TemplateStatus | None = None
    if status_filter and status_filter != 'all':
        try:
            status_value = TemplateStatus(status_filter)
        except ValueError:
            return error_response(
                status_code=status.HTTP_400_BAD_REQUEST,
                code='TEMPLATE_FILTER_INVALID',
                message='Invalid template status filter.',
                request_id=request_id,
            )

    result: TemplateListResult = await service.list_templates(
        university_id=user.university_id,
        status_filter=status_value,
        intended=intended_evaluator,
        search=q,
        page=page,
        page_size=page_size,
    )
    pagination = PaginationMeta(
        page=result.pagination.page,
        page_size=result.pagination.page_size,
        total_items=result.pagination.total_items,
        total_pages=result.pagination.total_pages,
    )
    return TemplatePage(
        data=[_to_summary(row) for row in result.items],
        pagination=pagination,
    )


@router.post('', response_model=TemplateRead, status_code=status.HTTP_201_CREATED)
async def create_template(
    request: Request,
    user: SessionUser,
    payload: TemplateCreateRequest,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplateRead | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        template = await service.create_template(
            university_id=user.university_id,
            user_id=user.id,
            payload=payload,
        )
    except TemplateValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='TEMPLATE_VALIDATION_ERROR',
            message=str(exc),
            request_id=request_id,
        )

    return TemplateRead.model_validate(template)


@router.get('/{template_id}', response_model=TemplateRead)
async def get_template(
    request: Request,
    user: SessionUser,
    template_id: int,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplateRead | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        template = await service.get_template(
            university_id=user.university_id, template_id=template_id
        )
    except TemplateNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='Template not found.',
            request_id=request_id,
        )
    return TemplateRead.model_validate(template)


@router.put('/{template_id}', response_model=TemplateRead)
async def update_template(
    request: Request,
    user: SessionUser,
    template_id: int,
    payload: TemplateUpdateRequest,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplateRead | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        template = await service.update_template(
            university_id=user.university_id,
            template_id=template_id,
            user_id=user.id,
            payload=payload,
        )
    except TemplateNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='Template not found.',
            request_id=request_id,
        )
    except TemplateVersionConflict:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_VERSION_CONFLICT',
            message='Another admin updated this template. Please refresh.',
            request_id=request_id,
        )
    except TemplateLockedError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_LOCKED',
            message=str(exc),
            request_id=request_id,
        )
    except TemplateValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='TEMPLATE_VALIDATION_ERROR',
            message=str(exc),
            request_id=request_id,
        )
    return TemplateRead.model_validate(template)


@router.delete('/{template_id}', status_code=status.HTTP_204_NO_CONTENT)
async def archive_template(
    request: Request,
    user: SessionUser,
    template_id: int,
    payload: TemplateArchiveRequest,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        await service.archive_template(
            university_id=user.university_id,
            template_id=template_id,
            user_id=user.id,
            payload=payload,
        )
    except TemplateNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='Template not found.',
            request_id=request_id,
        )
    except TemplateArchiveConfirmationError as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='TEMPLATE_ARCHIVE_CONFIRMATION_INVALID',
            message=f"Type '{exc.expected_phrase}' to archive this template.",
            request_id=request_id,
        )
    except TemplateLockedError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_LOCKED',
            message=str(exc),
            request_id=request_id,
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post('/{template_id}/unarchive', status_code=status.HTTP_204_NO_CONTENT)
async def unarchive_template(
    request: Request,
    user: SessionUser,
    template_id: int,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        await service.unarchive_template(
            university_id=user.university_id,
            template_id=template_id,
            user_id=user.id,
        )
    except TemplateNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='Template not found.',
            request_id=request_id,
        )
    except TemplateLockedError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_LOCKED',
            message=str(exc),
            request_id=request_id,
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
