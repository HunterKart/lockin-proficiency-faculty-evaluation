from __future__ import annotations

import logging
from collections.abc import Sequence

from fastapi import APIRouter, Depends, Query, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import settings
from app.core.rate_limiter import limiter
from app.db.session import get_session
from app.models.geo import City, Country, State

router = APIRouter(prefix='/geo', tags=['Geo'])
logger = logging.getLogger(__name__)

COUNTRY_ERROR_MESSAGE = 'Select a valid country.'
STATE_ERROR_MESSAGE = 'Select a valid state/province for the chosen country.'
CITY_ERROR_MESSAGE = 'Select a valid city for the chosen country and state/province.'


def _normalize_iso(value: str | None) -> str | None:
    if not value:
        return None
    trimmed = value.strip()
    if not trimmed:
        return None
    return trimmed.upper()


async def _get_country_by_iso(session: AsyncSession, iso: str | None) -> Country | None:
    normalized = _normalize_iso(iso)
    if not normalized:
        return None
    stmt = select(Country).where(Country.iso2 == normalized).limit(1)
    result = await session.execute(stmt)
    return result.scalar_one_or_none()


async def _get_state_by_iso(
    session: AsyncSession,
    *,
    country_id: int,
    iso: str | None,
) -> State | None:
    normalized = _normalize_iso(iso)
    if not normalized:
        return None
    stmt = select(State).where(State.country_id == country_id, State.iso2 == normalized).limit(1)
    result = await session.execute(stmt)
    return result.scalar_one_or_none()


def _apply_city_search(stmt, search: str | None):
    if search:
        value = search.strip()
        if value:
            pattern = f'%{value.lower()}%'
            stmt = stmt.where(func.lower(City.name).like(pattern))
    return stmt.order_by(City.name.asc())


def _log_deduplication(kind: str, total: int, unique: int) -> None:
    dropped = total - unique
    if dropped <= 0:
        return
    logger.warning('geo.%s duplicates collapsed', kind, extra={'dropped': dropped, 'total': total})


def _serialize_cities(records: Sequence[City]) -> list[dict[str, object]]:
    rows = list(records)
    seen_ids: set[int] = set()
    items: list[dict[str, object]] = []
    for city in rows:
        if city.id in seen_ids:
            continue
        seen_ids.add(city.id)
        items.append({'id': city.id, 'name': city.name})
    _log_deduplication('cities', len(rows), len(items))
    return items


def _serialize_states(records: Sequence[State]) -> list[dict[str, object | None]]:
    rows = list(records)
    items: list[dict[str, object | None]] = []
    seen_ids: set[int] = set()
    for state in rows:
        if state.id in seen_ids:
            continue
        seen_ids.add(state.id)
        code = _normalize_iso(state.iso2)
        items.append({'id': state.id, 'code': code, 'name': state.name})
    _log_deduplication('states', len(rows), len(items))
    return items


def _serialize_countries(records: Sequence[Country]) -> list[dict[str, str]]:
    rows = list(records)
    items: list[dict[str, str]] = []
    seen_codes: set[str] = set()
    for country in rows:
        iso = _normalize_iso(country.iso2)
        if not iso:
            continue
        if iso in seen_codes:
            continue
        seen_codes.add(iso)
        items.append({'code': iso, 'name': country.name})
    _log_deduplication('countries', len(rows), len(items))
    return items


def _bad_request(request: Request, *, code: str, message: str) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    return error_response(
        status_code=status.HTTP_400_BAD_REQUEST,
        code=code,
        message=message,
        request_id=request_id,
    )


@router.get('/countries', summary='List countries for geo selectors')
@limiter.limit(settings.geo_reference_rate_limit)
async def list_countries(
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    stmt = (
        select(Country)
        .where(Country.iso2.is_not(None), Country.iso2 != '')
        .order_by(Country.name.asc())
    )
    result = await session.execute(stmt)
    countries = _serialize_countries(result.scalars().all())
    return JSONResponse(status_code=status.HTTP_200_OK, content=countries)


@router.get('/countries/{countryIso2}/states', summary='List states/provinces for a country')
@limiter.limit(settings.geo_reference_rate_limit)
async def list_states(
    request: Request,
    countryIso2: str,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    country = await _get_country_by_iso(session, countryIso2)
    if country is None:
        return _bad_request(request, code='GEO_COUNTRY_INVALID', message=COUNTRY_ERROR_MESSAGE)

    stmt = select(State).where(State.country_id == country.id).order_by(State.name.asc())
    result = await session.execute(stmt)
    states = _serialize_states(result.scalars().all())
    return JSONResponse(status_code=status.HTTP_200_OK, content=states)


@router.get(
    '/countries/{countryIso2}/states/{stateIso2}/cities',
    summary='List cities for a specific state/province',
)
@limiter.limit(settings.geo_reference_rate_limit)
async def list_state_cities(
    request: Request,
    countryIso2: str,
    stateIso2: str,
    *,
    stateId: int | None = Query(None, alias='stateId'),
    q: str | None = Query(None, alias='q'),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    country = await _get_country_by_iso(session, countryIso2)
    if country is None:
        return _bad_request(request, code='GEO_COUNTRY_INVALID', message=COUNTRY_ERROR_MESSAGE)

    state: State | None = None
    normalized_path_iso = _normalize_iso(stateIso2)
    if stateId is not None:
        state = await session.get(State, stateId)
        if state is None:
            return _bad_request(request, code='GEO_STATE_INVALID', message=STATE_ERROR_MESSAGE)
        if state.country_id != country.id:
            return _bad_request(request, code='GEO_MISMATCH', message=STATE_ERROR_MESSAGE)
        if normalized_path_iso and state.iso2:
            if _normalize_iso(state.iso2) != normalized_path_iso:
                return _bad_request(request, code='GEO_STATE_INVALID', message=STATE_ERROR_MESSAGE)
    else:
        state = await _get_state_by_iso(session, country_id=country.id, iso=normalized_path_iso)
        if state is None:
            return _bad_request(request, code='GEO_STATE_INVALID', message=STATE_ERROR_MESSAGE)

    stmt = select(City).where(
        City.country_id == country.id,
        City.state_id == state.id,
    )
    stmt = _apply_city_search(stmt, q)
    result = await session.execute(stmt)
    cities = _serialize_cities(result.scalars().all())
    return JSONResponse(status_code=status.HTTP_200_OK, content=cities)


@router.get('/countries/{countryIso2}/cities', summary='List cities for a country')
@limiter.limit(settings.geo_reference_rate_limit)
async def list_country_cities(
    request: Request,
    countryIso2: str,
    *,
    q: str | None = Query(None, alias='q'),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    country = await _get_country_by_iso(session, countryIso2)
    if country is None:
        return _bad_request(request, code='GEO_COUNTRY_INVALID', message=COUNTRY_ERROR_MESSAGE)

    stmt = select(City).where(City.country_id == country.id)
    stmt = _apply_city_search(stmt, q)
    result = await session.execute(stmt)
    cities = _serialize_cities(result.scalars().all())
    return JSONResponse(status_code=status.HTTP_200_OK, content=cities)
