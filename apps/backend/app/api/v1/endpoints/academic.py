from __future__ import annotations

import math
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.responses import error_response
from app.db.session import get_session
from app.models.academic import Modality, SchoolTerm, SchoolYear, TermSemester
from app.models.role import RoleName
from app.models.user import User
from app.schemas.academic import (
    AcademicModalitiesResponse,
    AcademicPaginationMeta,
    AcademicSchoolYearsResponse,
    AcademicTermsResponse,
    ModalityRead,
    SchoolTermRead,
    SchoolYearCreateRequest,
    SchoolYearRead,
    SchoolYearUpdateRequest,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names

router = APIRouter(prefix='/academic', tags=['Academic References'])

SessionUser = Annotated[User, Depends(require_session_user)]


async def _require_admin(
    *,
    request: Request,
    user: User,
    session: AsyncSession,
) -> Response | None:
    roles = await fetch_role_names(session, user.id)
    if RoleName.UNIVERSITY_ADMIN not in roles and RoleName.SUPER_ADMIN not in roles:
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
    access_denied = await _require_admin(request=request, user=user, session=session)
    if access_denied is not None:
        return access_denied

    stmt = (
        select(SchoolYear)
        .options(selectinload(SchoolYear.terms))
        .order_by(SchoolYear.year_start.desc(), SchoolYear.year_end.desc())
    )
    visibility_filter = or_(
        SchoolYear.university_id.is_(None),
        SchoolYear.university_id == user.university_id,
    )
    stmt = stmt.where(visibility_filter)
    if not include_inactive:
        stmt = stmt.where(SchoolYear.is_active.is_(True))

    result = await session.execute(stmt)
    years = result.scalars().unique().all()
    data: list[SchoolYearRead] = []
    for year in years:
        data.append(_serialize_school_year(year=year, user_university_id=user.university_id))
    return AcademicTermsResponse(data=data)


def _current_year() -> int:
    return date.today().year


def _is_past_year(year_start: int) -> bool:
    return year_start <= _current_year() - 2


def _is_present_or_future_year(year_start: int) -> bool:
    return year_start >= _current_year() - 1


@router.get('/school-years', response_model=AcademicSchoolYearsResponse)
async def list_school_years(
    request: Request,
    user: SessionUser,
    status_filter: Literal['active', 'inactive', 'all'] = Query('active', alias='status'),
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(alias='pageSize', ge=1, le=100)] = 25,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AcademicSchoolYearsResponse | Response:
    access_denied = await _require_admin(request=request, user=user, session=session)
    if access_denied is not None:
        return access_denied

    stmt = (
        select(SchoolYear)
        .options(selectinload(SchoolYear.terms))
        .where(
            or_(
                SchoolYear.university_id.is_(None),
                SchoolYear.university_id == user.university_id,
            )
        )
        .order_by(SchoolYear.year_start.desc(), SchoolYear.year_end.desc())
    )
    if status_filter == 'active':
        stmt = stmt.where(SchoolYear.is_active.is_(True))
    elif status_filter == 'inactive':
        stmt = stmt.where(SchoolYear.is_active.is_(False))

    years = (await session.execute(stmt)).scalars().unique().all()
    total_items = len(years)
    total_pages = math.ceil(total_items / page_size) if total_items > 0 else 0
    start = (page - 1) * page_size
    paged_years = years[start : start + page_size]

    paged_data = [
        _serialize_school_year(year=year, user_university_id=user.university_id)
        for year in paged_years
    ]
    return AcademicSchoolYearsResponse(
        data=paged_data,
        pagination=AcademicPaginationMeta(
            page=page,
            page_size=page_size,
            total_items=total_items,
            total_pages=total_pages,
        ),
    )


@router.post('/school-years', response_model=SchoolYearRead, status_code=status.HTTP_201_CREATED)
async def create_school_year(
    request: Request,
    user: SessionUser,
    payload: SchoolYearCreateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SchoolYearRead | Response:
    access_denied = await _require_admin(request=request, user=user, session=session)
    if access_denied is not None:
        return access_denied
    if user.university_id is None:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='SCHOOL_YEAR_UNIVERSITY_REQUIRED',
            message='Only tenant admins can create school years.',
            request_id=getattr(request.state, 'request_id', None),
        )

    if payload.year_start < 1990 or payload.year_start > date.today().year + 5:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='SCHOOL_YEAR_RANGE_INVALID',
            message='Year start must be between 1990 and five years ahead of the current year.',
            request_id=getattr(request.state, 'request_id', None),
        )

    existing = await session.scalar(
        select(SchoolYear).where(
            SchoolYear.university_id == user.university_id,
            SchoolYear.year_start == payload.year_start,
            SchoolYear.year_end == payload.year_start + 1,
        )
    )
    if existing:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='SCHOOL_YEAR_DUPLICATE',
            message='A school year with the same range already exists.',
            request_id=getattr(request.state, 'request_id', None),
        )

    effective_active = payload.is_active and not _is_past_year(payload.year_start)

    record = SchoolYear(
        university_id=user.university_id,
        year_start=payload.year_start,
        year_end=payload.year_start + 1,
        is_active=effective_active,
    )
    session.add(record)
    await session.flush()

    for semester in TermSemester:
        session.add(
            SchoolTerm(
                school_year_id=record.id,
                university_id=user.university_id,
                semester=semester,
            )
        )

    await session.commit()
    await session.refresh(record)
    await session.refresh(record, attribute_names=['terms'])
    return _serialize_school_year(year=record, user_university_id=user.university_id)


@router.patch('/school-years/{school_year_id}', response_model=SchoolYearRead)
async def retire_school_year(
    request: Request,
    user: SessionUser,
    school_year_id: int,
    payload: SchoolYearUpdateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SchoolYearRead | Response:
    access_denied = await _require_admin(request=request, user=user, session=session)
    if access_denied is not None:
        return access_denied

    year = await session.get(SchoolYear, school_year_id)
    if year is None:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='SCHOOL_YEAR_NOT_FOUND',
            message='School year not found.',
            request_id=getattr(request.state, 'request_id', None),
        )
    if year.university_id != user.university_id:
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='SCHOOL_YEAR_FORBIDDEN',
            message='You can only edit school years that belong to your university.',
            request_id=getattr(request.state, 'request_id', None),
        )
    if payload.is_active == year.is_active:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='SCHOOL_YEAR_INVALID_PATCH',
            message='No changes were requested.',
            request_id=getattr(request.state, 'request_id', None),
        )

    if payload.is_active:
        if not _is_present_or_future_year(year.year_start):
            return error_response(
                status_code=status.HTTP_400_BAD_REQUEST,
                code='SCHOOL_YEAR_PAST',
                message='Past school years cannot be reactivated.',
                request_id=getattr(request.state, 'request_id', None),
            )
        year.is_active = True
    else:
        if not year.is_active:
            return error_response(
                status_code=status.HTTP_409_CONFLICT,
                code='SCHOOL_YEAR_INACTIVE',
                message='Inactive school years cannot be edited.',
                request_id=getattr(request.state, 'request_id', None),
            )
        year.is_active = False
    await session.commit()
    await session.refresh(year)
    await session.refresh(year, attribute_names=['terms'])
    return _serialize_school_year(year=year, user_university_id=user.university_id)


@router.get('/modalities', response_model=AcademicModalitiesResponse)
async def list_modalities(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AcademicModalitiesResponse | Response:
    access_denied = await _require_admin(request=request, user=user, session=session)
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
