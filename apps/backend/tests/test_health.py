import pytest


@pytest.mark.asyncio
async def test_root_healthcheck(api_client):
    response = await api_client.get('/healthz')

    assert response.status_code == 200
    assert response.json() == {'status': 'ok'}


@pytest.mark.asyncio
async def test_versioned_healthcheck(api_client):
    response = await api_client.get('/api/v1/healthz')

    assert response.status_code == 200
    assert response.json() == {'status': 'ok'}
