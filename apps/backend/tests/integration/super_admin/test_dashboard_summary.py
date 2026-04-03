from __future__ import annotations

from datetime import timedelta

import pytest
from app.core.timezone import now
from app.models.audit_log import AuditLog
from app.models.role import RoleName
from app.models.university import (
    RegistrationRequestStatus,
    University,
    UniversityRegistrationRequest,
)
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

password_helper = PasswordHelper()


async def _login_super_admin(
    client: AsyncClient,
    *,
    email: str,
    password: str,
    pin: str,
) -> None:
    login = await client.post(
        '/api/v1/auth/login',
        json={'identifier': email, 'password': password},
    )
    assert login.status_code == status.HTTP_202_ACCEPTED
    challenge_id = login.json()['pin_challenge_id']

    verify = await client.post(
        '/api/v1/auth/pin/verify',
        json={'pin_challenge_id': challenge_id, 'pin': pin},
    )
    assert verify.status_code == status.HTTP_200_OK


@pytest.mark.asyncio
async def test_dashboard_summary_returns_expected_counts_and_latest_activity(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles,
    super_admin_user: tuple[User, str, str],
) -> None:
    super_admin, password, pin = super_admin_user
    university.status = 'active'

    active_university = University(
        name='Active University',
        acronym='AU',
        street='1 Active St',
        city='Quezon City',
        province='Metro Manila',
        country='Philippines',
        postal_code='1100',
        official_website='https://active.example.edu',
        status='active',
    )
    pending_university = University(
        name='Pending University',
        acronym='PU',
        street='2 Pending St',
        city='Makati',
        province='Metro Manila',
        country='Philippines',
        postal_code='1200',
        official_website='https://pending.example.edu',
        status='pending',
    )
    db_session.add_all([active_university, pending_university])
    await db_session.flush()

    inactive_super_admin = User(
        university_id=university.id,
        school_id='SCH-super.inactive',
        first_name='Inactive',
        last_name='Admin',
        username='super.inactive',
        email='super.inactive@example.edu',
        hashed_password=password_helper.hash('StrongPass!2'),
        pin_hash=password_helper.hash('123456'),
        status=UserStatus.INACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    active_general_user = User(
        university_id=university.id,
        school_id='SCH-active.user',
        first_name='Active',
        last_name='User',
        username='active.user',
        email='active.user@example.edu',
        hashed_password=password_helper.hash('StrongPass!2'),
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    unverified_user = User(
        university_id=university.id,
        school_id='SCH-unverified.user',
        first_name='Unverified',
        last_name='User',
        username='unverified.user',
        email='unverified.user@example.edu',
        hashed_password=password_helper.hash('StrongPass!2'),
        status=UserStatus.UNVERIFIED,
        is_active=True,
        is_verified=False,
        token_version=1,
    )
    locked_user = User(
        university_id=university.id,
        school_id='SCH-locked.user',
        first_name='Locked',
        last_name='User',
        username='locked.user',
        email='locked.user@example.edu',
        hashed_password=password_helper.hash('StrongPass!2'),
        status=UserStatus.LOCKED,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    inactive_user = User(
        university_id=university.id,
        school_id='SCH-inactive.user',
        first_name='Inactive',
        last_name='User',
        username='inactive.user',
        email='inactive.user@example.edu',
        hashed_password=password_helper.hash('StrongPass!2'),
        status=UserStatus.INACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add_all(
        [
            inactive_super_admin,
            active_general_user,
            unverified_user,
            locked_user,
            inactive_user,
        ]
    )
    await db_session.flush()
    db_session.add(
        UserRole(user_id=inactive_super_admin.id, role_id=roles[RoleName.SUPER_ADMIN].id)
    )

    for index in range(22):
        request = UniversityRegistrationRequest(
            university_name=f'Summary University {index}',
            acronym=f'SU{index}',
            registrant_first_name='Casey',
            registrant_last_name='Reviewer',
            registrant_job_title='Director',
            registrant_email=f'casey{index}@summary.edu',
            registrant_phone='+639000000000',
            has_authority=True,
            accepted_terms=True,
            public_lookup_hash=f'lookup-{index:02d}',
            street='123 Summary Road',
            city='Quezon City',
            country='Philippines',
            province='Metro Manila',
            postal_code='1100',
            official_website=f'https://summary{index}.edu',
            status=(
                RegistrationRequestStatus.PENDING_REVIEW.value
                if index < 2
                else RegistrationRequestStatus.APPROVED.value
            ),
        )
        db_session.add(request)
        await db_session.flush()

        db_session.add(
            AuditLog(
                action='REGISTRATION_SUBMITTED',
                actor_user_id=super_admin.id,
                target_entity='UniversityRegistrationRequest',
                target_id=request.id,
                ip_address='127.0.0.1',
                timestamp=now() - timedelta(minutes=index),
                details={'universityName': request.university_name},
            )
        )

    await db_session.commit()

    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    response = await api_client.get('/api/v1/super-admin/dashboard/summary')
    assert response.status_code == status.HTTP_200_OK

    payload = response.json()
    assert payload['totals'] == {
        'totalUniversities': 2,
        'pendingRegistrations': 2,
        'totalUsers': 4,
        'platformAdmins': 1,
    }
    assert len(payload['recentActivity']) == 20
    assert payload['recentActivity'][0]['action'] == 'REGISTRATION_SUBMITTED'
    assert payload['recentActivity'][0]['title'].startswith('University registration submitted:')
    assert payload['recentActivity'][0]['requestId'] is not None
    assert payload['recentActivity'][0]['universityName'] == 'Summary University 0'
    assert payload['recentActivity'][-1]['universityName'] == 'Summary University 19'
