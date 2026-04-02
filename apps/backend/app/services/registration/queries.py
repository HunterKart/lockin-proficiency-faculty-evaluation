from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Any

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.timezone import ensure_timezone
from app.models.document import Document
from app.models.university import (
    RegistrationClaimStatus,
    RegistrationDecisionOutcome,
    RegistrationRequestStatus,
    UniversityRegistrationRequest,
)
from app.models.user import User
from app.schemas.university_registration import (
    AttachmentMetadata,
    ClaimantSummary,
    ClaimStatus,
    DecisionSummary,
    PagedRegistrationRequestList,
    RegistrationListClaim,
    RegistrationListRegistrant,
    RegistrationRequestDetail,
    RegistrationRequestListItem,
    ResubmissionInfo,
)


def _full_name(user: User | None) -> str | None:
    if not user:
        return None
    parts = [user.first_name, user.last_name]
    return ' '.join(part for part in parts if part).strip() or None


def _attachment_download_url(document: Document) -> str | None:
    return f'/api/v1/super-admin/requests/{document.request_id}/attachments/{document.id}/download'


async def list_registration_requests(
    session: AsyncSession,
    *,
    status_filter: str | None = None,
    decision_filter: str | None = None,
    search: str | None = None,
    requested_between: tuple[datetime | None, datetime | None] | None = None,
    decided_between: tuple[datetime | None, datetime | None] | None = None,
    page: int = 1,
    page_size: int = 25,
) -> PagedRegistrationRequestList:
    conditions: list[Any] = []

    if status_filter == RegistrationRequestStatus.SUBMITTED.value:
        conditions.append(
            UniversityRegistrationRequest.status == RegistrationRequestStatus.SUBMITTED.value
        )
    elif status_filter == RegistrationRequestStatus.IN_REVIEW.value:
        conditions.append(
            UniversityRegistrationRequest.status == RegistrationRequestStatus.IN_REVIEW.value
        )
    elif status_filter == 'completed':
        conditions.append(
            UniversityRegistrationRequest.status.in_(
                [
                    RegistrationRequestStatus.APPROVED.value,
                    RegistrationRequestStatus.REJECTED.value,
                ]
            )
        )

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
        .order_by(UniversityRegistrationRequest.created_at.desc())
        .limit(page_size)
        .offset((page - 1) * page_size)
    )
    if criteria is not None:
        stmt = stmt.where(criteria)

    result = await session.execute(stmt)
    records = result.scalars().all()

    items: list[RegistrationRequestListItem] = []
    for record in records:
        claimed_by = None
        if record.claimed_by:
            name = _full_name(record.claimed_by)
            if name:
                claimed_by = RegistrationListClaim(id=record.claimed_by.id, full_name=name)
        requested_at = ensure_timezone(record.created_at)
        decision_at = ensure_timezone(record.decision_at) if record.decision_at else None
        items.append(
            RegistrationRequestListItem(
                id=record.id,
                university_name=record.university_name,
                acronym=record.acronym,
                status=RegistrationRequestStatus(record.status),
                requested_at=requested_at,
                decision_at=decision_at,
                claimed_by=claimed_by,
                registrant=RegistrationListRegistrant(
                    full_name=' '.join(
                        part
                        for part in [record.registrant_first_name, record.registrant_last_name]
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
) -> RegistrationRequestDetail | None:
    stmt = (
        select(UniversityRegistrationRequest)
        .where(UniversityRegistrationRequest.id == request_id)
        .options(
            selectinload(UniversityRegistrationRequest.documents),
            selectinload(UniversityRegistrationRequest.claimed_by),
            selectinload(UniversityRegistrationRequest.decided_by),
            selectinload(UniversityRegistrationRequest.parent_request),
            selectinload(UniversityRegistrationRequest.latest_child_request),
        )
    )
    result = await session.execute(stmt)
    record = result.scalars().first()
    if record is None:
        return None

    claimant = None
    if record.claimed_by:
        name = _full_name(record.claimed_by)
        if name:
            claimant = ClaimantSummary(id=record.claimed_by.id, full_name=name)

    decided_by = None
    if record.decided_by:
        name = _full_name(record.decided_by)
        if name:
            decided_by = ClaimantSummary(id=record.decided_by.id, full_name=name)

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
    website = (
        record.official_website
        or details_payload.get('website')
        or f'https://{record.acronym.lower()}.example.com'
    )
    province = record.province or details_payload.get('province') or ''

    claim_started_at = ensure_timezone(record.claim_started_at) if record.claim_started_at else None
    last_heartbeat_at = (
        ensure_timezone(record.claim_last_active_at) if record.claim_last_active_at else None
    )
    decided_at = ensure_timezone(record.decision_at) if record.decision_at else None

    return RegistrationRequestDetail(
        id=record.id,
        status=RegistrationRequestStatus(record.status),
        registrant={
            'firstName': record.registrant_first_name,
            'lastName': record.registrant_last_name,
            'jobTitle': record.registrant_job_title,
            'email': record.registrant_email,
            'phone': record.registrant_phone,
        },
        university={
            'name': record.university_name,
            'acronym': record.acronym,
            'website': website or '',
            'street': record.street or '',
            'city': record.city or '',
            'province': province,
            'country': record.country or '',
            'postalCode': record.postal_code,
        },
        claim=ClaimStatus(
            status=RegistrationClaimStatus(record.claim_status),
            claimed_by=claimant,
            claim_started_at=claim_started_at,
            last_heartbeat_at=last_heartbeat_at,
        ),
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
    )
