from __future__ import annotations

import os
import shutil
from datetime import timedelta
from pathlib import Path

import pytest
from app.core.config import settings
from app.core.timezone import now
from app.models.audit_log import AuditLog
from app.models.document import Document
from app.models.notification import Notification, NotificationStatus
from app.models.role import Role, RoleName
from app.models.university import (
    RegistrationRequestStatus,
    University,
    UniversityRegistrationRequest,
)
from app.models.user import User
from app.models.user_role import UserRole
from app.models.verification_token import VerificationIntent, VerificationToken
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.fixture(autouse=True)
def _registration_upload_tmpdir() -> None:
    original = os.environ.get('REGISTRATION_UPLOAD_DIR')
    os.environ['REGISTRATION_UPLOAD_DIR'] = 'registration_documents_test'
    try:
        yield
    finally:
        base = (
            Path(__file__).resolve().parents[3]
            / 'app'
            / 'static'
            / 'uploads'
            / 'registration_documents_test'
        )
        shutil.rmtree(base, ignore_errors=True)
        if original is not None:
            os.environ['REGISTRATION_UPLOAD_DIR'] = original
        else:
            os.environ.pop('REGISTRATION_UPLOAD_DIR', None)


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


async def _submit_registration(
    client: AsyncClient,
    *,
    suffix: str,
    geo_reference_records: dict[str, dict[str, int | str]],
    has_attachment: bool = True,
) -> tuple[int, str | None]:
    country = geo_reference_records['countries']['ph']
    state = geo_reference_records['states']['metro_manila']
    city = geo_reference_records['cities']['quezon']
    response = await client.post(
        '/api/v1/public/university-registration',
        data={
            'universityName': f'Sample Tech {suffix}',
            'acronym': f'ST{suffix}',
            'website': f'https://sample{suffix}.edu',
            'street': '123 Sample Street',
            'postalCode': '1200',
            'registrantSchoolId': f'ST{suffix}',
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
        },
        files=[('attachments', ('accreditation.pdf', b'%PDF-1.4 mock', 'application/pdf'))]
        if has_attachment
        else None,
    )
    assert response.status_code == status.HTTP_201_CREATED
    request_id = response.json()['requestId']
    token = response.cookies.get('registration_request_token')
    client.cookies.clear()
    return request_id, token


async def _claim_request(client: AsyncClient, request_id: int) -> None:
    claim = await client.post(f'/api/v1/super-admin/requests/{request_id}/claim')
    assert claim.status_code == status.HTTP_200_OK


async def _create_super_admin(
    db_session: AsyncSession,
    *,
    roles: dict[RoleName, Role],
    university_id: int,
    suffix: str,
) -> tuple[User, str, str]:
    password = f'StrongPass{suffix}!'
    pin = f'{int(suffix) % 1_000_000:06d}'
    password_helper = PasswordHelper()
    user = User(
        university_id=university_id,
        school_id=f'SUP-{suffix}',
        first_name='Backup',
        last_name='Reviewer',
        username=f'super.admin.{suffix}',
        email=f'super.admin.{suffix}@example.edu',
        hashed_password=password_helper.hash(password),
        status='active',
        is_active=True,
        is_verified=True,
        token_version=1,
        pin_hash=password_helper.hash(pin),
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(UserRole(user_id=user.id, role_id=roles[RoleName.PLATFORM_ADMIN].id))
    await db_session.commit()
    await db_session.refresh(user)
    return user, password, pin


@pytest.mark.asyncio
async def test_public_submission_creates_pending_review_request_and_artifacts(
    api_client: AsyncClient,
    db_session: AsyncSession,
    geo_reference_records,
) -> None:
    request_id, token = await _submit_registration(
        api_client,
        suffix='101',
        geo_reference_records=geo_reference_records,
    )
    assert token

    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record is not None
    assert record.status == RegistrationRequestStatus.PENDING_REVIEW.value
    assert record.has_authority is True
    assert record.accepted_terms is True

    documents = (
        (await db_session.execute(select(Document).where(Document.request_id == request_id)))
        .scalars()
        .all()
    )
    assert len(documents) == 1

    audits = (
        (await db_session.execute(select(AuditLog).where(AuditLog.target_id == request_id)))
        .scalars()
        .all()
    )
    assert any(audit.action == 'REGISTRATION_SUBMITTED' for audit in audits)

    notifications = (
        (
            await db_session.execute(
                select(Notification)
                .where(Notification.action_type == 'UNIVERSITY_REQUEST_SUBMITTED')
                .order_by(Notification.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    if notifications:
        assert notifications[0].status == NotificationStatus.UNREAD.value


@pytest.mark.asyncio
async def test_request_list_defaults_and_detail_include_status_history(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    request_id, _ = await _submit_registration(
        api_client, suffix='201', geo_reference_records=geo_reference_records
    )
    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    response = await api_client.get('/api/v1/super-admin/requests')
    assert response.status_code == status.HTTP_200_OK
    payload = response.json()
    found = next(item for item in payload['items'] if item['id'] == request_id)
    assert found['status'] == 'pending_review'
    assert found['submittedAt']
    assert found['registrant']['fullName'] == 'Jordan Castillo'
    assert found['claim']['status'] == 'unclaimed'
    assert found['claim']['claimedBy'] is None

    detail = await api_client.get(f'/api/v1/super-admin/requests/{request_id}')
    assert detail.status_code == status.HTTP_200_OK
    body = detail.json()
    assert body['submittedAt']
    assert body['university']['universityType'] == 'Not provided'
    assert body['statusHistory'][0]['status'] == 'pending_review'
    assert body['claim']['status'] == 'unclaimed'
    assert body['claim']['isOwnedByRequester'] is False
    assert body['attachments'][0]['downloadUrl'].endswith(
        f'/api/v1/super-admin/requests/{request_id}/attachments/{body["attachments"][0]["id"]}/download'
    )


@pytest.mark.asyncio
async def test_attachment_download_requires_super_admin_and_matching_request(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
    student_user: tuple[User, str],
    geo_reference_records,
) -> None:
    request_a, _ = await _submit_registration(
        api_client, suffix='301A', geo_reference_records=geo_reference_records
    )
    request_b, _ = await _submit_registration(
        api_client, suffix='301B', geo_reference_records=geo_reference_records
    )
    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)
    detail = await api_client.get(f'/api/v1/super-admin/requests/{request_a}')
    doc_id = detail.json()['attachments'][0]['id']

    download = await api_client.get(
        f'/api/v1/super-admin/requests/{request_a}/attachments/{doc_id}/download'
    )
    assert download.status_code == status.HTTP_200_OK

    mismatched = await api_client.get(
        f'/api/v1/super-admin/requests/{request_b}/attachments/{doc_id}/download'
    )
    assert mismatched.status_code == status.HTTP_404_NOT_FOUND

    api_client.cookies.clear()
    student, student_password = student_user
    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': student.email, 'password': student_password},
    )
    assert login.status_code == status.HTTP_200_OK
    forbidden = await api_client.get(
        f'/api/v1/super-admin/requests/{request_a}/attachments/{doc_id}/download'
    )
    assert forbidden.status_code == status.HTTP_403_FORBIDDEN


@pytest.mark.asyncio
async def test_super_admin_can_move_to_pending_contract_then_approve_with_inactive_directory_entry(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    request_id, _ = await _submit_registration(
        api_client, suffix='401', geo_reference_records=geo_reference_records
    )
    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)
    await _claim_request(api_client, request_id)

    pending_contract = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/pending-contract'
    )
    assert pending_contract.status_code == status.HTTP_200_OK
    assert pending_contract.json()['status'] == 'pending_contract'

    approve = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/approve',
        json={'reasonCode': 'verified_documentation'},
    )
    assert approve.status_code == status.HTTP_200_OK
    payload = approve.json()
    assert payload['status'] == 'approved'
    assert payload['activationExpiresAt']

    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record is not None
    assert record.status == RegistrationRequestStatus.APPROVED.value
    assert record.approval_email_sent_at is not None

    tokens = (
        (
            await db_session.execute(
                select(VerificationToken).where(
                    VerificationToken.intent == VerificationIntent.UNIVERSITY_ACTIVATION
                )
            )
        )
        .scalars()
        .all()
    )
    matching_token = next(
        token for token in tokens if token.metadata_json['registration_request_id'] == request_id
    )
    assert matching_token.user_id is None
    assert matching_token.university_id is None

    university = (
        (
            await db_session.execute(
                select(University).where(
                    University.university_registration_requests_id == request_id
                )
            )
        )
        .scalars()
        .first()
    )
    assert university is not None
    assert university.status == 'inactive'
    assert university.activated_at is None

    existing_user = (
        (await db_session.execute(select(User).where(User.email == record.registrant_email)))
        .scalars()
        .first()
    )
    assert existing_user is None


@pytest.mark.asyncio
async def test_reject_requires_claim_and_reason_code_with_optional_pending_contract(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    request_id, _ = await _submit_registration(
        api_client, suffix='501', geo_reference_records=geo_reference_records
    )
    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    invalid = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/reject',
        json={'reasonCode': 'other'},
    )
    assert invalid.status_code == status.HTTP_400_BAD_REQUEST

    await _claim_request(api_client, request_id)

    moved = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/pending-contract')
    assert moved.status_code == status.HTTP_200_OK

    rejected_after_pending_contract = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/reject',
        json={
            'reasonCode': 'other',
            'customNote': 'Incomplete documentation',
        },
    )
    assert rejected_after_pending_contract.status_code == status.HTTP_200_OK

    fresh_request_id, _ = await _submit_registration(
        api_client, suffix='502', geo_reference_records=geo_reference_records
    )
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)
    await _claim_request(api_client, fresh_request_id)
    rejected = await api_client.post(
        f'/api/v1/super-admin/requests/{fresh_request_id}/reject',
        json={
            'reasonCode': 'other',
            'customNote': 'Incomplete accreditation proof',
        },
    )
    assert rejected.status_code == status.HTTP_200_OK

    record = await db_session.get(UniversityRegistrationRequest, fresh_request_id)
    assert record is not None
    assert record.status == RegistrationRequestStatus.REJECTED.value
    assert record.decision_note == 'Incomplete accreditation proof'


@pytest.mark.asyncio
async def test_claim_collision_unclaim_and_claimer_only_decision_controls(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    roles: dict[RoleName, Role],
    geo_reference_records,
) -> None:
    request_id, _ = await _submit_registration(
        api_client, suffix='551', geo_reference_records=geo_reference_records
    )
    primary_admin, password, pin = super_admin_user
    secondary_admin, secondary_password, secondary_pin = await _create_super_admin(
        db_session,
        roles=roles,
        university_id=primary_admin.university_id,
        suffix='552',
    )

    await _login_super_admin(api_client, email=primary_admin.email, password=password, pin=pin)
    claim_response = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/claim')
    assert claim_response.status_code == status.HTTP_200_OK
    assert claim_response.json()['status'] == 'active'
    assert claim_response.json()['claimExpiresAt']

    await _login_super_admin(
        api_client,
        email=secondary_admin.email,
        password=secondary_password,
        pin=secondary_pin,
    )
    conflict_claim = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/claim')
    assert conflict_claim.status_code == status.HTTP_409_CONFLICT

    blocked_decision = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/approve',
        json={'reasonCode': 'verified_documentation'},
    )
    assert blocked_decision.status_code == status.HTTP_409_CONFLICT

    blocked_unclaim = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/unclaim')
    assert blocked_unclaim.status_code == status.HTTP_409_CONFLICT

    await _login_super_admin(api_client, email=primary_admin.email, password=password, pin=pin)
    detail = await api_client.get(f'/api/v1/super-admin/requests/{request_id}')
    assert detail.status_code == status.HTTP_200_OK
    assert detail.json()['claim']['status'] == 'active'
    assert detail.json()['claim']['claimedBy']['id'] == primary_admin.id
    assert detail.json()['claim']['isOwnedByRequester'] is True

    heartbeat = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/claim/heartbeat')
    assert heartbeat.status_code == status.HTTP_200_OK
    assert heartbeat.json()['status'] == 'active'

    released = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/unclaim')
    assert released.status_code == status.HTTP_200_OK
    assert released.json()['status'] == 'unclaimed'

    reclaim = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/claim')
    assert reclaim.status_code == status.HTTP_200_OK

    approved = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/approve',
        json={'reasonCode': 'verified_documentation'},
    )
    assert approved.status_code == status.HTTP_200_OK


@pytest.mark.asyncio
async def test_resend_verification_requires_approved_and_not_activated(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    request_id, _ = await _submit_registration(
        api_client, suffix='601', geo_reference_records=geo_reference_records
    )
    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    invalid = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/resend-verification'
    )
    assert invalid.status_code == status.HTTP_409_CONFLICT

    await _claim_request(api_client, request_id)
    approve = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/approve',
        json={'reasonCode': 'verified_authorized_contact'},
    )
    assert approve.status_code == status.HTTP_200_OK

    first_token_ids = {
        token.id
        for token in (
            (
                await db_session.execute(
                    select(VerificationToken).where(
                        VerificationToken.intent == VerificationIntent.UNIVERSITY_ACTIVATION
                    )
                )
            )
            .scalars()
            .all()
        )
        if token.metadata_json['registration_request_id'] == request_id
    }

    resent = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/resend-verification')
    assert resent.status_code == status.HTTP_200_OK
    assert resent.json()['status'] == 'approved'

    refreshed_tokens = (
        (
            await db_session.execute(
                select(VerificationToken).where(
                    VerificationToken.intent == VerificationIntent.UNIVERSITY_ACTIVATION
                )
            )
        )
        .scalars()
        .all()
    )
    request_tokens = [
        token
        for token in refreshed_tokens
        if token.metadata_json['registration_request_id'] == request_id
    ]
    assert len(request_tokens) >= 2
    assert any(
        token.id not in first_token_ids and token.used_at is None for token in request_tokens
    )
    assert any(
        token.id in first_token_ids and token.used_at is not None for token in request_tokens
    )


@pytest.mark.asyncio
async def test_super_admin_can_bulk_archive_requests_and_filter_archived(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
) -> None:
    super_admin, password, pin = super_admin_user

    pending_request = UniversityRegistrationRequest(
        university_name='Archive Target University',
        acronym='ATU',
        registrant_first_name='Alex',
        registrant_last_name='Archive',
        registrant_job_title='Director',
        registrant_email='alex.archive@atu.edu',
        registrant_phone='+639111111111',
        has_authority=True,
        accepted_terms=True,
        public_lookup_hash='bulk-archive-pending',
        street='123 Archive Street',
        city='Cebu City',
        country='Philippines',
        province='Cebu',
        postal_code='6000',
        official_website='https://atu.edu',
        status=RegistrationRequestStatus.PENDING_REVIEW.value,
        claim_status='active',
        claimed_by_user_id=super_admin.id,
    )
    archived_request = UniversityRegistrationRequest(
        university_name='Already Archived University',
        acronym='AAU',
        registrant_first_name='Ari',
        registrant_last_name='Ready',
        registrant_job_title='Director',
        registrant_email='ari.ready@aau.edu',
        registrant_phone='+639122222222',
        has_authority=True,
        accepted_terms=True,
        public_lookup_hash='bulk-archive-archived',
        street='456 Archived Avenue',
        city='Cebu City',
        country='Philippines',
        province='Cebu',
        postal_code='6001',
        official_website='https://aau.edu',
        status=RegistrationRequestStatus.ARCHIVED.value,
        claim_status='unclaimed',
    )
    db_session.add_all([pending_request, archived_request])
    await db_session.commit()
    await db_session.refresh(pending_request)
    await db_session.refresh(archived_request)

    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    archive_response = await api_client.post(
        '/api/v1/super-admin/requests/archive/bulk',
        json={
            'requestIds': [pending_request.id, archived_request.id, 999_999],
        },
    )
    assert archive_response.status_code == status.HTTP_200_OK
    body = archive_response.json()
    assert body['archived'] == [pending_request.id]
    assert {'id': archived_request.id, 'reason': 'already_archived'} in body['skipped']
    assert {'id': 999_999, 'reason': 'not_found'} in body['skipped']

    await db_session.refresh(pending_request)
    assert pending_request.status == RegistrationRequestStatus.ARCHIVED.value
    assert pending_request.claim_status == 'unclaimed'
    assert pending_request.claimed_by_user_id is None

    archived_list = await api_client.get(
        '/api/v1/super-admin/requests',
        params={'status': 'archived', 'page': 1, 'pageSize': 25},
    )
    assert archived_list.status_code == status.HTTP_200_OK
    archived_ids = {item['id'] for item in archived_list.json()['items']}
    assert pending_request.id in archived_ids
    assert archived_request.id in archived_ids


@pytest.mark.asyncio
async def test_list_requests_supports_in_review_composite_filter(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
) -> None:
    super_admin, password, pin = super_admin_user
    active_claim_request = UniversityRegistrationRequest(
        university_name='Active Claim University',
        acronym='ACU',
        registrant_first_name='Avery',
        registrant_last_name='Claimed',
        registrant_job_title='Director',
        registrant_email='avery.claimed@acu.edu',
        registrant_phone='+639111111111',
        has_authority=True,
        accepted_terms=True,
        public_lookup_hash='active-claim-university',
        street='123 Claim Street',
        city='Cebu City',
        country='Philippines',
        province='Cebu',
        postal_code='6000',
        official_website='https://acu.edu',
        status=RegistrationRequestStatus.PENDING_REVIEW.value,
        claim_status='active',
        claimed_by_user_id=super_admin.id,
        claim_started_at=now(),
        claim_last_active_at=now(),
    )
    stale_claim_request = UniversityRegistrationRequest(
        university_name='Stale Claim University',
        acronym='SCU',
        registrant_first_name='Sam',
        registrant_last_name='Stale',
        registrant_job_title='Director',
        registrant_email='sam.stale@scu.edu',
        registrant_phone='+639122222222',
        has_authority=True,
        accepted_terms=True,
        public_lookup_hash='stale-claim-university',
        street='456 Stale Street',
        city='Cebu City',
        country='Philippines',
        province='Cebu',
        postal_code='6001',
        official_website='https://scu.edu',
        status=RegistrationRequestStatus.PENDING_CONTRACT.value,
        claim_status='active',
        claimed_by_user_id=super_admin.id,
        claim_started_at=now(),
        claim_last_active_at=now()
        - timedelta(minutes=settings.registration_claim_expiry_minutes + 1),
    )
    approved_request = UniversityRegistrationRequest(
        university_name='Approved Claim University',
        acronym='APU',
        registrant_first_name='Alex',
        registrant_last_name='Approved',
        registrant_job_title='Director',
        registrant_email='alex.approved@apu.edu',
        registrant_phone='+639133333333',
        has_authority=True,
        accepted_terms=True,
        public_lookup_hash='approved-claim-university',
        street='789 Approved Street',
        city='Cebu City',
        country='Philippines',
        province='Cebu',
        postal_code='6002',
        official_website='https://apu.edu',
        status=RegistrationRequestStatus.APPROVED.value,
        claim_status='active',
        claimed_by_user_id=super_admin.id,
        claim_started_at=now(),
        claim_last_active_at=now(),
    )
    db_session.add_all([active_claim_request, stale_claim_request, approved_request])
    await db_session.commit()

    await _login_super_admin(api_client, email=super_admin.email, password=password, pin=pin)

    response = await api_client.get(
        '/api/v1/super-admin/requests',
        params={'status': 'in_review', 'page': 1, 'pageSize': 25},
    )

    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert body['total'] == 1
    assert [item['id'] for item in body['items']] == [active_claim_request.id]
