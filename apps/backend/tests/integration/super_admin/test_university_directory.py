from __future__ import annotations

from uuid import uuid4

import pytest
from app.core.timezone import now
from app.models.role import Role, RoleName
from app.models.university import (
    RegistrationRequestStatus,
    University,
    UniversityRegistrationRequest,
)
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.models.verification_token import VerificationIntent, VerificationToken
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import case, select
from sqlalchemy.dialects import mysql
from sqlalchemy.ext.asyncio import AsyncSession
from tests.integration.auth.test_login import _parse_auth_cookie

password_helper = PasswordHelper()


async def _login_super_admin(
    client: AsyncClient,
    *,
    email: str,
    password: str,
    pin: str,
) -> None:
    login = await client.post(
        '/api/v1/auth/login', json={'identifier': email, 'password': password}
    )
    assert login.status_code == status.HTTP_202_ACCEPTED
    verify = await client.post(
        '/api/v1/auth/pin/verify',
        json={'pin_challenge_id': login.json()['pin_challenge_id'], 'pin': pin},
    )
    assert verify.status_code == status.HTTP_200_OK


async def _create_user(
    db_session: AsyncSession,
    *,
    university: University,
    role: Role,
    username: str,
    email: str,
    password: str,
    first_name: str = 'Test',
    last_name: str = 'User',
    pin: str | None = None,
    status_value: UserStatus = UserStatus.ACTIVE,
    is_active: bool = True,
    is_verified: bool = True,
) -> User:
    user = User(
        university_id=university.id,
        school_id=f'SCH-{username}',
        first_name=first_name,
        last_name=last_name,
        username=username,
        email=email,
        hashed_password=password_helper.hash(password),
        pin_hash=password_helper.hash(pin) if pin else None,
        status=status_value,
        is_active=is_active,
        is_verified=is_verified,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(UserRole(user_id=user.id, role_id=role.id))
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.mark.asyncio
async def test_directory_list_and_detail_use_real_university_records(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    university: University,
    roles: dict[RoleName, Role],
) -> None:
    request_record = UniversityRegistrationRequest(
        university_name=university.name,
        acronym=university.acronym,
        registrant_first_name='Nina',
        registrant_last_name='Lopez',
        registrant_job_title='VP for Administration',
        registrant_email='nina.lopez@tu.example.edu',
        registrant_phone='+639111111111',
        has_authority=True,
        accepted_terms=True,
        public_lookup_hash=uuid4().hex,
        street=university.street,
        city=university.city,
        country=university.country,
        province=university.province,
        postal_code=university.postal_code,
        official_website=university.official_website,
        status=RegistrationRequestStatus.APPROVED.value,
        decision_at=now(),
    )
    db_session.add(request_record)
    await db_session.flush()
    university.university_registration_requests_id = request_record.id
    university.activated_at = now()
    university.status = 'active'
    db_session.add(university)
    await db_session.commit()

    await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.UNIVERSITY_ADMIN],
        username='tu.admin',
        email='admin@tu.example.edu',
        password='ValidPass!1',
        first_name='Avery',
        last_name='Admin',
    )

    super_admin, password, pin = super_admin_user
    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    response = await api_client.get('/api/v1/super-admin/universities')
    assert response.status_code == status.HTTP_200_OK
    payload = response.json()
    found = next(item for item in payload['items'] if item['id'] == university.id)
    assert found['name'] == university.name
    assert found['status'] == 'active'
    assert found['onboardedAt'] is not None
    assert found['primaryAdmin']['fullName'] == 'Nina Lopez'
    assert found['primaryAdmin']['email'] == 'nina.lopez@tu.example.edu'

    detail = await api_client.get(f'/api/v1/super-admin/universities/{university.id}')
    assert detail.status_code == status.HTTP_200_OK
    body = detail.json()
    assert body['university']['name'] == university.name
    assert body['university']['phone'] == request_record.registrant_phone
    assert body['university']['website'] == university.official_website
    assert body['university']['universityType'] is None
    assert body['onboarding']['accountActivated'] is True
    assert body['onboarding']['hasUniversityAdmin'] is True
    assert body['adminAccounts'][0]['email'] == 'admin@tu.example.edu'


@pytest.mark.asyncio
async def test_directory_list_backfills_approved_unactivated_request_as_inactive(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
) -> None:
    request_record = UniversityRegistrationRequest(
        university_name='University of Cebu Main',
        acronym='UCM',
        registrant_first_name='Glaisa',
        registrant_last_name='Mendoza',
        registrant_job_title='Campus Head',
        registrant_email='glaisa@ucm.edu.ph',
        registrant_phone='+639111111111',
        has_authority=True,
        accepted_terms=True,
        public_lookup_hash=uuid4().hex,
        street='Sanciangko St',
        city='Cebu City',
        country='Philippines',
        province='Cebu',
        postal_code='6000',
        official_website='https://uc.edu.ph',
        status=RegistrationRequestStatus.APPROVED.value,
        decision_at=now(),
        activation_completed_at=None,
    )
    db_session.add(request_record)
    await db_session.commit()

    super_admin, password, pin = super_admin_user
    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    response = await api_client.get('/api/v1/super-admin/universities')
    assert response.status_code == status.HTTP_200_OK
    payload = response.json()
    found = next(item for item in payload['items'] if item['name'] == 'University of Cebu Main')
    assert found['status'] == 'inactive'
    assert found['onboardedAt'] is None
    assert found['primaryAdmin']['fullName'] == 'Glaisa Mendoza'
    assert found['primaryAdmin']['email'] == 'glaisa@ucm.edu.ph'
    assert payload['summary']['inactive'] >= 1

    persisted = (
        (
            await db_session.execute(
                select(University).where(
                    University.university_registration_requests_id == request_record.id
                )
            )
        )
        .scalars()
        .first()
    )
    assert persisted is not None
    assert persisted.status == 'inactive'
    assert persisted.activated_at is None


@pytest.mark.asyncio
async def test_super_admin_can_invite_resend_and_complete_university_admin_account(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    university: University,
) -> None:
    university.activated_at = now()
    university.status = 'active'
    db_session.add(university)
    await db_session.commit()

    super_admin, password, pin = super_admin_user
    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    invite = await api_client.post(
        f'/api/v1/super-admin/universities/{university.id}/admin-accounts',
        json={
            'firstName': 'Marco',
            'lastName': 'Santos',
            'email': 'marco.santos@tu.example.edu',
        },
    )
    assert invite.status_code == status.HTTP_201_CREATED
    assert invite.json()['status'] == 'unverified'

    invited_user = (
        await db_session.execute(select(User).where(User.email == 'marco.santos@tu.example.edu'))
    ).scalar_one()
    assert invited_user.status == UserStatus.UNVERIFIED
    assert invited_user.is_active is False
    assert invited_user.is_verified is False

    original_token = (
        await db_session.execute(
            select(VerificationToken).where(
                VerificationToken.user_id == invited_user.id,
                VerificationToken.intent == VerificationIntent.UNIVERSITY_ADMIN_INVITATION,
            )
        )
    ).scalar_one()

    resend = await api_client.post(
        f'/api/v1/super-admin/universities/{university.id}/admin-accounts/{invited_user.id}/resend-verification'
    )
    assert resend.status_code == status.HTTP_200_OK
    await db_session.refresh(original_token)
    assert original_token.used_at is not None

    latest_token = (
        (
            await db_session.execute(
                select(VerificationToken)
                .where(
                    VerificationToken.user_id == invited_user.id,
                    VerificationToken.intent == VerificationIntent.UNIVERSITY_ADMIN_INVITATION,
                )
                .order_by(VerificationToken.expires_at.desc())
            )
        )
        .scalars()
        .first()
    )
    assert latest_token is not None
    assert latest_token.id != original_token.id

    invitation_status = await api_client.get(
        f'/api/v1/public/university-admin-invitations/{latest_token.id}'
    )
    assert invitation_status.status_code == status.HTTP_200_OK
    assert invitation_status.json()['state'] == 'valid'

    completion = await api_client.post(
        f'/api/v1/public/university-admin-invitations/{latest_token.id}/complete',
        json={
            'password': 'ValidPass!1',
            'passwordConfirmation': 'ValidPass!1',
            'pin': '654321',
            'pinConfirmation': '654321',
        },
    )
    assert completion.status_code == status.HTTP_200_OK
    assert completion.json()['tenantId'] == university.id
    assert completion.json()['redirectPath'] == '/university-admin/dashboard'

    await db_session.refresh(invited_user)
    await db_session.refresh(latest_token)
    assert invited_user.status == UserStatus.ACTIVE
    assert invited_user.is_active is True
    assert invited_user.is_verified is True
    assert latest_token.used_at is not None


@pytest.mark.asyncio
async def test_super_admin_invite_rejects_existing_email_with_conflict(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    university: University,
) -> None:
    university.activated_at = now()
    university.status = 'active'
    db_session.add(university)
    await db_session.commit()

    super_admin, password, pin = super_admin_user
    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    response = await api_client.post(
        f'/api/v1/super-admin/universities/{university.id}/admin-accounts',
        json={
            'firstName': 'Marco',
            'lastName': 'Santos',
            'email': super_admin.email,
        },
    )

    assert response.status_code == status.HTTP_409_CONFLICT
    body = response.json()
    assert body['error']['code'] == 'EMAIL_TAKEN'
    assert body['error']['message'] == 'This email is already in use.'
    assert isinstance(body['requestId'], str)
    assert body['requestId']


@pytest.mark.asyncio
async def test_super_admin_can_deactivate_and_reactivate_university_admin(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    university: University,
    roles: dict[RoleName, Role],
) -> None:
    admin_user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.UNIVERSITY_ADMIN],
        username='secondary.admin',
        email='secondary.admin@tu.example.edu',
        password='ValidPass!1',
        first_name='Second',
        last_name='Admin',
    )

    super_admin, password, pin = super_admin_user
    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    deactivate = await api_client.post(
        f'/api/v1/super-admin/universities/{university.id}/admin-accounts/{admin_user.id}/deactivate'
    )
    assert deactivate.status_code == status.HTTP_200_OK
    await db_session.refresh(admin_user)
    assert admin_user.status == UserStatus.INACTIVE
    assert admin_user.is_active is False

    reactivate = await api_client.post(
        f'/api/v1/super-admin/universities/{university.id}/admin-accounts/{admin_user.id}/reactivate'
    )
    assert reactivate.status_code == status.HTTP_200_OK
    await db_session.refresh(admin_user)
    assert admin_user.status == UserStatus.ACTIVE
    assert admin_user.is_active is True


@pytest.mark.asyncio
async def test_inactive_university_blocks_login_and_existing_session(
    api_client: AsyncClient,
    db_session: AsyncSession,
    student_user: tuple[User, str],
    super_admin_user: tuple[User, str, str],
    university: University,
) -> None:
    user, user_password = student_user

    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': user_password},
    )
    assert login.status_code == status.HTTP_200_OK
    student_auth_cookie_header = next(
        (
            value
            for value in login.headers.get_list('set-cookie')
            if value.startswith('proficiency-auth=')
        ),
        '',
    )
    student_auth_cookie = _parse_auth_cookie(student_auth_cookie_header)
    assert student_auth_cookie is not None

    super_admin, admin_password, admin_pin = super_admin_user
    await _login_super_admin(
        api_client,
        email=super_admin.email,
        password=admin_password,
        pin=admin_pin,
    )
    deactivate = await api_client.post(
        f'/api/v1/super-admin/universities/{university.id}/deactivate'
    )
    assert deactivate.status_code == status.HTTP_200_OK

    api_client.cookies.pop('proficiency-auth', None)
    failed_login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': user_password},
    )
    assert failed_login.status_code == status.HTTP_401_UNAUTHORIZED

    session_response = await api_client.get(
        '/api/v1/auth/session',
        headers={'Cookie': f'proficiency-auth={student_auth_cookie.value}'},
    )
    assert session_response.status_code == status.HTTP_401_UNAUTHORIZED


@pytest.mark.asyncio
async def test_super_admin_is_forbidden_from_tenant_evaluation_templates(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
) -> None:
    super_admin, password, pin = super_admin_user
    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    response = await api_client.get('/api/v1/evaluations/templates')
    assert response.status_code == status.HTTP_403_FORBIDDEN


@pytest.mark.asyncio
async def test_super_admin_can_bulk_deactivate_universities(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
) -> None:
    active_university = University(
        name='Bulk Active University',
        acronym='BAU',
        street='1 Active St',
        city='Cebu City',
        province='Cebu',
        country='Philippines',
        postal_code='6000',
        official_website='https://bau.example.edu',
        status='active',
        activated_at=now(),
    )
    inactive_university = University(
        name='Bulk Inactive University',
        acronym='BIU',
        street='2 Inactive St',
        city='Cebu City',
        province='Cebu',
        country='Philippines',
        postal_code='6001',
        official_website='https://biu.example.edu',
        status='inactive',
    )
    db_session.add_all([active_university, inactive_university])
    await db_session.commit()
    await db_session.refresh(active_university)
    await db_session.refresh(inactive_university)

    super_admin, password, pin = super_admin_user
    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    response = await api_client.post(
        '/api/v1/super-admin/universities/deactivate/bulk',
        json={
            'universityIds': [active_university.id, inactive_university.id, 999_999],
        },
    )
    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert body['updated'] == [active_university.id]
    assert {'id': inactive_university.id, 'reason': 'already_inactive'} in body['skipped']
    assert {'id': 999_999, 'reason': 'not_found'} in body['skipped']

    await db_session.refresh(active_university)
    await db_session.refresh(inactive_university)
    assert active_university.status == 'inactive'
    assert inactive_university.status == 'inactive'


def test_directory_ordering_is_mysql_safe() -> None:
    statement = select(University).order_by(
        case((University.activated_at.is_(None), 1), else_=0).asc(),
        University.activated_at.desc(),
        University.name.asc(),
        University.id.asc(),
    )

    compiled = str(
        statement.compile(
            dialect=mysql.dialect(),
            compile_kwargs={'literal_binds': True},
        )
    ).upper()

    assert 'NULLS LAST' not in compiled
