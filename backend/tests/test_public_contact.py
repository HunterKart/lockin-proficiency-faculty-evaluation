from collections.abc import AsyncIterator
from datetime import UTC, datetime

import pytest
from app.api.v1.endpoints.public_contact import limiter
from app.db.session import get_session
from app.main import app
from httpx import AsyncClient

pytestmark = pytest.mark.anyio('asyncio')


@pytest.fixture
def anyio_backend() -> str:
    return 'asyncio'


class FakeAsyncSession:
    def __init__(self) -> None:
        self.objects = []
        self.commit_called = False
        self.rollback_called = False
        self.should_fail: bool = False

    def add(self, obj) -> None:
        self.objects.append(obj)

    async def commit(self) -> None:
        if self.should_fail:
            raise RuntimeError('forced failure')
        self.commit_called = True

    async def refresh(self, obj) -> None:
        if getattr(obj, 'created_at', None) is None:
            obj.created_at = datetime.now(UTC)

    async def rollback(self) -> None:
        self.rollback_called = True


@pytest.fixture
async def fake_contact_session() -> AsyncIterator[FakeAsyncSession]:
    session = FakeAsyncSession()

    async def _override_session() -> AsyncIterator[FakeAsyncSession]:
        yield session

    app.dependency_overrides[get_session] = _override_session
    try:
        yield session
    finally:
        limiter.reset()
        app.dependency_overrides.pop(get_session, None)


async def test_submit_contact_inquiry_success(
    api_client: AsyncClient, fake_contact_session: FakeAsyncSession
) -> None:
    payload = {
        'name': 'Jordan Adams',
        'email': 'jadams@example.edu',
        'message': 'Interested in a campus-wide Proficiency rollout.',
    }

    response = await api_client.post('/api/v1/public/contact-inquiries', json=payload)

    assert response.status_code == 200
    body = response.json()
    assert body == {'status': 'ok', 'receivedAt': body['receivedAt']}

    assert fake_contact_session.commit_called is True
    assert len(fake_contact_session.objects) == 1
    saved = fake_contact_session.objects[0]
    assert saved.name == payload['name']
    assert saved.email == payload['email']
    assert saved.message == payload['message']
    assert isinstance(saved.created_at, datetime)


async def test_submit_contact_inquiry_validation_error(api_client: AsyncClient) -> None:
    payload = {'name': '', 'email': 'bad-email', 'message': ''}

    response = await api_client.post('/api/v1/public/contact-inquiries', json=payload)

    assert response.status_code == 400
    body = response.json()
    assert body['error']['code'] == 'VALIDATION_ERROR'
    assert 'requestId' in body


async def test_submit_contact_inquiry_invalid_json(api_client: AsyncClient) -> None:
    response = await api_client.post(
        '/api/v1/public/contact-inquiries',
        content='{"unclosed"',
        headers={'Content-Type': 'application/json'},
    )

    assert response.status_code == 400
    body = response.json()
    assert body['error']['code'] == 'INVALID_BODY'
    assert 'requestId' in body


async def test_submit_contact_inquiry_server_error(
    api_client: AsyncClient, fake_contact_session: FakeAsyncSession
) -> None:
    fake_contact_session.should_fail = True

    payload = {
        'name': 'Jordan Adams',
        'email': 'jadams@example.edu',
        'message': 'Interested in a campus-wide Proficiency rollout.',
    }

    response = await api_client.post('/api/v1/public/contact-inquiries', json=payload)

    assert response.status_code == 500
    body = response.json()
    assert body['error']['code'] == 'SERVER_ERROR'
    assert 'requestId' in body
    assert fake_contact_session.rollback_called is True
