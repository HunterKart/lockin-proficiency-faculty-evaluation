from __future__ import annotations

import hashlib
import logging
import os
import re
import secrets
import shutil
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse, urlunparse

import phonenumbers
from phonenumbers import NumberParseException, PhoneNumberFormat
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.identifiers import (
    derive_username_from_acronym_school_id,
    normalize_person_name,
    normalize_school_id,
)
from app.models.audit_log import AuditLog
from app.models.document import Document
from app.models.geo import City, Country, State
from app.models.university import (
    RegistrationRequestStatus,
    UniversityRegistrationRequest,
)
from app.models.user import User
from app.schemas.university_registration import (
    ALLOWED_ATTACHMENT_MIME_TYPES,
    MAX_ATTACHMENT_SIZE_BYTES,
    MAX_ATTACHMENTS,
    MAX_TOTAL_ATTACHMENT_SIZE_BYTES,
)
from app.services.queue import (
    EmailEnqueueError,
    enqueue_registration_confirmation_email,
)
from app.services.registration.notifications import (
    create_notifications_for_super_admins,
)

logger = logging.getLogger(__name__)

STATIC_BASE_ROOT = Path(__file__).resolve().parents[2] / 'static' / 'uploads'

SCHEME_PATTERN = re.compile(r'^[a-zA-Z][a-zA-Z0-9.+-]*://')
DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
SEGMENT_STRIP_CHARS = ' \t\n\r,.-'


def _get_upload_root() -> Path:
    env_value = os.getenv('REGISTRATION_UPLOAD_DIR')
    if env_value:
        target = Path(env_value)
        if not target.is_absolute():
            target = STATIC_BASE_ROOT / target
        target.mkdir(parents=True, exist_ok=True)
        return target

    cfg_value = getattr(settings, 'registration_upload_dir', None)
    if cfg_value:
        target = Path(cfg_value)
        if not target.is_absolute():
            target = STATIC_BASE_ROOT / target
    else:
        target = STATIC_BASE_ROOT / 'registration_documents'
    target.mkdir(parents=True, exist_ok=True)
    return target


@dataclass(slots=True)
class IntakeAttachment:
    filename: str
    content_type: str | None
    content: bytes

    @property
    def size(self) -> int:
        return len(self.content)


@dataclass(slots=True)
class RegistrationSubmissionPayload:
    university_name: str
    acronym: str
    official_website: str | None
    street: str
    postal_code: str
    registrant_first_name: str
    registrant_last_name: str
    registrant_middle_name: str | None
    registrant_job_title: str
    registrant_email: str
    registrant_phone: str | None
    registrant_school_id: str
    registrant_username: str | None
    has_authority: bool
    accepted_terms: bool
    country_iso2: str | None
    state_iso2: str | None
    state_id: int | None
    city_id: int | None


@dataclass(slots=True)
class GeoSelection:
    country_name: str
    country_iso2: str
    state_name: str | None
    state_iso2: str | None
    state_id: int | None
    city_name: str
    city_id: int


GEO_COUNTRY_ERROR = 'Select a valid country.'
GEO_STATE_ERROR = 'Select a valid state/province for the chosen country.'
GEO_CITY_ERROR = 'Select a valid city for the chosen country and state/province.'
PHONE_ERROR_MESSAGE = 'Please enter a valid phone number.'


class RegistrationIntakeError(Exception):
    """Raised when the intake payload fails validation."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _sanitize_filename(filename: str) -> str:
    name = Path(filename or '').name
    sanitized = ''.join(ch if ch.isalnum() or ch in {'-', '_', '.'} else '_' for ch in name)
    sanitized = sanitized or 'document'
    return sanitized[:120]


async def _generate_lookup_hash(session: AsyncSession) -> tuple[str, str]:
    """Generate a unique cookie token and matching hash stored in the database."""

    while True:
        token = secrets.token_urlsafe(32)
        hash_value = hashlib.sha256(token.encode('utf-8')).hexdigest()
        exists = await session.execute(
            select(UniversityRegistrationRequest.id).where(
                UniversityRegistrationRequest.public_lookup_hash == hash_value
            )
        )
        if exists.scalar_one_or_none() is None:
            return token, hash_value


async def _registrant_email_belongs_to_user(session: AsyncSession, email: str) -> bool:
    normalized = (email or '').strip().lower()
    if not normalized:
        return False
    result = await session.execute(
        select(User.id).where(func.lower(User.email) == normalized).limit(1)
    )
    return result.scalar_one_or_none() is not None


def _normalize_iso_code(value: str | None) -> str | None:
    if not value:
        return None
    trimmed = value.strip()
    if not trimmed:
        return None
    return trimmed.upper()


def _normalize_phone_number(value: str | None) -> str | None:
    if not value:
        return None
    candidate = value.strip()
    if not candidate:
        return None
    try:
        parsed = phonenumbers.parse(candidate, None)
    except NumberParseException as exc:
        raise RegistrationIntakeError('PHONE_INVALID', PHONE_ERROR_MESSAGE) from exc
    if not phonenumbers.is_possible_number(parsed) or not phonenumbers.is_valid_number(parsed):
        raise RegistrationIntakeError('PHONE_INVALID', PHONE_ERROR_MESSAGE)
    return phonenumbers.format_number(parsed, PhoneNumberFormat.E164)


async def _resolve_geo_selection(
    session: AsyncSession,
    *,
    country_iso2: str | None,
    state_iso2: str | None,
    state_id: int | None,
    city_id: int | None,
) -> GeoSelection:
    normalized_country_iso = _normalize_iso_code(country_iso2)
    if not normalized_country_iso:
        raise RegistrationIntakeError('GEO_COUNTRY_INVALID', GEO_COUNTRY_ERROR)
    if city_id is None:
        raise RegistrationIntakeError('GEO_CITY_INVALID', GEO_CITY_ERROR)

    country_stmt = (
        select(Country).where(func.upper(Country.iso2) == normalized_country_iso).limit(1)
    )
    country = (await session.execute(country_stmt)).scalar_one_or_none()
    if country is None:
        raise RegistrationIntakeError('GEO_COUNTRY_INVALID', GEO_COUNTRY_ERROR)

    city = await session.get(City, city_id)
    if city is None:
        raise RegistrationIntakeError('GEO_CITY_INVALID', GEO_CITY_ERROR)

    if _normalize_iso_code(city.country_code) != normalized_country_iso:
        raise RegistrationIntakeError('GEO_MISMATCH', GEO_CITY_ERROR)

    normalized_state_iso = _normalize_iso_code(state_iso2)
    resolved_state: State | None = None

    if city.state_id is not None:
        resolved_state = await session.get(State, city.state_id)
        if resolved_state is None:
            raise RegistrationIntakeError('GEO_STATE_INVALID', GEO_STATE_ERROR)
        if resolved_state.country_id != country.id:
            raise RegistrationIntakeError('GEO_MISMATCH', GEO_STATE_ERROR)

        if state_id is None and normalized_state_iso is None:
            raise RegistrationIntakeError('GEO_STATE_INVALID', GEO_STATE_ERROR)
        if state_id is not None and state_id != resolved_state.id:
            raise RegistrationIntakeError('GEO_STATE_INVALID', GEO_STATE_ERROR)
        if (
            normalized_state_iso
            and _normalize_iso_code(resolved_state.iso2) != normalized_state_iso
        ):
            raise RegistrationIntakeError('GEO_STATE_INVALID', GEO_STATE_ERROR)
    else:
        if state_id is not None or normalized_state_iso is not None:
            raise RegistrationIntakeError('GEO_STATE_INVALID', GEO_STATE_ERROR)

    return GeoSelection(
        country_name=country.name,
        country_iso2=normalized_country_iso,
        state_name=resolved_state.name if resolved_state else None,
        state_iso2=_normalize_iso_code(resolved_state.iso2) if resolved_state else None,
        state_id=resolved_state.id if resolved_state else None,
        city_name=city.name,
        city_id=city.id,
    )


def _normalize_required_text(
    value: str,
    *,
    field_code: str,
    message: str,
    field_label: str,
    max_length: int | None = None,
) -> str:
    normalized = (value or '').strip()
    if not normalized:
        raise RegistrationIntakeError(field_code, message)
    if max_length and len(normalized) > max_length:
        raise RegistrationIntakeError(
            f'{field_code}_TOO_LONG',
            f'{field_label} must be {max_length} characters or fewer.',
        )
    return normalized


def _normalize_school_id(value: str) -> str:
    try:
        return normalize_school_id(value, max_length=100)
    except ValueError as exc:
        message = str(exc)
        if 'required' in message.lower():
            code = 'SCHOOL_ID_REQUIRED'
        elif 'fewer' in message.lower():
            code = 'SCHOOL_ID_TOO_LONG'
        else:
            code = 'SCHOOL_ID_INVALID'
        raise RegistrationIntakeError(code, message) from exc


def _normalize_middle_name(value: str | None) -> str | None:
    if value is None:
        return None
    if not value.strip():
        return None
    try:
        return normalize_person_name(value, field_label='Middle name', max_length=100)
    except ValueError as exc:
        message = str(exc)
        code = 'MIDDLE_NAME_TOO_LONG' if 'fewer' in message.lower() else 'MIDDLE_NAME_INVALID'
        raise RegistrationIntakeError(code, message) from exc


def _normalize_postal_code(value: str) -> str:
    normalized = (value or '').strip()
    if not normalized:
        raise RegistrationIntakeError('POSTAL_CODE_REQUIRED', 'Postal code is required.')
    if len(normalized) > 20:
        raise RegistrationIntakeError(
            'POSTAL_CODE_TOO_LONG', 'Postal code must be 20 characters or fewer.'
        )
    return normalized


def _normalize_official_website(value: str | None) -> str | None:
    if value is None:
        return None
    candidate = value.strip()
    if not candidate:
        return None
    if not SCHEME_PATTERN.match(candidate):
        candidate = f'https://{candidate}'
    parsed = urlparse(candidate)
    if not parsed.netloc:
        raise RegistrationIntakeError(
            'WEBSITE_INVALID',
            'Enter a valid university website (example: https://university.edu).',
        )
    try:
        host = parsed.netloc.lower().encode('idna').decode('ascii')
    except UnicodeError as exc:  # pragma: no cover - unexpected IDNA failure
        raise RegistrationIntakeError(
            'WEBSITE_INVALID',
            'Enter a valid university website (example: https://university.edu).',
        ) from exc
    if '.' not in host:
        raise RegistrationIntakeError(
            'WEBSITE_INVALID',
            'Website domain must include a dot (example: https://university.edu).',
        )
    normalized = parsed._replace(scheme='https', netloc=host)
    return urlunparse(normalized)


def _normalize_segment_value(value: str) -> str:
    return value.strip(SEGMENT_STRIP_CHARS).lower()


def _segmentize(value: str | None) -> list[tuple[str, str]]:
    if not value:
        return []
    segments: list[tuple[str, str]] = []
    for raw in value.split(','):
        original = raw.strip()
        normalized = _normalize_segment_value(raw)
        if normalized:
            segments.append((original, normalized))
    return segments


def _build_segment_comparator(city: str, province: str, country: str, postal_code: str) -> set[str]:
    comparator: set[str] = set()
    for source in (city, province, country, postal_code):
        comparator.update(normalized for _, normalized in _segmentize(source))
    return comparator


def _deduplicate_street_segments(
    street: str,
    city: str,
    province: str,
    country: str,
    postal_code: str,
) -> tuple[str, bool, str | None]:
    segments = _segmentize(street)
    comparator = _build_segment_comparator(city, province, country, postal_code)
    if not segments or not comparator:
        return street, False, None

    remaining: list[str] = []
    for original, normalized in segments:
        if normalized in comparator:
            continue
        remaining.append(original)

    if remaining:
        had_duplicates = len(remaining) != len(segments)
        cleaned = ', '.join(remaining)
        return cleaned, had_duplicates, None

    return street, False, 'empty_after_dedup'


def _detect_attachment_kind(attachment: IntakeAttachment) -> str | None:
    filename = (attachment.filename or '').lower()
    content_type = (attachment.content_type or '').lower()

    if filename.endswith('.doc') or content_type == 'application/msword':
        raise RegistrationIntakeError(
            'ATTACHMENT_DOC_UNSUPPORTED',
            'Please upload a .docx file instead of .doc.',
        )

    if filename.endswith('.pdf') or content_type == 'application/pdf':
        return 'pdf'
    if filename.endswith('.png') or content_type == 'image/png':
        return 'png'
    if filename.endswith('.jpg') or filename.endswith('.jpeg') or content_type == 'image/jpeg':
        return 'jpeg'
    if filename.endswith('.docx') or content_type == DOCX_MIME:
        return 'docx'
    return None


def _validate_attachment_signature(kind: str | None, attachment: IntakeAttachment) -> None:
    if kind is None:
        return
    data = attachment.content
    if kind == 'pdf' and not data.startswith(b'%PDF-'):
        raise RegistrationIntakeError(
            'ATTACHMENT_SIGNATURE_INVALID',
            'One or more attachments do not match the expected file format.',
        )
    if kind == 'png' and not data.startswith(b'\x89PNG\r\n\x1a\n'):
        raise RegistrationIntakeError(
            'ATTACHMENT_SIGNATURE_INVALID',
            'One or more attachments do not match the expected file format.',
        )
    if kind == 'jpeg' and not data.startswith(b'\xff\xd8'):
        raise RegistrationIntakeError(
            'ATTACHMENT_SIGNATURE_INVALID',
            'One or more attachments do not match the expected file format.',
        )
    if kind == 'docx' and not data.startswith(b'PK\x03\x04'):
        raise RegistrationIntakeError(
            'ATTACHMENT_SIGNATURE_INVALID',
            'One or more attachments do not match the expected file format.',
        )


def _validate_attachments(attachments: Sequence[IntakeAttachment]) -> None:
    if len(attachments) > MAX_ATTACHMENTS:
        raise RegistrationIntakeError(
            'ATTACHMENT_LIMIT',
            f'Maximum of {MAX_ATTACHMENTS} attachments are allowed.',
        )

    total_size = 0
    for attachment in attachments:
        if attachment.size > MAX_ATTACHMENT_SIZE_BYTES:
            raise RegistrationIntakeError(
                'ATTACHMENT_TOO_LARGE',
                'Each attachment must be 5 MB or smaller.',
            )
        content_type = (attachment.content_type or '').lower()
        if content_type not in ALLOWED_ATTACHMENT_MIME_TYPES:
            raise RegistrationIntakeError(
                'ATTACHMENT_TYPE_INVALID',
                'Attachments must be PDF, PNG, JPEG, or DOCX files.',
            )
        kind = _detect_attachment_kind(attachment)
        _validate_attachment_signature(kind, attachment)
        total_size += attachment.size

    if total_size > MAX_TOTAL_ATTACHMENT_SIZE_BYTES:
        raise RegistrationIntakeError(
            'ATTACHMENT_AGGREGATE_LIMIT',
            'Combined attachment size must not exceed 15 MB.',
        )


def _persist_attachment_files(
    request_id: int,
    attachments: Iterable[IntakeAttachment],
) -> list[Document]:
    request_dir = _get_upload_root() / str(request_id)
    request_dir.mkdir(parents=True, exist_ok=True)

    documents: list[Document] = []

    for attachment in attachments:
        sanitized_original = _sanitize_filename(attachment.filename)
        extension = Path(sanitized_original).suffix.lower()
        storage_name = f'{secrets.token_hex(16)}{extension}'
        storage_path = request_dir / storage_name

        with storage_path.open('wb') as handle:
            handle.write(attachment.content)

        document = Document(
            request_id=request_id,
            filename=storage_name,
            original_filename=sanitized_original,
            storage_path=str(storage_path.relative_to(STATIC_BASE_ROOT)),
            mime_type=attachment.content_type or 'application/octet-stream',
            file_size=attachment.size,
        )
        documents.append(document)

    return documents


async def submit_registration(
    session: AsyncSession,
    *,
    payload: RegistrationSubmissionPayload,
    attachments: Sequence[IntakeAttachment],
    ip_address: str,
    request_trace_id: str | None = None,
) -> tuple[UniversityRegistrationRequest, str]:
    """Persist a new university registration request and dispatch notifications."""

    if not payload.has_authority:
        raise RegistrationIntakeError(
            'AUTHORITY_REQUIRED',
            'You must confirm you are authorized to submit on behalf of the university.',
        )
    if not payload.accepted_terms:
        raise RegistrationIntakeError(
            'TERMS_REQUIRED',
            'Please accept the terms and privacy statement to continue.',
        )

    _validate_attachments(attachments)

    lookup_token, lookup_hash = await _generate_lookup_hash(session)

    raw_street_input = payload.street

    university_name = _normalize_required_text(
        payload.university_name,
        field_code='UNIVERSITY_NAME_REQUIRED',
        message='University name is required.',
        field_label='University name',
        max_length=255,
    )
    acronym = _normalize_required_text(
        payload.acronym,
        field_code='ACRONYM_REQUIRED',
        message='University acronym is required.',
        field_label='University acronym',
        max_length=30,
    )
    street = _normalize_required_text(
        payload.street,
        field_code='STREET_REQUIRED',
        message='Street address is required.',
        field_label='Street address',
        max_length=255,
    )
    geo_selection = await _resolve_geo_selection(
        session,
        country_iso2=payload.country_iso2,
        state_iso2=payload.state_iso2,
        state_id=payload.state_id,
        city_id=payload.city_id,
    )
    city = geo_selection.city_name
    province = geo_selection.state_name or ''
    country = geo_selection.country_name
    postal_code = _normalize_postal_code(payload.postal_code)
    try:
        registrant_first_name = normalize_person_name(
            payload.registrant_first_name, field_label='First name'
        )
    except ValueError as exc:
        message = str(exc)
        code = 'FIRST_NAME_REQUIRED' if 'required' in message.lower() else 'FIRST_NAME_INVALID'
        raise RegistrationIntakeError(code, message) from exc
    try:
        registrant_last_name = normalize_person_name(
            payload.registrant_last_name, field_label='Last name'
        )
    except ValueError as exc:
        message = str(exc)
        code = 'LAST_NAME_REQUIRED' if 'required' in message.lower() else 'LAST_NAME_INVALID'
        raise RegistrationIntakeError(code, message) from exc
    registrant_job_title = _normalize_required_text(
        payload.registrant_job_title,
        field_code='JOB_TITLE_REQUIRED',
        message='Job title is required.',
        field_label='Job title',
        max_length=150,
    )
    registrant_email = _normalize_required_text(
        payload.registrant_email,
        field_code='EMAIL_REQUIRED',
        message='Email is required.',
        field_label='Email',
        max_length=255,
    )
    if await _registrant_email_belongs_to_user(session, registrant_email):
        raise RegistrationIntakeError(
            'REGISTRANT_EMAIL_IN_USE',
            'An account already exists with this email. Please use a different work email.',
        )
    registrant_phone = _normalize_phone_number(payload.registrant_phone)
    official_website = _normalize_official_website(payload.official_website)
    school_id = _normalize_school_id(payload.registrant_school_id)
    try:
        username = derive_username_from_acronym_school_id(acronym, school_id)
    except ValueError as exc:
        raise RegistrationIntakeError(
            'USERNAME_INVALID',
            str(exc),
        ) from exc
    middle_name = _normalize_middle_name(payload.registrant_middle_name)

    cleaned_street, street_cleaned, street_fallback = _deduplicate_street_segments(
        street,
        city,
        province,
        country,
        postal_code,
    )

    request_record = UniversityRegistrationRequest(
        university_name=university_name,
        acronym=acronym,
        registrant_first_name=registrant_first_name,
        registrant_last_name=registrant_last_name,
        registrant_job_title=registrant_job_title,
        registrant_email=registrant_email,
        registrant_phone=registrant_phone,
        has_authority=payload.has_authority,
        accepted_terms=payload.accepted_terms,
        public_lookup_hash=lookup_hash,
        street=cleaned_street,
        city=city,
        province=province,
        country=country,
        country_iso2=geo_selection.country_iso2,
        state_iso2=geo_selection.state_iso2,
        state_id=geo_selection.state_id,
        city_id=geo_selection.city_id,
        postal_code=postal_code,
        official_website=official_website,
        status=RegistrationRequestStatus.PENDING_REVIEW.value,
        details={
            'website': official_website,
            'street': cleaned_street,
            'rawStreet': raw_street_input,
            'streetCleaned': street_cleaned,
            'streetCleanFallback': street_fallback,
            'city': city,
            'province': province,
            'country': country,
            'countryIso2': geo_selection.country_iso2,
            'stateIso2': geo_selection.state_iso2,
            'stateId': geo_selection.state_id,
            'cityId': geo_selection.city_id,
            'postalCode': postal_code,
            'preApprovalAccount': {
                'schoolId': school_id,
                'username': username,
                'email': registrant_email,
                'middleName': middle_name,
            },
        },
    )

    session.add(request_record)

    try:
        await session.flush()
    except IntegrityError as exc:  # pragma: no cover - defensive guard
        logger.error('registration_intake.flush_failure', exc_info=exc)
        raise RegistrationIntakeError(
            'REQUEST_PERSIST_FAILED',
            'Unable to create registration.',
        ) from exc

    try:
        documents = _persist_attachment_files(request_record.id, attachments)
        for document in documents:
            session.add(document)
    except OSError as exc:
        logger.error('registration_intake.attachment_write_failed', exc_info=exc)
        shutil.rmtree(_get_upload_root() / str(request_record.id), ignore_errors=True)
        raise RegistrationIntakeError(
            'ATTACHMENT_WRITE_FAILED',
            'Failed to store one or more attachments. Please try again.',
        ) from exc

    session.add(
        AuditLog(
            action='REGISTRATION_SUBMITTED',
            ip_address=ip_address,
            target_entity='UniversityRegistrationRequest',
            target_id=request_record.id,
            details={
                'registrantEmail': payload.registrant_email,
                'universityName': payload.university_name,
            },
        )
    )

    await create_notifications_for_super_admins(
        session,
        request=request_record,
        action='UNIVERSITY_REQUEST_SUBMITTED',
    )

    confirmation_audit_action = 'REGISTRATION_CONFIRMATION_EMAIL_SENT'
    confirmation_audit_details: dict[str, object] | None = None

    try:
        confirmation_job_id = enqueue_registration_confirmation_email(
            recipient_email=payload.registrant_email,
            registrant_name=f'{payload.registrant_first_name} {payload.registrant_last_name}',
            university_name=payload.university_name,
            request_id_value=request_record.id,
            review_eta='within two to three business days',
            request_id=request_trace_id,
        )
        confirmation_audit_details = {'jobId': confirmation_job_id}
        if request_trace_id:
            confirmation_audit_details['requestId'] = request_trace_id
    except EmailEnqueueError as exc:
        confirmation_audit_action = 'REGISTRATION_CONFIRMATION_EMAIL_FAILED'
        confirmation_audit_details = {'reason': str(exc)}
        if request_trace_id:
            confirmation_audit_details['requestId'] = request_trace_id
        logger.warning(
            'registration_email.confirmation_enqueue_failed',
            extra={
                'request_id': request_record.id,
                'request_trace_id': request_trace_id,
                'reason': str(exc),
            },
        )

    session.add(
        AuditLog(
            action=confirmation_audit_action,
            ip_address=ip_address,
            target_entity='UniversityRegistrationRequest',
            target_id=request_record.id,
            details=confirmation_audit_details,
        )
    )

    await session.commit()
    await session.refresh(request_record)
    return request_record, lookup_token
