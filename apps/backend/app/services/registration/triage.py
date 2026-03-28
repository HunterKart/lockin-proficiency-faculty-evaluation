from __future__ import annotations

import logging
import secrets
from datetime import timedelta
from typing import Any
from uuid import uuid4

from fastapi_users.password import PasswordHelper
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.timezone import ensure_timezone, now
from app.models.audit_log import AuditLog
from app.models.role import Role, RoleName
from app.models.university import (
    RegistrationClaimStatus,
    RegistrationDecisionOutcome,
    RegistrationRequestStatus,
    University,
    UniversityRegistrationRequest,
)
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.models.verification_token import VerificationIntent, VerificationToken
from app.services.queue import (
    EmailEnqueueError,
    enqueue_registration_approval_email,
    enqueue_registration_rejection_email,
)
from app.services.registration.notifications import create_notifications_for_super_admins
from app.services.registration.reasons import DecisionReason, reasons_for

logger = logging.getLogger(__name__)


class RegistrationTriageError(Exception):
    """Raised when triage actions fail validation or conflicts occur."""

    def __init__(self, *, code: str, message: str, status_code: int) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


def _ensure_reason(code: str, expected_category: str) -> DecisionReason:
    reason = next(
        (candidate for candidate in reasons_for(expected_category) if candidate.code == code),
        None,
    )
    if not reason:
        raise RegistrationTriageError(
            code='INVALID_REASON',
            message='Unsupported decision reason.',
            status_code=400,
        )
    return reason


async def _registrant_email_in_use(session: AsyncSession, email: str | None) -> bool:
    normalized = (email or '').strip().lower() if email else ''
    if not normalized:
        return False
    result = await session.execute(
        select(User.id).where(func.lower(User.email) == normalized).limit(1)
    )
    return result.scalar_one_or_none() is not None


def _claim_expiry_timestamp() -> Any:
    expiry = now() + timedelta(minutes=settings.registration_claim_expiry_minutes)
    return ensure_timezone(expiry)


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
            status_code=404,
        )
    return request


async def _ensure_claimer(
    session: AsyncSession,
    request: UniversityRegistrationRequest,
    *,
    user_id: int,
    require_active_claim: bool = True,
) -> None:
    if request.claimed_by_user_id is None and require_active_claim:
        raise RegistrationTriageError(
            code='CLAIM_REQUIRED',
            message='You must claim the request before performing this action.',
            status_code=409,
        )
    if request.claimed_by_user_id not in {None, user_id}:
        raise RegistrationTriageError(
            code='CLAIM_HELD_BY_ANOTHER',
            message='Another Super Admin currently owns this request.',
            status_code=409,
        )
    if request.claim_status == RegistrationClaimStatus.EXPIRED.value:
        raise RegistrationTriageError(
            code='CLAIM_EXPIRED',
            message='The claim expired. Please claim the request again.',
            status_code=409,
        )


def _pre_approval_account(request: UniversityRegistrationRequest) -> dict[str, Any]:
    if isinstance(request.details, dict):
        account = request.details.get('preApprovalAccount')
        if isinstance(account, dict):
            return account
    return {}


def _purge_pre_approval_account(request: UniversityRegistrationRequest) -> bool:
    if not isinstance(request.details, dict):
        return False
    if not request.details.get('preApprovalAccount'):
        return False
    updated = dict(request.details)
    updated['preApprovalAccount'] = None
    request.details = updated
    return True


async def claim_request(
    session: AsyncSession,
    *,
    request_id: int,
    actor_user_id: int,
    ip_address: str,
) -> dict[str, Any]:
    request = await _load_request_for_update(session, request_id)

    if request.status in {
        RegistrationRequestStatus.APPROVED.value,
        RegistrationRequestStatus.REJECTED.value,
    }:
        raise RegistrationTriageError(
            code='REQUEST_ALREADY_DECIDED',
            message='Decisions for this request are already recorded.',
            status_code=409,
        )
    if request.claim_status == RegistrationClaimStatus.ACTIVE.value:
        if request.claimed_by_user_id == actor_user_id:
            expiry = (
                ensure_timezone(request.claim_last_active_at)
                + timedelta(minutes=settings.registration_claim_expiry_minutes)
                if request.claim_last_active_at
                else _claim_expiry_timestamp()
            )
            return {'claimExpiresAt': expiry.isoformat()}
        raise RegistrationTriageError(
            code='CLAIM_HELD_BY_ANOTHER',
            message='Another Super Admin currently owns this request.',
            status_code=409,
        )

    timestamp = now()
    request.claim_status = RegistrationClaimStatus.ACTIVE.value
    request.claimed_by_user_id = actor_user_id
    request.claim_started_at = timestamp
    request.claim_last_active_at = timestamp
    request.status = RegistrationRequestStatus.IN_REVIEW.value

    session.add(
        AuditLog(
            action='REGISTRATION_CLAIMED',
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            target_entity='UniversityRegistrationRequest',
            target_id=request.id,
        )
    )

    await create_notifications_for_super_admins(
        session,
        request=request,
        action='UNIVERSITY_REQUEST_CLAIMED',
        actor_user_id=actor_user_id,
    )

    await session.commit()
    expiry = ensure_timezone(timestamp) + timedelta(
        minutes=settings.registration_claim_expiry_minutes
    )
    return {'claimExpiresAt': expiry.isoformat()}


async def heartbeat_claim(
    session: AsyncSession,
    *,
    request_id: int,
    actor_user_id: int,
) -> None:
    request = await _load_request_for_update(session, request_id)
    await _ensure_claimer(session, request, user_id=actor_user_id)
    request.claim_last_active_at = now()
    await session.commit()


async def unclaim_request(
    session: AsyncSession,
    *,
    request_id: int,
    actor_user_id: int,
    ip_address: str,
) -> None:
    request = await _load_request_for_update(session, request_id)
    await _ensure_claimer(session, request, user_id=actor_user_id)

    request.claim_status = RegistrationClaimStatus.UNCLAIMED.value
    request.claimed_by_user_id = None
    request.claim_started_at = None
    request.claim_last_active_at = None
    request.status = RegistrationRequestStatus.SUBMITTED.value

    session.add(
        AuditLog(
            action='REGISTRATION_UNCLAIMED',
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            target_entity='UniversityRegistrationRequest',
            target_id=request.id,
        )
    )

    await create_notifications_for_super_admins(
        session,
        request=request,
        action='UNIVERSITY_REQUEST_UNCLAIMED',
        actor_user_id=actor_user_id,
    )

    await session.commit()


async def _fetch_university_admin_role(session: AsyncSession) -> Role:
    result = await session.execute(select(Role).where(Role.name == RoleName.UNIVERSITY_ADMIN.value))
    role = result.scalars().first()
    if role is None:
        raise RegistrationTriageError(
            code='ROLE_MISSING',
            message='Required role configuration missing.',
            status_code=500,
        )
    return role


def _build_activation_link(token: VerificationToken) -> str:
    template = settings.registration_activation_url_template
    return template.format(token=token.id)


async def approve_request(
    session: AsyncSession,
    *,
    request_id: int,
    actor_user_id: int,
    reason_code: str,
    custom_note: str | None,
    ip_address: str,
    request_trace_id: str | None = None,
) -> dict[str, Any]:
    request = await _load_request_for_update(session, request_id)
    await _ensure_claimer(session, request, user_id=actor_user_id)

    reason = _ensure_reason(reason_code, expected_category='approval')
    if reason.requires_note and not (custom_note or '').strip():
        raise RegistrationTriageError(
            code='NOTE_REQUIRED',
            message='Please provide a supporting note for this approval reason.',
            status_code=400,
        )
    registrant_email = (request.registrant_email or '').strip()
    if await _registrant_email_in_use(session, registrant_email):
        raise RegistrationTriageError(
            code='REGISTRANT_EMAIL_IN_USE',
            message=(
                'An account already exists with this registrant email. '
                'Use a different email or invite them via Users.'
            ),
            status_code=409,
        )

    timestamp = now()
    role = await _fetch_university_admin_role(session)

    pre_account = _pre_approval_account(request)
    school_id = (pre_account.get('schoolId') or f'UNI-{request.id}')[:100]
    username = (pre_account.get('username') or f'{request.acronym.lower()}-admin-{request.id}')[:25]
    middle_name = pre_account.get('middleName') or None

    university = University(
        name=request.university_name,
        acronym=request.acronym,
        street=request.street,
        city=request.city,
        province=request.province,
        country=request.country,
        postal_code=request.postal_code,
        official_website=request.official_website,
        status='pending',
        university_registration_requests_id=request.id,
    )
    session.add(university)
    await session.flush()

    temp_password = secrets.token_urlsafe(16)

    first_admin = User(
        university_id=university.id,
        school_id=school_id,
        first_name=request.registrant_first_name,
        middle_name=middle_name,
        last_name=request.registrant_last_name,
        username=username,
        email=registrant_email or None,
        hashed_password=PASSWORD_HELPER.hash(temp_password),
        is_active=True,
        is_verified=False,
        status=UserStatus.UNVERIFIED,
        token_version=1,
    )
    session.add(first_admin)
    await session.flush()
    session.add(UserRole(user_id=first_admin.id, role_id=role.id))

    verification_token = VerificationToken(
        user_id=first_admin.id,
        university_id=university.id,
        intent=VerificationIntent.UNIVERSITY_ACTIVATION,
        jti=str(uuid4()),
        expires_at=timestamp + timedelta(hours=24),
        metadata_json={'registration_request_id': request.id},
    )
    session.add(verification_token)

    request.status = RegistrationRequestStatus.APPROVED.value
    request.decision_outcome = RegistrationDecisionOutcome.APPROVED.value
    request.decision_code = reason.code
    request.decision_note = custom_note
    request.decision_by_user_id = actor_user_id
    request.decision_at = timestamp
    request.claim_status = RegistrationClaimStatus.UNCLAIMED.value
    request.claimed_by_user_id = None

    session.add(
        AuditLog(
            action='REGISTRATION_APPROVED',
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            target_entity='UniversityRegistrationRequest',
            target_id=request.id,
            details={'reasonCode': reason.code},
        )
    )

    await create_notifications_for_super_admins(
        session,
        request=request,
        action='UNIVERSITY_REQUEST_APPROVED',
        actor_user_id=actor_user_id,
        university_id=university.id,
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
            reason_code=reason.code,
            reason_label=reason.label,
            request_id=request_trace_id,
        )
        audit_details = {'jobId': approval_job_id}
        if request_trace_id:
            audit_details['requestId'] = request_trace_id
        request.approval_email_sent_at = timestamp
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
    await session.refresh(university)
    await session.refresh(first_admin)
    await session.refresh(verification_token)

    return {
        'universityId': university.id,
        'firstAdminUserId': first_admin.id,
        'activationExpiresAt': ensure_timezone(verification_token.expires_at).isoformat(),
    }


async def reject_request(
    session: AsyncSession,
    *,
    request_id: int,
    actor_user_id: int,
    reason_code: str,
    custom_note: str | None,
    ip_address: str,
    request_trace_id: str | None = None,
) -> dict[str, Any]:
    request = await _load_request_for_update(session, request_id)
    await _ensure_claimer(session, request, user_id=actor_user_id)

    reason = _ensure_reason(reason_code, expected_category='rejection')
    note_value = (custom_note or '').strip() or None
    if reason.requires_note and not note_value:
        raise RegistrationTriageError(
            code='NOTE_REQUIRED',
            message='Please provide a supporting note for this rejection reason.',
            status_code=400,
        )

    timestamp = now()

    request.status = RegistrationRequestStatus.REJECTED.value
    request.decision_outcome = RegistrationDecisionOutcome.REJECTED.value
    request.decision_code = reason.code
    request.decision_note = note_value
    request.decision_by_user_id = actor_user_id
    request.decision_at = timestamp
    request.claim_status = RegistrationClaimStatus.UNCLAIMED.value
    request.claimed_by_user_id = None
    pre_account_purged = _purge_pre_approval_account(request)

    session.add(
        AuditLog(
            action='REGISTRATION_REJECTED',
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            target_entity='UniversityRegistrationRequest',
            target_id=request.id,
            details={'reasonCode': reason.code},
        )
    )

    if pre_account_purged:
        session.add(
            AuditLog(
                action='REGISTRATION_PREAPPROVAL_PURGED',
                ip_address=ip_address,
                actor_user_id=actor_user_id,
                target_entity='UniversityRegistrationRequest',
                target_id=request.id,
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
            reason_code=reason.code,
            reason_label=reason.label,
            reason_note=note_value,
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
    await session.refresh(request)
    return {'status': request.status}


__all__ = [
    'RegistrationTriageError',
    'approve_request',
    'claim_request',
    'heartbeat_claim',
    'reject_request',
    'unclaim_request',
]
PASSWORD_HELPER = PasswordHelper()
