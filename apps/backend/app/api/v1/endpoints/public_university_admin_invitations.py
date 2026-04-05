from __future__ import annotations

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.schemas.super_admin_university_directory import (
    UniversityAdminInvitationCompleteRequest,
    UniversityAdminInvitationStatusResponse,
)
from app.services.auth.cookie import (
    apply_no_store_headers,
    expire_refresh_cookie,
    set_auth_cookie,
    set_refresh_cookie,
)
from app.services.auth.session_store import AuthSessionStore, get_session_store
from app.services.university_directory import (
    UniversityDirectoryError,
    complete_university_admin_invitation,
    get_university_admin_invitation_status,
)

router = APIRouter(prefix='/public', tags=['public-university-admin-invitations'])


def _error_response(exc: UniversityDirectoryError, request_id: str | None) -> JSONResponse:
    return error_response(
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
        request_id=request_id,
    )


@router.get(
    '/university-admin-invitations/{token_id}',
    response_model=UniversityAdminInvitationStatusResponse,
    summary='Get university admin invitation status',
)
async def get_invitation_status(
    token_id: str,
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversityAdminInvitationStatusResponse | JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        payload = await get_university_admin_invitation_status(session, token_id=token_id)
        return UniversityAdminInvitationStatusResponse(**payload)
    except UniversityDirectoryError as exc:
        return _error_response(exc, request_id)


@router.post(
    '/university-admin-invitations/{token_id}/complete',
    summary='Complete university admin invitation',
)
async def complete_invitation(
    token_id: str,
    request: Request,
    session_store: AuthSessionStore = Depends(get_session_store),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        body = await request.json()
        payload = UniversityAdminInvitationCompleteRequest.model_validate(body)
    except ValidationError:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='INVITATION_PAYLOAD_INVALID',
            message='We could not read your invitation completion request.',
            request_id=request_id,
        )
    except ValueError:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='INVITATION_PAYLOAD_INVALID',
            message='We could not read your invitation completion request.',
            request_id=request_id,
        )

    try:
        result = await complete_university_admin_invitation(
            session,
            token_id=token_id,
            password=payload.password,
            password_confirmation=payload.password_confirmation,
            pin=payload.pin,
            pin_confirmation=payload.pin_confirmation,
            ip_address=request.client.host if request.client else '0.0.0.0',
            request_trace_id=request_id,
            session_store=session_store,
        )
    except UniversityDirectoryError as exc:
        return _error_response(exc, request_id)

    response = JSONResponse(
        status_code=status.HTTP_200_OK,
        content={
            'redirectPath': result['redirectPath'],
            'tenantId': result['tenantId'],
        },
    )
    set_auth_cookie(response, result['sessionToken'], max_age=None)
    if result.get('refreshToken'):
        set_refresh_cookie(response, result['refreshToken'], expires_at=None, max_age=None)
    else:
        expire_refresh_cookie(response)
    apply_no_store_headers(response)
    return response
