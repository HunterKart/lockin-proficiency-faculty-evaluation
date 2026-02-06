from __future__ import annotations

from datetime import timedelta

import pytest
from app.core.config import settings
from app.core.timezone import now
from app.models.registration_code import RegistrationCode
from app.models.role import RoleName
from app.models.signup_email_otp import SignupEmailOtp
from app.services.auth import manual_signup as manual_signup_module
from fastapi import status
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = pytest.mark.anyio('asyncio')


@pytest.fixture(autouse=True)
def _stub_manual_signup_email(monkeypatch: pytest.MonkeyPatch) -> None:
    def _enqueue_manual_signup_otp_email(
        *,
        recipient: str,
        code: str,
        expires_in_minutes: int,
        flow: str,
        request_id: str | None = None,
    ) -> str:
        return f'job-otp-{recipient}-{code}'

    def _enqueue_reset_password_email(
        *,
        recipient: str,
        token: str,
        flow: str | None = None,
        request_id: str | None = None,
    ) -> str:
        return f'job-reset-{token}'

    monkeypatch.setattr(
        manual_signup_module,
        'enqueue_manual_signup_otp_email',
        _enqueue_manual_signup_otp_email,
    )
    monkeypatch.setattr(
        manual_signup_module,
        'enqueue_reset_password_email',
        _enqueue_reset_password_email,
    )


async def _create_pending_user(
    api_client: AsyncClient,
    manual_signup_seed: dict[str, object],
    *,
    email: str = 'account@gmail.com',
    username: str = 'tu-23210792',
    school_id: str = '23210792',
    password: str = 'Passw0rd!@',
) -> None:
    codes = manual_signup_seed['codes']
    department = manual_signup_seed['department']
    program = manual_signup_seed['program']
    code_record: RegistrationCode = codes[RoleName.STUDENT]

    verify_response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value},
    )
    ticket = verify_response.json()['ticket']

    details = {
        'schoolId': school_id,
        'username': username,
        'email': email,
        'firstName': 'John',
        'lastName': 'Doe',
        'departmentId': department.id,
        'programId': program.id,
    }
    await api_client.post(
        '/api/v1/public/manual-signup/create-account',
        json={
            'ticket': ticket,
            'details': details,
            'password': password,
            'confirmPassword': password,
        },
    )


async def _get_otp_record(db_session: AsyncSession, *, email: str) -> SignupEmailOtp:
    result = await db_session.execute(select(SignupEmailOtp).where(SignupEmailOtp.email == email))
    record = result.scalar_one_or_none()
    assert record is not None
    await db_session.refresh(record)
    return record


@pytest.mark.asyncio
async def test_resend_cooldown_and_lock(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    await _create_pending_user(api_client, manual_signup_seed)

    otp_record = await _get_otp_record(db_session, email='account@gmail.com')
    otp_record.resend_available_at = now() - timedelta(seconds=1)
    otp_record.resend_count = 0
    otp_record.resend_locked_until = None
    db_session.add(otp_record)
    await db_session.commit()

    response = await api_client.post('/api/v1/public/manual-signup/otp/resend', json={})
    assert response.status_code == status.HTTP_200_OK

    cooldown_response = await api_client.post('/api/v1/public/manual-signup/otp/resend', json={})
    assert cooldown_response.status_code == status.HTTP_400_BAD_REQUEST
    assert cooldown_response.json()['error']['code'] == 'OTP_RESEND_COOLDOWN'

    last_response = response
    for _ in range(settings.manual_signup_resend_lock_attempts - 1):
        otp_record = await _get_otp_record(db_session, email='account@gmail.com')
        otp_record.resend_available_at = now() - timedelta(seconds=1)
        otp_record.resend_locked_until = None
        db_session.add(otp_record)
        await db_session.commit()

        last_response = await api_client.post('/api/v1/public/manual-signup/otp/resend', json={})
        assert last_response.status_code == status.HTTP_200_OK

    otp_record = await _get_otp_record(db_session, email='account@gmail.com')
    assert otp_record.resend_count == settings.manual_signup_resend_lock_attempts
    assert otp_record.resend_locked_until is not None
    assert last_response.json()['resendLockedUntil'] is not None

    locked_response = await api_client.post('/api/v1/public/manual-signup/otp/resend', json={})
    assert locked_response.status_code == status.HTTP_400_BAD_REQUEST
    assert locked_response.json()['error']['code'] == 'OTP_RESEND_LOCKED'


@pytest.mark.asyncio
async def test_change_email_lockout(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    await _create_pending_user(api_client, manual_signup_seed)

    current_email = 'account@gmail.com'
    for idx in range(settings.manual_signup_email_change_limit):
        new_email = f'account+{idx}@gmail.com'
        response = await api_client.post(
            '/api/v1/public/manual-signup/email/change',
            json={
                'oldEmail': current_email,
                'newEmail': new_email,
                'password': 'Passw0rd!@',
            },
        )
        assert response.status_code == status.HTTP_200_OK
        current_email = new_email

    otp_record = await _get_otp_record(db_session, email=current_email)
    locked_until = otp_record.email_change_locked_until
    assert locked_until is not None

    locked_response = await api_client.post(
        '/api/v1/public/manual-signup/email/change',
        json={
            'oldEmail': current_email,
            'newEmail': 'account+locked@gmail.com',
            'password': 'Passw0rd!@',
        },
    )
    assert locked_response.status_code == status.HTTP_400_BAD_REQUEST
    assert locked_response.json()['error']['code'] == 'EMAIL_CHANGE_LOCKED'

    refreshed = await _get_otp_record(db_session, email=current_email)
    assert refreshed.email_change_locked_until is not None
    assert refreshed.email_change_locked_until >= locked_until


@pytest.mark.asyncio
async def test_wrong_otp_lockout(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    await _create_pending_user(api_client, manual_signup_seed)

    for _ in range(settings.manual_signup_wrong_otp_free_attempts):
        response = await api_client.post(
            '/api/v1/public/manual-signup/otp/verify',
            json={'code': '000000'},
        )
        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert response.json()['error']['code'] == 'OTP_INVALID'

    locked_response = await api_client.post(
        '/api/v1/public/manual-signup/otp/verify',
        json={'code': '000000'},
    )
    assert locked_response.status_code == status.HTTP_400_BAD_REQUEST
    assert locked_response.json()['error']['code'] == 'OTP_LOCKED'

    otp_record = await _get_otp_record(db_session, email='account@gmail.com')
    attempts_before = otp_record.verification_attempts

    still_locked = await api_client.post(
        '/api/v1/public/manual-signup/otp/verify',
        json={'code': '000000'},
    )
    assert still_locked.status_code == status.HTTP_400_BAD_REQUEST
    assert still_locked.json()['error']['code'] == 'OTP_LOCKED'

    otp_record = await _get_otp_record(db_session, email='account@gmail.com')
    assert otp_record.verification_attempts == attempts_before
