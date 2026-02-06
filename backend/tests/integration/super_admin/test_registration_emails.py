from __future__ import annotations

import pytest
from app.models.audit_log import AuditLog
from app.models.university import RegistrationRequestStatus, UniversityRegistrationRequest
from app.models.user import User
from fastapi import status
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


class StubRegistrationEmailSender:
    def __init__(self) -> None:
        self.confirmations: list[dict[str, object]] = []
        self.approvals: list[dict[str, object]] = []
        self.rejections: list[dict[str, object]] = []

    def enqueue_confirmation(self, **payload: object) -> str:
        self.confirmations.append(payload)
        return 'job-confirmation'

    def enqueue_approval(self, **payload: object) -> str:
        self.approvals.append(payload)
        return 'job-approval'

    def enqueue_rejection(self, **payload: object) -> str:
        self.rejections.append(payload)
        return 'job-rejection'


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
) -> int:
    country = geo_reference_records['countries']['ph']
    state = geo_reference_records['states']['metro_manila']
    city = geo_reference_records['cities']['quezon']

    data = {
        'universityName': f'Email Test University {suffix}',
        'acronym': f'ETU{suffix}',
        'website': f'https://etu{suffix}.example.edu',
        'street': '45 Email Lane',
        'postalCode': '1100',
        'registrantSchoolId': f'ETU-{suffix}',
        'registrantFirstName': 'Jamie',
        'registrantMiddleName': 'Lopez',
        'registrantLastName': 'Ramos',
        'registrantJobTitle': 'Registrar',
        'registrantEmail': f'jamie{suffix}@etu.edu',
        'registrantPhone': '+639876543210',
        'registrantUsername': f'etu-{suffix.lower()}-admin',
        'hasAuthority': 'true',
        'acceptedTerms': 'true',
        'countryIso2': country['iso'],
        'stateIso2': state['iso'] or '',
        'stateId': str(state['id']),
        'cityId': str(city['id']),
    }
    response = await client.post(
        '/api/v1/public/university-registration',
        data=data,
    )
    assert response.status_code == status.HTTP_201_CREATED
    return response.json()['requestId']


@pytest.fixture
def stub_email_sender(monkeypatch: pytest.MonkeyPatch) -> StubRegistrationEmailSender:
    stub = StubRegistrationEmailSender()
    monkeypatch.setattr(
        'app.services.registration.intake.enqueue_registration_confirmation_email',
        stub.enqueue_confirmation,
    )
    monkeypatch.setattr(
        'app.services.registration.triage.enqueue_registration_approval_email',
        stub.enqueue_approval,
    )
    monkeypatch.setattr(
        'app.services.registration.triage.enqueue_registration_rejection_email',
        stub.enqueue_rejection,
    )
    return stub


@pytest.mark.asyncio
async def test_confirmation_email_sent_with_expected_copy(
    api_client: AsyncClient,
    db_session: AsyncSession,
    stub_email_sender: StubRegistrationEmailSender,
    geo_reference_records,
) -> None:
    request_id = await _submit_registration(
        api_client,
        suffix='501',
        geo_reference_records=geo_reference_records,
    )

    assert len(stub_email_sender.confirmations) == 1, 'confirmation email should be queued once'
    payload = stub_email_sender.confirmations[0]
    assert payload['request_id_value'] == request_id
    assert payload['review_eta'] == 'within two to three business days'
    assert 'registrant_name' in payload
    assert 'university_name' in payload

    audit_entries = (
        (
            await db_session.execute(
                select(AuditLog).where(
                    AuditLog.action == 'REGISTRATION_CONFIRMATION_EMAIL_SENT',
                    AuditLog.target_id == request_id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert audit_entries, 'confirmation dispatch should be audited'


@pytest.mark.asyncio
async def test_decision_emails_cover_approval_and_rejection(
    api_client: AsyncClient,
    db_session: AsyncSession,
    stub_email_sender: StubRegistrationEmailSender,
    super_admin_user: tuple[User, str, str],
    geo_reference_records,
) -> None:
    user, password, pin = super_admin_user
    await _login_super_admin(api_client, email=user.email, password=password, pin=pin)

    # Approval flow
    approve_request_id = await _submit_registration(
        api_client,
        suffix='601',
        geo_reference_records=geo_reference_records,
    )
    claim = await api_client.post(f'/api/v1/super-admin/requests/{approve_request_id}/claim')
    assert claim.status_code == status.HTTP_200_OK
    approve = await api_client.post(
        f'/api/v1/super-admin/requests/{approve_request_id}/approve',
        json={'reasonCode': 'verified_authorized_contact'},
    )
    assert approve.status_code == status.HTTP_200_OK

    assert stub_email_sender.approvals, 'approval email should be queued'
    approval_payload = stub_email_sender.approvals[-1]
    assert approval_payload['request_id_value'] == approve_request_id
    assert approval_payload['reason_code'] == 'verified_authorized_contact'
    assert approval_payload['activation_link']

    approval_audits = (
        (
            await db_session.execute(
                select(AuditLog).where(
                    AuditLog.action == 'REGISTRATION_APPROVAL_EMAIL_SENT',
                    AuditLog.target_id == approve_request_id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert approval_audits, 'approval email send should be audited'

    # Rejection flow
    reject_request_id = await _submit_registration(
        api_client,
        suffix='701',
        geo_reference_records=geo_reference_records,
    )
    claim_reject = await api_client.post(f'/api/v1/super-admin/requests/{reject_request_id}/claim')
    assert claim_reject.status_code == status.HTTP_200_OK
    reject = await api_client.post(
        f'/api/v1/super-admin/requests/{reject_request_id}/reject',
        json={'reasonCode': 'unsupported_institution_type', 'customNote': 'Only colleges allowed'},
    )
    assert reject.status_code == status.HTTP_200_OK

    request_record = await db_session.get(UniversityRegistrationRequest, reject_request_id)
    assert request_record is not None
    assert request_record.status == RegistrationRequestStatus.REJECTED.value

    assert stub_email_sender.rejections, 'rejection email should be queued'
    rejection_payload = stub_email_sender.rejections[-1]
    assert rejection_payload['request_id_value'] == reject_request_id
    assert rejection_payload['reason_code'] == 'unsupported_institution_type'
    assert rejection_payload['reason_note'] == 'Only colleges allowed'

    rejection_audits = (
        (
            await db_session.execute(
                select(AuditLog).where(
                    AuditLog.action == 'REGISTRATION_REJECTION_EMAIL_SENT',
                    AuditLog.target_id == reject_request_id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert rejection_audits, 'rejection email send should be audited'
