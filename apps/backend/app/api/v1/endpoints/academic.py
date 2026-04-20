from __future__ import annotations

import math
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy import String, and_, case, cast, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.responses import error_response
from app.core import timezone
from app.db.session import get_session
from app.models.academic import (
    Modality,
    SchoolTerm,
    SchoolYear,
    SubjectOffering,
    TermSemester,
)
from app.models.evaluations import EvaluationPeriod
from app.models.role import RoleName
from app.models.user import User
from app.schemas.academic import (
    AcademicModalitiesResponse,
    AcademicSchoolYearsResponse,
    AcademicTermsResponse,
    ModalityRead,
    SchoolTermRead,
    SchoolYearCreateRequest,
    SchoolYearCreateValidationResponse,
    SchoolYearPagination,
    SchoolYearRead,
    SchoolYearTermsEditState,
    SchoolYearTermsUpdateRequest,
    SchoolYearUpdateRequest,
)
from app.services.academic_school_years import ensure_current_school_year_exists
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.enrollment_listing import EnrollmentListingSyncService

router = APIRouter(prefix='/academic', tags=['Academic References'])

SessionUser = Annotated[User, Depends(require_session_user)]
TERM_SEMESTER_ORDER = {semester: index for index, semester in enumerate(TermSemester)}
LOCKED_TERM_REASON = 'This term already has linked records and cannot be removed.'
SCHOOL_YEAR_DUPLICATE_MESSAGE = 'This school year already exists for your university.'
SCHOOL_YEAR_IN_USE_MESSAGE = (
    'This school year already has linked evaluation data and cannot be retired.'
)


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
    current_year: int,
    linked_school_year_ids: set[int] | None = None,
) -> SchoolYearRead:
    year_label = f'AY {year.year_start} - {year.year_end}'
    owned_by_tenant = year.university_id is not None and year.university_id == user_university_id
    is_active = _is_school_year_active(year=year, current_year=current_year)
    can_retire = is_active and year.id not in (linked_school_year_ids or set())
    terms = sorted(
        year.terms,
        key=lambda term: TERM_SEMESTER_ORDER[_resolve_term_semester(term.semester)],
    )
    return SchoolYearRead(
        id=year.id,
        year_start=year.year_start,
        year_end=year.year_end,
        label=year_label,
        is_active=is_active,
        can_retire=can_retire,
        retire_lock_message=SCHOOL_YEAR_IN_USE_MESSAGE if is_active and not can_retire else None,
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


def _sort_term_semesters(terms: list[TermSemester]) -> list[TermSemester]:
    return sorted(terms, key=lambda semester: TERM_SEMESTER_ORDER[semester])


def _resolve_term_semester(value: TermSemester | str) -> TermSemester:
    return value if isinstance(value, TermSemester) else TermSemester(value)


def _current_school_year_reference_year() -> int:
    return timezone.now().year


def _is_school_year_past(
    *, year: SchoolYear | None = None, year_end: int | None = None, current_year: int
) -> bool:
    resolved_year_end = year.year_end if year is not None else year_end
    if resolved_year_end is None:
        raise ValueError('year_end is required to determine past school-year state.')
    return resolved_year_end < current_year


def _is_school_year_active(*, year: SchoolYear, current_year: int) -> bool:
    return bool(year.is_active) and not _is_school_year_past(year=year, current_year=current_year)


async def _load_school_year(
    *,
    session: AsyncSession,
    school_year_id: int,
    university_id: int | None,
) -> SchoolYear | None:
    result = await session.execute(
        select(SchoolYear)
        .options(selectinload(SchoolYear.terms))
        .where(
            SchoolYear.id == school_year_id,
            SchoolYear.university_id == university_id,
        )
    )
    return result.scalars().unique().one_or_none()


async def _resolve_locked_school_year_terms(
    *,
    session: AsyncSession,
    school_year: SchoolYear,
) -> set[TermSemester]:
    existing_terms = {_resolve_term_semester(term.semester): term.id for term in school_year.terms}
    if not existing_terms:
        return set()

    term_ids = list(existing_terms.values())
    period_term_ids = set(
        (
            await session.execute(
                select(EvaluationPeriod.term_id)
                .where(EvaluationPeriod.term_id.in_(term_ids))
                .distinct()
            )
        )
        .scalars()
        .all()
    )
    offering_term_ids = set(
        (
            await session.execute(
                select(SubjectOffering.school_term_id)
                .where(SubjectOffering.school_term_id.in_(term_ids))
                .distinct()
            )
        )
        .scalars()
        .all()
    )
    locked_ids = period_term_ids | offering_term_ids
    return {semester for semester, term_id in existing_terms.items() if term_id in locked_ids}


async def _school_year_has_linked_core_records(
    *,
    session: AsyncSession,
    school_year: SchoolYear,
) -> bool:
    term_ids = [term.id for term in school_year.terms]
    if not term_ids:
        return False

    linked_period_id = await session.scalar(
        select(EvaluationPeriod.id).where(EvaluationPeriod.term_id.in_(term_ids)).limit(1)
    )
    return linked_period_id is not None


async def _resolve_school_years_with_linked_core_records(
    *,
    session: AsyncSession,
    school_year_ids: list[int],
) -> set[int]:
    if not school_year_ids:
        return set()

    result = await session.execute(
        select(SchoolTerm.school_year_id)
        .join(EvaluationPeriod, EvaluationPeriod.term_id == SchoolTerm.id)
        .where(SchoolTerm.school_year_id.in_(school_year_ids))
        .distinct()
    )
    return set(result.scalars().all())


async def _build_school_year_terms_edit_state(
    *,
    session: AsyncSession,
    school_year: SchoolYear,
) -> SchoolYearTermsEditState:
    locked_terms = await _resolve_locked_school_year_terms(session=session, school_year=school_year)
    selected_terms = {_resolve_term_semester(term.semester) for term in school_year.terms}
    return SchoolYearTermsEditState(
        school_year_id=school_year.id,
        label=f'AY {school_year.year_start} - {school_year.year_end}',
        version=school_year.version,
        term_options=[
            {
                'semester': semester.value,
                'label': semester.value,
                'selected': semester in selected_terms,
                'locked': semester in locked_terms,
                'lockedReason': LOCKED_TERM_REASON if semester in locked_terms else None,
            }
            for semester in _sort_term_semesters(list(TermSemester))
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

    current_year = _current_school_year_reference_year()
    if await ensure_current_school_year_exists(
        session=session,
        university_id=user.university_id,
        current_year=current_year,
    ):
        await session.commit()
    stmt = (
        select(SchoolYear)
        .options(selectinload(SchoolYear.terms))
        .order_by(SchoolYear.year_start.desc(), SchoolYear.year_end.desc())
    )
    stmt = stmt.where(SchoolYear.university_id == user.university_id)
    if not include_inactive:
        stmt = stmt.where(
            SchoolYear.is_active.is_(True),
            SchoolYear.year_end >= current_year,
        )

    result = await session.execute(stmt)
    years = result.scalars().unique().all()
    linked_school_year_ids = await _resolve_school_years_with_linked_core_records(
        session=session,
        school_year_ids=[year.id for year in years],
    )
    data: list[SchoolYearRead] = []
    for year in years:
        data.append(
            _serialize_school_year(
                year=year,
                user_university_id=user.university_id,
                current_year=current_year,
                linked_school_year_ids=linked_school_year_ids,
            )
        )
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


@router.get('/school-years', response_model=AcademicSchoolYearsResponse)
async def list_school_year_manager(
    request: Request,
    user: SessionUser,
    status_filter: Annotated[str, Query(alias='status', pattern='^(active|inactive|all)$')] = 'all',
    q: Annotated[str | None, Query(max_length=60)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(alias='pageSize', ge=1, le=100)] = 5,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AcademicSchoolYearsResponse | Response:
    access_denied = await _require_university_admin(request=request, user=user, session=session)
    if access_denied is not None:
        return access_denied
    if user.university_id is None:
        return AcademicSchoolYearsResponse(
            data=[],
            pagination=SchoolYearPagination(
                page=page,
                page_size=page_size,
                total_items=0,
                total_pages=0,
            ),
        )

    current_year = _current_school_year_reference_year()
    if await ensure_current_school_year_exists(
        session=session,
        university_id=user.university_id,
        current_year=current_year,
    ):
        await session.commit()
    base_stmt = select(SchoolYear.id).where(SchoolYear.university_id == user.university_id)

    if status_filter == 'active':
        base_stmt = base_stmt.where(
            SchoolYear.is_active.is_(True),
            SchoolYear.year_end >= current_year,
        )
    elif status_filter == 'inactive':
        base_stmt = base_stmt.where(
            or_(
                SchoolYear.is_active.is_(False),
                SchoolYear.year_end < current_year,
            )
        )

    search_term = q.strip().lower() if q else None
    if search_term:
        pattern = f'%{search_term}%'
        base_stmt = base_stmt.where(
            or_(
                func.lower(cast(SchoolYear.year_start, String)).like(pattern),
                func.lower(cast(SchoolYear.year_end, String)).like(pattern),
            )
        )

    total_items = await session.scalar(select(func.count()).select_from(base_stmt.subquery())) or 0
    total_pages = math.ceil(total_items / page_size) if total_items > 0 else 0
    effective_active_order = case(
        (
            and_(
                SchoolYear.is_active.is_(True),
                SchoolYear.year_end >= current_year,
            ),
            1,
        ),
        else_=0,
    )

    year_ids = (
        (
            await session.execute(
                base_stmt.order_by(
                    effective_active_order.desc(),
                    SchoolYear.year_start.desc(),
                    SchoolYear.year_end.desc(),
                )
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        )
        .scalars()
        .all()
    )

    if not year_ids:
        return AcademicSchoolYearsResponse(
            data=[],
            pagination=SchoolYearPagination(
                page=page,
                page_size=page_size,
                total_items=total_items,
                total_pages=total_pages,
            ),
        )

    result = await session.execute(
        select(SchoolYear)
        .options(selectinload(SchoolYear.terms))
        .where(SchoolYear.id.in_(year_ids))
    )
    years_by_id = {year.id: year for year in result.scalars().unique().all()}
    linked_school_year_ids = await _resolve_school_years_with_linked_core_records(
        session=session,
        school_year_ids=year_ids,
    )
    data = [
        _serialize_school_year(
            year=years_by_id[year_id],
            user_university_id=user.university_id,
            current_year=current_year,
            linked_school_year_ids=linked_school_year_ids,
        )
        for year_id in year_ids
    ]

    return AcademicSchoolYearsResponse(
        data=data,
        pagination=SchoolYearPagination(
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
    access_denied = await _require_university_admin(request=request, user=user, session=session)
    if access_denied is not None:
        return access_denied
    if user.university_id is None:
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to manage academic references.',
            request_id=getattr(request.state, 'request_id', None),
        )

    request_id = getattr(request.state, 'request_id', None)
    current_year = _current_school_year_reference_year()
    if await ensure_current_school_year_exists(
        session=session,
        university_id=user.university_id,
        current_year=current_year,
    ):
        await session.commit()
    year_end = payload.year_start + 1

    existing = await session.scalar(
        select(SchoolYear.id).where(
            SchoolYear.university_id == user.university_id,
            SchoolYear.year_start == payload.year_start,
            SchoolYear.year_end == year_end,
        )
    )
    if existing is not None:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='SCHOOL_YEAR_DUPLICATE',
            message=SCHOOL_YEAR_DUPLICATE_MESSAGE,
            request_id=request_id,
        )

    school_year = SchoolYear(
        university_id=user.university_id,
        year_start=payload.year_start,
        year_end=year_end,
        is_active=not _is_school_year_past(year_end=year_end, current_year=current_year),
        version=1,
    )
    session.add(school_year)
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='SCHOOL_YEAR_DUPLICATE',
            message=SCHOOL_YEAR_DUPLICATE_MESSAGE,
            request_id=request_id,
        )
    session.add_all(
        [
            SchoolTerm(
                school_year_id=school_year.id,
                university_id=user.university_id,
                semester=semester,
            )
            for semester in _sort_term_semesters(payload.terms)
        ]
    )
    await session.commit()

    created = await _load_school_year(
        session=session,
        school_year_id=school_year.id,
        university_id=user.university_id,
    )
    assert created is not None
    return _serialize_school_year(
        year=created,
        user_university_id=user.university_id,
        current_year=current_year,
        linked_school_year_ids=set(),
    )


@router.get('/school-years/validate-create', response_model=SchoolYearCreateValidationResponse)
async def validate_school_year_create(
    request: Request,
    user: SessionUser,
    year_start: Annotated[int, Query(alias='yearStart', ge=1990)],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SchoolYearCreateValidationResponse | Response:
    access_denied = await _require_university_admin(request=request, user=user, session=session)
    if access_denied is not None:
        return access_denied
    if user.university_id is None:
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to manage academic references.',
            request_id=getattr(request.state, 'request_id', None),
        )

    current_year = _current_school_year_reference_year()
    if await ensure_current_school_year_exists(
        session=session,
        university_id=user.university_id,
        current_year=current_year,
    ):
        await session.commit()
    year_end = year_start + 1
    existing = await session.scalar(
        select(SchoolYear.id).where(
            SchoolYear.university_id == user.university_id,
            SchoolYear.year_start == year_start,
            SchoolYear.year_end == year_end,
        )
    )
    if existing is not None:
        return SchoolYearCreateValidationResponse(
            year_start=year_start,
            year_end=year_end,
            can_create=False,
            message=SCHOOL_YEAR_DUPLICATE_MESSAGE,
        )

    return SchoolYearCreateValidationResponse(
        year_start=year_start,
        year_end=year_end,
        can_create=True,
        message=None,
    )


@router.get('/school-years/{school_year_id}/terms', response_model=SchoolYearTermsEditState)
async def get_school_year_terms_edit_state(
    school_year_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SchoolYearTermsEditState | Response:
    access_denied = await _require_university_admin(request=request, user=user, session=session)
    if access_denied is not None:
        return access_denied

    request_id = getattr(request.state, 'request_id', None)
    school_year = await _load_school_year(
        session=session,
        school_year_id=school_year_id,
        university_id=user.university_id,
    )
    if school_year is None:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='SCHOOL_YEAR_NOT_FOUND',
            message='School year not found.',
            request_id=request_id,
        )

    return await _build_school_year_terms_edit_state(session=session, school_year=school_year)


@router.patch('/school-years/{school_year_id}/terms', response_model=SchoolYearRead)
async def update_school_year_terms(
    school_year_id: int,
    request: Request,
    user: SessionUser,
    payload: SchoolYearTermsUpdateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SchoolYearRead | Response:
    access_denied = await _require_university_admin(request=request, user=user, session=session)
    if access_denied is not None:
        return access_denied

    request_id = getattr(request.state, 'request_id', None)
    current_year = _current_school_year_reference_year()
    school_year = await _load_school_year(
        session=session,
        school_year_id=school_year_id,
        university_id=user.university_id,
    )
    if school_year is None:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='SCHOOL_YEAR_NOT_FOUND',
            message='School year not found.',
            request_id=request_id,
        )

    if payload.version != school_year.version:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='SCHOOL_YEAR_VERSION_CONFLICT',
            message='This school year was changed by another admin. Refresh and try again.',
            request_id=request_id,
        )

    locked_terms = await _resolve_locked_school_year_terms(session=session, school_year=school_year)
    target_terms = set(_sort_term_semesters(payload.terms))
    existing_terms_by_semester = {
        _resolve_term_semester(term.semester): term for term in school_year.terms
    }
    removed_locked_terms = [
        semester.value
        for semester in locked_terms
        if semester in existing_terms_by_semester and semester not in target_terms
    ]
    if removed_locked_terms:
        locked_labels = ', '.join(removed_locked_terms)
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='SCHOOL_YEAR_TERM_IN_USE',
            message=f'{locked_labels} already have linked records and cannot be removed.',
            request_id=request_id,
        )

    removed_terms = [
        term
        for semester, term in existing_terms_by_semester.items()
        if semester not in target_terms
    ]
    added_terms = [
        semester
        for semester in _sort_term_semesters(payload.terms)
        if semester not in existing_terms_by_semester
    ]

    for term in removed_terms:
        await session.delete(term)

    session.add_all(
        [
            SchoolTerm(
                school_year_id=school_year.id,
                university_id=user.university_id,
                semester=semester,
            )
            for semester in added_terms
        ]
    )

    if removed_terms or added_terms:
        school_year.version += 1
        await session.commit()
        await session.refresh(school_year, attribute_names=['terms'])

    linked_school_year_ids = (
        {school_year.id}
        if await _school_year_has_linked_core_records(session=session, school_year=school_year)
        else set()
    )
    return _serialize_school_year(
        year=school_year,
        user_university_id=user.university_id,
        current_year=current_year,
        linked_school_year_ids=linked_school_year_ids,
    )


@router.patch('/school-years/{school_year_id}', response_model=SchoolYearRead)
async def update_school_year(
    school_year_id: int,
    request: Request,
    user: SessionUser,
    payload: SchoolYearUpdateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SchoolYearRead | Response:
    access_denied = await _require_university_admin(request=request, user=user, session=session)
    if access_denied is not None:
        return access_denied

    request_id = getattr(request.state, 'request_id', None)
    current_year = _current_school_year_reference_year()
    school_year = await _load_school_year(
        session=session,
        school_year_id=school_year_id,
        university_id=user.university_id,
    )
    if school_year is None:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='SCHOOL_YEAR_NOT_FOUND',
            message='School year not found.',
            request_id=request_id,
        )

    if payload.version != school_year.version:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='SCHOOL_YEAR_VERSION_CONFLICT',
            message='This school year was changed by another admin. Refresh and try again.',
            request_id=request_id,
        )

    if payload.is_active and _is_school_year_past(year=school_year, current_year=current_year):
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='SCHOOL_YEAR_NOT_ELIGIBLE',
            message='Past school years must remain inactive.',
            request_id=request_id,
        )

    if (
        school_year.is_active
        and not payload.is_active
        and await _school_year_has_linked_core_records(session=session, school_year=school_year)
    ):
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='SCHOOL_YEAR_IN_USE',
            message=SCHOOL_YEAR_IN_USE_MESSAGE,
            request_id=request_id,
        )

    school_year.is_active = payload.is_active
    school_year.version += 1
    await EnrollmentListingSyncService(session).refresh_for_school_year_ids(
        university_id=int(user.university_id),
        school_year_ids=[int(school_year.id)],
    )
    await session.commit()

    updated = await _load_school_year(
        session=session,
        school_year_id=school_year_id,
        university_id=user.university_id,
    )
    assert updated is not None
    linked_school_year_ids = (
        {updated.id}
        if await _school_year_has_linked_core_records(session=session, school_year=updated)
        else set()
    )
    return _serialize_school_year(
        year=updated,
        user_university_id=user.university_id,
        current_year=current_year,
        linked_school_year_ids=linked_school_year_ids,
    )
