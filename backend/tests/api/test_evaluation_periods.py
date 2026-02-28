from __future__ import annotations

import pytest
from fastapi import status
from httpx import AsyncClient

from .conftest import AdminContext, login_admin

DISABLED_CODE = 'EVALUATION_ASSIGNMENT_DISABLED'


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('method', 'path', 'payload'),
    [
        ('get', '/api/v1/evaluations/periods', None),
        ('post', '/api/v1/evaluations/periods', {'term_id': 1}),
        ('get', '/api/v1/evaluations/periods/1', None),
        ('patch', '/api/v1/evaluations/periods/1', {'term_id': 2}),
        ('delete', '/api/v1/evaluations/periods/1', None),
        ('get', '/api/v1/evaluations/periods/meta', None),
        ('get', '/api/v1/evaluations/templates/1/usage', None),
    ],
)
async def test_assignment_endpoints_are_disabled_for_admin(
    api_client: AsyncClient,
    admin_context: AdminContext,
    method: str,
    path: str,
    payload: dict[str, int] | None,
) -> None:
    await login_admin(api_client, admin_context)

    if payload is None:
        response = await api_client.request(method, path)
    else:
        response = await api_client.request(method, path, json=payload)

    assert response.status_code == status.HTTP_501_NOT_IMPLEMENTED
    body = response.json()
    assert body['error']['code'] == DISABLED_CODE
    assert 'disabled' in body['error']['message'].lower()
    assert body['requestId']


@pytest.mark.asyncio
async def test_assignment_endpoints_require_authentication(api_client: AsyncClient) -> None:
    response = await api_client.get('/api/v1/evaluations/periods')

    assert response.status_code == status.HTTP_401_UNAUTHORIZED
