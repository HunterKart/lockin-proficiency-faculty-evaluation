from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.timezone import ensure_timezone, now
from app.models.audit_log import AuditLog
from app.models.document import Document
from app.models.university import (
    RegistrationClaimStatus,
    RegistrationDecisionOutcome,
    RegistrationRequestStatus,
    UniversityRegistrationRequest,
)
from app.models.user import User
from app.schemas.university_registration import (
    ActorSummary,
    AttachmentMetadata,
    ClaimSummary,
    DecisionSummary,
    PagedRegistrationRequestList,
    RegistrationListRegistrant,
    RegistrationRequestDetail,
    RegistrationRequestListItem,
    ResubmissionInfo,
    StatusHistoryEntry,
)


def _full_name(user: User | None) -> str | None:
    if not user:
        return None
    parts = [user.first_name, user.last_name]
    return ' '.join(part for part in parts if part).strip() or None


def _attachment_download_url(document: Document) -> str | None:
    return f'/api/v1/super-admin/requests/{document.request_id}/attachments/{document.id}/download'


def _claim_expiry_datetime(record: UniversityRegistrationRequest) -> datetime | None:
    if record.claim_last_active_at is None:
        return None
    expiry_minutes = max(1, int(settings.registration_claim_expiry_minutes))
    return ensure_timezone(record.claim_last_active_at) + timedelta(minutes=expiry_minutes)


def _claim_summary(
    record: UniversityRegistrationRequest,
    *,
    actor_user_id: int | None,
) -> ClaimSummary:
    claim_status = RegistrationClaimStatus(record.claim_status)
    claimed_by = None
    claim_started_at = ensure_timezone(record.claim_started_at) if record.claim_started_at else None
    last_heartbeat_at = (
        ensure_timezone(record.claim_last_active_at) if record.claim_last_active_at else None
    )
    expires_at = _claim_expiry_datetime(record)

    is_stale_active = (
        claim_status == RegistrationClaimStatus.ACTIVE
        and expires_at is not None
        and ensure_timezone(now()) >= expires_at
    )
    if is_stale_active:
        claim_status = RegistrationClaimStatus.EXPIRED

    if not is_stale_active and claim_status == RegistrationClaimStatus.ACTIVE and record.claimed_by:
        name = _full_name(record.claimed_by)
        if name:
            claimed_by = ActorSummary(id=record.claimed_by.id, full_name=name)

    return ClaimSummary(
        status=claim_status,
        claimed_by=claimed_by,
        claim_started_at=claim_started_at,
        last_heartbeat_at=last_heartbeat_at,
        expires_at=expires_at,
        is_owned_by_requester=(
            actor_user_id is not None
            and not is_stale_active
            and claim_status == RegistrationClaimStatus.ACTIVE
            and record.claimed_by_user_id == actor_user_id
        ),
    )


async def list_registration_requests(
    session: AsyncSession,
    *,
    actor_user_id: int | None = None,
    status_filter: str | None = None,
    decision_filter: str | None = None,
    search: str | None = None,
    requested_between: tuple[datetime | None, datetime | None] | None = None,
    decided_between: tuple[datetime | None, datetime | None] | None = None,
    page: int = 1,
    page_size: int = 25,
) -> PagedRegistrationRequestList:
    conditions: list[Any] = []

    if status_filter == 'in_review':
        expiry_minutes = max(1, int(settings.registration_claim_expiry_minutes))
        active_threshold = ensure_timezone(now()) - timedelta(minutes=expiry_minutes)
        conditions.extend(
            [
                UniversityRegistrationRequest.status.in_(
                    (
                        RegistrationRequestStatus.PENDING_REVIEW.value,
                        RegistrationRequestStatus.PENDING_CONTRACT.value,
                    )
                ),
                UniversityRegistrationRequest.claim_status == RegistrationClaimStatus.ACTIVE.value,
                UniversityRegistrationRequest.claim_last_active_at.is_not(None),
                UniversityRegistrationRequest.claim_last_active_at >= active_threshold,
            ]
        )
    elif status_filter in {
        RegistrationRequestStatus.PENDING_REVIEW.value,
        RegistrationRequestStatus.PENDING_CONTRACT.value,
        RegistrationRequestStatus.APPROVED.value,
        RegistrationRequestStatus.REJECTED.value,
        RegistrationRequestStatus.ARCHIVED.value,
    }:
        conditions.append(UniversityRegistrationRequest.status == status_filter)

    if decision_filter in {
        RegistrationDecisionOutcome.APPROVED.value,
        RegistrationDecisionOutcome.REJECTED.value,
    }:
        conditions.append(UniversityRegistrationRequest.decision_outcome == decision_filter)

    if requested_between:
        start, end = requested_between
        if start:
            conditions.append(UniversityRegistrationRequest.created_at >= ensure_timezone(start))
        if end:
            conditions.append(UniversityRegistrationRequest.created_at <= ensure_timezone(end))

    if decided_between:
        start, end = decided_between
        if start:
            conditions.append(UniversityRegistrationRequest.decision_at >= ensure_timezone(start))
        if end:
            conditions.append(UniversityRegistrationRequest.decision_at <= ensure_timezone(end))

    if search:
        term = f'%{search.strip().lower()}%'
        search_clauses: list[Any] = [
            func.lower(UniversityRegistrationRequest.university_name).like(term),
            func.lower(UniversityRegistrationRequest.acronym).like(term),
            func.lower(UniversityRegistrationRequest.registrant_email).like(term),
            func.lower(UniversityRegistrationRequest.registrant_first_name).like(term),
            func.lower(UniversityRegistrationRequest.registrant_last_name).like(term),
        ]
        try:
            numeric_id = int(search)
        except (TypeError, ValueError):
            numeric_id = None
        if numeric_id is not None:
            search_clauses.append(UniversityRegistrationRequest.id == numeric_id)
        conditions.append(or_(*search_clauses))

    criteria = and_(*conditions) if conditions else None

    count_stmt = select(func.count()).select_from(UniversityRegistrationRequest)
    if criteria is not None:
        count_stmt = count_stmt.where(criteria)
    total = await session.scalar(count_stmt) or 0

    stmt = (
        select(UniversityRegistrationRequest)
        .options(selectinload(UniversityRegistrationRequest.claimed_by))
        .order_by(
            UniversityRegistrationRequest.created_at.desc(),
            UniversityRegistrationRequest.id.desc(),
        )
        .limit(page_size)
        .offset((page - 1) * page_size)
    )
    if criteria is not None:
        stmt = stmt.where(criteria)

    result = await session.execute(stmt)
    records = result.scalars().all()

    items: list[RegistrationRequestListItem] = []
    for record in records:
        submitted_at = ensure_timezone(record.created_at)
        decision_at = ensure_timezone(record.decision_at) if record.decision_at else None
        items.append(
            RegistrationRequestListItem(
                id=record.id,
                university_name=record.university_name,
                acronym=record.acronym,
                status=RegistrationRequestStatus(record.status),
                submitted_at=submitted_at,
                decision_at=decision_at,
                claim=_claim_summary(record, actor_user_id=actor_user_id),
                registrant=RegistrationListRegistrant(
                    full_name=' '.join(
                        part
                        for part in [
                            record.registrant_first_name,
                            record.registrant_last_name,
                        ]
                        if part
                    ).strip(),
                    job_title=record.registrant_job_title,
                    email=record.registrant_email,
                    phone=record.registrant_phone,
                ),
            )
        )

    return PagedRegistrationRequestList(items=items, page=page, page_size=page_size, total=total)


async def get_registration_request_detail(
    session: AsyncSession,
    *,
    request_id: int,
    actor_user_id: int | None = None,
) -> RegistrationRequestDetail | None:
    stmt = (
        select(UniversityRegistrationRequest)
        .where(UniversityRegistrationRequest.id == request_id)
        .options(
            selectinload(UniversityRegistrationRequest.documents),
            selectinload(UniversityRegistrationRequest.decided_by),
            selectinload(UniversityRegistrationRequest.claimed_by),
            selectinload(UniversityRegistrationRequest.parent_request),
            selectinload(UniversityRegistrationRequest.latest_child_request),
        )
    )
    result = await session.execute(stmt)
    record = result.scalars().first()
    if record is None:
        return None

    decided_by = None
    if record.decided_by:
        name = _full_name(record.decided_by)
        if name:
            decided_by = ActorSummary(id=record.decided_by.id, full_name=name)

    def sort_documents(documents: Sequence[Document]) -> list[Document]:
        return sorted(documents, key=lambda doc: doc.created_at or datetime.min)

    attachments = [
        AttachmentMetadata(
            id=document.id,
            original_filename=document.original_filename,
            mime_type=document.mime_type,
            file_size=document.file_size,
            download_url=_attachment_download_url(document),
        )
        for document in sort_documents(record.documents or [])
    ]

    details_payload = record.details if isinstance(record.details, dict) else {}
    pre_approval_account = (
        details_payload.get('preApprovalAccount')
        if isinstance(details_payload.get('preApprovalAccount'), dict)
        else {}
    )
    registrant_school_id = pre_approval_account.get('schoolId')
    if not isinstance(registrant_school_id, str):
        registrant_school_id = None
    registrant_username = pre_approval_account.get('username')
    if not isinstance(registrant_username, str):
        registrant_username = None
    website = (
        record.official_website
        or details_payload.get('website')
        or f'https://{record.acronym.lower()}.example.com'
    )
    province = record.province or details_payload.get('province') or ''

    decided_at = ensure_timezone(record.decision_at) if record.decision_at else None
    submitted_at = ensure_timezone(record.created_at)

    audit_result = await session.execute(
        select(AuditLog)
        .where(
            AuditLog.target_entity == 'UniversityRegistrationRequest',
            AuditLog.target_id == request_id,
            AuditLog.action.in_(
                [
                    'REGISTRATION_SUBMITTED',
                    'REGISTRATION_PENDING_CONTRACT',
                    'REGISTRATION_APPROVED',
                    'REGISTRATION_REJECTED',
                ]
            ),
        )
        .options(selectinload(AuditLog.user))
        .order_by(AuditLog.timestamp.asc(), AuditLog.id.asc())
    )
    status_history: list[StatusHistoryEntry] = []
    for audit in audit_result.scalars().all():
        actor = None
        if audit.user:
            full_name = _full_name(audit.user)
            if full_name:
                actor = ActorSummary(id=audit.user.id, full_name=full_name)

        action_status_map = {
            'REGISTRATION_SUBMITTED': RegistrationRequestStatus.PENDING_REVIEW,
            'REGISTRATION_PENDING_CONTRACT': RegistrationRequestStatus.PENDING_CONTRACT,
            'REGISTRATION_APPROVED': RegistrationRequestStatus.APPROVED,
            'REGISTRATION_REJECTED': RegistrationRequestStatus.REJECTED,
        }
        mapped_status = action_status_map.get(audit.action)
        if mapped_status is None:
            continue

        status_history.append(
            StatusHistoryEntry(
                action=audit.action,
                status=mapped_status,
                actor=actor,
                occurred_at=ensure_timezone(audit.timestamp),
            )
        )

    return RegistrationRequestDetail(
        id=record.id,
        status=RegistrationRequestStatus(record.status),
        submitted_at=submitted_at,
        registrant={
            'firstName': record.registrant_first_name,
            'lastName': record.registrant_last_name,
            'jobTitle': record.registrant_job_title,
            'email': record.registrant_email,
            'phone': record.registrant_phone,
            'schoolId': registrant_school_id,
            'username': registrant_username,
        },
        university={
            'name': record.university_name,
            'acronym': record.acronym,
            'website': website or '',
            'universityType': 'Not provided',
            'street': record.street or '',
            'city': record.city or '',
            'province': province,
            'country': record.country or '',
            'postalCode': record.postal_code,
        },
        claim=_claim_summary(record, actor_user_id=actor_user_id),
        decision=DecisionSummary(
            outcome=RegistrationDecisionOutcome(record.decision_outcome)
            if record.decision_outcome
            else None,
            code=record.decision_code,
            note=record.decision_note,
            decided_by=decided_by,
            decided_at=decided_at,
        ),
        attachments=attachments,
        resubmission=ResubmissionInfo(
            parent_request_id=record.resubmission_of_request_id,
            latest_child_request_id=record.latest_child_request_id,
            sequence=record.resubmission_sequence,
        ),
        status_history=status_history,
        approval_email_sent_at=(
            ensure_timezone(record.approval_email_sent_at)
            if record.approval_email_sent_at
            else None
        ),
        activation_completed_at=(
            ensure_timezone(record.activation_completed_at)
            if record.activation_completed_at
            else None
        ),
    )
