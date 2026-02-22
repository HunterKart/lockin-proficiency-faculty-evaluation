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
from app.services.auth.otp import hash_otp_code
from app.services.auth.user_manager import UserManager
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


@pytest.fixture(autouse=True)
def _stub_manual_signup_email(monkeypatch: pytest.MonkeyPatch) -> None:
    class DummySender:
        async def send_manual_signup_otp(
            self, *, recipient: str, code: str, expires_in_minutes: int
        ) -> None:
            return None

        async def send_reset_password_email(
            self, *, recipient: str, token: str, flow: str | None = None, background_tasks=None
        ) -> None:
            return None

    monkeypatch.setattr(manual_signup_module, 'AuthEmailSender', lambda: DummySender())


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
        'username': 'tu-23210792',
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
        json={'code': '123456'},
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
                    'username': f'tu-23210{details_suffix}',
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
async def test_resume_pending_success_sets_cookie(
    api_client: AsyncClient,
    manual_signup_seed: dict[str, object],
) -> None:
    payload = await _create_pending_user(api_client, manual_signup_seed)
    api_client.cookies.clear()

    response = await api_client.post(
        '/api/v1/public/manual-signup/pending/resume',
        json={'identifier': payload['email'], 'password': payload['password']},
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
        json={'identifier': payload['email'], 'password': 'WrongPass!1'},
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
        json={'identifier': user.email, 'password': password},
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
        json={'identifier': payload['email'], 'password': payload['password']},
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
        json={'identifier': payload['email'], 'password': payload['password']},
    )

    assert response.status_code == status.HTTP_200_OK
    await db_session.refresh(otp_record)
    assert otp_record.expires_at == expired_at.replace(tzinfo=None)
    assert otp_record.resend_count == 0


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
        json={'identifier': payload['email']},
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
        json={'identifier': user.email},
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
