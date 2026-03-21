from __future__ import annotations

from datetime import date

import pytest
from fastapi import status
from httpx import AsyncClient

from .conftest import AdminContext, login_admin


@pytest.mark.asyncio
async def test_list_school_terms_returns_seeded_years(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    response = await api_client.get('/api/v1/academic/terms')
    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert len(body['data']) >= 2
    first_year = body['data'][0]
    assert 'label' in first_year
    assert len(first_year['terms']) >= 1


@pytest.mark.asyncio
async def test_list_modalities_returns_seeded_values(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    response = await api_client.get('/api/v1/academic/modalities')
    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    modality_names = {entry['name'] for entry in body['data']}
    assert {'Online', 'Face-to-Face', 'Hybrid'}.issubset(modality_names)


@pytest.mark.asyncio
async def test_create_and_list_school_years(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    future_year = date.today().year + 1
    create = await api_client.post(
        '/api/v1/academic/school-years',
        json={'year_start': future_year},
    )
    assert create.status_code == status.HTTP_201_CREATED, create.text
    created = create.json()
    assert created['owned_by_tenant'] is True
    assert created['is_active'] is True
    assert len(created['terms']) == 3

    listing = await api_client.get('/api/v1/academic/school-years', params={'status': 'all'})
    assert listing.status_code == status.HTTP_200_OK
    listing_body = listing.json()
    rows = listing_body['data']
    assert listing_body['pagination']['page'] == 1
    assert listing_body['pagination']['pageSize'] == 25
    assert listing_body['pagination']['totalItems'] >= len(rows)
    assert listing_body['pagination']['totalPages'] >= 1
    assert any(row['id'] == created['id'] for row in rows)
    assert any(row['source'] == 'system' for row in rows)

    terms = await api_client.get('/api/v1/academic/terms')
    assert any(year['id'] == created['id'] for year in terms.json()['data'])


@pytest.mark.asyncio
async def test_retire_school_year(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    future_year = date.today().year + 2
    create = await api_client.post(
        '/api/v1/academic/school-years', json={'year_start': future_year}
    )
    created_body = create.json()
    year_id = created_body['id']

    retire = await api_client.patch(
        f'/api/v1/academic/school-years/{year_id}',
        json={'version': created_body['version'], 'is_active': False},
    )
    assert retire.status_code == status.HTTP_200_OK, retire.text
    detail = retire.json()
    assert detail['is_active'] is False

    reactivate = await api_client.patch(
        f'/api/v1/academic/school-years/{year_id}',
        json={'version': detail['version'], 'is_active': True},
    )
    assert reactivate.status_code == status.HTTP_200_OK
    assert reactivate.json()['is_active'] is True

    past_year = date.today().year - 2
    past_create = await api_client.post(
        '/api/v1/academic/school-years',
        json={'year_start': past_year},
    )
    assert past_create.json()['is_active'] is False
    past_response = await api_client.patch(
        f'/api/v1/academic/school-years/{past_create.json()["id"]}',
        json={'version': past_create.json()['version'], 'is_active': True},
    )
    assert past_response.status_code == status.HTTP_400_BAD_REQUEST
    assert past_response.json()['error']['code'] == 'SCHOOL_YEAR_PAST'


@pytest.mark.asyncio
async def test_school_year_filters_by_status(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    upcoming_year = date.today().year + 3
    created = await api_client.post(
        '/api/v1/academic/school-years',
        json={'year_start': upcoming_year},
    )
    created_body = created.json()
    year_id = created_body['id']

    retire = await api_client.patch(
        f'/api/v1/academic/school-years/{year_id}',
        json={'version': created_body['version'], 'is_active': False},
    )
    assert retire.status_code == status.HTTP_200_OK

    active_rows = (
        await api_client.get('/api/v1/academic/school-years', params={'status': 'active'})
    ).json()['data']
    assert all(row['is_active'] for row in active_rows)
    assert year_id not in {row['id'] for row in active_rows}

    inactive_rows = (
        await api_client.get('/api/v1/academic/school-years', params={'status': 'inactive'})
    ).json()['data']
    assert any(row['id'] == year_id for row in inactive_rows)

    all_rows = (
        await api_client.get('/api/v1/academic/school-years', params={'status': 'all'})
    ).json()['data']
    assert any(row['id'] == year_id for row in all_rows)


@pytest.mark.asyncio
async def test_school_year_list_supports_pagination(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    base_year = date.today().year + 4
    for offset in range(2):
        create = await api_client.post(
            '/api/v1/academic/school-years',
            json={'year_start': base_year + offset},
        )
        assert create.status_code == status.HTTP_201_CREATED

    page_one = await api_client.get(
        '/api/v1/academic/school-years',
        params={'status': 'all', 'page': 1, 'pageSize': 1},
    )
    assert page_one.status_code == status.HTTP_200_OK
    body_one = page_one.json()
    assert body_one['pagination'] == {
        'page': 1,
        'pageSize': 1,
        'totalItems': body_one['pagination']['totalItems'],
        'totalPages': body_one['pagination']['totalPages'],
    }
    assert len(body_one['data']) == 1
    assert body_one['pagination']['totalItems'] >= 2
    assert body_one['pagination']['totalPages'] >= 2

    page_two = await api_client.get(
        '/api/v1/academic/school-years',
        params={'status': 'all', 'page': 2, 'pageSize': 1},
    )
    assert page_two.status_code == status.HTTP_200_OK
    body_two = page_two.json()
    assert body_two['pagination']['page'] == 2
    assert body_two['pagination']['pageSize'] == 1
    assert len(body_two['data']) == 1


@pytest.mark.asyncio
async def test_historical_school_years_are_inactive_by_default(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    historical_year = date.today().year - 3
    created = await api_client.post(
        '/api/v1/academic/school-years',
        json={'year_start': historical_year, 'is_active': True},
    )
    body = created.json()
    assert body['is_active'] is False

    inactive_rows = (
        await api_client.get('/api/v1/academic/school-years', params={'status': 'inactive'})
    ).json()['data']
    assert any(row['id'] == body['id'] for row in inactive_rows)
