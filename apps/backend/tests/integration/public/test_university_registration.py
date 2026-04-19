from __future__ import annotations

import hashlib
import shutil
from datetime import timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from app.core.timezone import now
from app.models.university import (
    RegistrationRequestStatus,
    University,
    UniversityRegistrationRequest,
)
from app.models.user import User, UserStatus
from app.models.verification_token import VerificationIntent, VerificationToken
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = pytest.mark.asyncio

COOKIE_NAME = 'registration_request_token'
PASSWORD_HELPER = PasswordHelper()


@pytest.fixture(autouse=True)
def _temp_upload_dir(monkeypatch):
    unique_subdir = Path('test_registration_uploads') / uuid4().hex
    monkeypatch.setenv('REGISTRATION_UPLOAD_DIR', str(unique_subdir))

    from app.services.registration import intake as registration_intake

    target_dir = registration_intake.STATIC_BASE_ROOT / unique_subdir
    yield target_dir

    if target_dir.exists():
        shutil.rmtree(target_dir, ignore_errors=True)


@pytest.fixture
def registration_payload_factory(geo_reference_records):
    def _factory(suffix: str) -> dict[str, str]:
        country = geo_reference_records['countries']['ph']
        state = geo_reference_records['states']['metro_manila']
        city = geo_reference_records['cities']['makati']
        return {
            'universityName': f'Test University {suffix}',
            'acronym': f'TU{suffix[:4]}',
            'website': f'https://test{suffix}.edu',
            'street': '1 Innovation Way',
            'postalCode': '1200',
            'registrantSchoolId': f'SCHOOL{suffix[:6]}',
            'registrantFirstName': 'Jamie',
            'registrantMiddleName': 'Lee',
            'registrantLastName': 'Santos',
            'registrantJobTitle': 'Program Director',
            'registrantEmail': f'jamie{suffix}@example.edu',
            'registrantPhone': '+639123456789',
            'hasAuthority': 'true',
            'acceptedTerms': 'true',
            'countryIso2': country['iso'],
            'stateIso2': state['iso'] or '',
            'stateId': str(state['id']),
            'cityId': str(city['id']),
            'verificationToken': 'test-token',
        }

    return _factory


def _apply_cookie(api_client: AsyncClient, value: str) -> None:
    api_client.cookies.clear()
    api_client.cookies.set(COOKIE_NAME, value)


def _pdf_file(name: str, *, size: int = 2048) -> tuple[str, bytes, str]:
    payload = b'%PDF-' + b'a' * max(0, size - 5)
    return (name, payload, 'application/pdf')


@pytest.mark.asyncio
async def test_registration_accepts_school_id_with_underscore_and_hyphen(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    data = registration_payload_factory('validschoolid')
    data['registrantSchoolId'] = 'SCHOOL-01_A'

    response = await api_client.post('/api/v1/public/university-registration', data=data)

    assert response.status_code == status.HTTP_201_CREATED
    payload = response.json()
    record = await db_session.get(UniversityRegistrationRequest, int(payload['requestId']))
    assert record is not None
    details = record.details if isinstance(record.details, dict) else {}
    pre_approval = details.get('preApprovalAccount', {}) if isinstance(details, dict) else {}
    assert pre_approval.get('schoolId') == 'SCHOOL-01_A'
    assert pre_approval.get('username') == 'tuvali-school01a'


@pytest.mark.asyncio
async def test_registration_rejects_school_id_with_other_special_characters(
    api_client: AsyncClient, registration_payload_factory
) -> None:
    data = registration_payload_factory('invalidschoolid')
    data['registrantSchoolId'] = 'SCHOOL/01'

    response = await api_client.post('/api/v1/public/university-registration', data=data)

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == 'SCHOOL_ID_INVALID'
    assert (
        body['error']['message']
        == 'University/School ID may contain letters, numbers, underscores, and hyphens only.'
    )


async def _approve_request(db_session: AsyncSession, request_id: int) -> VerificationToken:
    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record is not None
    record.status = RegistrationRequestStatus.APPROVED.value
    existing_university = (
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
    if existing_university is None:
        db_session.add(
            University(
                university_registration_requests_id=request_id,
                name=record.university_name,
                acronym=record.acronym,
                street=record.street,
                city=record.city,
                province=record.province,
                country=record.country,
                postal_code=record.postal_code,
                official_website=record.official_website,
                status='inactive',
                activated_at=None,
            )
        )
    token = VerificationToken(
        user_id=None,
        university_id=None,
        intent=VerificationIntent.UNIVERSITY_ACTIVATION,
        jti=str(uuid4()),
        expires_at=now() - timedelta(hours=9),
        metadata_json={'registration_request_id': request_id},
    )
    db_session.add(token)
    await db_session.commit()
    await db_session.refresh(token)
    return token


async def _get_active_activation_token(
    api_client: AsyncClient,
    db_session: AsyncSession,
    *,
    request_id: int,
    expired_token_id: str,
) -> VerificationToken:
    resend = await api_client.post(
        f'/api/v1/public/university-registration/activation/{expired_token_id}/resend'
    )
    assert resend.status_code == status.HTTP_200_OK

    activation_tokens = (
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
    return next(
        candidate
        for candidate in activation_tokens
        if candidate.id != expired_token_id
        and candidate.metadata_json['registration_request_id'] == request_id
        and candidate.used_at is None
    )


@pytest.mark.asyncio
async def test_registration_success_sets_cookie(
    api_client: AsyncClient,
    registration_payload_factory,
) -> None:
    suffix = uuid4().hex
    response = await api_client.post(
        '/api/v1/public/university-registration',
        data=registration_payload_factory(suffix),
        files=[('attachments', _pdf_file('proof.pdf'))],
    )

    assert response.status_code == status.HTTP_201_CREATED
    body = response.json()
    assert body['status'] == 'pending_review'
    assert response.cookies.get(COOKIE_NAME)


@pytest.mark.asyncio
async def test_registration_status_blocks_pending_review_cookie(
    api_client: AsyncClient,
    registration_payload_factory,
) -> None:
    suffix = uuid4().hex
    submission = await api_client.post(
        '/api/v1/public/university-registration',
        data=registration_payload_factory(suffix),
        files=[('attachments', _pdf_file('pending.pdf'))],
    )
    token = submission.cookies.get(COOKIE_NAME)
    assert token
    _apply_cookie(api_client, token)

    status_response = await api_client.get('/api/v1/public/university-registration/status')
    assert status_response.status_code == status.HTTP_200_OK
    payload = status_response.json()
    assert payload['allowed'] is False
    assert payload['status'] == 'pending_review'


@pytest.mark.asyncio
async def test_registration_status_blocks_approved_cookie(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    suffix = uuid4().hex
    submission = await api_client.post(
        '/api/v1/public/university-registration',
        data=registration_payload_factory(suffix),
        files=[('attachments', _pdf_file('approved.pdf'))],
    )
    request_id = submission.json()['requestId']
    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record is not None
    record.status = RegistrationRequestStatus.APPROVED.value
    await db_session.commit()

    token = submission.cookies.get(COOKIE_NAME)
    assert token
    _apply_cookie(api_client, token)

    status_response = await api_client.get('/api/v1/public/university-registration/status')
    payload = status_response.json()
    assert payload['allowed'] is False
    assert payload['status'] == 'approved'


@pytest.mark.asyncio
async def test_registration_status_allows_rejected_request_and_clears_cookie(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    suffix = uuid4().hex
    submission = await api_client.post(
        '/api/v1/public/university-registration',
        data=registration_payload_factory(suffix),
        files=[('attachments', _pdf_file('rejected.pdf'))],
    )
    request_id = submission.json()['requestId']
    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record is not None
    record.status = RegistrationRequestStatus.REJECTED.value
    await db_session.commit()

    token = submission.cookies.get(COOKIE_NAME)
    assert token
    _apply_cookie(api_client, token)

    status_response = await api_client.get('/api/v1/public/university-registration/status')
    assert status_response.status_code == status.HTTP_200_OK
    assert status_response.json()['allowed'] is True
    assert (
        status_response.headers.get('set-cookie', '').lower().count('registration_request_token=')
        >= 1
    )


@pytest.mark.asyncio
async def test_registration_reapply_rule_blocks_latest_approved_but_allows_rejected(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    suffix = uuid4().hex
    first = registration_payload_factory(suffix)
    first_response = await api_client.post('/api/v1/public/university-registration', data=first)
    request_id = first_response.json()['requestId']
    first_record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert first_record is not None
    first_record.status = RegistrationRequestStatus.APPROVED.value
    await db_session.commit()

    blocked = await api_client.post('/api/v1/public/university-registration', data=first)
    assert blocked.status_code == status.HTTP_409_CONFLICT

    first_record.status = RegistrationRequestStatus.REJECTED.value
    await db_session.commit()

    allowed = await api_client.post('/api/v1/public/university-registration', data=first)
    assert allowed.status_code == status.HTTP_201_CREATED


@pytest.mark.asyncio
async def test_activation_verify_complete_and_expired_resend_flow(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
    roles,
) -> None:
    _ = roles
    suffix = uuid4().hex
    submission = await api_client.post(
        '/api/v1/public/university-registration',
        data=registration_payload_factory(suffix),
    )
    request_id = submission.json()['requestId']
    token = await _approve_request(db_session, request_id)

    verify = await api_client.get(f'/api/v1/public/university-registration/activation/{token.id}')
    assert verify.status_code == status.HTTP_200_OK
    assert verify.json()['state'] == 'expired'

    active_token = await _get_active_activation_token(
        api_client,
        db_session,
        request_id=request_id,
        expired_token_id=token.id,
    )
    assert active_token.used_at is None

    preexisting_university = (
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
    assert preexisting_university is not None
    assert preexisting_university.status == 'inactive'
    assert preexisting_university.activated_at is None

    complete = await api_client.post(
        f'/api/v1/public/university-registration/activation/{active_token.id}/complete',
        json={
            'password': 'StrongPass!9',
            'passwordConfirmation': 'StrongPass!9',
            'pin': '482915',
            'pinConfirmation': '482915',
        },
    )
    assert complete.status_code == status.HTTP_200_OK, complete.text
    assert complete.json()['redirectPath'] == '/university-admin/dashboard'
    await db_session.refresh(preexisting_university)

    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record is not None
    assert record.activation_completed_at is not None

    universities = (
        (
            await db_session.execute(
                select(University).where(
                    University.university_registration_requests_id == request_id
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(universities) == 1
    university = universities[0]
    assert university.id == preexisting_university.id
    assert university.status == 'active'

    user = (
        (await db_session.execute(select(User).where(User.university_id == university.id)))
        .scalars()
        .first()
    )
    assert user is not None
    assert user.status == UserStatus.ACTIVE
    assert user.is_verified is True
    verified_password, _ = PASSWORD_HELPER.verify_and_update('StrongPass!9', user.hashed_password)
    verified_pin, _ = PASSWORD_HELPER.verify_and_update('482915', user.pin_hash or '')
    assert verified_password is True
    assert verified_pin is True


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('payload', 'expected_code', 'expected_message'),
    [
        (
            {
                'password': 'StrongPass19',
                'passwordConfirmation': 'StrongPass19',
                'pin': '482915',
                'pinConfirmation': '482915',
            },
            'PASSWORD_INVALID',
            'Password must contain at least one symbol.',
        ),
        (
            {
                'password': 'StrongPass!9',
                'passwordConfirmation': 'StrongPass!9',
                'pin': '48291',
                'pinConfirmation': '48291',
            },
            'PIN_INVALID',
            'PIN must be exactly 6 digits.',
        ),
        (
            {
                'password': 'StrongPass!9',
                'passwordConfirmation': 'Different!9',
                'pin': '482915',
                'pinConfirmation': '482915',
            },
            'PASSWORD_CONFIRMATION_MISMATCH',
            'Password confirmation does not match.',
        ),
        (
            {
                'password': 'StrongPass!9',
                'passwordConfirmation': 'StrongPass!9',
                'pin': '482915',
                'pinConfirmation': '111111',
            },
            'PIN_CONFIRMATION_MISMATCH',
            'PIN confirmation does not match.',
        ),
    ],
)
async def test_activation_complete_returns_validation_errors(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
    roles,
    payload: dict[str, str],
    expected_code: str,
    expected_message: str,
) -> None:
    _ = roles
    suffix = uuid4().hex
    submission = await api_client.post(
        '/api/v1/public/university-registration',
        data=registration_payload_factory(suffix),
    )
    request_id = submission.json()['requestId']
    expired_token = await _approve_request(db_session, request_id)
    active_token = await _get_active_activation_token(
        api_client,
        db_session,
        request_id=request_id,
        expired_token_id=expired_token.id,
    )

    response = await api_client.post(
        f'/api/v1/public/university-registration/activation/{active_token.id}/complete',
        json=payload,
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == expected_code
    assert body['error']['message'] == expected_message
    assert body['requestId']


@pytest.mark.asyncio
async def test_registration_status_uses_latest_child_request(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    suffix = uuid4().hex
    submission = await api_client.post(
        '/api/v1/public/university-registration',
        data=registration_payload_factory(suffix),
    )
    parent_id = submission.json()['requestId']
    parent = await db_session.get(UniversityRegistrationRequest, parent_id)
    assert parent is not None

    child = UniversityRegistrationRequest(
        university_name='Child University',
        acronym='CHILD',
        registrant_first_name='Alex',
        registrant_last_name='Rivera',
        registrant_job_title='Director',
        registrant_email='child@example.edu',
        registrant_phone='+63-900-000-0000',
        has_authority=True,
        accepted_terms=True,
        public_lookup_hash=hashlib.sha256(uuid4().hex.encode('utf-8')).hexdigest(),
        street='1 Innovation Way',
        city='Makati',
        province='Metro Manila',
        country='Philippines',
        postal_code='1200',
        official_website='https://child.example.edu',
        status=RegistrationRequestStatus.PENDING_CONTRACT.value,
        details=parent.details,
    )
    db_session.add(child)
    await db_session.flush()
    parent.latest_child_request_id = child.id
    await db_session.commit()

    token = submission.cookies.get(COOKIE_NAME)
    assert token
    _apply_cookie(api_client, token)

    response = await api_client.get('/api/v1/public/university-registration/status')
    assert response.status_code == status.HTTP_200_OK
    assert response.json()['status'] == RegistrationRequestStatus.PENDING_CONTRACT.value
