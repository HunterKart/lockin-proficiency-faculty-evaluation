from __future__ import annotations

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_list_countries(api_client: AsyncClient, geo_reference_records) -> None:
    response = await api_client.get('/api/v1/geo/countries')
    assert response.status_code == 200
    payload = response.json()
    assert payload == [
        {'code': 'PH', 'name': 'Philippines'},
        {'code': 'SG', 'name': 'Singapore'},
    ]


@pytest.mark.asyncio
async def test_list_states_by_country(api_client: AsyncClient, geo_reference_records) -> None:
    response = await api_client.get('/api/v1/geo/countries/ph/states')
    assert response.status_code == 200
    payload = response.json()
    assert payload[0] == {
        'id': geo_reference_records['states']['cebu']['id'],
        'code': 'CEB',
        'name': 'Cebu',
    }
    assert payload[1]['name'] == 'Metro Manila'


@pytest.mark.asyncio
async def test_list_states_invalid_country(api_client: AsyncClient) -> None:
    response = await api_client.get('/api/v1/geo/countries/zz/states')
    assert response.status_code == 400
    body = response.json()
    assert body['error']['code'] == 'GEO_COUNTRY_INVALID'
    assert 'requestId' in body


@pytest.mark.asyncio
async def test_list_cities_with_state_and_search(
    api_client: AsyncClient, geo_reference_records
) -> None:
    state = geo_reference_records['states']['cebu']
    response = await api_client.get(
        f'/api/v1/geo/countries/ph/states/{state["iso"]}/cities',
        params={'stateId': state['id'], 'q': 'manda'},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload == [{'id': 1001, 'name': 'Mandaue City'}]


@pytest.mark.asyncio
async def test_list_cities_country_only(api_client: AsyncClient, geo_reference_records) -> None:
    response = await api_client.get('/api/v1/geo/countries/sg/cities')
    assert response.status_code == 200
    payload = response.json()
    assert payload == [{'id': 2001, 'name': 'Singapore'}]


@pytest.mark.asyncio
async def test_list_cities_invalid_state(api_client: AsyncClient, geo_reference_records) -> None:
    response = await api_client.get('/api/v1/geo/countries/ph/states/unknown/cities')
    assert response.status_code == 400
    body = response.json()
    assert body['error']['code'] == 'GEO_STATE_INVALID'


@pytest.mark.asyncio
async def test_list_cities_state_iso_and_id_mismatch(
    api_client: AsyncClient, geo_reference_records
) -> None:
    state_iso = geo_reference_records['states']['cebu']['iso']
    mismatched_id = geo_reference_records['states']['metro_manila']['id']
    response = await api_client.get(
        f'/api/v1/geo/countries/ph/states/{state_iso}/cities',
        params={'stateId': mismatched_id},
    )
    assert response.status_code == 400
    body = response.json()
    assert body['error']['code'] == 'GEO_STATE_INVALID'


@pytest.mark.asyncio
async def test_list_cities_state_country_mismatch(
    api_client: AsyncClient, geo_reference_records
) -> None:
    state = geo_reference_records['states']['cebu']
    response = await api_client.get(
        f'/api/v1/geo/countries/sg/states/{state["iso"]}/cities',
        params={'stateId': state['id']},
    )
    assert response.status_code == 400
    body = response.json()
    assert body['error']['code'] == 'GEO_MISMATCH'


@pytest.mark.asyncio
async def test_list_cities_invalid_country(api_client: AsyncClient) -> None:
    response = await api_client.get('/api/v1/geo/countries/zz/cities')
    assert response.status_code == 400
    body = response.json()
    assert body['error']['code'] == 'GEO_COUNTRY_INVALID'
