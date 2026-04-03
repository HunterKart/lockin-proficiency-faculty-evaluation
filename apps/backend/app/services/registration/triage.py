from __future__ import annotations

import logging
import re
from datetime import timedelta
from typing import Any
from uuid import uuid4

from fastapi import status
from fastapi_users.password import PasswordHelper
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.identifiers import derive_username_from_acronym_school_id
from app.core.timezone import ensure_timezone, now
from app.models.audit_log import AuditLog
from app.models.role import Role, RoleName
from app.models.university import (
    RegistrationDecisionOutcome,
    RegistrationRequestStatus,
    University,
    UniversityRegistrationRequest,
)
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.models.verification_token import VerificationIntent, VerificationToken
from app.services.auth.rbac import choose_primary_role, fetch_role_names
from app.services.auth.session_store import AuthSessionStore
from app.services.queue import (
    EmailEnqueueError,
    enqueue_registration_approval_email,
    enqueue_registration_rejection_email,
)
from app.services.registration.notifications import create_notifications_for_super_admins

logger = logging.getLogger(__name__)

PASSWORD_HELPER = PasswordHelper()
PASSWORD_SYMBOL_PATTERN = re.compile(r'[^A-Za-z0-9]')
PIN_PATTERN = re.compile(r'^\d{6}$')
ACTIVATION_TTL_HOURS = 72


class RegistrationTriageError(Exception):
    """Raised when registration review or activation fails."""

    def __init__(self, *, code: str, message: str, status_code: int) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


def _build_activation_link(token: VerificationToken) -> str:
    return settings.registration_activation_url_template.format(token=token.id)


def _full_name(user: User | None) -> str | None:
    if user is None:
        return None
    parts = [user.first_name, user.last_name]
    name = ' '.join(part for part in parts if part).strip()
    return name or None


async def _load_request_for_update(
    session: AsyncSession,
    request_id: int,
) -> UniversityRegistrationRequest:
    result = await session.execute(
        select(UniversityRegistrationRequest)
        .where(UniversityRegistrationRequest.id == request_id)
        .options(selectinload(UniversityRegistrationRequest.documents))
        .with_for_update(nowait=False)
    )
    request = result.scalars().first()
    if request is None:
        raise RegistrationTriageError(
            code='REQUEST_NOT_FOUND',
            message='Registration request not found.',
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return request


async def _load_activation_token_for_update(
    session: AsyncSession,
    token_id: str,
) -> VerificationToken:
    result = await session.execute(
        select(VerificationToken)
        .where(
            VerificationToken.id == token_id,
            VerificationToken.intent == VerificationIntent.UNIVERSITY_ACTIVATION,
        )
        .with_for_update(nowait=False)
    )
    token = result.scalars().first()
    if token is None:
        raise RegistrationTriageError(
            code='ACTIVATION_LINK_INVALID',
            message='This verification link is invalid.',
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return token


def _token_request_id(token: VerificationToken) -> int | None:
    metadata = token.metadata_json if isinstance(token.metadata_json, dict) else {}
    request_id = metadata.get('registration_request_id')
    return request_id if isinstance(request_id, int) else None


def _token_is_expired(token: VerificationToken) -> bool:
    return ensure_timezone(token.expires_at) <= ensure_timezone(now())


def _token_is_consumed(token: VerificationToken) -> bool:
    return token.used_at is not None


async def _invalidate_unused_activation_tokens(
    session: AsyncSession,
    *,
    request_id: int,
    exclude_token_id: str | None = None,
) -> None:
    result = await session.execute(
        select(VerificationToken).where(
            VerificationToken.intent == VerificationIntent.UNIVERSITY_ACTIVATION,
            VerificationToken.used_at.is_(None),
        )
    )
    timestamp = now()
    for token in result.scalars().all():
        if token.id == exclude_token_id:
            continue
        if _token_request_id(token) != request_id:
            continue
        token.used_at = timestamp


async def _load_request_for_token(
    session: AsyncSession,
    token: VerificationToken,
    *,
    for_update: bool,
) -> UniversityRegistrationRequest:
    request_id = _token_request_id(token)
    if request_id is None:
        raise RegistrationTriageError(
            code='ACTIVATION_LINK_INVALID',
            message='This verification link is invalid.',
            status_code=status.HTTP_404_NOT_FOUND,
        )

    stmt = select(UniversityRegistrationRequest).where(
        UniversityRegistrationRequest.id == request_id
    )
    if for_update:
        stmt = stmt.with_for_update(nowait=False)
    result = await session.execute(stmt)
    request = result.scalars().first()
    if request is None:
        raise RegistrationTriageError(
            code='REQUEST_NOT_FOUND',
            message='Registration request not found.',
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return request


async def _registrant_email_in_use(
    session: AsyncSession,
    email: str | None,
    *,
    exclude_user_id: int | None = None,
) -> bool:
    normalized = (email or '').strip().lower()
    if not normalized:
        return False

    stmt = select(User.id).where(func.lower(User.email) == normalized)
    if exclude_user_id is not None:
        stmt = stmt.where(User.id != exclude_user_id)
    result = await session.execute(stmt.limit(1))
    return result.scalar_one_or_none() is not None


async def _fetch_university_admin_role(session: AsyncSession) -> Role:
    result = await session.execute(select(Role).where(Role.name == RoleName.UNIVERSITY_ADMIN.value))
    role = result.scalars().first()
    if role is None:
        raise RegistrationTriageError(
            code='ROLE_MISSING',
            message='Required role configuration missing.',
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    return role


def _pre_approval_account(request: UniversityRegistrationRequest) -> dict[str, Any]:
    if isinstance(request.details, dict):
        account = request.details.get('preApprovalAccount')
        if isinstance(account, dict):
            return account
    return {}


def _validate_password(password: str) -> None:
    if not 8 <= len(password) <= 25:
        raise RegistrationTriageError(
            code='PASSWORD_INVALID',
            message='Password must be between 8 and 25 characters long.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if not re.search(r'[A-Za-z]', password):
        raise RegistrationTriageError(
            code='PASSWORD_INVALID',
            message='Password must contain at least one letter.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if not re.search(r'[0-9]', password):
        raise RegistrationTriageError(
            code='PASSWORD_INVALID',
            message='Password must contain at least one number.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if not PASSWORD_SYMBOL_PATTERN.search(password):
        raise RegistrationTriageError(
            code='PASSWORD_INVALID',
            message='Password must contain at least one symbol.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )


def _validate_pin(pin: str) -> None:
    if not PIN_PATTERN.fullmatch(pin or ''):
        raise RegistrationTriageError(
            code='PIN_INVALID',
            message='PIN must be exactly 6 digits.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )


def _ensure_status(
    request: UniversityRegistrationRequest,
    *,
    allowed: set[RegistrationRequestStatus],
    code: str,
    message: str,
) -> None:
    current_status = RegistrationRequestStatus(request.status)
    if current_status not in allowed:
        raise RegistrationTriageError(
            code=code,
            message=message,
            status_code=status.HTTP_409_CONFLICT,
        )


async def mark_request_pending_contract(
    session: AsyncSession,
    *,
    request_id: int,
    actor_user_id: int,
    ip_address: str,
) -> dict[str, Any]:
    request = await _load_request_for_update(session, request_id)
    _ensure_status(
        request,
        allowed={RegistrationRequestStatus.PENDING_REVIEW},
        code='INVALID_STATUS_TRANSITION',
        message='Only requests pending review can be moved to pending contract.',
    )

    request.status = RegistrationRequestStatus.PENDING_CONTRACT.value
    session.add(
        AuditLog(
            action='REGISTRATION_PENDING_CONTRACT',
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            target_entity='UniversityRegistrationRequest',
            target_id=request.id,
        )
    )
    await session.commit()
    return {'status': request.status}


async def approve_request(
    session: AsyncSession,
    *,
    request_id: int,
    actor_user_id: int,
    moa_confirmed: bool,
    ip_address: str,
    request_trace_id: str | None = None,
) -> dict[str, Any]:
    if not moa_confirmed:
        raise RegistrationTriageError(
            code='MOA_CONFIRMATION_REQUIRED',
            message='MOA confirmation is required before approval.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    request = await _load_request_for_update(session, request_id)
    _ensure_status(
        request,
        allowed={
            RegistrationRequestStatus.PENDING_REVIEW,
            RegistrationRequestStatus.PENDING_CONTRACT,
        },
        code='INVALID_STATUS_TRANSITION',
        message='Only requests pending review or pending contract can be approved.',
    )

    registrant_email = (request.registrant_email or '').strip()
    if await _registrant_email_in_use(session, registrant_email):
        raise RegistrationTriageError(
            code='REGISTRANT_EMAIL_IN_USE',
            message=(
                'An account already exists with this registrant email. '
                'Use a different email or invite them via Users.'
            ),
            status_code=status.HTTP_409_CONFLICT,
        )

    timestamp = now()
    await _invalidate_unused_activation_tokens(session, request_id=request.id)
    verification_token = VerificationToken(
        user_id=None,
        university_id=None,
        intent=VerificationIntent.UNIVERSITY_ACTIVATION,
        jti=str(uuid4()),
        expires_at=timestamp + timedelta(hours=ACTIVATION_TTL_HOURS),
        metadata_json={'registration_request_id': request.id},
    )
    session.add(verification_token)

    request.status = RegistrationRequestStatus.APPROVED.value
    request.decision_outcome = RegistrationDecisionOutcome.APPROVED.value
    request.decision_code = 'moa_confirmed'
    request.decision_note = 'MOA confirmed by Super Admin.'
    request.decision_by_user_id = actor_user_id
    request.decision_at = timestamp

    session.add(
        AuditLog(
            action='REGISTRATION_APPROVED',
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            target_entity='UniversityRegistrationRequest',
            target_id=request.id,
            details={'moaConfirmed': True},
        )
    )

    await create_notifications_for_super_admins(
        session,
        request=request,
        action='UNIVERSITY_REQUEST_APPROVED',
        actor_user_id=actor_user_id,
    )

    activation_link = _build_activation_link(verification_token)
    audit_action = 'REGISTRATION_APPROVAL_EMAIL_SENT'
    audit_details: dict[str, object] | None = None

    try:
        approval_job_id = enqueue_registration_approval_email(
            recipient_email=request.registrant_email,
            registrant_name=f'{request.registrant_first_name} {request.registrant_last_name}',
            university_name=request.university_name,
            request_id_value=request.id,
            activation_link=activation_link,
            request_id=request_trace_id,
        )
        request.approval_email_sent_at = timestamp
        audit_details = {'jobId': approval_job_id}
        if request_trace_id:
            audit_details['requestId'] = request_trace_id
    except EmailEnqueueError as exc:
        audit_action = 'REGISTRATION_APPROVAL_EMAIL_FAILED'
        audit_details = {'reason': str(exc)}
        if request_trace_id:
            audit_details['requestId'] = request_trace_id
        logger.warning(
            'registration_email.approval_enqueue_failed',
            extra={
                'request_id': request.id,
                'request_trace_id': request_trace_id,
                'reason': str(exc),
            },
        )

    session.add(
        AuditLog(
            action=audit_action,
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            target_entity='UniversityRegistrationRequest',
            target_id=request.id,
            details=audit_details,
        )
    )

    await session.commit()
    return {
        'status': request.status,
        'activationExpiresAt': ensure_timezone(verification_token.expires_at).isoformat(),
    }


async def reject_request(
    session: AsyncSession,
    *,
    request_id: int,
    actor_user_id: int,
    reason: str,
    ip_address: str,
    request_trace_id: str | None = None,
) -> dict[str, Any]:
    note_value = (reason or '').strip()
    if not note_value:
        raise RegistrationTriageError(
            code='REJECTION_REASON_REQUIRED',
            message='A rejection reason is required.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    request = await _load_request_for_update(session, request_id)
    _ensure_status(
        request,
        allowed={RegistrationRequestStatus.PENDING_REVIEW},
        code='INVALID_STATUS_TRANSITION',
        message='Only requests pending review can be rejected.',
    )

    timestamp = now()
    request.status = RegistrationRequestStatus.REJECTED.value
    request.decision_outcome = RegistrationDecisionOutcome.REJECTED.value
    request.decision_code = 'custom_reason'
    request.decision_note = note_value
    request.decision_by_user_id = actor_user_id
    request.decision_at = timestamp

    session.add(
        AuditLog(
            action='REGISTRATION_REJECTED',
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            target_entity='UniversityRegistrationRequest',
            target_id=request.id,
            details={'reason': note_value},
        )
    )

    await create_notifications_for_super_admins(
        session,
        request=request,
        action='UNIVERSITY_REQUEST_REJECTED',
        actor_user_id=actor_user_id,
    )

    audit_action = 'REGISTRATION_REJECTION_EMAIL_SENT'
    audit_details: dict[str, object] | None = None
    try:
        rejection_job_id = enqueue_registration_rejection_email(
            recipient_email=request.registrant_email,
            registrant_name=f'{request.registrant_first_name} {request.registrant_last_name}',
            university_name=request.university_name,
            request_id_value=request.id,
            reason=note_value,
            request_id=request_trace_id,
        )
        audit_details = {'jobId': rejection_job_id}
        if request_trace_id:
            audit_details['requestId'] = request_trace_id
    except EmailEnqueueError as exc:
        audit_action = 'REGISTRATION_REJECTION_EMAIL_FAILED'
        audit_details = {'reason': str(exc)}
        if request_trace_id:
            audit_details['requestId'] = request_trace_id
        logger.warning(
            'registration_email.rejection_enqueue_failed',
            extra={
                'request_id': request.id,
                'request_trace_id': request_trace_id,
                'reason': str(exc),
            },
        )

    session.add(
        AuditLog(
            action=audit_action,
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            target_entity='UniversityRegistrationRequest',
            target_id=request.id,
            details=audit_details,
        )
    )
    await session.commit()
    return {'status': request.status}


async def resend_approval_email(
    session: AsyncSession,
    *,
    request_id: int,
    actor_user_id: int | None,
    ip_address: str,
    request_trace_id: str | None = None,
) -> dict[str, Any]:
    request = await _load_request_for_update(session, request_id)
    _ensure_status(
        request,
        allowed={RegistrationRequestStatus.APPROVED},
        code='INVALID_STATUS_TRANSITION',
        message='Verification email can only be resent for approved requests.',
    )
    if request.activation_completed_at is not None:
        raise RegistrationTriageError(
            code='ACTIVATION_ALREADY_COMPLETED',
            message='This registration has already been activated.',
            status_code=status.HTTP_409_CONFLICT,
        )

    timestamp = now()
    await _invalidate_unused_activation_tokens(session, request_id=request.id)
    verification_token = VerificationToken(
        user_id=None,
        university_id=None,
        intent=VerificationIntent.UNIVERSITY_ACTIVATION,
        jti=str(uuid4()),
        expires_at=timestamp + timedelta(hours=ACTIVATION_TTL_HOURS),
        metadata_json={'registration_request_id': request.id},
    )
    session.add(verification_token)

    activation_link = _build_activation_link(verification_token)
    request.approval_email_sent_at = timestamp

    audit_action = 'REGISTRATION_APPROVAL_EMAIL_RESENT'
    audit_details: dict[str, object] | None = None
    try:
        job_id = enqueue_registration_approval_email(
            recipient_email=request.registrant_email,
            registrant_name=f'{request.registrant_first_name} {request.registrant_last_name}',
            university_name=request.university_name,
            request_id_value=request.id,
            activation_link=activation_link,
            request_id=request_trace_id,
        )
        audit_details = {'jobId': job_id}
        if request_trace_id:
            audit_details['requestId'] = request_trace_id
    except EmailEnqueueError as exc:
        audit_action = 'REGISTRATION_APPROVAL_EMAIL_RESEND_FAILED'
        audit_details = {'reason': str(exc)}
        if request_trace_id:
            audit_details['requestId'] = request_trace_id
        logger.warning(
            'registration_email.approval_resend_failed',
            extra={
                'request_id': request.id,
                'request_trace_id': request_trace_id,
                'reason': str(exc),
            },
        )

    session.add(
        AuditLog(
            action=audit_action,
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            target_entity='UniversityRegistrationRequest',
            target_id=request.id,
            details=audit_details,
        )
    )
    await session.commit()
    return {
        'status': request.status,
        'activationExpiresAt': ensure_timezone(verification_token.expires_at).isoformat(),
    }


async def get_activation_token_status(
    session: AsyncSession,
    *,
    token_id: str,
) -> dict[str, Any]:
    token = await _load_activation_token_for_update(session, token_id)
    request = await _load_request_for_token(session, token, for_update=False)

    if _token_is_consumed(token):
        return {
            'state': 'used',
            'requestId': request.id,
            'status': request.status,
            'universityName': request.university_name,
            'registrantName': f'{request.registrant_first_name} {request.registrant_last_name}'.strip(),
            'expiresAt': ensure_timezone(token.expires_at).isoformat(),
        }

    state = 'expired' if _token_is_expired(token) else 'valid'
    return {
        'state': state,
        'requestId': request.id,
        'status': request.status,
        'universityName': request.university_name,
        'registrantName': f'{request.registrant_first_name} {request.registrant_last_name}'.strip(),
        'expiresAt': ensure_timezone(token.expires_at).isoformat(),
    }


async def resend_activation_for_token(
    session: AsyncSession,
    *,
    token_id: str,
    ip_address: str,
    request_trace_id: str | None = None,
) -> dict[str, Any]:
    token = await _load_activation_token_for_update(session, token_id)
    request = await _load_request_for_token(session, token, for_update=True)

    if request.status != RegistrationRequestStatus.APPROVED.value:
        raise RegistrationTriageError(
            code='INVALID_STATUS_TRANSITION',
            message='Only approved requests can receive a new verification link.',
            status_code=status.HTTP_409_CONFLICT,
        )
    if request.activation_completed_at is not None:
        raise RegistrationTriageError(
            code='ACTIVATION_ALREADY_COMPLETED',
            message='This registration has already been activated.',
            status_code=status.HTTP_409_CONFLICT,
        )

    token.used_at = now()
    result = await resend_approval_email(
        session,
        request_id=request.id,
        actor_user_id=None,
        ip_address=ip_address,
        request_trace_id=request_trace_id,
    )
    return result


async def complete_activation(
    session: AsyncSession,
    *,
    token_id: str,
    password: str,
    password_confirmation: str,
    pin: str,
    pin_confirmation: str,
    ip_address: str,
    request_trace_id: str | None,
    session_store: AuthSessionStore,
) -> dict[str, Any]:
    if password != password_confirmation:
        raise RegistrationTriageError(
            code='PASSWORD_CONFIRMATION_MISMATCH',
            message='Password confirmation does not match.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if pin != pin_confirmation:
        raise RegistrationTriageError(
            code='PIN_CONFIRMATION_MISMATCH',
            message='PIN confirmation does not match.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    _validate_password(password)
    _validate_pin(pin)

    token = await _load_activation_token_for_update(session, token_id)
    request = await _load_request_for_token(session, token, for_update=True)

    if _token_is_consumed(token):
        raise RegistrationTriageError(
            code='ACTIVATION_LINK_USED',
            message='This verification link has already been used.',
            status_code=status.HTTP_410_GONE,
        )
    if _token_is_expired(token):
        raise RegistrationTriageError(
            code='ACTIVATION_LINK_EXPIRED',
            message='This verification link has expired.',
            status_code=status.HTTP_410_GONE,
        )
    if request.status != RegistrationRequestStatus.APPROVED.value:
        raise RegistrationTriageError(
            code='INVALID_STATUS_TRANSITION',
            message='Only approved requests can be activated.',
            status_code=status.HTTP_409_CONFLICT,
        )
    if request.activation_completed_at is not None:
        raise RegistrationTriageError(
            code='ACTIVATION_ALREADY_COMPLETED',
            message='This registration has already been activated.',
            status_code=status.HTTP_409_CONFLICT,
        )
    if await _registrant_email_in_use(session, request.registrant_email):
        raise RegistrationTriageError(
            code='REGISTRANT_EMAIL_IN_USE',
            message='An account already exists with this registrant email.',
            status_code=status.HTTP_409_CONFLICT,
        )

    role = await _fetch_university_admin_role(session)
    timestamp = now()
    pre_account = _pre_approval_account(request)
    school_id = (pre_account.get('schoolId') or f'UNI-{request.id}')[:100]
    username = pre_account.get('username')
    if not isinstance(username, str) or not username.strip():
        username = derive_username_from_acronym_school_id(request.acronym, school_id)
    username = username[:50]
    middle_name = (
        pre_account.get('middleName') if isinstance(pre_account.get('middleName'), str) else None
    )

    university = University(
        name=request.university_name,
        acronym=request.acronym,
        street=request.street,
        city=request.city,
        province=request.province,
        country=request.country,
        postal_code=request.postal_code,
        official_website=request.official_website,
        status='active',
        university_registration_requests_id=request.id,
        activated_at=timestamp,
    )
    session.add(university)
    await session.flush()

    user = User(
        university_id=university.id,
        school_id=school_id,
        first_name=request.registrant_first_name,
        middle_name=middle_name,
        last_name=request.registrant_last_name,
        username=username,
        email=(request.registrant_email or '').strip() or None,
        hashed_password=PASSWORD_HELPER.hash(password),
        pin_hash=PASSWORD_HELPER.hash(pin),
        is_active=True,
        is_verified=True,
        status=UserStatus.ACTIVE,
        token_version=1,
    )
    session.add(user)
    await session.flush()
    session.add(UserRole(user_id=user.id, role_id=role.id))
    await session.flush()

    token.user_id = user.id
    token.university_id = university.id
    token.used_at = timestamp
    request.activation_completed_at = timestamp

    session.add(
        AuditLog(
            action='REGISTRATION_ACTIVATION_COMPLETED',
            ip_address=ip_address,
            actor_user_id=user.id,
            target_entity='UniversityRegistrationRequest',
            target_id=request.id,
        )
    )

    role_names = await fetch_role_names(session, user.id)
    primary_role = choose_primary_role(role_names)
    if primary_role is None:
        raise RegistrationTriageError(
            code='ROLE_MISSING',
            message='Required role configuration missing.',
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    session_issue = await session_store.issue_session(
        user_id=user.id,
        tenant_id=university.id,
        primary_role=primary_role,
        role_names=role_names,
        remember_me=False,
        token_version=user.token_version,
    )
    redirect_path = '/university-admin/dashboard'
    await session.commit()

    return {
        'redirectPath': redirect_path,
        'tenantId': university.id,
        'sessionToken': session_issue.session_token,
        'refreshToken': session_issue.refresh_token,
        'accessExpiresAt': session_issue.access_expires_at,
        'refreshExpiresAt': session_issue.refresh_expires_at,
        'rememberMe': session_issue.remember_me,
    }


__all__ = [
    'RegistrationTriageError',
    'approve_request',
    'complete_activation',
    'get_activation_token_status',
    'mark_request_pending_contract',
    'reject_request',
    'resend_activation_for_token',
    'resend_approval_email',
]
