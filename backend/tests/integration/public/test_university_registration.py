from __future__ import annotations

import shutil
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi import status
from httpx import AsyncClient

pytestmark = pytest.mark.anyio('asyncio')

MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024


@pytest.fixture(scope='session')
def anyio_backend() -> str:
    return 'asyncio'


def _base_payload(suffix: str) -> dict[str, str]:
    return {
        'universityName': f'Test University {suffix}',
        'acronym': f'TU{suffix[:4]}',
        'website': f'https://test{suffix}.edu',
        'street': '1 Innovation Way',
        'city': 'Makati',
        'province': 'Metro Manila',
        'country': 'Philippines',
        'postalCode': '1200',
        'registrantSchoolId': f'SCHOOL-{suffix[:6]}',
        'registrantFirstName': 'Jamie',
        'registrantMiddleName': 'Lee',
        'registrantLastName': 'Santos',
        'registrantJobTitle': 'Program Director',
        'registrantEmail': f'jamie{suffix}@example.edu',
        'registrantPhone': '+63-900-000-0000',
        'registrantUsername': f'tu-{suffix[:8]}',
        'hasAuthority': 'true',
        'acceptedTerms': 'true',
    }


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
async def test_registration_missing_required_field(api_client: AsyncClient) -> None:
    data = _base_payload('missing')
    data.pop('city')

    response = await api_client.post('/api/v1/public/university-registration', data=data)

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == 'MISSING_FIELD'
    assert body['error']['message'] == 'Please complete all required fields before submitting.'
    assert 'requestId' in body


@pytest.mark.asyncio
async def test_registration_rejects_invalid_website(api_client: AsyncClient) -> None:
    data = _base_payload('badsite')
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
async def test_registration_rejects_doc_attachment(api_client: AsyncClient) -> None:
    data = _base_payload('docreject')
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
async def test_registration_rejects_large_attachment(api_client: AsyncClient) -> None:
    data = _base_payload('toolarge')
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
async def test_registration_rejects_aggregate_size_over_limit(api_client: AsyncClient) -> None:
    data = _base_payload('aggregate')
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
async def test_registration_success_sets_cookie(api_client: AsyncClient) -> None:
    suffix = uuid4().hex
    data = _base_payload(suffix)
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
    assert body['reviewEta'] == 'within two business days'
    assert isinstance(body['requestId'], int)
    assert response.cookies.get('registration_request_token')
