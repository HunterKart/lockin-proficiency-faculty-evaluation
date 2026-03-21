from __future__ import annotations

import pytest
from fastapi import status
from httpx import AsyncClient

from .conftest import AdminContext, login_admin, login_context


@pytest.mark.asyncio
async def test_list_school_terms_returns_tenant_owned_years(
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
    assert all(year['owned_by_tenant'] is True for year in body['data'])
    assert {year['source'] for year in body['data']} == {'tenant'}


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
@pytest.mark.parametrize('path', ['/api/v1/academic/terms', '/api/v1/academic/modalities'])
async def test_planner_reads_require_university_admin_role(
    api_client: AsyncClient,
    faculty_context: AdminContext,
    super_admin_context: AdminContext,
    path: str,
) -> None:
    for context in (faculty_context, super_admin_context):
        await login_context(api_client, context)
        response = await api_client.get(path)
        assert response.status_code == status.HTTP_403_FORBIDDEN, response.text
        body = response.json()
        assert body['error']['code'] == 'FORBIDDEN'
        assert body['requestId']
        await api_client.post('/api/v1/auth/logout')


@pytest.mark.asyncio
async def test_school_year_manager_routes_are_not_exposed_in_foundation_b(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)

    list_response = await api_client.get('/api/v1/academic/school-years', params={'status': 'all'})
    create_response = await api_client.post(
        '/api/v1/academic/school-years',
        json={'year_start': 2027},
    )
    patch_response = await api_client.patch(
        '/api/v1/academic/school-years/100',
        json={'version': 1, 'is_active': False},
    )

    assert list_response.status_code == status.HTTP_404_NOT_FOUND, list_response.text
    assert create_response.status_code == status.HTTP_404_NOT_FOUND, create_response.text
    assert patch_response.status_code == status.HTTP_404_NOT_FOUND, patch_response.text
