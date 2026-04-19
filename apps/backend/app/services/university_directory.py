from __future__ import annotations

import logging
from datetime import timedelta
from uuid import uuid4

from fastapi import status
from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.identifiers import derive_username_from_acronym_school_id
from app.core.timezone import ensure_timezone, now
from app.models.audit_log import AuditLog
from app.models.department import Department
from app.models.role import Role, RoleName
from app.models.university import (
    RegistrationRequestStatus,
    University,
    UniversityRegistrationRequest,
)
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.models.verification_token import VerificationIntent, VerificationToken
from app.schemas.super_admin_university_directory import (
    UniversityAdminAccount,
    UniversityDirectoryDetail,
    UniversityDirectoryListItem,
    UniversityDirectoryListResponse,
    UniversityDirectoryPrimaryAdmin,
    UniversityDirectorySummary,
    UniversityDirectoryUniversityInfo,
    UniversityOnboardingChecklist,
)
from app.services.account_activation import (
    PASSWORD_HELPER,
    AccountActivationError,
    validate_password,
    validate_pin,
)
from app.services.auth.rbac import fetch_role_names
from app.services.auth.session_store import AuthSessionStore
from app.services.queue import (
    EmailEnqueueError,
    enqueue_university_admin_invitation_email,
)

logger = logging.getLogger(__name__)

INVITE_TTL_HOURS = 72
PLACEHOLDER_PASSWORD = 'PendingInvite!1'
NON_ADMIN_ROLES = {
    RoleName.STUDENT.value,
    RoleName.FACULTY.value,
    RoleName.DEPARTMENT_HEAD.value,
}


class UniversityDirectoryError(Exception):
    def __init__(self, *, code: str, message: str, status_code: int) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


def _full_name(user: User | None) -> str | None:
    if user is None:
        return None
    return ' '.join(part for part in [user.first_name, user.last_name] if part).strip() or None


def _registrant_name(record: UniversityRegistrationRequest | None) -> str | None:
    if record is None:
        return None
    return (
        ' '.join(
            part for part in [record.registrant_first_name, record.registrant_last_name] if part
        ).strip()
        or None
    )


def _build_address(university: University) -> str:
    parts = [
        university.street,
        university.city,
        university.province,
        university.country,
        university.postal_code,
    ]
    return ', '.join(part for part in parts if isinstance(part, str) and part.strip())


def _build_invitation_link(token: VerificationToken) -> str:
    return settings.university_admin_invitation_url_template.format(token=token.id)


async def ensure_super_admin_only(
    session: AsyncSession,
    *,
    user_id: int,
) -> None:
    roles = await fetch_role_names(session, user_id)
    if RoleName.PLATFORM_ADMIN not in roles:
        raise UniversityDirectoryError(
            code='FORBIDDEN',
            message='You are not allowed to perform this action.',
            status_code=status.HTTP_403_FORBIDDEN,
        )


async def _get_university_for_update(session: AsyncSession, university_id: int) -> University:
    result = await session.execute(
        select(University).where(University.id == university_id).with_for_update(nowait=False)
    )
    university = result.scalars().first()
    if university is None:
        raise UniversityDirectoryError(
            code='UNIVERSITY_NOT_FOUND',
            message='University not found.',
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return university


async def _get_university(session: AsyncSession, university_id: int) -> University:
    university = await session.get(University, university_id)
    if university is None:
        raise UniversityDirectoryError(
            code='UNIVERSITY_NOT_FOUND',
            message='University not found.',
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return university


async def _get_university_admin_role(session: AsyncSession) -> Role:
    result = await session.execute(select(Role).where(Role.name == RoleName.UNIVERSITY_ADMIN.value))
    role = result.scalars().first()
    if role is None:
        raise UniversityDirectoryError(
            code='ROLE_MISSING',
            message='Required role configuration missing.',
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    return role


async def _get_directory_admin_user(
    session: AsyncSession,
    *,
    university_id: int,
    admin_user_id: int,
    for_update: bool = False,
) -> User:
    stmt = (
        select(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(User.id == admin_user_id, User.university_id == university_id)
        .where(Role.name == RoleName.UNIVERSITY_ADMIN.value)
    )
    if for_update:
        stmt = stmt.with_for_update(nowait=False)
    result = await session.execute(stmt)
    user = result.scalars().first()
    if user is None:
        raise UniversityDirectoryError(
            code='UNIVERSITY_ADMIN_NOT_FOUND',
            message='University admin not found for this university.',
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return user


async def _invalidate_unused_invitation_tokens(
    session: AsyncSession,
    *,
    user_id: int,
    exclude_token_id: str | None = None,
) -> None:
    result = await session.execute(
        select(VerificationToken).where(
            VerificationToken.intent == VerificationIntent.UNIVERSITY_ADMIN_INVITATION,
            VerificationToken.user_id == user_id,
            VerificationToken.used_at.is_(None),
        )
    )
    timestamp = now()
    for token in result.scalars().all():
        if token.id == exclude_token_id:
            continue
        token.used_at = timestamp


async def _ensure_unique_email(
    session: AsyncSession,
    *,
    email: str,
    exclude_user_id: int | None = None,
) -> None:
    normalized = email.strip().lower()
    stmt = select(User.id).where(func.lower(User.email) == normalized)
    if exclude_user_id is not None:
        stmt = stmt.where(User.id != exclude_user_id)
    result = await session.execute(stmt.limit(1))
    if result.scalar_one_or_none() is not None:
        raise UniversityDirectoryError(
            code='EMAIL_TAKEN',
            message='This email is already in use.',
            status_code=status.HTTP_409_CONFLICT,
        )


async def _generate_school_id_and_username(
    session: AsyncSession,
    *,
    university: University,
) -> tuple[str, str]:
    base = f'{university.acronym or "UNI"}-ADM'
    for sequence in range(1, 1000):
        school_id = f'{base}-{sequence:04d}'[:100]
        username = derive_username_from_acronym_school_id(university.acronym, school_id)[:50]
        existing = await session.execute(
            select(User.id)
            .where(User.university_id == university.id)
            .where(or_(User.school_id == school_id, User.username == username))
            .limit(1)
        )
        if existing.scalar_one_or_none() is None:
            return school_id, username
    raise UniversityDirectoryError(
        code='USER_IDENTIFIER_GENERATION_FAILED',
        message='Unable to generate a unique school ID for the invited admin.',
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


async def _create_invitation_token(
    session: AsyncSession,
    *,
    user: User,
    university: University,
) -> VerificationToken:
    timestamp = now()
    await _invalidate_unused_invitation_tokens(session, user_id=user.id)
    token = VerificationToken(
        user_id=user.id,
        university_id=university.id,
        intent=VerificationIntent.UNIVERSITY_ADMIN_INVITATION,
        jti=str(uuid4()),
        expires_at=timestamp + timedelta(hours=INVITE_TTL_HOURS),
        metadata_json={'invitedAdminUserId': user.id, 'universityId': university.id},
    )
    session.add(token)
    await session.flush()
    return token


async def _send_invitation_email(
    *,
    user: User,
    university: University,
    token: VerificationToken,
    request_trace_id: str | None,
) -> None:
    full_name = _full_name(user) or user.email or 'University admin'
    enqueue_university_admin_invitation_email(
        recipient_email=user.email or '',
        admin_name=full_name,
        university_name=university.name,
        invitation_link=_build_invitation_link(token),
        request_id=request_trace_id,
    )


async def _resolve_primary_admin(
    session: AsyncSession,
    *,
    university: University,
) -> UniversityDirectoryPrimaryAdmin:
    if university.university_registration_requests_id:
        record = await session.get(
            UniversityRegistrationRequest,
            university.university_registration_requests_id,
        )
    else:
        record = None

    if record is not None:
        return UniversityDirectoryPrimaryAdmin(
            fullName=_registrant_name(record) or university.name,
            email=record.registrant_email or None,
        )

    result = await session.execute(
        select(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(
            User.university_id == university.id,
            Role.name == RoleName.UNIVERSITY_ADMIN.value,
        )
        .order_by(case((User.status == UserStatus.ACTIVE, 0), else_=1), User.id.asc())
        .limit(1)
    )
    admin = result.scalars().first()
    return UniversityDirectoryPrimaryAdmin(
        fullName=_full_name(admin) or university.name,
        email=admin.email if admin else None,
    )


async def _resolve_university_phone(
    session: AsyncSession,
    *,
    university: University,
) -> str | None:
    if not university.university_registration_requests_id:
        return None
    record = await session.get(
        UniversityRegistrationRequest,
        university.university_registration_requests_id,
    )
    if record is None:
        return None
    return record.registrant_phone


async def _backfill_inactive_universities_from_approved_requests(
    session: AsyncSession,
) -> None:
    missing_requests = (
        (
            await session.execute(
                select(UniversityRegistrationRequest)
                .outerjoin(
                    University,
                    University.university_registration_requests_id
                    == UniversityRegistrationRequest.id,
                )
                .where(
                    UniversityRegistrationRequest.status
                    == RegistrationRequestStatus.APPROVED.value,
                    UniversityRegistrationRequest.activation_completed_at.is_(None),
                    University.id.is_(None),
                )
                .order_by(UniversityRegistrationRequest.id.asc())
            )
        )
        .scalars()
        .all()
    )
    if not missing_requests:
        return

    for request in missing_requests:
        session.add(
            University(
                university_registration_requests_id=request.id,
                name=request.university_name,
                acronym=request.acronym,
                street=request.street,
                city=request.city,
                province=request.province,
                country=request.country,
                postal_code=request.postal_code,
                official_website=request.official_website,
                status='inactive',
                activated_at=None,
            )
        )
    await session.commit()


async def list_directory_universities(
    session: AsyncSession,
    *,
    search: str | None = None,
    status_filter: str | None = None,
    page: int = 1,
    page_size: int = 25,
) -> UniversityDirectoryListResponse:
    await _backfill_inactive_universities_from_approved_requests(session)

    allowed_statuses = {'active', 'inactive'}
    conditions = [University.status.in_(tuple(sorted(allowed_statuses)))]

    if status_filter in allowed_statuses:
        conditions.append(University.status == status_filter)

    if search:
        term = f'%{search.strip().lower()}%'
        conditions.append(
            or_(
                func.lower(University.name).like(term),
                func.lower(University.acronym).like(term),
            )
        )

    base_stmt = select(University).where(*conditions)
    count_stmt = select(func.count()).select_from(University).where(*conditions)
    total = await session.scalar(count_stmt) or 0

    summary_row = (
        await session.execute(
            select(
                func.count().label('total'),
                func.sum(case((University.status == 'active', 1), else_=0)).label('active'),
                func.sum(case((University.status == 'inactive', 1), else_=0)).label('inactive'),
            ).where(University.status.in_(tuple(sorted(allowed_statuses))))
        )
    ).one()

    result = await session.execute(
        base_stmt.order_by(
            case((University.activated_at.is_(None), 1), else_=0).asc(),
            University.activated_at.desc(),
            University.name.asc(),
            University.id.asc(),
        )
        .limit(page_size)
        .offset((page - 1) * page_size)
    )
    universities = result.scalars().all()

    items: list[UniversityDirectoryListItem] = []
    for university in universities:
        items.append(
            UniversityDirectoryListItem(
                id=university.id,
                name=university.name,
                acronym=university.acronym,
                universityType=None,
                onboardedAt=ensure_timezone(university.activated_at)
                if university.activated_at
                else None,
                status=university.status,
                primaryAdmin=await _resolve_primary_admin(session, university=university),
            )
        )

    return UniversityDirectoryListResponse(
        items=items,
        page=page,
        pageSize=page_size,
        total=total,
        summary=UniversityDirectorySummary(
            total=int(summary_row.total or 0),
            active=int(summary_row.active or 0),
            inactive=int(summary_row.inactive or 0),
        ),
    )


async def _load_admin_accounts(
    session: AsyncSession,
    *,
    university_id: int,
) -> list[UniversityAdminAccount]:
    result = await session.execute(
        select(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(
            User.university_id == university_id,
            Role.name == RoleName.UNIVERSITY_ADMIN.value,
        )
        .order_by(
            case((User.status == UserStatus.ACTIVE, 0), else_=1),
            User.last_name.asc(),
            User.first_name.asc(),
            User.id.asc(),
        )
    )
    return [
        UniversityAdminAccount(
            id=user.id,
            fullName=_full_name(user) or user.username,
            email=user.email,
            status=user.status.value if hasattr(user.status, 'value') else str(user.status),
        )
        for user in result.scalars().all()
    ]


async def _compute_onboarding(
    session: AsyncSession,
    *,
    university: University,
    admin_accounts: list[UniversityAdminAccount],
) -> UniversityOnboardingChecklist:
    department_count = await session.scalar(
        select(func.count())
        .select_from(Department)
        .where(Department.university_id == university.id)
    )
    non_admin_user_count = await session.scalar(
        select(func.count(func.distinct(User.id)))
        .select_from(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(User.university_id == university.id)
        .where(Role.name.in_(tuple(sorted(NON_ADMIN_ROLES))))
    )

    account_activated = university.activated_at is not None and university.status == 'active'
    has_university_admin = len(admin_accounts) > 0
    has_departments = int(department_count or 0) > 0
    has_non_admin_users = int(non_admin_user_count or 0) > 0

    return UniversityOnboardingChecklist(
        accountActivated=account_activated,
        hasUniversityAdmin=has_university_admin,
        hasDepartments=has_departments,
        hasNonAdminUsers=has_non_admin_users,
        complete=(
            account_activated and has_university_admin and has_departments and has_non_admin_users
        ),
    )


async def get_directory_university_detail(
    session: AsyncSession,
    *,
    university_id: int,
) -> UniversityDirectoryDetail:
    university = await _get_university(session, university_id)
    primary_admin = await _resolve_primary_admin(session, university=university)
    university_phone = await _resolve_university_phone(session, university=university)
    admin_accounts = await _load_admin_accounts(session, university_id=university.id)
    onboarding = await _compute_onboarding(
        session,
        university=university,
        admin_accounts=admin_accounts,
    )
    return UniversityDirectoryDetail(
        university=UniversityDirectoryUniversityInfo(
            id=university.id,
            name=university.name,
            acronym=university.acronym,
            universityType=None,
            address=_build_address(university),
            phone=university_phone,
            website=university.official_website,
            status=university.status,
            onboardedAt=ensure_timezone(university.activated_at)
            if university.activated_at
            else None,
            primaryAdmin=primary_admin,
        ),
        adminAccounts=admin_accounts,
        onboarding=onboarding,
    )


async def invite_university_admin(
    session: AsyncSession,
    *,
    university_id: int,
    first_name: str,
    last_name: str,
    email: str,
    actor_user_id: int,
    ip_address: str,
    request_trace_id: str | None = None,
) -> dict[str, str]:
    university = await _get_university_for_update(session, university_id)
    await _ensure_unique_email(session, email=email)
    school_id, username = await _generate_school_id_and_username(session, university=university)
    role = await _get_university_admin_role(session)
    user = User(
        university_id=university.id,
        school_id=school_id,
        first_name=first_name.strip(),
        last_name=last_name.strip(),
        username=username,
        email=email.strip().lower(),
        hashed_password=PASSWORD_HELPER.hash(f'{PLACEHOLDER_PASSWORD}-{uuid4()}'),
        pin_hash=None,
        is_active=False,
        is_verified=False,
        status=UserStatus.UNVERIFIED,
        token_version=1,
    )
    session.add(user)
    await session.flush()
    session.add(UserRole(user_id=user.id, role_id=role.id))
    token = await _create_invitation_token(session, user=user, university=university)

    audit_action = 'UNIVERSITY_ADMIN_INVITED'
    audit_details: dict[str, object] | None = {
        'invitedUserId': user.id,
        'email': user.email,
    }
    if request_trace_id:
        audit_details['requestId'] = request_trace_id

    try:
        await _send_invitation_email(
            user=user,
            university=university,
            token=token,
            request_trace_id=request_trace_id,
        )
    except EmailEnqueueError as exc:
        audit_action = 'UNIVERSITY_ADMIN_INVITE_FAILED'
        audit_details = {'email': user.email, 'reason': str(exc)}
        if request_trace_id:
            audit_details['requestId'] = request_trace_id
        logger.warning(
            'university_directory.invite_enqueue_failed',
            extra={
                'user_id': user.id,
                'university_id': university.id,
                'reason': str(exc),
            },
        )

    session.add(
        AuditLog(
            action=audit_action,
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            university_id=university.id,
            target_entity='User',
            target_id=user.id,
            details=audit_details,
        )
    )
    await session.commit()
    return {'status': user.status.value}


async def update_university_admin_status(
    session: AsyncSession,
    *,
    university_id: int,
    admin_user_id: int,
    activate: bool,
    actor_user_id: int,
    ip_address: str,
    session_store: AuthSessionStore,
) -> dict[str, str]:
    user = await _get_directory_admin_user(
        session,
        university_id=university_id,
        admin_user_id=admin_user_id,
        for_update=True,
    )
    if activate:
        if user.status != UserStatus.INACTIVE:
            raise UniversityDirectoryError(
                code='INVALID_STATUS_TRANSITION',
                message='Only inactive university admins can be reactivated.',
                status_code=status.HTTP_409_CONFLICT,
            )
        user.status = UserStatus.ACTIVE
        user.is_active = True
        action = 'UNIVERSITY_ADMIN_REACTIVATED'
    else:
        if user.status not in {UserStatus.ACTIVE, UserStatus.UNVERIFIED}:
            raise UniversityDirectoryError(
                code='INVALID_STATUS_TRANSITION',
                message='Only active or unverified university admins can be deactivated.',
                status_code=status.HTTP_409_CONFLICT,
            )
        user.status = UserStatus.INACTIVE
        user.is_active = False
        action = 'UNIVERSITY_ADMIN_DEACTIVATED'

    session.add(user)
    session.add(
        AuditLog(
            action=action,
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            university_id=university_id,
            target_entity='User',
            target_id=user.id,
            details={'status': user.status.value},
        )
    )
    await session.commit()
    await session_store.clear_user_sessions(user.id)
    return {'status': user.status.value}


async def resend_university_admin_invitation(
    session: AsyncSession,
    *,
    university_id: int,
    admin_user_id: int,
    actor_user_id: int,
    ip_address: str,
    request_trace_id: str | None = None,
) -> dict[str, str]:
    university = await _get_university(session, university_id)
    user = await _get_directory_admin_user(
        session,
        university_id=university_id,
        admin_user_id=admin_user_id,
        for_update=True,
    )
    if user.status != UserStatus.UNVERIFIED or user.is_active or user.is_verified:
        raise UniversityDirectoryError(
            code='INVALID_STATUS_TRANSITION',
            message='Verification email can only be resent for unverified university admins.',
            status_code=status.HTTP_409_CONFLICT,
        )

    token = await _create_invitation_token(session, user=user, university=university)
    audit_action = 'UNIVERSITY_ADMIN_INVITATION_RESENT'
    audit_details: dict[str, object] | None = {
        'email': user.email,
        'invitedUserId': user.id,
    }
    if request_trace_id:
        audit_details['requestId'] = request_trace_id

    try:
        await _send_invitation_email(
            user=user,
            university=university,
            token=token,
            request_trace_id=request_trace_id,
        )
    except EmailEnqueueError as exc:
        audit_action = 'UNIVERSITY_ADMIN_INVITATION_RESEND_FAILED'
        audit_details = {
            'email': user.email,
            'reason': str(exc),
            'invitedUserId': user.id,
        }
        if request_trace_id:
            audit_details['requestId'] = request_trace_id
        logger.warning(
            'university_directory.invite_resend_enqueue_failed',
            extra={
                'user_id': user.id,
                'university_id': university.id,
                'reason': str(exc),
            },
        )

    session.add(
        AuditLog(
            action=audit_action,
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            university_id=university.id,
            target_entity='User',
            target_id=user.id,
            details=audit_details,
        )
    )
    await session.commit()
    return {'status': user.status.value}


async def update_university_status(
    session: AsyncSession,
    *,
    university_id: int,
    activate: bool,
    actor_user_id: int,
    ip_address: str,
    session_store: AuthSessionStore,
) -> dict[str, str]:
    university = await _get_university_for_update(session, university_id)
    next_status = 'active' if activate else 'inactive'
    if university.status == next_status:
        raise UniversityDirectoryError(
            code='INVALID_STATUS_TRANSITION',
            message='University already has the requested status.',
            status_code=status.HTTP_409_CONFLICT,
        )
    university.status = next_status
    session.add(university)
    session.add(
        AuditLog(
            action='UNIVERSITY_REACTIVATED' if activate else 'UNIVERSITY_DEACTIVATED',
            ip_address=ip_address,
            actor_user_id=actor_user_id,
            university_id=university.id,
            target_entity='University',
            target_id=university.id,
            details={'status': next_status},
        )
    )
    await session.commit()

    if not activate:
        result = await session.execute(select(User.id).where(User.university_id == university.id))
        for user_id in result.scalars().all():
            await session_store.clear_user_sessions(user_id)

    return {'status': university.status}


async def bulk_deactivate_universities(
    session: AsyncSession,
    *,
    university_ids: list[int],
    actor_user_id: int,
    ip_address: str,
    session_store: AuthSessionStore,
) -> dict[str, object]:
    normalized_ids = sorted(
        {university_id for university_id in university_ids if university_id > 0}
    )
    if not normalized_ids:
        raise UniversityDirectoryError(
            code='BULK_DEACTIVATE_EMPTY',
            message='Select at least one university to archive.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    universities = (
        (
            await session.execute(
                select(University)
                .where(University.id.in_(normalized_ids))
                .with_for_update(nowait=False)
            )
        )
        .scalars()
        .all()
    )
    universities_by_id = {university.id: university for university in universities}

    updated: list[int] = []
    skipped: list[dict[str, str | int]] = []

    for university_id in normalized_ids:
        university = universities_by_id.get(university_id)
        if university is None:
            skipped.append({'id': university_id, 'reason': 'not_found'})
            continue
        if university.status != 'active':
            skipped.append({'id': university_id, 'reason': 'already_inactive'})
            continue

        university.status = 'inactive'
        session.add(university)
        updated.append(university.id)
        session.add(
            AuditLog(
                action='UNIVERSITY_DEACTIVATED',
                ip_address=ip_address,
                actor_user_id=actor_user_id,
                university_id=university.id,
                target_entity='University',
                target_id=university.id,
                details={'status': 'inactive', 'bulk': True},
            )
        )

    await session.commit()

    if updated:
        user_ids = (
            (await session.execute(select(User.id).where(User.university_id.in_(updated))))
            .scalars()
            .all()
        )
        for user_id in user_ids:
            await session_store.clear_user_sessions(user_id)

    return {'updated': updated, 'skipped': skipped}


async def get_university_admin_invitation_status(
    session: AsyncSession,
    *,
    token_id: str,
) -> dict[str, object]:
    token = await session.get(VerificationToken, token_id)
    if token is None or token.intent != VerificationIntent.UNIVERSITY_ADMIN_INVITATION:
        raise UniversityDirectoryError(
            code='INVITATION_INVALID',
            message='This invitation link is invalid.',
            status_code=status.HTTP_404_NOT_FOUND,
        )
    user = await session.get(User, token.user_id)
    university = await session.get(University, token.university_id)
    if user is None or university is None:
        raise UniversityDirectoryError(
            code='INVITATION_INVALID',
            message='This invitation link is invalid.',
            status_code=status.HTTP_404_NOT_FOUND,
        )
    if token.used_at is not None:
        state = 'used'
    elif ensure_timezone(token.expires_at) <= ensure_timezone(now()):
        state = 'expired'
    else:
        state = 'valid'
    return {
        'state': state,
        'universityId': university.id,
        'universityName': university.name,
        'adminName': _full_name(user) or user.username,
        'adminEmail': user.email,
        'expiresAt': ensure_timezone(token.expires_at),
    }


async def complete_university_admin_invitation(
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
) -> dict[str, object]:
    if password != password_confirmation:
        raise UniversityDirectoryError(
            code='PASSWORD_CONFIRMATION_MISMATCH',
            message='Password confirmation does not match.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if pin != pin_confirmation:
        raise UniversityDirectoryError(
            code='PIN_CONFIRMATION_MISMATCH',
            message='PIN confirmation does not match.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    try:
        validate_password(password)
        validate_pin(pin)
    except AccountActivationError as exc:
        raise UniversityDirectoryError(
            code=exc.code,
            message=exc.message,
            status_code=exc.status_code,
        ) from exc

    token = await session.get(VerificationToken, token_id)
    if token is None or token.intent != VerificationIntent.UNIVERSITY_ADMIN_INVITATION:
        raise UniversityDirectoryError(
            code='INVITATION_INVALID',
            message='This invitation link is invalid.',
            status_code=status.HTTP_404_NOT_FOUND,
        )
    if token.used_at is not None:
        raise UniversityDirectoryError(
            code='INVITATION_USED',
            message='This invitation link has already been used.',
            status_code=status.HTTP_410_GONE,
        )
    if ensure_timezone(token.expires_at) <= ensure_timezone(now()):
        raise UniversityDirectoryError(
            code='INVITATION_EXPIRED',
            message='This invitation link has expired.',
            status_code=status.HTTP_410_GONE,
        )
    if token.user_id is None or token.university_id is None:
        raise UniversityDirectoryError(
            code='INVITATION_INVALID',
            message='This invitation link is invalid.',
            status_code=status.HTTP_404_NOT_FOUND,
        )

    user = await _get_directory_admin_user(
        session,
        university_id=token.university_id,
        admin_user_id=token.user_id,
        for_update=True,
    )
    if user.status == UserStatus.ACTIVE and user.is_active and user.is_verified:
        raise UniversityDirectoryError(
            code='INVITATION_ALREADY_COMPLETED',
            message='This invitation has already been completed.',
            status_code=status.HTTP_409_CONFLICT,
        )
    university = await _get_university(session, token.university_id)
    if university.status == 'inactive':
        raise UniversityDirectoryError(
            code='UNIVERSITY_INACTIVE',
            message='This university is inactive and cannot accept invited admins.',
            status_code=status.HTTP_409_CONFLICT,
        )

    user.hashed_password = PASSWORD_HELPER.hash(password)
    user.pin_hash = PASSWORD_HELPER.hash(pin)
    user.is_active = True
    user.is_verified = True
    user.status = UserStatus.ACTIVE
    user.token_version += 1
    token.used_at = now()
    await _invalidate_unused_invitation_tokens(session, user_id=user.id, exclude_token_id=token.id)
    session.add_all([user, token])
    session.add(
        AuditLog(
            action='UNIVERSITY_ADMIN_INVITATION_COMPLETED',
            ip_address=ip_address,
            actor_user_id=user.id,
            university_id=university.id,
            target_entity='User',
            target_id=user.id,
            details={'requestId': request_trace_id} if request_trace_id else None,
        )
    )

    role_names = await fetch_role_names(session, user.id)
    session_issue = await session_store.issue_session(
        user_id=user.id,
        tenant_id=university.id,
        primary_role=RoleName.UNIVERSITY_ADMIN,
        role_names=role_names,
        remember_me=False,
        token_version=user.token_version,
    )
    await session.commit()
    return {
        'redirectPath': '/university-admin/dashboard',
        'tenantId': university.id,
        'sessionToken': session_issue.session_token,
        'refreshToken': session_issue.refresh_token,
        'accessExpiresAt': session_issue.access_expires_at,
        'refreshExpiresAt': session_issue.refresh_expires_at,
        'rememberMe': session_issue.remember_me,
    }
