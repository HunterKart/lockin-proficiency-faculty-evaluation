from __future__ import annotations

from datetime import timedelta

import pytest
from app.core.config import settings
from app.core.timezone import now
from app.models.university import UniversityRegistrationRequest
from app.models.user import User
from fastapi import status
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession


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
    verify = await client.post(
        '/api/v1/auth/pin/verify',
        json={'pin_challenge_id': login.json()['pin_challenge_id'], 'pin': pin},
    )
    assert verify.status_code == status.HTTP_200_OK


async def _submit_registration(
    client: AsyncClient,
    *,
    suffix: str,
    geo_reference_records: dict[str, dict[str, int | str]],
) -> int:
    country = geo_reference_records['countries']['ph']
    state = geo_reference_records['states']['metro_manila']
    city = geo_reference_records['cities']['quezon']
    response = await client.post(
        '/api/v1/public/university-registration',
        data={
            'universityName': f'Claim Expiry University {suffix}',
            'acronym': f'CEU{suffix}',
            'website': f'https://ceu{suffix}.example.edu',
            'street': '55 Claim Street',
            'postalCode': '1200',
            'registrantSchoolId': f'CEU{suffix}',
            'registrantFirstName': 'Jordan',
            'registrantMiddleName': 'Elise',
            'registrantLastName': 'Castillo',
            'registrantJobTitle': 'Director',
            'registrantEmail': f'jordan{suffix}@sample.edu',
            'registrantPhone': '+639123456789',
            'hasAuthority': 'true',
            'acceptedTerms': 'true',
            'countryIso2': country['iso'],
            'stateIso2': state['iso'] or '',
            'stateId': str(state['id']),
            'cityId': str(city['id']),
            'verificationToken': 'test-token',
        },
    )
    assert response.status_code == status.HTTP_201_CREATED
    return int(response.json()['requestId'])


@pytest.mark.asyncio
async def test_heartbeat_keeps_claim_active_and_expired_claim_requires_reclaim(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    request_id = await _submit_registration(
        api_client,
        suffix='901',
        geo_reference_records=geo_reference_records,
    )
    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    claim = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/claim')
    assert claim.status_code == status.HTTP_200_OK
    assert claim.json()['status'] == 'active'
    first_expiry = claim.json()['claimExpiresAt']
    assert first_expiry

    heartbeat = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/claim/heartbeat')
    assert heartbeat.status_code == status.HTTP_200_OK
    assert heartbeat.json()['status'] == 'active'
    second_expiry = heartbeat.json()['claimExpiresAt']
    assert second_expiry
    assert second_expiry >= first_expiry

    request_record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert request_record is not None
    request_record.claim_last_active_at = now() - timedelta(
        minutes=settings.registration_claim_expiry_minutes + 1
    )
    await db_session.commit()

    expired_heartbeat = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/claim/heartbeat'
    )
    assert expired_heartbeat.status_code == status.HTTP_409_CONFLICT
    assert expired_heartbeat.json()['error']['code'] == 'CLAIM_REQUIRED'

    detail = await api_client.get(f'/api/v1/super-admin/requests/{request_id}')
    assert detail.status_code == status.HTTP_200_OK
    assert detail.json()['claim']['status'] == 'expired'
    assert detail.json()['claim']['claimedBy'] is None

    blocked_approve = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/approve',
        json={'reasonCode': 'verified_documentation'},
    )
    assert blocked_approve.status_code == status.HTTP_409_CONFLICT

    reclaim = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/claim')
    assert reclaim.status_code == status.HTTP_200_OK
    assert reclaim.json()['status'] == 'active'

    approved = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/approve',
        json={'reasonCode': 'verified_documentation'},
    )
    assert approved.status_code == status.HTTP_200_OK
