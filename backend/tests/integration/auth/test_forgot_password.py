from __future__ import annotations

import pytest
from app.models.audit_log import AuditLog
from app.models.user import User
from app.services.auth.audit import AuthAuditAction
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

    class DummySender:
        async def send_reset_password_email(
            self, *, recipient: str, token: str, background_tasks=None
        ) -> None:
            calls.append({'recipient': recipient, 'token': token})

    monkeypatch.setattr(user_manager_module, 'get_auth_email_sender', lambda: DummySender())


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
) -> None:
    user, _password = student_user
    calls: list[EmailCall] = []
    _patch_email_sender(monkeypatch, calls)

    for _attempt in range(4):
        response = await api_client.post(
            '/api/v1/auth/forgot-password',
            json={'email': user.email},
            headers={'X-Forwarded-For': '198.51.100.30'},
        )
        assert response.status_code == status.HTTP_202_ACCEPTED

    assert len(calls) == 3

    result = await db_session.execute(
        select(AuditLog).where(AuditLog.action == AuthAuditAction.FORGOT_PASSWORD_SENT.value)
    )
    records = result.scalars().all()
    assert len(records) == 3
