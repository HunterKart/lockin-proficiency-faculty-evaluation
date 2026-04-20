from __future__ import annotations

import pytest
from fastapi import status
from httpx import AsyncClient


@pytest.fixture
def anyio_backend() -> str:
    return 'asyncio'


@pytest.mark.asyncio
async def test_error_response_includes_request_id_and_no_internals(
    api_client: AsyncClient,
) -> None:
    response = await api_client.post(
        '/api/v1/public/contact-inquiries',
        content='{"unclosed"',
        headers={'Content-Type': 'application/json'},
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert 'requestId' in payload
    assert 'error' in payload and 'code' in payload['error'] and 'message' in payload['error']
    # Ensure no stack details or raw exception fields leak through
    assert 'trace' not in payload and 'stack' not in payload and 'detail' not in payload
