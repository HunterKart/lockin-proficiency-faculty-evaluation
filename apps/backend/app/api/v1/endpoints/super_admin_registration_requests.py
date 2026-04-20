from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import FileResponse, JSONResponse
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
    archive_requests,
    claim_request,
    heartbeat_claim,
    mark_request_pending_contract,
    reject_request,
    resend_approval_email,
    unclaim_request,
)

router = APIRouter(prefix='/super-admin/requests', tags=['super-admin-requests'])

SessionUser = Annotated[User, Depends(require_session_user)]


class ApproveRequestPayload(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra='forbid')

    reason_code: str | None = Field(None, alias='reasonCode')
    custom_note: str | None = Field(None, alias='customNote')
    moa_confirmed: bool | None = Field(None, alias='moaConfirmed')


class RejectRequestPayload(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra='forbid')

    reason_code: str | None = Field(None, alias='reasonCode')
    custom_note: str | None = Field(None, alias='customNote')
    reason: str | None = None


class ListRequestsQueryParams(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra='forbid')

    status: (
        Literal[
            'pending_review',
            'pending_contract',
            'approved',
            'rejected',
            'archived',
            'in_review',
        ]
        | None
    ) = None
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


class BulkArchiveRequestsPayload(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra='forbid')

    request_ids: list[int] = Field(..., alias='requestIds', min_length=1, max_length=100)


class BulkArchiveSkippedItem(BaseModel):
    id: int
    reason: str


class BulkArchiveRequestsResponse(BaseModel):
    archived: list[int] = Field(default_factory=list)
    skipped: list[BulkArchiveSkippedItem] = Field(default_factory=list)


async def _ensure_super_admin(
    session: AsyncSession,
    user: User,
) -> bool:
    roles = await fetch_role_names(session, user.id)
    return RoleName.PLATFORM_ADMIN in roles


def _not_authorized_response(request_id: str | None) -> JSONResponse:
    return error_response(
        status_code=status.HTTP_403_FORBIDDEN,
        code='FORBIDDEN',
        message='You are not allowed to perform this action.',
        request_id=request_id,
    )


def _clean_text(value: str | None) -> str | None:
    trimmed = (value or '').strip()
    return trimmed or None


def _resolve_approve_reason(
    payload: ApproveRequestPayload,
) -> tuple[str | None, str | None]:
    reason_code = _clean_text(payload.reason_code)
    custom_note = _clean_text(payload.custom_note)
    if reason_code:
        return reason_code, custom_note
    if payload.moa_confirmed is True:
        return 'legacy_moa_confirmed', custom_note or 'MOA confirmed by Platform Admin.'
    return None, custom_note


def _resolve_reject_reason(
    payload: RejectRequestPayload,
) -> tuple[str | None, str | None]:
    reason_code = _clean_text(payload.reason_code)
    custom_note = _clean_text(payload.custom_note)
    if reason_code:
        return reason_code, custom_note
    legacy_reason = _clean_text(payload.reason)
    if legacy_reason:
        return 'other', legacy_reason
    return None, custom_note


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
        actor_user_id=user.id,
        status_filter=params.status,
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

    detail = await get_registration_request_detail(
        session,
        request_id=request_id,
        actor_user_id=user.id,
    )
    if detail is None:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='REQUEST_NOT_FOUND',
            message='Registration request not found.',
            request_id=req_id,
        )
    return detail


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


@router.post('/{request_id}/pending-contract', summary='Move request to pending contract')
async def move_request_to_pending_contract(
    request_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    req_id = getattr(request.state, 'request_id', None)
    if not await _ensure_super_admin(session, user):
        return _not_authorized_response(req_id)

    try:
        result = await mark_request_pending_contract(
            session,
            request_id=request_id,
            actor_user_id=user.id,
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
    '/archive/bulk',
    summary='Archive registration requests in bulk',
    response_model=BulkArchiveRequestsResponse,
)
async def bulk_archive_registration_requests(
    payload: BulkArchiveRequestsPayload,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> BulkArchiveRequestsResponse | JSONResponse:
    req_id = getattr(request.state, 'request_id', None)
    if not await _ensure_super_admin(session, user):
        return _not_authorized_response(req_id)

    try:
        result = await archive_requests(
            session,
            request_ids=payload.request_ids,
            actor_user_id=user.id,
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
    return BulkArchiveRequestsResponse(**result)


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


@router.post('/{request_id}/claim/heartbeat', summary='Keep registration request claim alive')
async def heartbeat_registration_claim(
    request_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    req_id = getattr(request.state, 'request_id', None)
    if not await _ensure_super_admin(session, user):
        return _not_authorized_response(req_id)

    try:
        result = await heartbeat_claim(
            session,
            request_id=request_id,
            actor_user_id=user.id,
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


@router.post('/{request_id}/unclaim', summary='Unclaim a registration request')
async def unclaim_registration_request(
    request_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    req_id = getattr(request.state, 'request_id', None)
    if not await _ensure_super_admin(session, user):
        return _not_authorized_response(req_id)

    try:
        result = await unclaim_request(
            session,
            request_id=request_id,
            actor_user_id=user.id,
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

    reason_code, custom_note = _resolve_approve_reason(payload)

    try:
        result = await approve_request(
            session,
            request_id=request_id,
            actor_user_id=user.id,
            reason_code=reason_code,
            custom_note=custom_note,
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

    reason_code, custom_note = _resolve_reject_reason(payload)

    try:
        result = await reject_request(
            session,
            request_id=request_id,
            actor_user_id=user.id,
            reason_code=reason_code,
            custom_note=custom_note,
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
    '/{request_id}/resend-verification',
    summary='Resend an approval verification email',
)
async def resend_registration_verification(
    request_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    req_id = getattr(request.state, 'request_id', None)
    if not await _ensure_super_admin(session, user):
        return _not_authorized_response(req_id)

    try:
        result = await resend_approval_email(
            session,
            request_id=request_id,
            actor_user_id=user.id,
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
