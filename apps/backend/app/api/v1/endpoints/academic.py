from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.responses import error_response
from app.db.session import get_session
from app.models.academic import Modality, SchoolYear
from app.models.role import RoleName
from app.models.user import User
from app.schemas.academic import (
    AcademicModalitiesResponse,
    AcademicTermsResponse,
    ModalityRead,
    SchoolTermRead,
    SchoolYearRead,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names

router = APIRouter(prefix='/academic', tags=['Academic References'])

SessionUser = Annotated[User, Depends(require_session_user)]


async def _require_university_admin(
    *,
    request: Request,
    user: User,
    session: AsyncSession,
) -> Response | None:
    roles = await fetch_role_names(session, user.id)
    if RoleName.UNIVERSITY_ADMIN not in roles:
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to access academic references.',
            request_id=getattr(request.state, 'request_id', None),
        )
    return None


def _serialize_school_year(
    *,
    year: SchoolYear,
    user_university_id: int | None,
) -> SchoolYearRead:
    year_label = f'AY {year.year_start} - {year.year_end}'
    owned_by_tenant = year.university_id is not None and year.university_id == user_university_id
    terms = sorted(year.terms, key=lambda term: term.semester.value)
    return SchoolYearRead(
        id=year.id,
        year_start=year.year_start,
        year_end=year.year_end,
        label=year_label,
        is_active=bool(year.is_active),
        version=year.version,
        owned_by_tenant=owned_by_tenant,
        source='tenant' if owned_by_tenant else 'system',
        terms=[
            SchoolTermRead(
                id=term.id,
                semester=term.semester.value if hasattr(term.semester, 'value') else term.semester,
                label=str(term.semester),
            )
            for term in terms
        ],
    )


@router.get('/terms', response_model=AcademicTermsResponse)
async def list_school_terms(
    request: Request,
    user: SessionUser,
    include_inactive: bool = Query(False),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AcademicTermsResponse | Response:
    access_denied = await _require_university_admin(request=request, user=user, session=session)
    if access_denied is not None:
        return access_denied
    if user.university_id is None:
        return AcademicTermsResponse(data=[])

    stmt = (
        select(SchoolYear)
        .options(selectinload(SchoolYear.terms))
        .order_by(SchoolYear.year_start.desc(), SchoolYear.year_end.desc())
    )
    stmt = stmt.where(SchoolYear.university_id == user.university_id)
    if not include_inactive:
        stmt = stmt.where(SchoolYear.is_active.is_(True))

    result = await session.execute(stmt)
    years = result.scalars().unique().all()
    data: list[SchoolYearRead] = []
    for year in years:
        data.append(_serialize_school_year(year=year, user_university_id=user.university_id))
    return AcademicTermsResponse(data=data)


@router.get('/modalities', response_model=AcademicModalitiesResponse)
async def list_modalities(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AcademicModalitiesResponse | Response:
    access_denied = await _require_university_admin(request=request, user=user, session=session)
    if access_denied is not None:
        return access_denied

    stmt = select(Modality).order_by(Modality.id)
    result = await session.execute(stmt)
    modalities = result.scalars().all()
    return AcademicModalitiesResponse(
        data=[
            ModalityRead(
                id=modality.id,
                name=modality.name.value if hasattr(modality.name, 'value') else modality.name,
                label=str(modality.name),
            )
            for modality in modalities
        ]
    )
