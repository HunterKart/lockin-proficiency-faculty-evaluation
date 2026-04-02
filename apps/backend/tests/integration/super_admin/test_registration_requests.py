from __future__ import annotations

import os
import shutil
from pathlib import Path

import pytest
from app.core.identifiers import derive_username_from_acronym_school_id
from app.models.audit_log import AuditLog
from app.models.document import Document
from app.models.notification import Notification, NotificationStatus
from app.models.university import (
    RegistrationClaimStatus,
    RegistrationDecisionOutcome,
    RegistrationRequestStatus,
    University,
    UniversityRegistrationRequest,
)
from app.models.user import User
from app.models.verification_token import VerificationIntent, VerificationToken
from fastapi import status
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
        '/api/v1/auth/login',
        json={'identifier': email, 'password': password},
    )
    assert login.status_code == status.HTTP_202_ACCEPTED
    payload = login.json()
    challenge_id = payload['pin_challenge_id']

    verify = await client.post(
        '/api/v1/auth/pin/verify',
        json={'pin_challenge_id': challenge_id, 'pin': pin},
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

    data = {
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
    }

    files: list[tuple[str, tuple[str, bytes, str]]] = []
    if has_attachment:
        files.append(
            (
                'attachments',
                ('accreditation.pdf', b'%PDF-1.4 mock', 'application/pdf'),
            )
        )

    response = await client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files or None,
    )
    assert response.status_code == status.HTTP_201_CREATED
    payload = response.json()
    request_id = payload['requestId']
    token = response.cookies.get('registration_request_token')
    client.cookies.clear()
    return request_id, token


@pytest.mark.asyncio
async def test_public_submission_creates_request_and_artifacts(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    _ = super_admin_user
    request_id, token = await _submit_registration(
        api_client,
        suffix='101',
        geo_reference_records=geo_reference_records,
    )
    assert token, 'submission should set a lookup cookie'

    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record is not None
    assert record.status == RegistrationRequestStatus.SUBMITTED.value
    assert record.claim_status == RegistrationClaimStatus.UNCLAIMED.value
    assert record.has_authority is True
    assert record.accepted_terms is True
    assert record.province == 'Metro Manila'
    assert record.official_website == 'https://sample101.edu'

    pre_account = (record.details or {}).get('preApprovalAccount')
    assert pre_account is not None
    assert pre_account['schoolId'] == 'ST101'
    assert pre_account['username'] == derive_username_from_acronym_school_id('ST101', 'ST101')
    assert pre_account['middleName'] == 'Elise'

    documents = (
        (await db_session.execute(select(Document).where(Document.request_id == request_id)))
        .scalars()
        .all()
    )
    assert len(documents) == 1
    assert documents[0].original_filename == 'accreditation.pdf'
    assert documents[0].mime_type == 'application/pdf'
    assert documents[0].file_size > 0

    audit_entries = (
        (
            await db_session.execute(
                select(AuditLog).where(
                    AuditLog.action == 'REGISTRATION_SUBMITTED',
                    AuditLog.target_id == request_id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert audit_entries, 'submission should be audited'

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
    assert notifications, 'submission should notify super admins'
    assert notifications[0].status == NotificationStatus.UNREAD.value
    assert notifications[0].delivery_methods == ['IN_APP']


@pytest.mark.asyncio
async def test_request_list_returns_paged_shape(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    request_id, _ = await _submit_registration(
        api_client,
        suffix='301',
        geo_reference_records=geo_reference_records,
    )

    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    response = await api_client.get('/api/v1/super-admin/requests')
    assert response.status_code == status.HTTP_200_OK
    payload = response.json()

    assert payload['page'] == 1
    assert payload['pageSize'] == 25
    assert payload['total'] >= 1
    assert isinstance(payload['items'], list)
    found = next((item for item in payload['items'] if item['id'] == request_id), None)
    assert found is not None
    assert found['status'] == 'submitted'
    assert found['claimedBy'] is None
    assert found['requestedAt']
    assert found['registrant']['fullName'] == 'Jordan Castillo'
    assert found['registrant']['jobTitle'] == 'Director'
    assert found['registrant']['email'].endswith('@sample.edu')


@pytest.mark.asyncio
async def test_request_detail_includes_attachments_and_claim_summary(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    request_id, _ = await _submit_registration(
        api_client,
        suffix='302',
        geo_reference_records=geo_reference_records,
    )

    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    detail_response = await api_client.get(f'/api/v1/super-admin/requests/{request_id}')
    assert detail_response.status_code == status.HTTP_200_OK
    detail = detail_response.json()

    assert detail['id'] == request_id
    assert detail['status'] == 'submitted'
    assert detail['registrant']['email'].endswith('@sample.edu')
    assert detail['university']['website'].startswith('https://')
    assert detail['university']['province'] == 'Metro Manila'
    assert detail['claim']['status'] == 'unclaimed'
    assert detail['decision']['outcome'] is None
    assert isinstance(detail['attachments'], list)
    if detail['attachments']:
        first = detail['attachments'][0]
        expected_suffix = (
            f'/api/v1/super-admin/requests/{request_id}/attachments/{first["id"]}/download'
        )
        assert first['downloadUrl'].endswith(expected_suffix)


@pytest.mark.asyncio
async def test_secure_attachment_download_happy_path(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    request_id, _ = await _submit_registration(
        api_client,
        suffix='501',
        geo_reference_records=geo_reference_records,
    )

    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    # Fetch detail to get document id and download URL
    detail_response = await api_client.get(f'/api/v1/super-admin/requests/{request_id}')
    assert detail_response.status_code == status.HTTP_200_OK
    detail = detail_response.json()
    assert detail['attachments']
    doc = detail['attachments'][0]
    download_url = doc['downloadUrl']

    resp = await api_client.get(download_url)
    assert resp.status_code == status.HTTP_200_OK
    assert resp.headers.get('content-type') == doc['mimeType']
    content_disp = resp.headers.get('content-disposition', '')
    assert 'attachment' in content_disp.lower()
    assert doc['originalFilename'] in content_disp


@pytest.mark.asyncio
async def test_secure_attachment_download_forbidden_for_non_super_admin(
    api_client: AsyncClient,
    student_user: tuple[User, str],
    geo_reference_records,
) -> None:
    # Create a request with attachment
    request_id, _ = await _submit_registration(
        api_client,
        suffix='502',
        geo_reference_records=geo_reference_records,
    )

    # Login as student (non-Super Admin)
    student, student_password = student_user
    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': student.email, 'password': student_password},
    )
    assert login.status_code == status.HTTP_200_OK

    # We cannot fetch super-admin detail here.
    # Attempt with an arbitrary (non-existent) document id results in 404 or 403;
    # we ensure the 403 authorization gate triggers first.
    resp = await api_client.get(f'/api/v1/super-admin/requests/{request_id}/attachments/1/download')
    assert resp.status_code == status.HTTP_403_FORBIDDEN


@pytest.mark.asyncio
async def test_secure_attachment_download_404_for_mismatched_ids(
    api_client: AsyncClient,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    # Create two submissions to get mismatched request/document ids
    request_a, _ = await _submit_registration(
        api_client,
        suffix='503A',
        geo_reference_records=geo_reference_records,
    )
    request_b, _ = await _submit_registration(
        api_client,
        suffix='503B',
        geo_reference_records=geo_reference_records,
    )

    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    # Get document id from A
    detail_a = await api_client.get(f'/api/v1/super-admin/requests/{request_a}')
    assert detail_a.status_code == status.HTTP_200_OK
    doc_id = detail_a.json()['attachments'][0]['id']

    # Try to download using request B with doc from A → 404
    resp = await api_client.get(
        f'/api/v1/super-admin/requests/{request_b}/attachments/{doc_id}/download'
    )
    assert resp.status_code == status.HTTP_404_NOT_FOUND


@pytest.mark.asyncio
async def test_super_admin_claim_and_approve_flow(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    request_id, _ = await _submit_registration(
        api_client,
        suffix='201',
        geo_reference_records=geo_reference_records,
    )

    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    claim = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/claim')
    assert claim.status_code == status.HTTP_200_OK
    assert 'claimExpiresAt' in claim.json()

    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record is not None
    assert record.claim_status == RegistrationClaimStatus.ACTIVE.value
    assert record.status == RegistrationRequestStatus.IN_REVIEW.value
    assert record.claimed_by_user_id == user.id

    heartbeat = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/claim/heartbeat')
    assert heartbeat.status_code == status.HTTP_204_NO_CONTENT

    approve = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/approve',
        json={'reasonCode': 'verified_documentation'},
    )
    assert approve.status_code == status.HTTP_200_OK
    approval_payload = approve.json()
    assert approval_payload['universityId']
    assert approval_payload['firstAdminUserId']
    assert approval_payload['activationExpiresAt']

    await db_session.refresh(record)
    assert record.status == RegistrationRequestStatus.APPROVED.value
    assert record.decision_outcome == RegistrationDecisionOutcome.APPROVED.value
    assert record.decision_code == 'verified_documentation'
    assert record.claim_status == RegistrationClaimStatus.UNCLAIMED.value
    assert record.claimed_by_user_id is None

    university = await db_session.get(University, approval_payload['universityId'])
    assert university is not None
    assert university.university_registration_requests_id == record.id
    assert university.province == 'Metro Manila'
    assert university.official_website == 'https://sample201.edu'

    first_admin = await db_session.get(User, approval_payload['firstAdminUserId'])
    assert first_admin is not None
    assert first_admin.school_id == 'ST201'
    assert first_admin.username == derive_username_from_acronym_school_id('ST201', 'ST201')
    assert first_admin.middle_name == 'Elise'

    verification_tokens = (
        (
            await db_session.execute(
                select(VerificationToken).where(
                    VerificationToken.university_id == university.id,
                    VerificationToken.intent == VerificationIntent.UNIVERSITY_ACTIVATION,
                )
            )
        )
        .scalars()
        .all()
    )
    assert verification_tokens, 'approval should issue an activation token'

    approval_audits = (
        (
            await db_session.execute(
                select(AuditLog).where(
                    AuditLog.action == 'REGISTRATION_APPROVED',
                    AuditLog.target_id == record.id,
                    AuditLog.actor_user_id == user.id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert approval_audits, 'approval should be audited'

    notifications = (
        (
            await db_session.execute(
                select(Notification)
                .where(Notification.action_type == 'UNIVERSITY_REQUEST_APPROVED')
                .order_by(Notification.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    assert notifications, 'approval should notify super admins'
    assert notifications[0].status == NotificationStatus.UNREAD.value


@pytest.mark.asyncio
async def test_super_admin_claim_and_reject_flow(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    request_id, _ = await _submit_registration(
        api_client,
        suffix='301',
        geo_reference_records=geo_reference_records,
        has_attachment=False,
    )

    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    claim = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/claim')
    assert claim.status_code == status.HTTP_200_OK

    reject = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/reject',
        json={'reasonCode': 'unverifiable_identity', 'customNote': 'Government ID missing'},
    )
    assert reject.status_code == status.HTTP_200_OK
    reject_payload = reject.json()
    assert reject_payload['status'] == 'rejected'

    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record is not None
    assert record.status == RegistrationRequestStatus.REJECTED.value
    assert record.decision_outcome == RegistrationDecisionOutcome.REJECTED.value
    assert record.decision_code == 'unverifiable_identity'
    assert record.decision_note == 'Government ID missing'
    assert record.claim_status == RegistrationClaimStatus.UNCLAIMED.value
    assert record.claimed_by_user_id is None
    assert (record.details or {}).get('preApprovalAccount') is None

    rejection_audits = (
        (
            await db_session.execute(
                select(AuditLog).where(
                    AuditLog.action == 'REGISTRATION_REJECTED',
                    AuditLog.target_id == record.id,
                    AuditLog.actor_user_id == user.id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert rejection_audits, 'rejection should be audited'

    notifications = (
        (
            await db_session.execute(
                select(Notification)
                .where(Notification.action_type == 'UNIVERSITY_REQUEST_REJECTED')
                .order_by(Notification.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    assert notifications, 'rejection should notify super admins'
    assert notifications[0].status == NotificationStatus.UNREAD.value

    # Once rejected, subsequent claim attempts should conflict.
    conflict = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/claim')
    assert conflict.status_code == status.HTTP_409_CONFLICT


@pytest.mark.asyncio
async def test_super_admin_approve_other_reason_requires_note(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    request_id, _ = await _submit_registration(
        api_client,
        suffix='401',
        geo_reference_records=geo_reference_records,
    )

    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    claim = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/claim')
    assert claim.status_code == status.HTTP_200_OK

    missing_note = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/approve',
        json={'reasonCode': 'other'},
    )
    assert missing_note.status_code == status.HTTP_400_BAD_REQUEST
    assert missing_note.json()['error']['code'] == 'NOTE_REQUIRED'

    note_text = 'Manually verified via registrar call.'
    approve = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/approve',
        json={'reasonCode': 'other', 'customNote': note_text},
    )
    assert approve.status_code == status.HTTP_200_OK

    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record is not None
    assert record.decision_code == 'other'
    assert record.decision_note == note_text
    assert record.decision_outcome == RegistrationDecisionOutcome.APPROVED.value


@pytest.mark.asyncio
async def test_super_admin_reject_other_reason_requires_note(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    request_id, _ = await _submit_registration(
        api_client,
        suffix='402',
        geo_reference_records=geo_reference_records,
        has_attachment=False,
    )

    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    claim = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/claim')
    assert claim.status_code == status.HTTP_200_OK

    missing_note = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/reject',
        json={'reasonCode': 'other', 'customNote': '   '},
    )
    assert missing_note.status_code == status.HTTP_400_BAD_REQUEST
    assert missing_note.json()['error']['code'] == 'NOTE_REQUIRED'

    guidance = 'Manual review indicates institution is out of scope.'
    reject = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/reject',
        json={'reasonCode': 'other', 'customNote': guidance},
    )
    assert reject.status_code == status.HTTP_200_OK

    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record is not None
    assert record.decision_code == 'other'
    assert record.decision_note == guidance
    assert record.decision_outcome == RegistrationDecisionOutcome.REJECTED.value


@pytest.mark.asyncio
async def test_super_admin_approve_rejects_when_email_already_exists(
    api_client: AsyncClient,
    db_session: AsyncSession,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    primary_suffix = '801'
    primary_request_id, _ = await _submit_registration(
        api_client,
        suffix=primary_suffix,
        geo_reference_records=geo_reference_records,
    )

    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    claim_primary = await api_client.post(
        f'/api/v1/super-admin/requests/{primary_request_id}/claim'
    )
    assert claim_primary.status_code == status.HTTP_200_OK
    approve_primary = await api_client.post(
        f'/api/v1/super-admin/requests/{primary_request_id}/approve',
        json={'reasonCode': 'verified_documentation'},
    )
    assert approve_primary.status_code == status.HTTP_200_OK

    duplicate_email = f'jordan{primary_suffix}@sample.edu'
    secondary_suffix = '802'
    secondary_request_id, _ = await _submit_registration(
        api_client,
        suffix=secondary_suffix,
        geo_reference_records=geo_reference_records,
    )
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    secondary_record = await db_session.get(UniversityRegistrationRequest, secondary_request_id)
    assert secondary_record is not None
    secondary_record.registrant_email = duplicate_email
    await db_session.commit()

    claim_secondary = await api_client.post(
        f'/api/v1/super-admin/requests/{secondary_request_id}/claim'
    )
    assert claim_secondary.status_code == status.HTTP_200_OK

    approve_conflict = await api_client.post(
        f'/api/v1/super-admin/requests/{secondary_request_id}/approve',
        json={'reasonCode': 'verified_documentation'},
    )

    assert approve_conflict.status_code == status.HTTP_409_CONFLICT
    payload = approve_conflict.json()
    assert payload['error']['code'] == 'REGISTRANT_EMAIL_IN_USE'

    refreshed = await db_session.get(UniversityRegistrationRequest, secondary_request_id)
    assert refreshed is not None
    assert refreshed.decision_outcome is None
