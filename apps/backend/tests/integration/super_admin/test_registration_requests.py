from __future__ import annotations

import os
import shutil
from pathlib import Path

import pytest
from app.models.audit_log import AuditLog
from app.models.document import Document
from app.models.notification import Notification, NotificationStatus
from app.models.university import (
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

    detail = await api_client.get(f'/api/v1/super-admin/requests/{request_id}')
    assert detail.status_code == status.HTTP_200_OK
    body = detail.json()
    assert body['submittedAt']
    assert body['university']['universityType'] == 'Not provided'
    assert body['statusHistory'][0]['status'] == 'pending_review'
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
        '/api/v1/auth/login', json={'identifier': student.email, 'password': student_password}
    )
    assert login.status_code == status.HTTP_200_OK
    forbidden = await api_client.get(
        f'/api/v1/super-admin/requests/{request_a}/attachments/{doc_id}/download'
    )
    assert forbidden.status_code == status.HTTP_403_FORBIDDEN


@pytest.mark.asyncio
async def test_super_admin_can_move_to_pending_contract_then_approve_without_provisioning(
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

    pending_contract = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/pending-contract'
    )
    assert pending_contract.status_code == status.HTTP_200_OK
    assert pending_contract.json()['status'] == 'pending_contract'

    approve = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/approve',
        json={'moaConfirmed': True},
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

    assert (
        await db_session.execute(
            select(University).where(University.university_registration_requests_id == request_id)
        )
    ).scalars().first() is None

    existing_user = (
        (await db_session.execute(select(User).where(User.email == record.registrant_email)))
        .scalars()
        .first()
    )
    assert existing_user is None


@pytest.mark.asyncio
async def test_reject_requires_pending_review_and_reason(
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
        json={'reason': '   '},
    )
    assert invalid.status_code == status.HTTP_400_BAD_REQUEST

    moved = await api_client.post(f'/api/v1/super-admin/requests/{request_id}/pending-contract')
    assert moved.status_code == status.HTTP_200_OK

    blocked = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/reject',
        json={'reason': 'Incomplete documentation'},
    )
    assert blocked.status_code == status.HTTP_409_CONFLICT

    fresh_request_id, _ = await _submit_registration(
        api_client, suffix='502', geo_reference_records=geo_reference_records
    )
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)
    rejected = await api_client.post(
        f'/api/v1/super-admin/requests/{fresh_request_id}/reject',
        json={'reason': 'Incomplete accreditation proof'},
    )
    assert rejected.status_code == status.HTTP_200_OK

    record = await db_session.get(UniversityRegistrationRequest, fresh_request_id)
    assert record is not None
    assert record.status == RegistrationRequestStatus.REJECTED.value
    assert record.decision_note == 'Incomplete accreditation proof'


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

    approve = await api_client.post(
        f'/api/v1/super-admin/requests/{request_id}/approve',
        json={'moaConfirmed': True},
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
