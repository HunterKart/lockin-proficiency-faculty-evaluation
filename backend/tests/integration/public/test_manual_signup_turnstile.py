from __future__ import annotations

from datetime import timedelta

import pytest
from app.api.v1.endpoints import public_manual_signup as manual_signup_endpoints_module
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


@pytest.fixture
def enable_turnstile(monkeypatch: pytest.MonkeyPatch) -> None:
    custom_settings = settings.model_copy(
        update={'turnstile_enabled': True, 'turnstile_secret_key': 'test-secret'}
    )
    monkeypatch.setattr(manual_signup_endpoints_module, 'settings', custom_settings)


async def _create_pending_user(
    api_client: AsyncClient,
    manual_signup_seed: dict[str, object],
    *,
    verification_token: str | None = None,
) -> None:
    codes = manual_signup_seed['codes']
    department = manual_signup_seed['department']
    program = manual_signup_seed['program']
    code_record: RegistrationCode = codes[RoleName.STUDENT]

    verify_payload: dict[str, str] = {'accessCode': code_record.code_value}
    if verification_token is not None:
        verify_payload['verificationToken'] = verification_token

    verify_response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json=verify_payload,
    )
    ticket = verify_response.json()['ticket']

    details = {
        'schoolId': '23210792',
        'username': 'tu-23210792',
        'email': 'account@gmail.com',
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
            'password': 'Passw0rd!@',
            'confirmPassword': 'Passw0rd!@',
        },
    )


@pytest.mark.asyncio
async def test_access_code_verify_does_not_require_turnstile(
    api_client: AsyncClient,
    manual_signup_seed: dict[str, object],
    enable_turnstile: None,
) -> None:
    codes = manual_signup_seed['codes']
    code_record: RegistrationCode = codes[RoleName.STUDENT]

    missing = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value},
    )
    assert missing.status_code == status.HTTP_200_OK

    ok = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value, 'verificationToken': 'token'},
    )
    assert ok.status_code == status.HTTP_200_OK


@pytest.mark.asyncio
async def test_pending_resume_requires_turnstile(
    api_client: AsyncClient,
    manual_signup_seed: dict[str, object],
    enable_turnstile: None,
) -> None:
    await _create_pending_user(api_client, manual_signup_seed, verification_token='token')

    missing = await api_client.post(
        '/api/v1/public/manual-signup/pending/resume',
        json={'identifier': 'account@gmail.com', 'password': 'Passw0rd!@'},
    )
    assert missing.status_code == status.HTTP_400_BAD_REQUEST
    assert missing.json()['error']['code'] == 'HUMAN_VERIFICATION_FAILED'

    ok = await api_client.post(
        '/api/v1/public/manual-signup/pending/resume',
        json={
            'identifier': 'account@gmail.com',
            'password': 'Passw0rd!@',
            'verificationToken': 'token',
        },
    )
    assert ok.status_code == status.HTTP_200_OK


@pytest.mark.asyncio
async def test_pending_password_reset_request_requires_turnstile(
    api_client: AsyncClient,
    manual_signup_seed: dict[str, object],
    enable_turnstile: None,
) -> None:
    await _create_pending_user(api_client, manual_signup_seed, verification_token='token')

    missing = await api_client.post(
        '/api/v1/public/manual-signup/password/reset/request',
        json={'identifier': 'account@gmail.com'},
    )
    assert missing.status_code == status.HTTP_400_BAD_REQUEST
    assert missing.json()['error']['code'] == 'HUMAN_VERIFICATION_FAILED'

    ok = await api_client.post(
        '/api/v1/public/manual-signup/password/reset/request',
        json={'identifier': 'account@gmail.com', 'verificationToken': 'token'},
    )
    assert ok.status_code == status.HTTP_200_OK


@pytest.mark.asyncio
async def test_verify_otp_requires_turnstile(
    api_client: AsyncClient,
    manual_signup_seed: dict[str, object],
    enable_turnstile: None,
) -> None:
    await _create_pending_user(api_client, manual_signup_seed, verification_token='token')

    missing_verify = await api_client.post(
        '/api/v1/public/manual-signup/otp/verify',
        json={'code': '000000'},
    )
    assert missing_verify.status_code == status.HTTP_400_BAD_REQUEST
    assert missing_verify.json()['error']['code'] == 'HUMAN_VERIFICATION_FAILED'

    with_token = await api_client.post(
        '/api/v1/public/manual-signup/otp/verify',
        json={'code': '000000', 'verificationToken': 'token'},
    )
    assert with_token.status_code in {status.HTTP_200_OK, status.HTTP_400_BAD_REQUEST}
    if with_token.status_code == status.HTTP_400_BAD_REQUEST:
        assert with_token.json()['error']['code'] != 'HUMAN_VERIFICATION_FAILED'


@pytest.mark.asyncio
async def test_resend_without_turnstile_and_change_email_requires_turnstile(
    api_client: AsyncClient,
    manual_signup_seed: dict[str, object],
    db_session: AsyncSession,
    enable_turnstile: None,
) -> None:
    await _create_pending_user(api_client, manual_signup_seed, verification_token='token')

    otp_result = await db_session.execute(
        select(SignupEmailOtp).where(SignupEmailOtp.email == 'account@gmail.com')
    )
    otp_record = otp_result.scalar_one_or_none()
    assert otp_record is not None
    otp_record.resend_available_at = now() - timedelta(seconds=1)
    db_session.add(otp_record)
    await db_session.commit()

    missing_resend = await api_client.post('/api/v1/public/manual-signup/otp/resend', json={})
    assert missing_resend.status_code == status.HTTP_200_OK

    missing_change = await api_client.post(
        '/api/v1/public/manual-signup/email/change',
        json={
            'oldEmail': 'account@gmail.com',
            'newEmail': 'account+1@gmail.com',
            'password': 'Passw0rd!@',
        },
    )
    assert missing_change.status_code == status.HTTP_400_BAD_REQUEST
    assert missing_change.json()['error']['code'] == 'HUMAN_VERIFICATION_FAILED'

    ok_change = await api_client.post(
        '/api/v1/public/manual-signup/email/change',
        json={
            'oldEmail': 'account@gmail.com',
            'newEmail': 'account+1@gmail.com',
            'password': 'Passw0rd!@',
            'verificationToken': 'token',
        },
    )
    assert ok_change.status_code == status.HTTP_200_OK
