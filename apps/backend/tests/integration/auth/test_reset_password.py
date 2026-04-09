from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from app.api.responses import NEUTRAL_AUTH_ERROR_CODE
from app.models.audit_log import AuditLog
from app.models.user import User
from app.models.verification_token import VerificationIntent, VerificationToken
from app.services.auth.audit import AuthAuditAction
from app.services.auth.user_manager import UserManager
from fastapi import status
from fastapi_users.jwt import generate_jwt
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

password_helper = PasswordHelper()


@pytest.fixture
def clear_session_calls(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    calls: list[int] = []

    async def _stub(self: UserManager, user_id: int) -> None:  # pragma: no cover - patched in tests
        calls.append(user_id)

    monkeypatch.setattr(UserManager, 'clear_user_sessions', _stub)
    return calls


async def _issue_reset_token(
    db_session: AsyncSession,
    user: User,
    *,
    expired: bool = False,
    used: bool = False,
) -> str:
    token_jti = str(uuid4())
    payload = {
        'sub': str(user.id),
        'password_fgpt': password_helper.hash(user.hashed_password),
        'aud': UserManager.reset_password_token_audience,
        'jti': token_jti,
    }
    token = generate_jwt(
        payload,
        UserManager.reset_password_token_secret,
        UserManager.reset_password_token_lifetime_seconds,
    )
    expires_at = datetime.now(tz=UTC) + timedelta(
        seconds=UserManager.reset_password_token_lifetime_seconds
    )
    if expired:
        expires_at = datetime.now(tz=UTC) - timedelta(minutes=1)

    record = VerificationToken(
        user_id=user.id,
        university_id=user.university_id,
        intent=VerificationIntent.RESET_PASSWORD,
        jti=token_jti,
        expires_at=expires_at,
        used_at=datetime.now(tz=UTC) if used else None,
    )
    db_session.add(record)
    await db_session.commit()
    return token


@pytest.mark.asyncio
async def test_validate_reset_password_token_success(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
) -> None:
    user, _password = student_user
    token = await _issue_reset_token(db_session, user)

    response = await api_client.post(
        '/api/v1/auth/reset-password/validate',
        json={'token': token},
        headers={'X-Forwarded-For': '198.51.100.40'},
    )

    assert response.status_code == status.HTTP_204_NO_CONTENT


@pytest.mark.asyncio
async def test_validate_reset_password_token_expired_logs_neutral(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
) -> None:
    await db_session.execute(delete(AuditLog))
    await db_session.commit()
    user, _password = student_user
    token = await _issue_reset_token(db_session, user, expired=True)

    response = await api_client.post(
        '/api/v1/auth/reset-password/validate',
        json={'token': token},
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert payload['error']['code'] == NEUTRAL_AUTH_ERROR_CODE

    audit_result = await db_session.execute(
        select(AuditLog).where(AuditLog.action == AuthAuditAction.RESET_TOKEN_EXPIRED.value)
    )
    assert audit_result.scalar_one() is not None

    await db_session.execute(delete(AuditLog))
    await db_session.commit()


@pytest.mark.asyncio
async def test_validate_reset_password_token_used_logs_neutral(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
) -> None:
    await db_session.execute(delete(AuditLog))
    await db_session.commit()
    user, _password = student_user
    token = await _issue_reset_token(db_session, user, used=True)

    response = await api_client.post(
        '/api/v1/auth/reset-password/validate',
        json={'token': token},
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert payload['error']['code'] == NEUTRAL_AUTH_ERROR_CODE

    audit_result = await db_session.execute(
        select(AuditLog).where(AuditLog.action == AuthAuditAction.RESET_TOKEN_USED.value)
    )
    assert audit_result.scalar_one() is not None

    await db_session.execute(delete(AuditLog))
    await db_session.commit()


@pytest.mark.asyncio
async def test_validate_reset_password_token_invalid_token_returns_neutral(
    api_client: AsyncClient,
) -> None:
    response = await api_client.post(
        '/api/v1/auth/reset-password/validate',
        json={'token': 'not-a-token'},
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert payload['error']['code'] == NEUTRAL_AUTH_ERROR_CODE


@pytest.mark.asyncio
async def test_reset_password_success_updates_credentials_and_logs(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
    clear_session_calls: list[int],
) -> None:
    user, current_password = student_user
    original_hash = user.hashed_password
    original_token_version = user.token_version
    token = await _issue_reset_token(db_session, user)

    response = await api_client.post(
        '/api/v1/auth/reset-password',
        json={
            'token': token,
            'password': 'Abcdefghij1234567890!@#$%',
        },
        headers={'X-Forwarded-For': '198.51.100.40'},
    )

    assert response.status_code == status.HTTP_200_OK

    await db_session.refresh(user)
    assert user.token_version == original_token_version + 1
    assert user.hashed_password != original_hash

    tokens_result = await db_session.execute(
        select(VerificationToken).where(VerificationToken.user_id == user.id)
    )
    stored_token = tokens_result.scalar_one()
    assert stored_token.used_at is not None

    audit_result = await db_session.execute(
        select(AuditLog).where(AuditLog.action == AuthAuditAction.RESET_SUCCESS.value)
    )
    assert audit_result.scalar_one() is not None

    assert clear_session_calls == [user.id]


@pytest.mark.asyncio
async def test_reset_password_reused_token_returns_neutral_and_logs(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
) -> None:
    user, _password = student_user
    token = await _issue_reset_token(db_session, user, used=True)

    response = await api_client.post(
        '/api/v1/auth/reset-password',
        json={'token': token, 'password': 'Another1!'},
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert payload['error']['code'] == NEUTRAL_AUTH_ERROR_CODE

    audit_result = await db_session.execute(
        select(AuditLog).where(AuditLog.action == AuthAuditAction.RESET_TOKEN_USED.value)
    )
    assert audit_result.scalar_one() is not None


@pytest.mark.asyncio
async def test_reset_password_expired_token_returns_neutral_and_logs(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
) -> None:
    user, _password = student_user
    token = await _issue_reset_token(db_session, user, expired=True)

    response = await api_client.post(
        '/api/v1/auth/reset-password',
        json={'token': token, 'password': 'Another1!'},
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert payload['error']['code'] == NEUTRAL_AUTH_ERROR_CODE

    audit_result = await db_session.execute(
        select(AuditLog).where(AuditLog.action == AuthAuditAction.RESET_TOKEN_EXPIRED.value)
    )
    assert audit_result.scalar_one() is not None


@pytest.mark.asyncio
async def test_reset_password_same_password_rejected(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
) -> None:
    user, current_password = student_user
    token = await _issue_reset_token(db_session, user)

    response = await api_client.post(
        '/api/v1/auth/reset-password',
        json={'token': token, 'password': current_password},
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert payload['error']['code'] == 'RESET_PASSWORD_REUSED'
    assert (
        payload['error']['message'] == 'New password must be different from your current password.'
    )

    token_result = await db_session.execute(
        select(VerificationToken).where(VerificationToken.user_id == user.id)
    )
    stored_token = token_result.scalar_one()
    assert stored_token.used_at is None


@pytest.mark.asyncio
async def test_reset_password_policy_violation_rejected(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
) -> None:
    user, _password = student_user
    token = await _issue_reset_token(db_session, user)

    response = await api_client.post(
        '/api/v1/auth/reset-password',
        json={'token': token, 'password': 'alllowercase'},
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert payload['error']['code'] == 'RESET_PASSWORD_INVALID'
    assert payload['error']['message'] == 'Password must contain at least one number.'
