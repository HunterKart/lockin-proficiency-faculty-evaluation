from __future__ import annotations

import asyncio
from datetime import timedelta

import pytest
from app.core.timezone import now
from app.models.registration_code import RegistrationCode
from app.models.role import RoleName
from app.models.signup_email_otp import SignupEmailOtp
from app.models.user import User, UserStatus
from app.services.auth.otp import hash_otp_code
from fastapi import status
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = pytest.mark.anyio('asyncio')

ACCESS_CODE_ERROR = 'ACCESS_CODE_INVALID'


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
