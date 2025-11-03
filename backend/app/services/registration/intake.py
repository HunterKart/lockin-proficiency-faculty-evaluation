from __future__ import annotations

import hashlib
import logging
import os
import secrets
import shutil
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.audit_log import AuditLog
from app.models.document import Document
from app.models.university import (
    RegistrationRequestStatus,
    UniversityRegistrationRequest,
)
from app.schemas.university_registration import (
    ALLOWED_ATTACHMENT_MIME_TYPES,
    MAX_ATTACHMENT_SIZE_BYTES,
    MAX_ATTACHMENTS,
    MAX_TOTAL_ATTACHMENT_SIZE_BYTES,
)
from app.services.registration.email import (
    MailSenderUnavailableError,
    get_registration_email_sender,
)
from app.services.registration.notifications import create_notifications_for_super_admins

logger = logging.getLogger(__name__)

STATIC_BASE_ROOT = Path(__file__).resolve().parents[2] / 'static' / 'uploads'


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
    website: str
    street: str
    city: str
    country: str
    postal_code: str | None
    registrant_first_name: str
    registrant_last_name: str
    registrant_job_title: str
    registrant_email: str
    registrant_phone: str | None
    has_authority: bool
    accepted_terms: bool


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
                'Each attachment must be 10 MB or smaller.',
            )
        content_type = attachment.content_type or ''
        if content_type not in ALLOWED_ATTACHMENT_MIME_TYPES:
            raise RegistrationIntakeError(
                'ATTACHMENT_TYPE_INVALID',
                'Attachments must be PDF or image files (PNG/JPEG).',
            )
        total_size += attachment.size

    if total_size > MAX_TOTAL_ATTACHMENT_SIZE_BYTES:
        raise RegistrationIntakeError(
            'ATTACHMENT_AGGREGATE_LIMIT',
            'Combined attachment size must not exceed 25 MB.',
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

    request_record = UniversityRegistrationRequest(
        university_name=payload.university_name,
        acronym=payload.acronym,
        registrant_first_name=payload.registrant_first_name,
        registrant_last_name=payload.registrant_last_name,
        registrant_job_title=payload.registrant_job_title,
        registrant_email=payload.registrant_email,
        registrant_phone=payload.registrant_phone,
        has_authority=payload.has_authority,
        accepted_terms=payload.accepted_terms,
        public_lookup_hash=lookup_hash,
        street=payload.street,
        city=payload.city,
        country=payload.country,
        postal_code=payload.postal_code,
        status=RegistrationRequestStatus.SUBMITTED.value,
        details={
            'website': payload.website,
            'street': payload.street,
            'city': payload.city,
            'country': payload.country,
            'postalCode': payload.postal_code,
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

    email_sender = get_registration_email_sender()
    confirmation_audit_action = 'REGISTRATION_CONFIRMATION_EMAIL_SENT'
    confirmation_audit_details: dict[str, str] | None = None

    try:
        await email_sender.send_confirmation_email(
            recipient_email=payload.registrant_email,
            registrant_name=f'{payload.registrant_first_name} {payload.registrant_last_name}',
            university_name=payload.university_name,
            request_id=request_record.id,
            review_eta='within two business days',
        )
    except MailSenderUnavailableError as exc:
        confirmation_audit_action = 'REGISTRATION_CONFIRMATION_EMAIL_FAILED'
        confirmation_audit_details = {'reason': str(exc)}
        logger.warning(
            'registration_email.confirmation_unavailable',
            extra={'request_id': request_record.id, 'reason': str(exc)},
        )
    except Exception as exc:  # pragma: no cover - unexpected mail failure
        confirmation_audit_action = 'REGISTRATION_CONFIRMATION_EMAIL_FAILED'
        confirmation_audit_details = {'reason': str(exc)}
        logger.exception(
            'registration_email.confirmation_error',
            extra={'request_id': request_record.id},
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
