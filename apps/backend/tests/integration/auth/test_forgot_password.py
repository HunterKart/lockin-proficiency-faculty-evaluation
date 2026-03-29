from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.models.audit_log import AuditLog
from app.models.user import User
from app.services.auth.audit import AuthAuditAction
from app.services.auth.forgot_policy import ForgotPasswordPolicyService
from fastapi import status
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

EmailCall = dict[str, str]


@pytest.fixture(autouse=True)
def _reset_mail_sender_cache(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.services.auth import email as email_module

    email_module.get_mail_config.cache_clear()
    email_module.get_fastmail_client.cache_clear()


def _patch_email_sender(monkeypatch: pytest.MonkeyPatch, calls: list[EmailCall]) -> None:
    from app.services.auth import user_manager as user_manager_module

    def _enqueue_reset_password_email(
        *,
        recipient: str,
        token: str,
        flow: str | None = None,
        request_id: str | None = None,
    ) -> str:
        calls.append({'recipient': recipient, 'token': token})
        return f'job-{token}'

    monkeypatch.setattr(
        user_manager_module,
        'enqueue_reset_password_email',
        _enqueue_reset_password_email,
    )


@pytest.mark.asyncio
async def test_forgot_password_known_user_sends_email_and_logs_event(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user, _password = student_user
    calls: list[EmailCall] = []
    _patch_email_sender(monkeypatch, calls)

    response = await api_client.post(
        '/api/v1/auth/forgot-password',
        json={'email': user.email},
        headers={'X-Forwarded-For': '198.51.100.10'},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED
    body = response.json()
    assert body['policy']['accepted'] is True
    assert calls and calls[0]['recipient'] == user.email
    assert calls[0]['token']

    result = await db_session.execute(
        select(AuditLog).where(AuditLog.action == AuthAuditAction.FORGOT_PASSWORD_SENT.value)
    )
    records = result.scalars().all()
    assert len(records) == 1
    assert records[0].actor_user_id == user.id


@pytest.mark.asyncio
async def test_forgot_password_unknown_email_neutral_response_no_side_effects(
    api_client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[EmailCall] = []
    _patch_email_sender(monkeypatch, calls)

    response = await api_client.post(
        '/api/v1/auth/forgot-password',
        json={'email': 'missing@example.edu'},
        headers={'X-Forwarded-For': '198.51.100.20'},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED
    body = response.json()
    assert body['policy']['accepted'] is True
    assert not calls

    result = await db_session.execute(
        select(AuditLog).where(AuditLog.action == AuthAuditAction.FORGOT_PASSWORD_SENT.value)
    )
    assert result.scalars().first() is None


@pytest.mark.asyncio
async def test_forgot_password_rate_limit_blocks_additional_sends(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
    monkeypatch: pytest.MonkeyPatch,
    forgot_policy_service: ForgotPasswordPolicyService,
) -> None:
    user, _password = student_user
    calls: list[EmailCall] = []
    _patch_email_sender(monkeypatch, calls)

    import app.services.auth.forgot_policy as forgot_policy_module

    clock = {'now': datetime.now(tz=UTC)}
    monkeypatch.setattr(forgot_policy_module, 'tz_now', lambda: clock['now'])

    forgot_policy_service._cooldown_seconds = 2

    first = await api_client.post(
        '/api/v1/auth/forgot-password',
        json={'email': user.email},
        headers={'X-Forwarded-For': '198.51.100.30'},
    )
    assert first.status_code == status.HTTP_202_ACCEPTED
    assert first.json()['policy']['accepted'] is True
    assert len(calls) == 1

    second = await api_client.post(
        '/api/v1/auth/forgot-password',
        json={'email': user.email},
        headers={'X-Forwarded-For': '198.51.100.30'},
    )
    assert second.status_code == status.HTTP_202_ACCEPTED
    policy = second.json()['policy']
    assert policy['accepted'] is False
    assert policy['cooldown']['active'] is True
    assert len(calls) == 1

    clock['now'] = clock['now'] + timedelta(seconds=2.5)

    third = await api_client.post(
        '/api/v1/auth/forgot-password',
        json={'email': user.email},
        headers={'X-Forwarded-For': '198.51.100.30'},
    )
    assert third.status_code == status.HTTP_202_ACCEPTED
    assert third.json()['policy']['accepted'] is True
    assert len(calls) == 2

    result = await db_session.execute(
        select(AuditLog).where(AuditLog.action == AuthAuditAction.FORGOT_PASSWORD_SENT.value)
    )
    records = result.scalars().all()
    assert len(records) == 2
