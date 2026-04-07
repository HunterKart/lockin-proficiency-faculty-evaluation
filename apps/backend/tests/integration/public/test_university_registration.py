from __future__ import annotations

import hashlib
import shutil
from pathlib import Path
from uuid import uuid4

import pytest
from app.models.university import (
    RegistrationRequestStatus,
    University,
    UniversityRegistrationRequest,
)
from app.models.user import User, UserStatus
from fastapi import status
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = pytest.mark.anyio('asyncio')

MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024
COOKIE_NAME = 'registration_request_token'


@pytest.fixture(scope='session')
def anyio_backend() -> str:
    return 'asyncio'


@pytest.fixture
def registration_payload_factory(geo_reference_records):
    def _factory(
        suffix: str,
        *,
        country_key: str = 'ph',
        state_key: str = 'metro_manila',
        city_key: str = 'makati',
        include_state: bool = True,
    ) -> dict[str, str]:
        country = geo_reference_records['countries'][country_key]
        payload: dict[str, str] = {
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
            'verificationToken': 'test-token',
        }

        if include_state:
            state = geo_reference_records['states'][state_key]
            payload['stateIso2'] = state['iso'] or ''
            payload['stateId'] = str(state['id'])

        city = geo_reference_records['cities'][city_key]
        payload['cityId'] = str(city['id'])
        return payload

    return _factory


def _apply_cookie(api_client: AsyncClient, value: str) -> None:
    api_client.cookies.clear()
    api_client.cookies.set(COOKIE_NAME, value)


def _pdf_file(name: str, *, size: int = 2048) -> tuple[str, bytes, str]:
    payload = b'%PDF-' + b'a' * max(0, size - 5)
    return (name, payload, 'application/pdf')


def _docx_file(name: str, *, size: int = 2048) -> tuple[str, bytes, str]:
    payload = b'PK\x03\x04' + b'b' * max(0, size - 4)
    return (
        name,
        payload,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )


@pytest.fixture(autouse=True)
def _temp_upload_dir(monkeypatch):
    unique_subdir = Path('test_registration_uploads') / uuid4().hex
    monkeypatch.setenv('REGISTRATION_UPLOAD_DIR', str(unique_subdir))

    from app.services.registration import intake as registration_intake

    target_dir = registration_intake.STATIC_BASE_ROOT / unique_subdir
    yield target_dir

    if target_dir.exists():
        shutil.rmtree(target_dir, ignore_errors=True)


@pytest.mark.asyncio
async def test_registration_missing_required_field(
    api_client: AsyncClient, registration_payload_factory
) -> None:
    data = registration_payload_factory('missing')
    data.pop('cityId')

    response = await api_client.post('/api/v1/public/university-registration', data=data)

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == 'GEO_CITY_INVALID'
    assert (
        body['error']['message'] == 'Select a valid city for the chosen country and state/province.'
    )
    assert 'requestId' in body


@pytest.mark.asyncio
async def test_registration_rejects_invalid_website(
    api_client: AsyncClient, registration_payload_factory
) -> None:
    data = registration_payload_factory('badsite')
    data['website'] = 'invalid'

    response = await api_client.post('/api/v1/public/university-registration', data=data)

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == 'WEBSITE_INVALID'
    assert (
        body['error']['message']
        == 'Website domain must include a dot (example: https://university.edu).'
    )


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


@pytest.mark.asyncio
async def test_registration_rejects_first_name_with_non_letters(
    api_client: AsyncClient, registration_payload_factory
) -> None:
    data = registration_payload_factory('invalidfirstname')
    data['registrantFirstName'] = 'Jamie3'

    response = await api_client.post('/api/v1/public/university-registration', data=data)

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == 'FIRST_NAME_INVALID'
    assert body['error']['message'] == 'First name must contain letters and spaces only.'


@pytest.mark.asyncio
async def test_registration_accepts_and_normalizes_spaced_names(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    data = registration_payload_factory('spacednames')
    data['registrantFirstName'] = '  Chad   Michael  '
    data['registrantMiddleName'] = '  Maria   Luisa  '
    data['registrantLastName'] = '  De   Jesus  '

    response = await api_client.post('/api/v1/public/university-registration', data=data)

    assert response.status_code == status.HTTP_201_CREATED
    body = response.json()
    request_id = int(body['requestId'])

    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record is not None
    assert record.registrant_first_name == 'Chad Michael'
    assert record.registrant_last_name == 'De Jesus'
    details = record.details if isinstance(record.details, dict) else {}
    pre_approval = details.get('preApprovalAccount', {}) if isinstance(details, dict) else {}
    assert pre_approval.get('middleName') == 'Maria Luisa'


@pytest.mark.asyncio
async def test_registration_short_numeric_school_id_generates_zero_padded_username(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    data = registration_payload_factory('shortschool')
    data['acronym'] = 'UCLM'
    data['registrantSchoolId'] = '2'

    response = await api_client.post('/api/v1/public/university-registration', data=data)

    assert response.status_code == status.HTTP_201_CREATED
    payload = response.json()
    record = await db_session.get(UniversityRegistrationRequest, int(payload['requestId']))
    assert record is not None
    details = record.details if isinstance(record.details, dict) else {}
    pre_approval = details.get('preApprovalAccount', {}) if isinstance(details, dict) else {}
    assert pre_approval.get('username') == 'uclm-200'


@pytest.mark.asyncio
async def test_registration_rejects_middle_name_with_non_letters(
    api_client: AsyncClient,
    registration_payload_factory,
) -> None:
    data = registration_payload_factory('invalidmiddlename')
    data['registrantMiddleName'] = 'Maria3'

    response = await api_client.post('/api/v1/public/university-registration', data=data)

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == 'MIDDLE_NAME_INVALID'
    assert body['error']['message'] == 'Middle name must contain letters and spaces only.'


@pytest.mark.asyncio
async def test_registration_rejects_doc_attachment(
    api_client: AsyncClient, registration_payload_factory
) -> None:
    data = registration_payload_factory('docreject')
    files = [('attachments', ('legacy.doc', b'%PDF-legacy', 'application/pdf'))]

    response = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files,
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == 'ATTACHMENT_DOC_UNSUPPORTED'
    assert body['error']['message'] == 'Please upload a .docx file instead of .doc.'


@pytest.mark.asyncio
async def test_registration_rejects_large_attachment(
    api_client: AsyncClient,
    registration_payload_factory,
) -> None:
    data = registration_payload_factory('toolarge')
    files = [
        ('attachments', _pdf_file('oversize.pdf', size=MAX_ATTACHMENT_SIZE + 10)),
    ]

    response = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files,
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == 'ATTACHMENT_TOO_LARGE'
    assert body['error']['message'] == 'Each attachment must be 5 MB or smaller.'


@pytest.mark.asyncio
async def test_registration_rejects_aggregate_size_over_limit(
    api_client: AsyncClient,
    registration_payload_factory,
) -> None:
    data = registration_payload_factory('aggregate')
    files = [
        ('attachments', _pdf_file(f'proof-{idx}.pdf', size=4 * 1024 * 1024)) for idx in range(4)
    ]

    response = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files,
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == 'ATTACHMENT_AGGREGATE_LIMIT'
    assert body['error']['message'] == 'Combined attachment size must not exceed 15 MB.'


@pytest.mark.asyncio
async def test_registration_success_sets_cookie(
    api_client: AsyncClient, registration_payload_factory
) -> None:
    suffix = uuid4().hex
    data = registration_payload_factory(suffix)
    files = [
        ('attachments', _pdf_file('proof.pdf')),
        ('attachments', _docx_file('details.docx')),
    ]

    response = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files,
    )

    assert response.status_code == status.HTTP_201_CREATED
    body = response.json()
    assert body['status'] == 'submitted'
    assert body['reviewEta'] == 'within two to three business days'
    assert isinstance(body['requestId'], int)
    assert response.cookies.get('registration_request_token')


@pytest.mark.asyncio
async def test_registration_duplicate_submission_blocked_by_cookie(
    api_client: AsyncClient, registration_payload_factory
) -> None:
    first_suffix = uuid4().hex
    first_data = registration_payload_factory(first_suffix)
    files = [('attachments', _pdf_file('primary.pdf'))]

    first_response = await api_client.post(
        '/api/v1/public/university-registration',
        data=first_data,
        files=files,
    )

    assert first_response.status_code == status.HTTP_201_CREATED

    second_data = registration_payload_factory(f'followup-{first_suffix[:6]}')
    second_data['registrantEmail'] = f'second-{first_suffix}@example.edu'
    followup_files = [('attachments', _pdf_file('followup.pdf'))]

    second_response = await api_client.post(
        '/api/v1/public/university-registration',
        data=second_data,
        files=followup_files,
    )

    assert second_response.status_code == status.HTTP_409_CONFLICT
    body = second_response.json()
    assert body['error']['code'] == 'DUPLICATE_PENDING'
    assert 'requestId' in body


@pytest.mark.asyncio
async def test_registration_duplicate_submission_blocked_by_email_without_cookie(
    api_client: AsyncClient,
    registration_payload_factory,
) -> None:
    suffix = uuid4().hex
    data = registration_payload_factory(suffix)
    files = [('attachments', _pdf_file('original.pdf'))]

    response = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files,
    )
    assert response.status_code == status.HTTP_201_CREATED

    duplicate_email = data['registrantEmail']
    api_client.cookies.clear()

    second_data = registration_payload_factory(f'new-{suffix[:6]}')
    second_data['registrantEmail'] = duplicate_email
    duplicate_files = [('attachments', _pdf_file('duplicate.pdf'))]

    duplicate_response = await api_client.post(
        '/api/v1/public/university-registration',
        data=second_data,
        files=duplicate_files,
    )

    assert duplicate_response.status_code == status.HTTP_409_CONFLICT
    body = duplicate_response.json()
    assert body['error']['code'] == 'DUPLICATE_PENDING'
    assert 'requestId' in body


@pytest.mark.asyncio
async def test_registration_rejects_when_email_already_has_account(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    university = University(
        name='Existing University',
        acronym='EXU',
        street='123 Existing Lane',
        city='Quezon City',
        province='Metro Manila',
        country='Philippines',
        postal_code='1100',
        official_website='https://existing.edu',
    )
    db_session.add(university)
    await db_session.flush()

    user = User(
        university_id=university.id,
        school_id='SCH-EXISTING',
        first_name='Existing',
        last_name='Admin',
        username='existing.admin',
        email='duplicate@example.edu',
        hashed_password='hashed-password',
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(user)
    await db_session.commit()

    data = registration_payload_factory('existing-user')
    data['registrantEmail'] = 'duplicate@example.edu'
    files = [('attachments', _pdf_file('support.pdf'))]

    response = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files,
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == 'REGISTRANT_EMAIL_IN_USE'
    assert 'An account already exists with this email' in body['error']['message']


@pytest.mark.asyncio
async def test_registration_status_without_cookie_allows_submission(
    api_client: AsyncClient,
) -> None:
    response = await api_client.get('/api/v1/public/university-registration/status')

    assert response.status_code == status.HTTP_200_OK
    payload = response.json()
    assert payload == {'allowed': True, 'requestId': None, 'status': None}


@pytest.mark.asyncio
async def test_registration_status_blocks_pending_cookie(
    api_client: AsyncClient, registration_payload_factory
) -> None:
    suffix = uuid4().hex
    data = registration_payload_factory(suffix)
    files = [('attachments', _pdf_file('pending.pdf'))]

    submission = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files,
    )
    assert submission.status_code == status.HTTP_201_CREATED

    token = submission.cookies.get(COOKIE_NAME)
    assert token
    _apply_cookie(api_client, token)

    status_response = await api_client.get('/api/v1/public/university-registration/status')
    assert status_response.status_code == status.HTTP_200_OK
    payload = status_response.json()
    assert payload['allowed'] is False
    assert payload['requestId'] == submission.json()['requestId']
    assert payload['status'] == 'submitted'
    assert status_response.headers.get('set-cookie') is None


@pytest.mark.asyncio
async def test_registration_status_clears_cookie_when_request_resolved(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    suffix = uuid4().hex
    data = registration_payload_factory(suffix)
    files = [('attachments', _pdf_file('resolved.pdf'))]

    submission = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files,
    )
    assert submission.status_code == status.HTTP_201_CREATED

    request_id = submission.json()['requestId']
    record = await db_session.get(UniversityRegistrationRequest, request_id)
    record.status = RegistrationRequestStatus.APPROVED.value
    await db_session.commit()

    token = submission.cookies.get(COOKIE_NAME)
    _apply_cookie(api_client, token)

    status_response = await api_client.get('/api/v1/public/university-registration/status')
    assert status_response.status_code == status.HTTP_200_OK
    payload = status_response.json()
    assert payload['allowed'] is True
    assert payload['requestId'] == request_id
    assert payload['status'] == RegistrationRequestStatus.APPROVED.value
    header = status_response.headers.get('set-cookie', '')
    assert 'registration_request_token=""' in header
    assert 'Max-Age=0' in header


@pytest.mark.asyncio
async def test_registration_status_clears_cookie_on_stale_token(api_client: AsyncClient) -> None:
    _apply_cookie(api_client, 'stale-token')

    response = await api_client.get('/api/v1/public/university-registration/status')

    assert response.status_code == status.HTTP_200_OK
    payload = response.json()
    assert payload == {'allowed': True, 'requestId': None, 'status': None}
    header = response.headers.get('set-cookie', '')
    assert 'registration_request_token=""' in header
    assert 'Max-Age=0' in header


@pytest.mark.asyncio
async def test_registration_status_uses_latest_child_request(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    suffix = uuid4().hex
    data = registration_payload_factory(suffix)
    files = [('attachments', _pdf_file('parent.pdf'))]

    submission = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files,
    )
    assert submission.status_code == status.HTTP_201_CREATED

    parent_id = submission.json()['requestId']
    parent = await db_session.get(UniversityRegistrationRequest, parent_id)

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
        status=RegistrationRequestStatus.IN_REVIEW.value,
        details=parent.details,
    )
    child.resubmission_of_request_id = parent.id
    db_session.add(child)
    await db_session.flush()
    parent.latest_child_request_id = child.id
    await db_session.commit()

    token = submission.cookies.get(COOKIE_NAME)
    _apply_cookie(api_client, token)

    status_response = await api_client.get('/api/v1/public/university-registration/status')
    assert status_response.status_code == status.HTTP_200_OK
    payload = status_response.json()
    assert payload['allowed'] is False
    assert payload['requestId'] == child.id
    assert payload['status'] == RegistrationRequestStatus.IN_REVIEW.value


@pytest.mark.asyncio
async def test_registration_status_handles_loop_in_latest_child(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    suffix = uuid4().hex
    data = registration_payload_factory(suffix)
    files = [('attachments', _pdf_file('loop.pdf'))]

    submission = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files,
    )
    assert submission.status_code == status.HTTP_201_CREATED

    request_id = submission.json()['requestId']
    record = await db_session.get(UniversityRegistrationRequest, request_id)
    record.latest_child_request_id = record.id
    await db_session.commit()

    token = submission.cookies.get(COOKIE_NAME)
    _apply_cookie(api_client, token)

    response = await api_client.get('/api/v1/public/university-registration/status')
    assert response.status_code == status.HTTP_200_OK
    payload = response.json()
    assert payload['requestId'] == request_id
    assert payload['status'] == 'submitted'


@pytest.mark.asyncio
async def test_registration_persists_cleaned_street(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    suffix = uuid4().hex
    data = registration_payload_factory(suffix, state_key='cebu', city_key='mandaue')
    redundant_street = 'Purok Starapple Umapad, Mandaue City, 6014, Cebu, Philippines'
    data['street'] = redundant_street
    data['postalCode'] = '6014'
    files = [('attachments', _pdf_file('clean.pdf'))]

    response = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files,
    )

    assert response.status_code == status.HTTP_201_CREATED
    request_id = response.json()['requestId']
    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record.street == 'Purok Starapple Umapad'
    assert record.details['street'] == 'Purok Starapple Umapad'
    assert record.details['rawStreet'] == redundant_street
    assert record.details['streetCleaned'] is True
    assert record.details['streetCleanFallback'] is None


@pytest.mark.asyncio
async def test_registration_preserves_street_with_embedded_postal_digits(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    suffix = uuid4().hex
    data = registration_payload_factory(suffix)
    street_value = '123 Example 6014A, Uptown Campus'
    data['street'] = street_value
    files = [('attachments', _pdf_file('embedded.pdf'))]

    response = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files,
    )

    assert response.status_code == status.HTTP_201_CREATED
    request_id = response.json()['requestId']
    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record.street == '123 Example 6014A, Uptown Campus'
    assert record.details['streetCleaned'] is False
    assert record.details['streetCleanFallback'] is None


@pytest.mark.asyncio
async def test_registration_street_fallback_when_everything_removed(
    api_client: AsyncClient,
    db_session: AsyncSession,
    registration_payload_factory,
) -> None:
    suffix = uuid4().hex
    data = registration_payload_factory(suffix, state_key='cebu', city_key='mandaue')
    redundant_only = 'Mandaue City, Cebu, Philippines, 6014'
    data['street'] = redundant_only
    data['postalCode'] = '6014'
    files = [('attachments', _pdf_file('fallback.pdf'))]

    response = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
        files=files,
    )

    assert response.status_code == status.HTTP_201_CREATED
    request_id = response.json()['requestId']
    record = await db_session.get(UniversityRegistrationRequest, request_id)
    assert record.street == redundant_only
    assert record.details['street'] == redundant_only
    assert record.details['streetCleaned'] is False
    assert record.details['streetCleanFallback'] == 'empty_after_dedup'
