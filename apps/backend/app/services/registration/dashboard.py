from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.timezone import ensure_timezone, now
from app.models.audit_log import AuditLog
from app.models.role import Role, RoleName
from app.models.university import (
    RegistrationRequestStatus,
    University,
    UniversityRegistrationRequest,
)
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.schemas.super_admin_dashboard import (
    DashboardTotals,
    RecentActivityItem,
    SuperAdminDashboardSummary,
    UniversityGrowthPoint,
    UniversityGrowthResponse,
)

_RECENT_ACTIVITY_LIMIT = 20
PLATFORM_RECENT_ACTIVITY_ACTIONS: tuple[str, ...] = (
    'REGISTRATION_SUBMITTED',
    'REGISTRATION_CLAIMED',
    'REGISTRATION_UNCLAIMED',
    'REGISTRATION_CLAIM_EXPIRED',
    'REGISTRATION_PENDING_CONTRACT',
    'REGISTRATION_APPROVED',
    'REGISTRATION_REJECTED',
    'REGISTRATION_ARCHIVED',
    'REGISTRATION_ACTIVATION_COMPLETED',
    'UNIVERSITY_ADMIN_INVITED',
    'UNIVERSITY_ADMIN_INVITATION_RESENT',
    'UNIVERSITY_ADMIN_INVITATION_COMPLETED',
    'UNIVERSITY_ADMIN_REACTIVATED',
    'UNIVERSITY_ADMIN_DEACTIVATED',
    'UNIVERSITY_REACTIVATED',
    'UNIVERSITY_DEACTIVATED',
)

_ACTION_TITLES: dict[str, str] = {
    'REGISTRATION_SUBMITTED': 'University Registration Submitted',
    'REGISTRATION_CLAIMED': 'Registration Request Claimed',
    'REGISTRATION_UNCLAIMED': 'Registration Request Returned To Queue',
    'REGISTRATION_CLAIM_EXPIRED': 'Registration Request Claim Expired',
    'REGISTRATION_PENDING_CONTRACT': 'Registration Request Moved To Pending Contract',
    'REGISTRATION_APPROVED': 'Registration Request Approved',
    'REGISTRATION_REJECTED': 'Registration Request Rejected',
    'REGISTRATION_ARCHIVED': 'Registration Request Archived',
    'REGISTRATION_ACTIVATION_COMPLETED': 'Registration Activation Completed',
    'UNIVERSITY_ADMIN_INVITED': 'University Admin Invited',
    'UNIVERSITY_ADMIN_INVITATION_RESENT': 'University Admin Invitation Resent',
    'UNIVERSITY_ADMIN_INVITATION_COMPLETED': 'University Admin Invitation Completed',
    'UNIVERSITY_ADMIN_REACTIVATED': 'University Admin Reactivated',
    'UNIVERSITY_ADMIN_DEACTIVATED': 'University Admin Deactivated',
    'UNIVERSITY_REACTIVATED': 'University Reactivated',
    'UNIVERSITY_DEACTIVATED': 'University Deactivated',
}


def _humanize_action(action: str) -> str:
    mapped = _ACTION_TITLES.get(action)
    if mapped:
        return mapped
    return action.replace('_', ' ').strip().title()


def _actor_name(record: AuditLog) -> str:
    if record.user:
        parts = [record.user.first_name, record.user.last_name]
        full_name = ' '.join(part for part in parts if part).strip()
        if full_name:
            return full_name
    return 'System'


def _request_id(record: AuditLog, details: dict[str, object]) -> int | None:
    if record.target_entity == 'UniversityRegistrationRequest' and record.target_id is not None:
        return record.target_id

    detail_request_id = details.get('registration_request_id') or details.get('requestId')
    return detail_request_id if isinstance(detail_request_id, int) else None


def _title(
    record: AuditLog,
    *,
    request_names: dict[int, tuple[str, str | None]],
    details: dict[str, object],
) -> str:
    title = _humanize_action(record.action)
    request_id = _request_id(record, details)
    if request_id is not None:
        request_name = request_names.get(request_id, (None, None))[0]
        if request_name:
            return f'{title}: {request_name}'
        return f'{title}: Request #{request_id}'

    university_name = details.get('universityName')
    if isinstance(university_name, str) and university_name.strip():
        return f'{title}: {university_name.strip()}'

    return title


def _month_key(value: datetime) -> str:
    return f'{value.year:04d}-{value.month:02d}'


def _month_start(value: datetime) -> datetime:
    normalized = ensure_timezone(value)
    return normalized.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def _add_months(value: datetime, months: int) -> datetime:
    month_index = value.month - 1 + months
    year = value.year + month_index // 12
    month = month_index % 12 + 1
    return value.replace(
        year=year,
        month=month,
        day=1,
        hour=0,
        minute=0,
        second=0,
        microsecond=0,
    )


async def _request_name_map(
    session: AsyncSession,
    request_ids: Iterable[int],
) -> dict[int, tuple[str, str | None]]:
    ids = sorted(set(request_ids))
    if not ids:
        return {}

    result = await session.execute(
        select(UniversityRegistrationRequest)
        .where(UniversityRegistrationRequest.id.in_(ids))
        .order_by(UniversityRegistrationRequest.id.asc())
    )
    records = result.scalars().all()
    return {record.id: (record.university_name, record.acronym) for record in records}


async def get_super_admin_dashboard_summary(
    session: AsyncSession,
) -> SuperAdminDashboardSummary:
    total_universities = await session.scalar(
        select(func.count())
        .select_from(University)
        .where(University.status.in_(['active', 'inactive']))
    )
    pending_registrations = await session.scalar(
        select(func.count())
        .select_from(UniversityRegistrationRequest)
        .where(
            UniversityRegistrationRequest.status.in_(
                [
                    RegistrationRequestStatus.PENDING_REVIEW.value,
                    RegistrationRequestStatus.PENDING_CONTRACT.value,
                ]
            )
        )
    )
    total_users = await session.scalar(
        select(func.count())
        .select_from(User)
        .where(
            User.status.in_(
                [
                    UserStatus.ACTIVE,
                    UserStatus.UNVERIFIED,
                    UserStatus.LOCKED,
                ]
            )
        )
    )
    platform_admins = await session.scalar(
        select(func.count(func.distinct(User.id)))
        .select_from(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(Role.name == RoleName.PLATFORM_ADMIN.value)
        .where(User.is_active.is_(True))
        .where(User.status == UserStatus.ACTIVE)
    )

    activity_result = await session.execute(
        select(AuditLog)
        .options(selectinload(AuditLog.user), selectinload(AuditLog.university))
        .where(AuditLog.action.in_(PLATFORM_RECENT_ACTIVITY_ACTIONS))
        .order_by(AuditLog.timestamp.desc(), AuditLog.id.desc())
        .limit(_RECENT_ACTIVITY_LIMIT)
    )
    activity_records = activity_result.scalars().all()

    request_ids = [
        record.target_id
        for record in activity_records
        if record.target_entity == 'UniversityRegistrationRequest' and record.target_id is not None
    ]
    request_names = await _request_name_map(session, request_ids)

    recent_activity: list[RecentActivityItem] = []
    for record in activity_records:
        details = record.details if isinstance(record.details, dict) else {}
        request_id = _request_id(record, details)
        request_name, request_acronym = request_names.get(request_id, (None, None))
        detail_university_name = details.get('universityName')
        recent_activity.append(
            RecentActivityItem(
                id=record.id,
                action=record.action,
                title=_title(record, request_names=request_names, details=details),
                occurred_at=record.timestamp,
                actor_name=_actor_name(record),
                target_entity=record.target_entity,
                target_id=record.target_id,
                university_name=(
                    record.university.name
                    if record.university
                    else request_name
                    or (detail_university_name if isinstance(detail_university_name, str) else None)
                ),
                university_acronym=(
                    record.university.acronym if record.university else request_acronym
                ),
                request_id=request_id,
                details=details or None,
            )
        )

    return SuperAdminDashboardSummary(
        totals=DashboardTotals(
            total_universities=total_universities or 0,
            pending_registrations=pending_registrations or 0,
            total_users=total_users or 0,
            platform_admins=platform_admins or 0,
        ),
        recent_activity=recent_activity,
    )


async def get_super_admin_university_growth(
    session: AsyncSession,
    *,
    window_months: int,
) -> UniversityGrowthResponse:
    normalized_window = 12 if window_months == 12 else 6
    current_month_start = _month_start(now())
    range_start = _add_months(current_month_start, -(normalized_window - 1))
    range_end = _add_months(current_month_start, 1)

    month_starts = [_add_months(range_start, index) for index in range(normalized_window)]
    bucket_counts = {_month_key(month_start): 0 for month_start in month_starts}

    created_at_result = await session.execute(
        select(UniversityRegistrationRequest.created_at).where(
            UniversityRegistrationRequest.created_at >= range_start,
            UniversityRegistrationRequest.created_at < range_end,
        )
    )
    for created_at in created_at_result.scalars().all():
        if created_at is None:
            continue
        localized = ensure_timezone(created_at)
        key = _month_key(localized)
        if key in bucket_counts:
            bucket_counts[key] += 1

    return UniversityGrowthResponse(
        window_months=normalized_window,
        points=[
            UniversityGrowthPoint(
                month_key=_month_key(month_start),
                label=month_start.strftime('%b'),
                registrations=bucket_counts[_month_key(month_start)],
            )
            for month_start in month_starts
        ],
    )
