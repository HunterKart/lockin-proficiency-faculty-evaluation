from __future__ import annotations

import asyncio
from datetime import timedelta
from uuid import uuid4

import pytest
from app.core.timezone import now
from app.models.audit_log import AuditLog
from app.models.registration_code import RegistrationCode
from app.models.role import RoleName
from app.models.signup_email_otp import SignupEmailOtp
from app.models.user import User, UserStatus
from app.models.verification_token import VerificationIntent, VerificationToken
from app.services.auth import manual_signup as manual_signup_module
from app.services.auth.manual_signup_tokens import create_pending_signup_token
from app.services.auth.otp import hash_otp_code
from app.services.auth.user_manager import UserManager
from app.services.queue import EmailEnqueueError
from app.services.registration.access_codes import MAX_USES_UNLIMITED
from fastapi import status
from fastapi_users.jwt import generate_jwt
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = pytest.mark.anyio('asyncio')

ACCESS_CODE_ERROR = 'ACCESS_CODE_INVALID'
password_helper = PasswordHelper()
TEST_VERIFICATION_TOKEN = 'token'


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
) -> dict[str, str]:
    codes = manual_signup_seed['codes']
    department = manual_signup_seed['department']
    program = manual_signup_seed['program']
    code_record: RegistrationCode = codes[RoleName.STUDENT]

    verify_response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value, 'verificationToken': TEST_VERIFICATION_TOKEN},
    )
    ticket = verify_response.json()['ticket']

    details = {
        'schoolId': school_id,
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

    return {
        'email': email,
        'username': username,
        'password': password,
    }


async def _issue_pending_reset_token(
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
    expires_at = now() + timedelta(seconds=UserManager.reset_password_token_lifetime_seconds)
    if expired:
        expires_at = now() - timedelta(minutes=1)

    record = VerificationToken(
        user_id=user.id,
        university_id=user.university_id,
        intent=VerificationIntent.RESET_PASSWORD,
        jti=token_jti,
        expires_at=expires_at,
        used_at=now() if used else None,
    )
    db_session.add(record)
    await db_session.commit()
    return token


@pytest.mark.asyncio
async def test_verify_access_code_success_does_not_consume(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    codes = manual_signup_seed['codes']
    code_record: RegistrationCode = codes[RoleName.STUDENT]

    response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value},
    )

    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert body['role'] == RoleName.STUDENT.value
    assert body['university']['id'] == manual_signup_seed['university'].id
    assert body['ticket']
    assert body['departments']
    assert body['programsLookup']['mode'] == 'byDepartment'

    await db_session.refresh(code_record)
    assert code_record.current_uses == 0


@pytest.mark.asyncio
async def test_verify_access_code_accepts_trimmed_case_insensitive_input(
    api_client: AsyncClient,
    manual_signup_seed: dict[str, object],
) -> None:
    code_record: RegistrationCode = manual_signup_seed['codes'][RoleName.STUDENT]
    response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': f'  {code_record.code_value.lower()}  '},
    )
    assert response.status_code == status.HTTP_200_OK
    assert response.json()['ticket']


@pytest.mark.asyncio
async def test_verify_access_code_rejects_invalid_code(api_client: AsyncClient) -> None:
    response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': 'INVALID-CODE'},
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == ACCESS_CODE_ERROR
    assert 'requestId' in body
    assert 'university' not in body
    assert 'role' not in body


@pytest.mark.asyncio
async def test_verify_access_code_rejects_expired_code(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    codes = manual_signup_seed['codes']
    code_record: RegistrationCode = codes[RoleName.FACULTY]
    code_record.expires_at = now() - timedelta(minutes=1)
    db_session.add(code_record)
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value},
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == ACCESS_CODE_ERROR


@pytest.mark.asyncio
async def test_create_account_returns_503_when_otp_email_enqueue_fails(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _raise_enqueue_email(**kwargs) -> str:  # pragma: no cover - stub
        raise EmailEnqueueError('queue unavailable')

    monkeypatch.setattr(
        manual_signup_module,
        'enqueue_manual_signup_otp_email',
        _raise_enqueue_email,
    )

    code_record: RegistrationCode = manual_signup_seed['codes'][RoleName.STUDENT]
    verify_response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value, 'verificationToken': TEST_VERIFICATION_TOKEN},
    )
    assert verify_response.status_code == status.HTTP_200_OK
    ticket = verify_response.json()['ticket']

    response = await api_client.post(
        '/api/v1/public/manual-signup/create-account',
        json={
            'ticket': ticket,
            'details': {
                'schoolId': '23210793',
                'email': 'queue.fail@example.com',
                'firstName': 'Queue',
                'lastName': 'Fail',
                'departmentId': manual_signup_seed['department'].id,
                'programId': manual_signup_seed['program'].id,
            },
            'password': 'Passw0rd!@',
            'confirmPassword': 'Passw0rd!@',
        },
    )

    assert response.status_code == status.HTTP_503_SERVICE_UNAVAILABLE
    payload = response.json()
    assert payload['error']['code'] == 'EMAIL_DELIVERY_FAILED'

    await db_session.refresh(code_record)
    assert code_record.current_uses == 0

    user_result = await db_session.execute(
        select(User).where(User.email == 'queue.fail@example.com')
    )
    assert user_result.scalar_one_or_none() is None


@pytest.mark.asyncio
async def test_verify_access_code_rejects_exhausted_code(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    codes = manual_signup_seed['codes']
    code_record: RegistrationCode = codes[RoleName.STUDENT]
    code_record.current_uses = code_record.max_uses
    db_session.add(code_record)
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value},
    )

    assert response.status_code == status.HTTP_409_CONFLICT
    body = response.json()
    assert body['error']['code'] == 'ACCESS_CODE_EXHAUSTED'


@pytest.mark.asyncio
async def test_verify_access_code_rejects_ineligible_role(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
    roles: dict[RoleName, object],
) -> None:
    university = manual_signup_seed['university']
    admin_role = roles[RoleName.UNIVERSITY_ADMIN]
    code = RegistrationCode(
        university_id=university.id,
        role_id=admin_role.id,
        code_value='TU-ADMIN-001',
        max_uses=1,
        current_uses=0,
        status='active',
        expires_at=now() + timedelta(days=1),
    )
    db_session.add(code)
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code.code_value},
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == ACCESS_CODE_ERROR


@pytest.mark.asyncio
async def test_create_account_and_verify_otp_happy_path(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    codes = manual_signup_seed['codes']
    department = manual_signup_seed['department']
    program = manual_signup_seed['program']
    code_record: RegistrationCode = codes[RoleName.STUDENT]

    verify_response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value},
    )
    assert verify_response.status_code == status.HTTP_200_OK
    ticket = verify_response.json()['ticket']

    details = {
        'schoolId': '23210792',
        'email': 'account@gmail.com',
        'firstName': 'John',
        'lastName': 'Doe',
        'departmentId': department.id,
        'programId': program.id,
    }
    password = 'Passw0rd!@'
    create_response = await api_client.post(
        '/api/v1/public/manual-signup/create-account',
        json={
            'ticket': ticket,
            'details': details,
            'password': password,
            'confirmPassword': password,
        },
    )

    assert create_response.status_code == status.HTTP_201_CREATED
    create_body = create_response.json()
    assert create_body['pending'] is True
    assert create_body['email'] == details['email']

    await db_session.refresh(code_record)
    assert code_record.current_uses == 1

    user_result = await db_session.execute(select(User).where(User.email == details['email']))
    user = user_result.scalar_one()
    assert user.status == UserStatus.UNVERIFIED
    assert user.is_active is False
    assert user.is_verified is False

    login_response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': details['email'], 'password': password},
    )
    assert login_response.status_code == status.HTTP_401_UNAUTHORIZED

    otp_result = await db_session.execute(
        select(SignupEmailOtp).where(SignupEmailOtp.user_id == user.id)
    )
    otp = otp_result.scalar_one()
    otp.code_hash = hash_otp_code('123456')
    otp.expires_at = now() + timedelta(minutes=5)
    db_session.add(otp)
    await db_session.commit()

    verify_otp_response = await api_client.post(
        '/api/v1/public/manual-signup/otp/verify',
        json={'code': '123456', 'verificationToken': TEST_VERIFICATION_TOKEN},
    )
    assert verify_otp_response.status_code == status.HTTP_200_OK
    assert verify_otp_response.json()['activated'] is True

    await db_session.refresh(user)
    assert user.status == UserStatus.ACTIVE
    assert user.is_active is True
    assert user.is_verified is True

    audit_result = await db_session.execute(
        select(AuditLog.action)
        .where(
            AuditLog.target_entity == 'registration_code',
            AuditLog.target_id == code_record.id,
        )
        .order_by(AuditLog.id.asc())
    )
    actions = [row[0] for row in audit_result.all()]
    assert 'ACCESS_CODE_REDEEMED' in actions
    assert 'ACCESS_CODE_MAX_USAGE_REACHED' in actions


@pytest.mark.asyncio
async def test_create_account_unlimited_code_emits_redeemed_without_max_usage_audit(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    codes = manual_signup_seed['codes']
    department = manual_signup_seed['department']
    program = manual_signup_seed['program']
    code_record: RegistrationCode = codes[RoleName.STUDENT]
    code_record.max_uses = MAX_USES_UNLIMITED
    db_session.add(code_record)
    await db_session.commit()

    verify_response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value},
    )
    assert verify_response.status_code == status.HTTP_200_OK
    ticket = verify_response.json()['ticket']

    create_response = await api_client.post(
        '/api/v1/public/manual-signup/create-account',
        json={
            'ticket': ticket,
            'details': {
                'schoolId': '25220001',
                'username': 'tu-25220001',
                'email': 'unlimited@gmail.com',
                'firstName': 'Uma',
                'lastName': 'Limitless',
                'departmentId': department.id,
                'programId': program.id,
            },
            'password': 'Passw0rd!@',
            'confirmPassword': 'Passw0rd!@',
        },
    )
    assert create_response.status_code == status.HTTP_201_CREATED

    audit_result = await db_session.execute(
        select(AuditLog.action)
        .where(
            AuditLog.target_entity == 'registration_code',
            AuditLog.target_id == code_record.id,
        )
        .order_by(AuditLog.id.asc())
    )
    actions = [row[0] for row in audit_result.all()]
    assert 'ACCESS_CODE_REDEEMED' in actions
    assert 'ACCESS_CODE_MAX_USAGE_REACHED' not in actions


@pytest.mark.asyncio
async def test_failed_create_account_does_not_emit_redeemed_audit(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    code_record: RegistrationCode = manual_signup_seed['codes'][RoleName.STUDENT]

    response = await api_client.post(
        '/api/v1/public/manual-signup/create-account',
        json={
            'ticket': 'invalid-ticket',
            'details': {
                'schoolId': '25220002',
                'username': 'tu-25220002',
                'email': 'bad-ticket@gmail.com',
                'firstName': 'Bad',
                'lastName': 'Ticket',
                'departmentId': manual_signup_seed['department'].id,
                'programId': manual_signup_seed['program'].id,
            },
            'password': 'Passw0rd!@',
            'confirmPassword': 'Passw0rd!@',
        },
    )
    assert response.status_code == status.HTTP_400_BAD_REQUEST

    audit_result = await db_session.execute(
        select(AuditLog.action).where(
            AuditLog.target_entity == 'registration_code',
            AuditLog.target_id == code_record.id,
            AuditLog.action == 'ACCESS_CODE_REDEEMED',
        )
    )
    assert audit_result.scalar_one_or_none() is None


@pytest.mark.asyncio
async def test_access_code_consumption_concurrency(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    codes = manual_signup_seed['codes']
    department = manual_signup_seed['department']
    program = manual_signup_seed['program']
    code_record: RegistrationCode = codes[RoleName.STUDENT]

    verify_response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value},
    )
    assert verify_response.status_code == status.HTTP_200_OK
    ticket = verify_response.json()['ticket']

    async def _create(details_suffix: str) -> int:
        response = await api_client.post(
            '/api/v1/public/manual-signup/create-account',
            json={
                'ticket': ticket,
                'details': {
                    'schoolId': f'23210{details_suffix}',
                    'email': f'account{details_suffix}@gmail.com',
                    'firstName': 'John',
                    'lastName': 'Doe',
                    'departmentId': department.id,
                    'programId': program.id,
                },
                'password': 'Passw0rd!@',
                'confirmPassword': 'Passw0rd!@',
            },
        )
        return response.status_code

    status_codes = await asyncio.gather(_create('01'), _create('02'))
    assert sorted(status_codes) == [status.HTTP_201_CREATED, status.HTTP_409_CONFLICT]

    await db_session.refresh(code_record)
    assert code_record.current_uses == 1


@pytest.mark.asyncio
async def test_create_account_rejects_non_alphanumeric_school_id(
    api_client: AsyncClient,
    manual_signup_seed: dict[str, object],
) -> None:
    codes = manual_signup_seed['codes']
    department = manual_signup_seed['department']
    program = manual_signup_seed['program']
    code_record: RegistrationCode = codes[RoleName.STUDENT]

    verify_response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value},
    )
    assert verify_response.status_code == status.HTTP_200_OK
    ticket = verify_response.json()['ticket']

    response = await api_client.post(
        '/api/v1/public/manual-signup/create-account',
        json={
            'ticket': ticket,
            'details': {
                'schoolId': '23210-792',
                'email': 'account.short@example.edu',
                'firstName': 'John',
                'lastName': 'Doe',
                'departmentId': department.id,
                'programId': program.id,
            },
            'password': 'Passw0rd!@',
            'confirmPassword': 'Passw0rd!@',
        },
    )

    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    payload = response.json()
    assert payload['error']['code'] == 'REQUEST_VALIDATION_ERROR'
    errors = payload['error'].get('meta', {}).get('errors', [])
    school_id_error = next(
        (entry for entry in errors if entry.get('loc', [None])[-1] == 'schoolId'),
        None,
    )
    assert school_id_error is not None


@pytest.mark.asyncio
async def test_create_account_reuses_existing_pending_signup_without_double_consumption(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    codes = manual_signup_seed['codes']
    department = manual_signup_seed['department']
    program = manual_signup_seed['program']
    code_record: RegistrationCode = codes[RoleName.STUDENT]

    verify_response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value},
    )
    assert verify_response.status_code == status.HTTP_200_OK
    ticket = verify_response.json()['ticket']

    payload = {
        'ticket': ticket,
        'details': {
            'schoolId': '555001',
            'email': 'pending.reuse@example.edu',
            'firstName': 'Pending',
            'lastName': 'Reuse',
            'departmentId': department.id,
            'programId': program.id,
        },
        'password': 'Passw0rd!@',
        'confirmPassword': 'Passw0rd!@',
    }

    first = await api_client.post('/api/v1/public/manual-signup/create-account', json=payload)
    second = await api_client.post('/api/v1/public/manual-signup/create-account', json=payload)
    assert first.status_code == status.HTTP_201_CREATED
    assert second.status_code == status.HTTP_201_CREATED

    await db_session.refresh(code_record)
    assert code_record.current_uses == 1

    users_result = await db_session.execute(
        select(User).where(User.email == 'pending.reuse@example.edu')
    )
    users = users_result.scalars().all()
    assert len(users) == 1


@pytest.mark.asyncio
async def test_stale_pending_signup_is_reclaimed_and_access_code_usage_restored(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    custom_settings = manual_signup_module.settings.model_copy(
        update={'manual_signup_pending_reclaim_seconds': 1}
    )
    monkeypatch.setattr(manual_signup_module, 'settings', custom_settings)

    codes = manual_signup_seed['codes']
    department = manual_signup_seed['department']
    program = manual_signup_seed['program']
    code_record: RegistrationCode = codes[RoleName.STUDENT]

    verify_response = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value},
    )
    assert verify_response.status_code == status.HTTP_200_OK
    ticket = verify_response.json()['ticket']

    first_create = await api_client.post(
        '/api/v1/public/manual-signup/create-account',
        json={
            'ticket': ticket,
            'details': {
                'schoolId': '700001',
                'email': 'stale.pending@example.edu',
                'firstName': 'Stale',
                'lastName': 'Pending',
                'departmentId': department.id,
                'programId': program.id,
            },
            'password': 'Passw0rd!@',
            'confirmPassword': 'Passw0rd!@',
        },
    )
    assert first_create.status_code == status.HTTP_201_CREATED

    stale_user = (
        await db_session.execute(select(User).where(User.email == 'stale.pending@example.edu'))
    ).scalar_one()
    stale_otp = (
        await db_session.execute(
            select(SignupEmailOtp).where(SignupEmailOtp.user_id == stale_user.id)
        )
    ).scalar_one()
    stale_otp.last_sent_at = now() - timedelta(days=2)
    refreshed_code = await db_session.get(RegistrationCode, code_record.id)
    assert refreshed_code is not None
    refreshed_code.max_uses = 1
    refreshed_code.current_uses = 1
    db_session.add_all([stale_otp, refreshed_code])
    await db_session.commit()

    verify_again = await api_client.post(
        '/api/v1/public/manual-signup/access-code/verify',
        json={'accessCode': code_record.code_value},
    )
    assert verify_again.status_code == status.HTTP_200_OK
    second_ticket = verify_again.json()['ticket']

    second_create = await api_client.post(
        '/api/v1/public/manual-signup/create-account',
        json={
            'ticket': second_ticket,
            'details': {
                'schoolId': '700002',
                'email': 'fresh.pending@example.edu',
                'firstName': 'Fresh',
                'lastName': 'Pending',
                'departmentId': department.id,
                'programId': program.id,
            },
            'password': 'Passw0rd!@',
            'confirmPassword': 'Passw0rd!@',
        },
    )
    assert second_create.status_code == status.HTTP_201_CREATED

    db_session.expire_all()
    removed = (
        await db_session.execute(select(User).where(User.email == 'stale.pending@example.edu'))
    ).scalar_one_or_none()
    assert removed is None
    fresh = (
        await db_session.execute(select(User).where(User.email == 'fresh.pending@example.edu'))
    ).scalar_one_or_none()
    assert fresh is not None
    await db_session.refresh(refreshed_code)
    assert refreshed_code.current_uses == 1


@pytest.mark.asyncio
async def test_discard_pending_signup_cleans_records_and_reclaims_usage(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    await _create_pending_user(api_client, manual_signup_seed, email='discard.me@example.edu')

    user = (
        await db_session.execute(select(User).where(User.email == 'discard.me@example.edu'))
    ).scalar_one()
    assert user.status == UserStatus.UNVERIFIED
    assert user.registration_code_id is not None

    code_record = await db_session.get(RegistrationCode, user.registration_code_id)
    assert code_record is not None
    await db_session.refresh(code_record)
    assert code_record.current_uses == 1

    discard_response = await api_client.post('/api/v1/public/manual-signup/pending/discard')
    assert discard_response.status_code == status.HTTP_200_OK
    assert discard_response.json() == {'ok': True, 'cleaned': True}
    assert 'manual_signup_token=' in (discard_response.headers.get('set-cookie') or '')

    db_session.expire_all()
    removed_user = (
        await db_session.execute(select(User).where(User.email == 'discard.me@example.edu'))
    ).scalar_one_or_none()
    assert removed_user is None
    await db_session.refresh(code_record)
    assert code_record.current_uses == 0


@pytest.mark.asyncio
async def test_discard_pending_signup_is_idempotent_without_cookie(
    api_client: AsyncClient,
) -> None:
    api_client.cookies.clear()

    response = await api_client.post('/api/v1/public/manual-signup/pending/discard')

    assert response.status_code == status.HTTP_200_OK
    assert response.json() == {'ok': True, 'cleaned': False}
    assert 'manual_signup_token=' in (response.headers.get('set-cookie') or '')


@pytest.mark.asyncio
async def test_discard_pending_signup_does_not_delete_active_users(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
) -> None:
    active_user, _ = student_user
    active_user_id = active_user.id
    pending_token, _ = create_pending_signup_token(active_user_id, active_user.university_id)
    api_client.cookies.set('manual_signup_token', pending_token)

    response = await api_client.post('/api/v1/public/manual-signup/pending/discard')

    assert response.status_code == status.HTTP_200_OK
    assert response.json() == {'ok': True, 'cleaned': False}

    db_session.expire_all()
    persisted_active_user = await db_session.get(User, active_user_id)
    assert persisted_active_user is not None
    assert persisted_active_user.status == UserStatus.ACTIVE
    assert persisted_active_user.is_active is True


@pytest.mark.asyncio
async def test_resume_pending_success_sets_cookie(
    api_client: AsyncClient,
    manual_signup_seed: dict[str, object],
) -> None:
    payload = await _create_pending_user(api_client, manual_signup_seed)
    api_client.cookies.clear()

    response = await api_client.post(
        '/api/v1/public/manual-signup/pending/resume',
        json={
            'identifier': payload['email'],
            'password': payload['password'],
            'verificationToken': TEST_VERIFICATION_TOKEN,
        },
    )

    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert body['email'] == payload['email']
    assert 'manual_signup_token' in (response.headers.get('set-cookie') or '')


@pytest.mark.asyncio
async def test_resume_pending_rejects_wrong_password(
    api_client: AsyncClient,
    manual_signup_seed: dict[str, object],
) -> None:
    payload = await _create_pending_user(api_client, manual_signup_seed)
    api_client.cookies.clear()

    response = await api_client.post(
        '/api/v1/public/manual-signup/pending/resume',
        json={
            'identifier': payload['email'],
            'password': 'WrongPass!1',
            'verificationToken': TEST_VERIFICATION_TOKEN,
        },
    )

    assert response.status_code == status.HTTP_401_UNAUTHORIZED
    body = response.json()
    assert body['error']['code'] == 'PENDING_RESUME_INVALID'
    assert 'requestId' in body


@pytest.mark.asyncio
async def test_resume_pending_rejects_active_user(
    api_client: AsyncClient,
    student_user: tuple[User, str],
) -> None:
    user, password = student_user
    api_client.cookies.clear()

    response = await api_client.post(
        '/api/v1/public/manual-signup/pending/resume',
        json={
            'identifier': user.email,
            'password': password,
            'verificationToken': TEST_VERIFICATION_TOKEN,
        },
    )

    assert response.status_code == status.HTTP_401_UNAUTHORIZED
    body = response.json()
    assert body['error']['code'] == 'PENDING_RESUME_INVALID'


@pytest.mark.asyncio
async def test_resume_pending_expired_otp_issues_new_otp(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    payload = await _create_pending_user(api_client, manual_signup_seed)
    api_client.cookies.clear()

    user_result = await db_session.execute(select(User).where(User.email == payload['email']))
    user = user_result.scalar_one()
    otp_result = await db_session.execute(
        select(SignupEmailOtp).where(SignupEmailOtp.user_id == user.id)
    )
    otp_record = otp_result.scalar_one()
    otp_record.expires_at = now() - timedelta(minutes=1)
    otp_record.resend_available_at = now() - timedelta(seconds=1)
    db_session.add(otp_record)
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/public/manual-signup/pending/resume',
        json={
            'identifier': payload['email'],
            'password': payload['password'],
            'verificationToken': TEST_VERIFICATION_TOKEN,
        },
    )

    assert response.status_code == status.HTTP_200_OK
    await db_session.refresh(otp_record)
    assert otp_record.expires_at > now().replace(tzinfo=None)
    assert otp_record.resend_count == 1


@pytest.mark.asyncio
async def test_resume_pending_resend_cooldown_blocks_new_otp(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    payload = await _create_pending_user(api_client, manual_signup_seed)
    api_client.cookies.clear()

    user_result = await db_session.execute(select(User).where(User.email == payload['email']))
    user = user_result.scalar_one()
    otp_result = await db_session.execute(
        select(SignupEmailOtp).where(SignupEmailOtp.user_id == user.id)
    )
    otp_record = otp_result.scalar_one()
    expired_at = now() - timedelta(minutes=1)
    otp_record.expires_at = expired_at
    otp_record.resend_available_at = now() + timedelta(seconds=30)
    otp_record.resend_count = 0
    db_session.add(otp_record)
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/public/manual-signup/pending/resume',
        json={
            'identifier': payload['email'],
            'password': payload['password'],
            'verificationToken': TEST_VERIFICATION_TOKEN,
        },
    )

    assert response.status_code == status.HTTP_200_OK
    await db_session.refresh(otp_record)
    assert otp_record.expires_at == expired_at.replace(tzinfo=None)
    assert otp_record.resend_count == 0


@pytest.mark.asyncio
async def test_pending_details_roundtrip(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    department = manual_signup_seed['department']
    program = manual_signup_seed['program']
    await _create_pending_user(api_client, manual_signup_seed)

    details_response = await api_client.get('/api/v1/public/manual-signup/pending/details')
    assert details_response.status_code == status.HTTP_200_OK
    details = details_response.json()
    assert details['role'] == RoleName.STUDENT.value
    assert details['schoolId'] == '23210792'
    assert details['firstName'] == 'John'
    assert details['lastName'] == 'Doe'
    assert details['username'] == 'tu-23210792'
    assert details['departmentId'] == department.id
    assert details['programId'] == program.id
    assert details['departments']
    assert details['programs']

    programs_response = await api_client.get(
        '/api/v1/public/manual-signup/pending/programs',
        params={'departmentId': department.id},
    )
    assert programs_response.status_code == status.HTTP_200_OK
    programs_payload = programs_response.json()
    assert len(programs_payload['programs']) == 1
    assert programs_payload['programs'][0]['id'] == program.id

    update_response = await api_client.post(
        '/api/v1/public/manual-signup/pending/details',
        json={
            'schoolId': '99283741',
            'firstName': 'Alex',
            'lastName': 'Morgan',
            'departmentId': department.id,
            'programId': program.id,
        },
    )
    assert update_response.status_code == status.HTTP_200_OK
    updated = update_response.json()
    assert updated['schoolId'] == '99283741'
    assert updated['firstName'] == 'Alex'
    assert updated['lastName'] == 'Morgan'
    assert updated['username'] == 'tu-99283741'
    assert updated['departmentId'] == department.id
    assert updated['programId'] == program.id

    user_result = await db_session.execute(select(User).where(User.username == 'tu-99283741'))
    user = user_result.scalar_one()
    assert user.school_id == '99283741'
    assert user.first_name == 'Alex'
    assert user.last_name == 'Morgan'
    assert user.department_id == department.id
    assert user.program_id == program.id


@pytest.mark.asyncio
async def test_pending_details_update_short_numeric_school_id_uses_zero_padding(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    department = manual_signup_seed['department']
    program = manual_signup_seed['program']
    await _create_pending_user(api_client, manual_signup_seed)

    response = await api_client.post(
        '/api/v1/public/manual-signup/pending/details',
        json={
            'schoolId': '2',
            'firstName': 'Alex',
            'lastName': 'Morgan',
            'departmentId': department.id,
            'programId': program.id,
        },
    )

    assert response.status_code == status.HTTP_200_OK
    updated = response.json()
    assert updated['schoolId'] == '2'
    assert updated['username'] == 'tu-20000'

    user_result = await db_session.execute(select(User).where(User.username == 'tu-20000'))
    user = user_result.scalar_one()
    assert user.school_id == '2'


@pytest.mark.asyncio
async def test_pending_details_update_rejects_invalid_school_id(
    api_client: AsyncClient,
    manual_signup_seed: dict[str, object],
) -> None:
    department = manual_signup_seed['department']
    program = manual_signup_seed['program']
    await _create_pending_user(api_client, manual_signup_seed)

    response = await api_client.post(
        '/api/v1/public/manual-signup/pending/details',
        json={
            'schoolId': '9928-3741',
            'firstName': 'Alex',
            'lastName': 'Morgan',
            'departmentId': department.id,
            'programId': program.id,
        },
    )

    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    payload = response.json()
    assert payload['error']['code'] == 'REQUEST_VALIDATION_ERROR'
    errors = payload['error'].get('meta', {}).get('errors', [])
    school_id_error = next(
        (entry for entry in errors if entry.get('loc', [None])[-1] == 'schoolId'),
        None,
    )
    assert school_id_error is not None


@pytest.mark.asyncio
async def test_pending_details_update_accepts_and_normalizes_spaced_names(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    department = manual_signup_seed['department']
    program = manual_signup_seed['program']
    await _create_pending_user(api_client, manual_signup_seed)

    response = await api_client.post(
        '/api/v1/public/manual-signup/pending/details',
        json={
            'schoolId': '99283741',
            'firstName': '  Chad   Michael ',
            'lastName': '  De   Jesus ',
            'departmentId': department.id,
            'programId': program.id,
        },
    )

    assert response.status_code == status.HTTP_200_OK
    payload = response.json()
    assert payload['firstName'] == 'Chad Michael'
    assert payload['lastName'] == 'De Jesus'

    user_result = await db_session.execute(select(User).where(User.username == 'tu-99283741'))
    user = user_result.scalar_one()
    assert user.first_name == 'Chad Michael'
    assert user.last_name == 'De Jesus'


@pytest.mark.asyncio
async def test_change_email_requires_correct_pending_password(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    payload = await _create_pending_user(api_client, manual_signup_seed)

    response = await api_client.post(
        '/api/v1/public/manual-signup/email/change',
        json={
            'oldEmail': payload['email'],
            'newEmail': 'account.updated@example.edu',
            'password': 'WrongPass!1',
            'verificationToken': TEST_VERIFICATION_TOKEN,
        },
    )

    assert response.status_code == status.HTTP_401_UNAUTHORIZED
    assert response.json()['error']['code'] == 'PENDING_PASSWORD_INVALID'

    user_result = await db_session.execute(select(User).where(User.email == payload['email']))
    user = user_result.scalar_one()
    otp_result = await db_session.execute(
        select(SignupEmailOtp).where(SignupEmailOtp.user_id == user.id)
    )
    otp_record = otp_result.scalar_one()
    assert otp_record.email == payload['email']


@pytest.mark.asyncio
async def test_change_email_with_correct_pending_password_updates_email(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    payload = await _create_pending_user(api_client, manual_signup_seed)
    new_email = 'account.updated@example.edu'

    response = await api_client.post(
        '/api/v1/public/manual-signup/email/change',
        json={
            'oldEmail': payload['email'],
            'newEmail': new_email,
            'password': payload['password'],
            'verificationToken': TEST_VERIFICATION_TOKEN,
        },
    )

    assert response.status_code == status.HTTP_200_OK
    assert response.json()['email'] == new_email

    user_result = await db_session.execute(select(User).where(User.email == new_email))
    user = user_result.scalar_one()
    otp_result = await db_session.execute(
        select(SignupEmailOtp).where(SignupEmailOtp.user_id == user.id)
    )
    otp_record = otp_result.scalar_one()
    assert otp_record.email == new_email


@pytest.mark.asyncio
async def test_resend_otp_enqueue_failure_rolls_back_state(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    payload = await _create_pending_user(api_client, manual_signup_seed)

    user_result = await db_session.execute(select(User).where(User.email == payload['email']))
    user = user_result.scalar_one()
    otp_result = await db_session.execute(
        select(SignupEmailOtp).where(SignupEmailOtp.user_id == user.id)
    )
    otp_record = otp_result.scalar_one()

    otp_record.resend_available_at = now() - timedelta(seconds=1)
    db_session.add(otp_record)
    await db_session.commit()

    baseline_code_hash = otp_record.code_hash
    baseline_expires_at = otp_record.expires_at
    baseline_last_sent_at = otp_record.last_sent_at
    baseline_resend_count = otp_record.resend_count
    baseline_resend_available_at = otp_record.resend_available_at

    def _raise_enqueue_email(**kwargs) -> str:  # pragma: no cover - stub
        raise EmailEnqueueError('queue unavailable')

    monkeypatch.setattr(
        manual_signup_module,
        'enqueue_manual_signup_otp_email',
        _raise_enqueue_email,
    )

    response = await api_client.post(
        '/api/v1/public/manual-signup/otp/resend',
        json={'verificationToken': TEST_VERIFICATION_TOKEN},
    )

    assert response.status_code == status.HTTP_503_SERVICE_UNAVAILABLE
    assert response.json()['error']['code'] == 'EMAIL_DELIVERY_FAILED'

    await db_session.refresh(otp_record)
    assert otp_record.code_hash == baseline_code_hash
    assert otp_record.expires_at == baseline_expires_at
    assert otp_record.last_sent_at == baseline_last_sent_at
    assert otp_record.resend_count == baseline_resend_count
    assert otp_record.resend_available_at == baseline_resend_available_at.replace(tzinfo=None)


@pytest.mark.asyncio
async def test_change_email_enqueue_failure_rolls_back_state(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    payload = await _create_pending_user(api_client, manual_signup_seed)
    original_email = payload['email']
    new_email = 'account.enqueue.fail@example.edu'

    user_result = await db_session.execute(select(User).where(User.email == original_email))
    user = user_result.scalar_one()
    otp_result = await db_session.execute(
        select(SignupEmailOtp).where(SignupEmailOtp.user_id == user.id)
    )
    otp_record = otp_result.scalar_one()

    baseline_code_hash = otp_record.code_hash
    baseline_expires_at = otp_record.expires_at
    baseline_last_sent_at = otp_record.last_sent_at
    baseline_email_change_count = otp_record.email_change_count
    baseline_email = otp_record.email

    def _raise_enqueue_email(**kwargs) -> str:  # pragma: no cover - stub
        raise EmailEnqueueError('queue unavailable')

    monkeypatch.setattr(
        manual_signup_module,
        'enqueue_manual_signup_otp_email',
        _raise_enqueue_email,
    )

    response = await api_client.post(
        '/api/v1/public/manual-signup/email/change',
        json={
            'oldEmail': original_email,
            'newEmail': new_email,
            'password': payload['password'],
            'verificationToken': TEST_VERIFICATION_TOKEN,
        },
    )

    assert response.status_code == status.HTTP_503_SERVICE_UNAVAILABLE
    assert response.json()['error']['code'] == 'EMAIL_DELIVERY_FAILED'

    await db_session.refresh(user)
    await db_session.refresh(otp_record)
    assert user.email == original_email
    assert otp_record.email == baseline_email
    assert otp_record.code_hash == baseline_code_hash
    assert otp_record.expires_at == baseline_expires_at
    assert otp_record.last_sent_at == baseline_last_sent_at
    assert otp_record.email_change_count == baseline_email_change_count


@pytest.mark.asyncio
async def test_pending_password_reset_request_is_neutral_and_creates_token(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    payload = await _create_pending_user(api_client, manual_signup_seed)
    api_client.cookies.clear()

    response = await api_client.post(
        '/api/v1/public/manual-signup/password/reset/request',
        json={'identifier': payload['email'], 'verificationToken': TEST_VERIFICATION_TOKEN},
    )

    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert 'message' in body

    user_result = await db_session.execute(select(User).where(User.email == payload['email']))
    user = user_result.scalar_one()
    token_result = await db_session.execute(
        select(VerificationToken).where(
            VerificationToken.user_id == user.id,
            VerificationToken.intent == VerificationIntent.RESET_PASSWORD,
        )
    )
    token = token_result.scalar_one()
    assert token.used_at is None


@pytest.mark.asyncio
async def test_pending_password_reset_confirm_updates_password_without_activation(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    payload = await _create_pending_user(api_client, manual_signup_seed)
    api_client.cookies.clear()

    user_result = await db_session.execute(select(User).where(User.email == payload['email']))
    user = user_result.scalar_one()
    token = await _issue_pending_reset_token(db_session, user)

    response = await api_client.post(
        '/api/v1/public/manual-signup/password/reset/confirm',
        json={
            'token': token,
            'newPassword': 'NewPass!2',
            'confirmPassword': 'NewPass!2',
        },
    )

    assert response.status_code == status.HTTP_200_OK
    await db_session.refresh(user)
    assert user.status == UserStatus.UNVERIFIED
    assert user.is_active is False
    assert user.is_verified is False
    verified, _ = password_helper.verify_and_update('NewPass!2', user.hashed_password)
    assert verified is True


@pytest.mark.asyncio
async def test_pending_password_reset_request_ignores_active_user(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
) -> None:
    user, _password = student_user
    response = await api_client.post(
        '/api/v1/public/manual-signup/password/reset/request',
        json={'identifier': user.email, 'verificationToken': TEST_VERIFICATION_TOKEN},
    )

    assert response.status_code == status.HTTP_200_OK
    token_result = await db_session.execute(
        select(VerificationToken).where(
            VerificationToken.user_id == user.id,
            VerificationToken.intent == VerificationIntent.RESET_PASSWORD,
        )
    )
    assert token_result.scalar_one_or_none() is None


@pytest.mark.asyncio
async def test_pending_password_reset_confirm_rejects_active_user_token(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
) -> None:
    user, _password = student_user
    token = await _issue_pending_reset_token(db_session, user)

    response = await api_client.post(
        '/api/v1/public/manual-signup/password/reset/confirm',
        json={
            'token': token,
            'newPassword': 'NewPass!2',
            'confirmPassword': 'NewPass!2',
        },
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST


@pytest.mark.asyncio
async def test_pending_password_reset_confirm_rejects_expired_token(
    api_client: AsyncClient,
    db_session: AsyncSession,
    manual_signup_seed: dict[str, object],
) -> None:
    payload = await _create_pending_user(api_client, manual_signup_seed)
    user_result = await db_session.execute(select(User).where(User.email == payload['email']))
    user = user_result.scalar_one()
    token = await _issue_pending_reset_token(db_session, user, expired=True)

    response = await api_client.post(
        '/api/v1/public/manual-signup/password/reset/confirm',
        json={
            'token': token,
            'newPassword': 'NewPass!2',
            'confirmPassword': 'NewPass!2',
        },
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST


@pytest.mark.asyncio
async def test_pending_password_reset_confirm_invalid_token_rejected(
    api_client: AsyncClient,
) -> None:
    response = await api_client.post(
        '/api/v1/public/manual-signup/password/reset/confirm',
        json={
            'token': 'invalid-token',
            'newPassword': 'NewPass!2',
            'confirmPassword': 'NewPass!2',
        },
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
