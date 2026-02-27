from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.timezone import ensure_timezone
from app.db.session import get_session
from app.models.document import Document
from app.models.role import RoleName
from app.models.user import User
from app.schemas.university_registration import (
    PagedRegistrationRequestList,
    RegistrationRequestDetail,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.registration.queries import (
    get_registration_request_detail,
    list_registration_requests,
)
from app.services.registration.triage import (
    RegistrationTriageError,
    approve_request,
    claim_request,
    heartbeat_claim,
    reject_request,
    unclaim_request,
)

router = APIRouter(prefix='/super-admin/requests', tags=['super-admin-requests'])

SessionUser = Annotated[User, Depends(require_session_user)]


class ApproveRequestPayload(BaseModel):
    reason_code: str = Field(..., alias='reasonCode')
    custom_note: str | None = Field(None, alias='customNote')


class RejectRequestPayload(BaseModel):
    reason_code: str = Field(..., alias='reasonCode')
    custom_note: str | None = Field(None, alias='customNote')


class ListRequestsQueryParams(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra='forbid')

    status: Literal['submitted', 'in_review', 'completed'] | None = None
    decision: Literal['approved', 'rejected'] | None = None
    search: str | None = None
    page: int = Field(1, ge=1)
    page_size: int = Field(25, alias='pageSize', ge=1, le=100)
    requested_between: tuple[datetime | None, datetime | None] | None = Field(
        None, alias='requestedBetween'
    )
    decided_between: tuple[datetime | None, datetime | None] | None = Field(
        None, alias='decidedBetween'
    )

    @field_validator('requested_between', 'decided_between', mode='before')
    @classmethod
    def _parse_between(cls, value: object) -> tuple[datetime | None, datetime | None] | None:
        if value in (None, '', []):
            return None
        components: list[datetime | None] = []
        raw_items: list[object]
        if isinstance(value, (list, tuple)):
            raw_items = list(value)
        else:
            raw_items = [value]
        for item in raw_items[:2]:
            if item in (None, ''):
                components.append(None)
                continue
            parsed = datetime.fromisoformat(str(item))
            components.append(ensure_timezone(parsed))
        while len(components) < 2:
            components.append(None)
        return (components[0], components[1])


async def _ensure_super_admin(
    session: AsyncSession,
    user: User,
) -> bool:
    roles = await fetch_role_names(session, user.id)
    return RoleName.SUPER_ADMIN in roles


def _not_authorized_response(request_id: str | None) -> JSONResponse:
    return error_response(
        status_code=status.HTTP_403_FORBIDDEN,
        code='FORBIDDEN',
        message='You are not allowed to perform this action.',
        request_id=request_id,
    )


@router.get(
    '',
    summary='List university registration requests',
    response_model=PagedRegistrationRequestList,
)
async def list_requests(
    request: Request,
    user: SessionUser,
    params: Annotated[ListRequestsQueryParams, Depends()],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> PagedRegistrationRequestList | JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    if not await _ensure_super_admin(session, user):
        return _not_authorized_response(request_id)

    return await list_registration_requests(
        session,
        status_filter=params.status,
        decision_filter=params.decision,
        search=params.search,
        requested_between=params.requested_between,
        decided_between=params.decided_between,
        page=params.page,
        page_size=params.page_size,
    )


@router.get(
    '/{request_id}',
    summary='Retrieve registration request detail',
    response_model=RegistrationRequestDetail,
)
async def get_request_detail(
    request_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> RegistrationRequestDetail | JSONResponse:
    req_id = getattr(request.state, 'request_id', None)
    if not await _ensure_super_admin(session, user):
        return _not_authorized_response(req_id)

    detail = await get_registration_request_detail(session, request_id=request_id)
    if detail is None:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='REQUEST_NOT_FOUND',
            message='Registration request not found.',
            request_id=req_id,
        )
    return detail


@router.post('/{request_id}/claim', summary='Claim a registration request')
async def claim_registration_request(
    request_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    req_id = getattr(request.state, 'request_id', None)
    if not await _ensure_super_admin(session, user):
        return _not_authorized_response(req_id)

    try:
        result = await claim_request(
            session,
            request_id=request_id,
            actor_user_id=user.id,
            ip_address=request.client.host if request.client else '0.0.0.0',
        )
    except RegistrationTriageError as exc:
        return error_response(
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            request_id=req_id,
        )
    return JSONResponse(status_code=status.HTTP_200_OK, content=result)


@router.get(
    '/{request_id}/attachments/{document_id}/download',
    summary='Download an attachment for a registration request',
)
async def download_request_attachment(
    request_id: int,
    document_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
):
    req_id = getattr(request.state, 'request_id', None)
    if not await _ensure_super_admin(session, user):
        return _not_authorized_response(req_id)

    result = await session.execute(select(Document).where(Document.id == document_id))
    document = result.scalars().first()
    if document is None or document.request_id != request_id:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='DOCUMENT_NOT_FOUND',
            message='Attachment not found for this request.',
            request_id=req_id,
        )

    static_root = Path(__file__).resolve().parents[3] / 'static' / 'uploads'
    file_path = static_root / document.storage_path
    if not file_path.exists():
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='DOCUMENT_MISSING',
            message='Stored attachment file is missing.',
            request_id=req_id,
        )

    return FileResponse(
        path=str(file_path),
        media_type=document.mime_type,
        filename=document.original_filename,
        headers={'Cache-Control': 'no-store'},
    )


@router.post(
    '/{request_id}/claim/heartbeat',
    summary='Refresh claim heartbeat',
    response_class=Response,
    responses={status.HTTP_204_NO_CONTENT: {'description': 'Heartbeat recorded'}},
)
async def heartbeat_registration_request(
    request_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    req_id = getattr(request.state, 'request_id', None)
    if not await _ensure_super_admin(session, user):
        return _not_authorized_response(req_id)

    try:
        await heartbeat_claim(
            session,
            request_id=request_id,
            actor_user_id=user.id,
        )
    except RegistrationTriageError as exc:
        return error_response(
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            request_id=req_id,
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    '/{request_id}/unclaim',
    summary='Unclaim a registration request',
    response_class=Response,
    responses={status.HTTP_204_NO_CONTENT: {'description': 'Request unclaimed'}},
)
async def unclaim_registration_request(
    request_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    req_id = getattr(request.state, 'request_id', None)
    if not await _ensure_super_admin(session, user):
        return _not_authorized_response(req_id)

    try:
        await unclaim_request(
            session,
            request_id=request_id,
            actor_user_id=user.id,
            ip_address=request.client.host if request.client else '0.0.0.0',
        )
    except RegistrationTriageError as exc:
        return error_response(
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            request_id=req_id,
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    '/{request_id}/approve',
    summary='Approve a registration request',
)
async def approve_registration_request(
    request_id: int,
    payload: ApproveRequestPayload,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    req_id = getattr(request.state, 'request_id', None)
    if not await _ensure_super_admin(session, user):
        return _not_authorized_response(req_id)

    try:
        result = await approve_request(
            session,
            request_id=request_id,
            actor_user_id=user.id,
            reason_code=payload.reason_code,
            custom_note=payload.custom_note,
            ip_address=request.client.host if request.client else '0.0.0.0',
            request_trace_id=req_id,
        )
    except RegistrationTriageError as exc:
        return error_response(
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            request_id=req_id,
        )
    return JSONResponse(status_code=status.HTTP_200_OK, content=result)


@router.post(
    '/{request_id}/reject',
    summary='Reject a registration request',
)
async def reject_registration_request(
    request_id: int,
    payload: RejectRequestPayload,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    req_id = getattr(request.state, 'request_id', None)
    if not await _ensure_super_admin(session, user):
        return _not_authorized_response(req_id)

    try:
        result = await reject_request(
            session,
            request_id=request_id,
            actor_user_id=user.id,
            reason_code=payload.reason_code,
            custom_note=payload.custom_note,
            ip_address=request.client.host if request.client else '0.0.0.0',
            request_trace_id=req_id,
        )
    except RegistrationTriageError as exc:
        return error_response(
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            request_id=req_id,
        )
    return JSONResponse(status_code=status.HTTP_200_OK, content=result)
