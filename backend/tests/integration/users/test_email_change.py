from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

import pytest
from app.api.v1.endpoints import users as users_module
from app.core.rate_limiter import limiter
from app.core.timezone import now
from app.main import app
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.models.verification_token import VerificationIntent, VerificationToken
from app.services.auth.email import MailSenderUnavailableError
from app.services.auth.email_change_policy import (
    EmailChangePolicyService,
    get_email_change_policy_service,
)
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from tests.conftest import FakeRedis


async def _login(api_client: AsyncClient, user: User, password: str) -> None:
    api_client.cookies.clear()
    response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': password},
    )
    assert response.status_code == status.HTTP_200_OK


@pytest.fixture()
def email_policy_override() -> None:
    service = EmailChangePolicyService(client=FakeRedis())
    app.dependency_overrides[get_email_change_policy_service] = lambda: service
    yield
    app.dependency_overrides.pop(get_email_change_policy_service, None)


@pytest.mark.asyncio
async def test_email_change_initiate_and_confirm_flow(
    api_client: AsyncClient,
    student_user: tuple[User, str],
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
    email_policy_override: None,  # noqa: ARG001
) -> None:
    user, password = student_user
    await _login(api_client, user, password)

    class DummySender:
        def __init__(self) -> None:
            self.calls: list[dict[str, str]] = []

        async def send_email_change_verification(
            self,
            *,
            recipient: str,
            token: str,
            new_email: str,
            background_tasks=None,
        ) -> None:
            self.calls.append({'recipient': recipient, 'token': token, 'new_email': new_email})

    sender = DummySender()
    monkeypatch.setattr(users_module, 'get_auth_email_sender', lambda: sender)

    response = await api_client.post(
        '/api/v1/users/me/email/change-initiate',
        json={
            'old_email': user.email,
            'new_email': 'new.student@example.edu',
            'current_password': password,
        },
    )

    assert response.status_code == status.HTTP_202_ACCEPTED
    payload = response.json()
    assert payload['policy']['accepted'] is True
    assert payload['policy']['attemptIndex'] == 1
    assert payload['policy']['verification']['required'] is False
    assert len(sender.calls) == 1
    token_id = sender.calls[0]['token']

    async with session_factory() as verify_session:
        tokens_stmt = select(VerificationToken).where(
            VerificationToken.intent == VerificationIntent.VERIFY_EMAIL,
            VerificationToken.user_id == user.id,
        )
        token_record = (await verify_session.execute(tokens_stmt)).scalar_one()
    assert token_record.id == token_id
    assert token_record.used_at is None
    assert (
        token_record.metadata_json
        and token_record.metadata_json['new_email'] == 'new.student@example.edu'
    )

    status_response = await api_client.get('/api/v1/users/me/email/change-status')
    assert status_response.status_code == status.HTTP_200_OK
    assert status_response.json() == {'pending': True, 'new_email': 'new.student@example.edu'}

    confirm_response = await api_client.post(
        '/api/v1/users/me/email/change-confirm',
        json={'token': token_id},
    )
    assert confirm_response.status_code == status.HTTP_200_OK
    assert confirm_response.json() == {'email': 'new.student@example.edu'}

    async with session_factory() as verify_session:
        refreshed_user = await verify_session.get(User, user.id)
        assert refreshed_user is not None
        assert refreshed_user.email == 'new.student@example.edu'

    status_after = await api_client.get('/api/v1/users/me/email/change-status')
    assert status_after.status_code == status.HTTP_200_OK
    assert status_after.json() == {'pending': False}


@pytest.mark.asyncio
async def test_email_change_confirm_activates_unverified_user(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
    session_factory: async_sessionmaker[AsyncSession],
    email_policy_override: None,  # noqa: ARG001
) -> None:
    password = 'ValidPass!1'
    password_helper = PasswordHelper()
    user = User(
        university_id=university.id,
        school_id='SCH-pending.email',
        first_name='Pending',
        last_name='User',
        username='pending.email',
        email=None,
        hashed_password=password_helper.hash(password),
        status=UserStatus.UNVERIFIED,
        is_active=True,
        is_verified=False,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(UserRole(user_id=user.id, role_id=roles[RoleName.STUDENT].id))
    await db_session.commit()
    await db_session.refresh(user)

    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.username, 'password': password},
    )
    assert login.status_code == status.HTTP_200_OK

    new_email = 'activate.me@example.edu'
    token = VerificationToken(
        user_id=user.id,
        university_id=user.university_id,
        intent=VerificationIntent.VERIFY_EMAIL,
        jti=str(uuid4()),
        expires_at=now() + timedelta(minutes=60),
        metadata_json={'new_email': new_email},
    )
    db_session.add(token)
    await db_session.commit()
    token_id = token.id

    confirm = await api_client.post(
        '/api/v1/users/me/email/change-confirm',
        json={'token': token_id},
    )
    assert confirm.status_code == status.HTTP_200_OK
    assert confirm.json() == {'email': new_email}

    async with session_factory() as verify_session:
        refreshed = await verify_session.get(User, user.id)
        assert refreshed is not None
        assert refreshed.email == new_email
        assert refreshed.is_verified is True
        assert refreshed.status == UserStatus.ACTIVE

    limiter.reset()


@pytest.mark.asyncio
async def test_email_change_initiate_mail_failure_rolls_back(
    api_client: AsyncClient,
    student_user: tuple[User, str],
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
    email_policy_override: None,  # noqa: ARG001
) -> None:
    user, password = student_user
    await _login(api_client, user, password)

    class FailingSender:
        async def send_email_change_verification(self, **kwargs) -> None:  # pragma: no cover - stub
            raise MailSenderUnavailableError('mail not configured')

    monkeypatch.setattr(users_module, 'get_auth_email_sender', lambda: FailingSender())

    response = await api_client.post(
        '/api/v1/users/me/email/change-initiate',
        json={
            'old_email': user.email,
            'new_email': 'fail.student@example.edu',
            'current_password': password,
        },
    )

    assert response.status_code == status.HTTP_503_SERVICE_UNAVAILABLE
    payload = response.json()
    assert payload['error']['code'] == 'EMAIL_DELIVERY_FAILED'

    async with session_factory() as verify_session:
        tokens_stmt = select(VerificationToken).where(
            VerificationToken.intent == VerificationIntent.VERIFY_EMAIL,
            VerificationToken.user_id == user.id,
        )
        assert (await verify_session.execute(tokens_stmt)).scalar_one_or_none() is None


@pytest.mark.asyncio
async def test_email_change_confirm_invalid_token_returns_error(
    api_client: AsyncClient,
    student_user: tuple[User, str],
    email_policy_override: None,  # noqa: ARG001
) -> None:
    user, password = student_user
    await _login(api_client, user, password)

    response = await api_client.post(
        '/api/v1/users/me/email/change-confirm',
        json={'token': 'not-a-valid-token'},
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert payload['error']['code'] == 'EMAIL_CHANGE_TOKEN_INVALID'
