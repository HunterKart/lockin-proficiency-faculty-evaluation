from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from app.core.timezone import ensure_timezone, now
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


def _month_start(value: datetime) -> datetime:
    normalized = ensure_timezone(value)
    return normalized.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def _add_months(value: datetime, months: int) -> datetime:
    month_index = value.month - 1 + months
    year = value.year + month_index // 12
    month = month_index % 12 + 1
    return value.replace(
        year=year,
        month=month,
        day=1,
        hour=0,
        minute=0,
        second=0,
        microsecond=0,
    )


def _month_key(value: datetime) -> str:
    return f'{value.year:04d}-{value.month:02d}'


async def _create_registration_request(
    db_session: AsyncSession,
    *,
    suffix: str,
    created_at: datetime,
) -> UniversityRegistrationRequest:
    record = UniversityRegistrationRequest(
        university_name=f'Growth University {suffix}',
        acronym=f'GU{suffix}',
        registrant_first_name='Taylor',
        registrant_last_name='Growth',
        registrant_job_title='Coordinator',
        registrant_email=f'growth{suffix}@example.edu',
        registrant_phone='+639999999999',
        has_authority=True,
        accepted_terms=True,
        public_lookup_hash=f'growth-lookup-{suffix}',
        street='123 Growth Lane',
        city='Cebu City',
        country='Philippines',
        province='Cebu',
        postal_code='6000',
        official_website=f'https://growth{suffix}.example.edu',
        status=RegistrationRequestStatus.PENDING_REVIEW.value,
        created_at=created_at,
    )
    db_session.add(record)
    await db_session.flush()
    return record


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
    inactive_university = University(
        name='Inactive University',
        acronym='IU',
        street='3 Inactive St',
        city='Pasig',
        province='Metro Manila',
        country='Philippines',
        postal_code='1600',
        official_website='https://inactive.example.edu',
        status='inactive',
    )
    db_session.add_all([active_university, pending_university, inactive_university])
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
        UserRole(user_id=inactive_super_admin.id, role_id=roles[RoleName.PLATFORM_ADMIN].id)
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
        'totalUniversities': 3,
        'pendingRegistrations': 2,
        'totalUsers': 4,
        'platformAdmins': 1,
    }
    assert len(payload['recentActivity']) == 20
    assert payload['recentActivity'][0]['action'] == 'REGISTRATION_SUBMITTED'
    assert payload['recentActivity'][0]['title'].startswith('University Registration Submitted:')
    assert payload['recentActivity'][0]['requestId'] is not None
    assert payload['recentActivity'][0]['universityName'] == 'Summary University 0'
    assert payload['recentActivity'][-1]['universityName'] == 'Summary University 19'


@pytest.mark.asyncio
async def test_dashboard_summary_recent_activity_excludes_noise_and_failures(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    super_admin_user: tuple[User, str, str],
) -> None:
    super_admin, password, pin = super_admin_user
    lifecycle_request = await _create_registration_request(
        db_session,
        suffix='platform',
        created_at=now(),
    )

    db_session.add_all(
        [
            AuditLog(
                action='AUTH_LOGIN_SUCCESS',
                actor_user_id=super_admin.id,
                target_entity='AuthSession',
                target_id=1,
                ip_address='127.0.0.1',
                timestamp=now() - timedelta(minutes=1),
                details={'universityName': university.name},
            ),
            AuditLog(
                action='PIN_SUCCESS',
                actor_user_id=super_admin.id,
                target_entity='AuthSession',
                target_id=2,
                ip_address='127.0.0.1',
                timestamp=now() - timedelta(minutes=2),
                details={'universityName': university.name},
            ),
            AuditLog(
                action='UNIVERSITY_ADMIN_INVITE_FAILED',
                actor_user_id=super_admin.id,
                target_entity='User',
                target_id=3,
                ip_address='127.0.0.1',
                timestamp=now() - timedelta(minutes=3),
                details={'universityName': university.name},
            ),
            AuditLog(
                action='REGISTRATION_APPROVAL_EMAIL_FAILED',
                actor_user_id=super_admin.id,
                target_entity='UniversityRegistrationRequest',
                target_id=lifecycle_request.id,
                ip_address='127.0.0.1',
                timestamp=now() - timedelta(minutes=4),
                details={'registration_request_id': lifecycle_request.id},
            ),
            AuditLog(
                action='REGISTRATION_SUBMITTED',
                actor_user_id=super_admin.id,
                target_entity='UniversityRegistrationRequest',
                target_id=lifecycle_request.id,
                ip_address='127.0.0.1',
                timestamp=now() - timedelta(minutes=5),
                details={'registration_request_id': lifecycle_request.id},
            ),
            AuditLog(
                action='UNIVERSITY_ADMIN_INVITED',
                actor_user_id=super_admin.id,
                target_entity='User',
                target_id=9,
                ip_address='127.0.0.1',
                timestamp=now() - timedelta(minutes=6),
                details={'universityName': lifecycle_request.university_name},
            ),
        ]
    )
    await db_session.commit()

    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    response = await api_client.get('/api/v1/super-admin/dashboard/summary')
    assert response.status_code == status.HTTP_200_OK

    payload = response.json()
    actions = [item['action'] for item in payload['recentActivity']]
    assert actions == ['REGISTRATION_SUBMITTED', 'UNIVERSITY_ADMIN_INVITED']
    assert 'AUTH_LOGIN_SUCCESS' not in actions
    assert 'PIN_SUCCESS' not in actions
    assert 'UNIVERSITY_ADMIN_INVITE_FAILED' not in actions
    assert 'REGISTRATION_APPROVAL_EMAIL_FAILED' not in actions


@pytest.mark.asyncio
async def test_dashboard_summary_recent_activity_includes_lifecycle_events_from_non_super_admin(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles,
    super_admin_user: tuple[User, str, str],
) -> None:
    super_admin, password, pin = super_admin_user

    lifecycle_actor = User(
        university_id=university.id,
        school_id='SCH-lifecycle.actor',
        first_name='Lifecycle',
        last_name='Actor',
        username='lifecycle.actor',
        email='lifecycle.actor@example.edu',
        hashed_password=password_helper.hash('StrongPass!2'),
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(lifecycle_actor)
    await db_session.flush()
    db_session.add(
        UserRole(user_id=lifecycle_actor.id, role_id=roles[RoleName.UNIVERSITY_ADMIN].id)
    )

    submitted_request = await _create_registration_request(
        db_session,
        suffix='submitted',
        created_at=now() - timedelta(minutes=3),
    )
    completion_request = await _create_registration_request(
        db_session,
        suffix='completed',
        created_at=now() - timedelta(minutes=2),
    )

    db_session.add_all(
        [
            AuditLog(
                action='REGISTRATION_SUBMITTED',
                actor_user_id=None,
                target_entity='UniversityRegistrationRequest',
                target_id=submitted_request.id,
                ip_address='127.0.0.1',
                timestamp=now() - timedelta(minutes=1),
                details={'registration_request_id': submitted_request.id},
            ),
            AuditLog(
                action='UNIVERSITY_ADMIN_INVITATION_COMPLETED',
                actor_user_id=lifecycle_actor.id,
                target_entity='UniversityRegistrationRequest',
                target_id=completion_request.id,
                ip_address='127.0.0.1',
                timestamp=now(),
                details={
                    'registration_request_id': completion_request.id,
                    'universityName': completion_request.university_name,
                },
            ),
        ]
    )
    await db_session.commit()

    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    response = await api_client.get('/api/v1/super-admin/dashboard/summary')
    assert response.status_code == status.HTTP_200_OK

    payload = response.json()
    actions = [item['action'] for item in payload['recentActivity']]
    assert actions == [
        'UNIVERSITY_ADMIN_INVITATION_COMPLETED',
        'REGISTRATION_SUBMITTED',
    ]

    submitted_item = next(
        item for item in payload['recentActivity'] if item['action'] == 'REGISTRATION_SUBMITTED'
    )
    completed_item = next(
        item
        for item in payload['recentActivity']
        if item['action'] == 'UNIVERSITY_ADMIN_INVITATION_COMPLETED'
    )
    assert submitted_item['actorName'] == 'System'
    assert completed_item['actorName'] == 'Lifecycle Actor'
    assert submitted_item['requestId'] == submitted_request.id
    assert completed_item['requestId'] == completion_request.id


@pytest.mark.asyncio
async def test_university_growth_defaults_to_last_six_months_and_zero_fills(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
) -> None:
    super_admin, password, pin = super_admin_user
    anchor_month = _month_start(now())
    in_range_offsets = [0, 0, -1, -5]
    out_of_range_offsets = [-6]

    for index, offset in enumerate(in_range_offsets):
        created_at = _add_months(anchor_month, offset).replace(day=10, hour=9)
        await _create_registration_request(
            db_session,
            suffix=f'6m-in-{index}',
            created_at=created_at,
        )

    for index, offset in enumerate(out_of_range_offsets):
        created_at = _add_months(anchor_month, offset).replace(day=12, hour=10)
        await _create_registration_request(
            db_session,
            suffix=f'6m-out-{index}',
            created_at=created_at,
        )

    await db_session.commit()
    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    response = await api_client.get(
        '/api/v1/super-admin/dashboard/university-growth?windowMonths=6'
    )
    assert response.status_code == status.HTTP_200_OK

    payload = response.json()
    assert payload['windowMonths'] == 6
    assert len(payload['points']) == 6

    expected_starts = [_add_months(anchor_month, index) for index in range(-5, 1)]
    expected_counts = {
        _month_key(_add_months(anchor_month, -5)): 1,
        _month_key(_add_months(anchor_month, -1)): 1,
        _month_key(anchor_month): 2,
    }

    assert [point['monthKey'] for point in payload['points']] == [
        _month_key(month_start) for month_start in expected_starts
    ]
    for point, month_start in zip(payload['points'], expected_starts, strict=True):
        expected_key = _month_key(month_start)
        assert point['label'] == month_start.strftime('%b')
        assert point['registrations'] == expected_counts.get(expected_key, 0)


@pytest.mark.asyncio
async def test_university_growth_supports_last_twelve_month_window(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
) -> None:
    super_admin, password, pin = super_admin_user
    anchor_month = _month_start(now())

    month_offsets = [0, -1, -10, -10, -11]
    for index, offset in enumerate(month_offsets):
        created_at = _add_months(anchor_month, offset).replace(day=5, hour=8)
        await _create_registration_request(
            db_session,
            suffix=f'12m-in-{index}',
            created_at=created_at,
        )

    await _create_registration_request(
        db_session,
        suffix='12m-out-0',
        created_at=_add_months(anchor_month, -12).replace(day=6, hour=8),
    )

    await db_session.commit()
    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    response = await api_client.get(
        '/api/v1/super-admin/dashboard/university-growth?windowMonths=12'
    )
    assert response.status_code == status.HTTP_200_OK

    payload = response.json()
    assert payload['windowMonths'] == 12
    assert len(payload['points']) == 12

    expected_starts = [_add_months(anchor_month, index) for index in range(-11, 1)]
    expected_counts = {
        _month_key(_add_months(anchor_month, -11)): 1,
        _month_key(_add_months(anchor_month, -10)): 2,
        _month_key(_add_months(anchor_month, -1)): 1,
        _month_key(anchor_month): 1,
    }
    assert [point['monthKey'] for point in payload['points']] == [
        _month_key(month_start) for month_start in expected_starts
    ]
    for point, month_start in zip(payload['points'], expected_starts, strict=True):
        expected_key = _month_key(month_start)
        assert point['label'] == month_start.strftime('%b')
        assert point['registrations'] == expected_counts.get(expected_key, 0)


@pytest.mark.asyncio
async def test_university_growth_rejects_invalid_window_values(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
) -> None:
    super_admin, password, pin = super_admin_user
    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    response = await api_client.get(
        '/api/v1/super-admin/dashboard/university-growth?windowMonths=3'
    )
    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
