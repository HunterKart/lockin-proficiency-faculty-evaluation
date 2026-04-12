from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.contact_inquiry import ContactInquiry
from app.models.role import RoleName
from app.models.user import User
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names

router = APIRouter(prefix='/tickets', tags=['tickets'])

SessionUser = Annotated[User, Depends(require_session_user)]


@router.get('/contact-inquiries', summary='List contact inquiries (platform admin only)')
async def list_contact_inquiries(
    request: Request,
    user: SessionUser,  # injected via Annotated/Depends
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)

    roles = await fetch_role_names(session, user.id)
    if RoleName.PLATFORM_ADMIN not in roles:
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to view tickets.',
            request_id=request_id,
        )

    result = await session.execute(
        select(ContactInquiry).order_by(ContactInquiry.created_at.desc())
    )
    rows = result.scalars().all()
    data = [
        {
            'id': row.id,
            'name': row.name,
            'email': row.email,
            'message': row.message,
            'createdAt': row.created_at.isoformat() if row.created_at else None,
        }
        for row in rows
    ]
    return JSONResponse(status_code=status.HTTP_200_OK, content={'items': data})
