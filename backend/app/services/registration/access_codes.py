from __future__ import annotations

import json
import math
import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import and_, case, func, literal, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.core.config import settings
from app.core.timezone import ensure_timezone, now
from app.models.audit_log import AuditLog
from app.models.registration_code import RegistrationCode, RegistrationCodeStatus
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.user import User
from app.schemas.access_codes import (
    AccessCodeAuditAction,
    AccessCodeAuditActorType,
    AccessCodeAuditLogEntry,
    AccessCodeAuditLogResponse,
    AccessCodeConfirmRequest,
    AccessCodeCreateRequest,
    AccessCodeDetail,
    AccessCodeListItem,
    AccessCodeListResponse,
    AccessCodePreviewRequest,
    AccessCodePreviewResponse,
    AccessCodeStatus,
    AccessCodeSummary,
    AccessCodeTab,
    AccessCodeUpdateRequest,
    PaginationMeta,
    UserSummary,
)
from app.services.auth.throttling import get_redis_client

MAX_USES_UNLIMITED = 2_147_483_647
RESTORE_WINDOW_DAYS = 7
DEFAULT_PAGE_SIZE = 25
MIN_PAGE_SIZE = 5
MAX_PAGE_SIZE = 100
ACCESS_CODE_TARGET_ENTITY = 'registration_code'
SYSTEM_EVENT_IP_ADDRESS = '0.0.0.0'
REVOKE_CONFIRMATION_PHRASE = 'Revoke Access Code'
ARCHIVE_CONFIRMATION_PHRASE = 'Archive Access Code'
RANDOM_TOKEN_LENGTH = 8
RANDOM_TOKEN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
PREVIEW_RESERVATION_KEY_PREFIX = 'registration:access-code:preview'

_UNIVERSITY_TOKEN_PATTERN = re.compile(r'[^A-Z0-9]+')
_ROLE_TOKEN_MAP: dict[str, str] = {
    RoleName.STUDENT.value: 'STU',
    RoleName.FACULTY.value: 'FAC',
    RoleName.DEPARTMENT_HEAD.value: 'DH',
}
_STATUS_RANK_MAP: dict[str, int] = {
    'active': 1,
    'used': 2,
    'expired': 3,
    'revoked': 4,
}
_AUDIT_ACTIONS: set[str] = {
    'ACCESS_CODE_CREATED',
    'ACCESS_CODE_UPDATED',
    'ACCESS_CODE_REVOKED',
    'ACCESS_CODE_ARCHIVED',
    'ACCESS_CODE_RESTORED',
    'ACCESS_CODE_REACTIVATED',
    'ACCESS_CODE_DELETED',
    'ACCESS_CODE_REDEEMED',
    'ACCESS_CODE_MAX_USAGE_REACHED',
    'ACCESS_CODE_EXPIRED',
}
_AUDIT_LOG_DEDUP_ACTIONS: set[str] = {
    'ACCESS_CODE_MAX_USAGE_REACHED',
    'ACCESS_CODE_EXPIRED',
    'ACCESS_CODE_DELETED',
}
_STATUS_SYNONYMS: dict[str, AccessCodeStatus] = {
    'active': 'active',
    'used': 'used',
    'expired': 'expired',
    'revoked': 'revoked',
    'inactive': 'revoked',
    'deactivated': 'revoked',
}
_ROLE_SYNONYMS: dict[str, RoleName] = {
    'student': RoleName.STUDENT,
    'students': RoleName.STUDENT,
    'stu': RoleName.STUDENT,
    'faculty': RoleName.FACULTY,
    'fac': RoleName.FACULTY,
    'department': RoleName.DEPARTMENT_HEAD,
    'department_head': RoleName.DEPARTMENT_HEAD,
    'departmenthead': RoleName.DEPARTMENT_HEAD,
    'head': RoleName.DEPARTMENT_HEAD,
    'dh': RoleName.DEPARTMENT_HEAD,
}


@dataclass(slots=True)
class AccessCodeListFilters:
    tab: AccessCodeTab
    role: str
    status: str
    include_archived: bool
    q: str | None
    page: int
    page_size: int


@dataclass(slots=True)
class AccessCodePagination:
    page: int
    page_size: int
    total_items: int

    @property
    def total_pages(self) -> int:
        if self.total_items <= 0:
            return 0
        return math.ceil(self.total_items / self.page_size)


class AccessCodeServiceError(RuntimeError):
    def __init__(
        self,
        *,
        status_code: int,
        code: str,
        message: str,
        meta: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.meta = meta


class AccessCodeNotFoundError(AccessCodeServiceError):
    def __init__(self) -> None:
        super().__init__(
            status_code=404,
            code='ACCESS_CODE_NOT_FOUND',
            message='Access code not found.',
        )


class AccessCodeConflictError(AccessCodeServiceError):
    def __init__(self) -> None:
        super().__init__(
            status_code=409,
            code='ACCESS_CODE_VERSION_CONFLICT',
            message='This access code was updated by another admin. Please refresh and try again.',
        )


class AccessCodeValidationError(AccessCodeServiceError):
    def __init__(
        self,
        *,
        code: str,
        message: str,
        status_code: int = 400,
        meta: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(status_code=status_code, code=code, message=message, meta=meta)


class AccessCodePreviewExpiredError(AccessCodeServiceError):
    def __init__(self) -> None:
        super().__init__(
            status_code=409,
            code='ACCESS_CODE_PREVIEW_EXPIRED',
            message='Access-code preview expired. Generate a new preview and confirm again.',
        )


def uses_limit_to_max_uses(uses_limit: int | None) -> int:
    return MAX_USES_UNLIMITED if uses_limit is None else uses_limit


def max_uses_to_uses_limit(max_uses: int) -> int | None:
    return None if max_uses >= MAX_USES_UNLIMITED else max_uses


def normalize_access_code_value(value: str) -> str:
    return (value or '').strip().upper()


def build_access_code_status(
    record: RegistrationCode, *, current_time: datetime | None = None
) -> AccessCodeStatus:
    current = current_time or now()
    if record.status != RegistrationCodeStatus.ACTIVE.value:
        return 'revoked'
    if record.expires_at is not None and ensure_timezone(record.expires_at) <= current:
        return 'expired'
    if record.max_uses < MAX_USES_UNLIMITED and record.current_uses >= record.max_uses:
        return 'used'
    return 'active'


def _status_sql(current_time: datetime):
    is_revoked = RegistrationCode.status != RegistrationCodeStatus.ACTIVE.value
    is_expired = and_(
        RegistrationCode.status == RegistrationCodeStatus.ACTIVE.value,
        RegistrationCode.expires_at.is_not(None),
        RegistrationCode.expires_at <= current_time,
    )
    is_used = and_(
        RegistrationCode.status == RegistrationCodeStatus.ACTIVE.value,
        RegistrationCode.max_uses < MAX_USES_UNLIMITED,
        RegistrationCode.current_uses >= RegistrationCode.max_uses,
    )
    return case(
        (is_revoked, literal('revoked')),
        (is_expired, literal('expired')),
        (is_used, literal('used')),
        else_=literal('active'),
    )


def _status_rank_sql(status_expression):
    return case(
        (status_expression == literal('active'), literal(_STATUS_RANK_MAP['active'])),
        (status_expression == literal('used'), literal(_STATUS_RANK_MAP['used'])),
        (status_expression == literal('expired'), literal(_STATUS_RANK_MAP['expired'])),
        else_=literal(_STATUS_RANK_MAP['revoked']),
    )


def _normalize_university_token(university: University) -> str:
    source = (university.acronym or university.name or '').strip().upper()
    normalized = _UNIVERSITY_TOKEN_PATTERN.sub('', source)
    if not normalized:
        return 'UNI'
    return normalized[:12]


def _build_user_full_name(user: User) -> str:
    full_name = f'{(user.first_name or "").strip()} {(user.last_name or "").strip()}'.strip()
    return full_name or user.username or 'Unknown User'


def _to_user_summary(user: User | None) -> UserSummary | None:
    if user is None:
        return None
    return UserSummary(id=user.id, full_name=_build_user_full_name(user))


def _to_actor_user_payload(user: User | None) -> dict[str, Any] | None:
    summary = _to_user_summary(user)
    if summary is None:
        return None
    return summary.model_dump(by_alias=True)


def _normalize_actor_ip(ip_address: str | None) -> str:
    normalized = (ip_address or '').strip()
    return normalized or SYSTEM_EVENT_IP_ADDRESS


def _default_audit_copy(action: str) -> tuple[str, str]:
    mapping: dict[str, tuple[str, str]] = {
        'ACCESS_CODE_CREATED': (
            'Access code created',
            'A new access code was generated.',
        ),
        'ACCESS_CODE_UPDATED': (
            'Access code updated',
            'Access code configuration was updated.',
        ),
        'ACCESS_CODE_REVOKED': (
            'Access code revoked',
            'The access code was revoked and is no longer redeemable.',
        ),
        'ACCESS_CODE_ARCHIVED': (
            'Access code archived',
            'The terminal access code was archived.',
        ),
        'ACCESS_CODE_RESTORED': (
            'Access code restored',
            'The archived access code was restored.',
        ),
        'ACCESS_CODE_REACTIVATED': (
            'Access code reactivated',
            'The access code was reactivated and is redeemable again.',
        ),
        'ACCESS_CODE_DELETED': (
            'Access code permanently deleted',
            'The archived access code exceeded the restore window and was permanently deleted.',
        ),
        'ACCESS_CODE_REDEEMED': (
            'Access code redeemed',
            'A user successfully activated their account using this access code.',
        ),
        'ACCESS_CODE_MAX_USAGE_REACHED': (
            'Access code max usage reached',
            'The access code reached its usage limit and became terminal.',
        ),
        'ACCESS_CODE_EXPIRED': (
            'Access code expired',
            'The access code reached its expiry time and became terminal.',
        ),
    }
    return mapping.get(action, ('Access code event', 'An access code event was recorded.'))


async def emit_access_code_audit_event(
    session: AsyncSession,
    *,
    code: RegistrationCode,
    action: AccessCodeAuditAction,
    actor_type: AccessCodeAuditActorType,
    actor_user: User | None = None,
    ip_address: str | None = None,
    title: str | None = None,
    description: str | None = None,
    details: dict[str, Any] | None = None,
    idempotent: bool = False,
) -> AuditLog | None:
    if idempotent:
        exists_stmt = (
            select(AuditLog.id)
            .where(
                AuditLog.target_entity == ACCESS_CODE_TARGET_ENTITY,
                AuditLog.target_id == code.id,
                AuditLog.action == action,
            )
            .limit(1)
        )
        existing_id = await session.scalar(exists_stmt)
        if existing_id is not None:
            return None

    resolved_title, resolved_description = _default_audit_copy(action)
    payload_title = (title or resolved_title).strip() or resolved_title
    payload_description = (description or resolved_description).strip() or resolved_description

    payload_details: dict[str, Any] = dict(details or {})
    payload_details['title'] = payload_title
    payload_details['description'] = payload_description
    payload_details['actorType'] = actor_type
    payload_details['actorUser'] = _to_actor_user_payload(actor_user)

    event = AuditLog(
        university_id=code.university_id,
        actor_user_id=actor_user.id if actor_user is not None else None,
        action=action,
        target_entity=ACCESS_CODE_TARGET_ENTITY,
        target_id=code.id,
        details=payload_details,
        ip_address=_normalize_actor_ip(ip_address),
    )
    session.add(event)
    await session.flush()
    return event


class _InMemoryAccessCodePreviewStore:
    def __init__(self) -> None:
        self._data: dict[str, str] = {}
        self._expires_at: dict[str, datetime] = {}

    def _purge_expired(self, key: str) -> None:
        expiry = self._expires_at.get(key)
        if expiry is None:
            return
        if expiry <= now():
            self._data.pop(key, None)
            self._expires_at.pop(key, None)

    async def setex(self, key: str, ttl_seconds: int, value: str) -> None:
        self._data[key] = value
        self._expires_at[key] = now() + timedelta(seconds=max(1, ttl_seconds))

    async def get(self, key: str) -> str | None:
        self._purge_expired(key)
        return self._data.get(key)

    async def delete(self, key: str) -> None:
        self._data.pop(key, None)
        self._expires_at.pop(key, None)


@dataclass(slots=True)
class AccessCodePreviewReservation:
    reservation_id: str
    university_id: int
    actor_user_id: int
    code_value: str
    role: str
    uses_limit: int | None
    expires_at: datetime | None
    created_at: datetime


_memory_access_code_preview_store = _InMemoryAccessCodePreviewStore()


class AccessCodesService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        if settings.redis_url and settings.redis_url.startswith('memory://'):
            self._preview_store: Any = _memory_access_code_preview_store
        else:
            self._preview_store = get_redis_client()

    def _requires_mysql_for_update(self) -> bool:
        try:
            bind = self.session.get_bind()
        except Exception:  # pragma: no cover - defensive
            return False
        return bind.dialect.name == 'mysql'

    async def _find_role(self, role_name: RoleName) -> Role:
        stmt = select(Role).where(Role.name == role_name.value).limit(1)
        role = await self.session.scalar(stmt)
        if role is None:
            raise AccessCodeValidationError(
                code='ACCESS_CODE_ROLE_INVALID',
                message='Invalid role selection for access code generation.',
            )
        return role

    def _generate_code_value(self, *, university: University, role_name: RoleName) -> str:
        university_token = _normalize_university_token(university)
        role_token = _ROLE_TOKEN_MAP[role_name.value]
        random_token = ''.join(
            secrets.choice(RANDOM_TOKEN_ALPHABET) for _ in range(RANDOM_TOKEN_LENGTH)
        )
        return f'{university_token}-{role_token}-{random_token}'

    @staticmethod
    def _preview_reservation_key(reservation_id: str) -> str:
        return f'{PREVIEW_RESERVATION_KEY_PREFIX}:{reservation_id}'

    @staticmethod
    def _preview_reservation_ttl_seconds() -> int:
        return max(60, settings.access_code_preview_ttl_seconds)

    @staticmethod
    def _serialize_preview_reservation(reservation: AccessCodePreviewReservation) -> str:
        payload: dict[str, Any] = {
            'reservationId': reservation.reservation_id,
            'universityId': reservation.university_id,
            'actorUserId': reservation.actor_user_id,
            'codeValue': reservation.code_value,
            'role': reservation.role,
            'usesLimit': reservation.uses_limit,
            'expiresAt': reservation.expires_at.isoformat() if reservation.expires_at else None,
            'createdAt': reservation.created_at.isoformat(),
        }
        return json.dumps(payload, separators=(',', ':'))

    @staticmethod
    def _deserialize_preview_reservation(value: str) -> AccessCodePreviewReservation | None:
        try:
            raw = json.loads(value)
        except json.JSONDecodeError:
            return None
        if not isinstance(raw, dict):
            return None
        try:
            reservation_id = str(raw['reservationId']).strip()
            code_value = normalize_access_code_value(str(raw['codeValue']))
            role = str(raw['role']).strip()
            uses_limit_raw = raw.get('usesLimit')
            expires_at_raw = raw.get('expiresAt')
            created_at_raw = raw.get('createdAt')
            if not reservation_id or not code_value or not role or not created_at_raw:
                return None
            uses_limit = int(uses_limit_raw) if uses_limit_raw is not None else None
            expires_at = (
                ensure_timezone(datetime.fromisoformat(str(expires_at_raw)))
                if expires_at_raw is not None
                else None
            )
            created_at = ensure_timezone(datetime.fromisoformat(str(created_at_raw)))
            return AccessCodePreviewReservation(
                reservation_id=reservation_id,
                university_id=int(raw['universityId']),
                actor_user_id=int(raw['actorUserId']),
                code_value=code_value,
                role=role,
                uses_limit=uses_limit,
                expires_at=expires_at,
                created_at=created_at,
            )
        except (KeyError, TypeError, ValueError):
            return None

    async def _store_preview_reservation(self, reservation: AccessCodePreviewReservation) -> None:
        await self._preview_store.setex(
            self._preview_reservation_key(reservation.reservation_id),
            self._preview_reservation_ttl_seconds(),
            self._serialize_preview_reservation(reservation),
        )

    async def _load_preview_reservation(
        self, reservation_id: str
    ) -> AccessCodePreviewReservation | None:
        raw = await self._preview_store.get(self._preview_reservation_key(reservation_id))
        if not isinstance(raw, str) or not raw.strip():
            return None
        return self._deserialize_preview_reservation(raw)

    async def _discard_preview_reservation(self, reservation_id: str) -> None:
        await self._preview_store.delete(self._preview_reservation_key(reservation_id))

    async def _reserve_unique_code_value(
        self,
        *,
        university: University,
        role_name: RoleName,
    ) -> str:
        for _ in range(20):
            code_value = self._generate_code_value(university=university, role_name=role_name)
            existing_stmt = (
                select(RegistrationCode.id)
                .where(RegistrationCode.code_value == code_value)
                .limit(1)
            )
            existing_id = await self.session.scalar(existing_stmt)
            if existing_id is None:
                return code_value
        raise AccessCodeValidationError(
            code='ACCESS_CODE_GENERATION_FAILED',
            message='Unable to generate a unique access code. Please try again.',
            status_code=409,
        )

    @staticmethod
    def _validate_create_payload(
        *,
        expires_at: datetime | None,
        current: datetime,
    ) -> None:
        if expires_at is not None and expires_at <= current:
            raise AccessCodeValidationError(
                code='ACCESS_CODE_EXPIRY_INVALID',
                message='Expiry date must be in the future.',
            )

    async def _emit_derived_status_events(self, code: RegistrationCode) -> None:
        derived_status = build_access_code_status(code)
        if derived_status == 'expired':
            await emit_access_code_audit_event(
                self.session,
                code=code,
                action='ACCESS_CODE_EXPIRED',
                actor_type='system',
                ip_address=SYSTEM_EVENT_IP_ADDRESS,
                idempotent=True,
            )
        if derived_status == 'used':
            await emit_access_code_audit_event(
                self.session,
                code=code,
                action='ACCESS_CODE_MAX_USAGE_REACHED',
                actor_type='system',
                ip_address=SYSTEM_EVENT_IP_ADDRESS,
                idempotent=True,
            )

    async def _purge_code_if_expired(self, code: RegistrationCode) -> bool:
        if code.deleted_at is not None:
            return True
        if code.archived_at is None or code.soft_delete_expires_at is None:
            return False
        if ensure_timezone(code.soft_delete_expires_at) > now():
            return False

        timestamp = now()
        code.deleted_at = timestamp
        code.archived_at = None
        code.archived_by_user_id = None
        code.soft_delete_expires_at = None
        code.updated_at = timestamp
        code.version += 1
        await emit_access_code_audit_event(
            self.session,
            code=code,
            action='ACCESS_CODE_DELETED',
            actor_type='system',
            ip_address=SYSTEM_EVENT_IP_ADDRESS,
            idempotent=True,
        )
        return True

    async def purge_expired_archived_codes(self, *, university_id: int) -> int:
        timestamp = now()
        stmt = select(RegistrationCode).where(
            RegistrationCode.university_id == university_id,
            RegistrationCode.archived_at.is_not(None),
            RegistrationCode.deleted_at.is_(None),
            RegistrationCode.soft_delete_expires_at.is_not(None),
            RegistrationCode.soft_delete_expires_at <= timestamp,
        )
        if self._requires_mysql_for_update():
            stmt = stmt.with_for_update()
        result = await self.session.execute(stmt)
        records = result.scalars().all()
        purged = 0
        for record in records:
            did_purge = await self._purge_code_if_expired(record)
            if did_purge:
                purged += 1
        return purged

    def _parse_search_tokens(self, q: str | None) -> list[str]:
        if q is None:
            return []
        normalized = q.strip().lower()
        if not normalized:
            return []
        return [token for token in normalized.split() if token]

    def _build_search_clauses(self, *, tokens: list[str], status_expression):
        clauses = []
        for token in tokens:
            token_conditions = [
                func.lower(RegistrationCode.code_value).like(f'%{token}%'),
            ]
            maybe_role = _ROLE_SYNONYMS.get(token)
            if maybe_role is not None:
                token_conditions.append(Role.name == maybe_role.value)
            maybe_status = _STATUS_SYNONYMS.get(token)
            if maybe_status is not None:
                token_conditions.append(status_expression == literal(maybe_status))
            clauses.append(or_(*token_conditions))
        return clauses

    def _to_list_item(
        self,
        *,
        record: RegistrationCode,
        role_name: str,
        derived_status: str,
    ) -> AccessCodeListItem:
        return AccessCodeListItem(
            id=record.id,
            code=record.code_value,
            role=role_name,  # type: ignore[arg-type]
            status=derived_status,  # type: ignore[arg-type]
            uses_current=record.current_uses,
            uses_limit=max_uses_to_uses_limit(record.max_uses),
            expires_at=record.expires_at,
            created_at=record.created_at,
            updated_at=record.updated_at,
            archived_at=record.archived_at,
            restore_until=record.soft_delete_expires_at,
            version=record.version,
        )

    def _to_detail(
        self,
        *,
        record: RegistrationCode,
        role_name: str,
        derived_status: str,
        created_by_user: User | None,
        updated_by_user: User | None,
    ) -> AccessCodeDetail:
        return AccessCodeDetail(
            **self._to_list_item(
                record=record, role_name=role_name, derived_status=derived_status
            ).model_dump(),
            created_by=_to_user_summary(created_by_user),
            updated_by=_to_user_summary(updated_by_user),
        )

    async def list_access_codes(
        self,
        *,
        university_id: int,
        filters: AccessCodeListFilters,
    ) -> AccessCodeListResponse:
        page = max(1, filters.page)
        page_size = max(MIN_PAGE_SIZE, min(filters.page_size, MAX_PAGE_SIZE))
        current = now()

        await self.purge_expired_archived_codes(university_id=university_id)
        await self.session.commit()

        derived_status = _status_sql(current)
        status_rank = _status_rank_sql(derived_status)
        normalized_status = (filters.status or 'all').strip().lower()

        where_clauses = [
            RegistrationCode.university_id == university_id,
            RegistrationCode.deleted_at.is_(None),
        ]
        if filters.tab == 'archived':
            where_clauses.append(RegistrationCode.archived_at.is_not(None))
        elif filters.tab == 'closed':
            where_clauses.append(RegistrationCode.archived_at.is_(None))
            where_clauses.append(derived_status != literal('active'))
        elif filters.tab == 'active':
            where_clauses.append(RegistrationCode.archived_at.is_(None))
            where_clauses.append(derived_status == literal('active'))
        else:
            if not (filters.include_archived and normalized_status == 'all'):
                where_clauses.append(RegistrationCode.archived_at.is_(None))

        normalized_role = (filters.role or 'all').strip().lower()
        if normalized_role != 'all':
            where_clauses.append(Role.name == normalized_role)

        if normalized_status != 'all':
            maybe_status = _STATUS_SYNONYMS.get(normalized_status)
            if maybe_status is None:
                raise AccessCodeValidationError(
                    code='ACCESS_CODE_FILTER_INVALID',
                    message='Invalid status filter.',
                )
            where_clauses.append(derived_status == literal(maybe_status))

        tokens = self._parse_search_tokens(filters.q)
        where_clauses.extend(
            self._build_search_clauses(tokens=tokens, status_expression=derived_status)
        )

        count_stmt = (
            select(func.count())
            .select_from(RegistrationCode)
            .join(Role, Role.id == RegistrationCode.role_id)
            .where(*where_clauses)
        )
        total_items = int(await self.session.scalar(count_stmt) or 0)

        stmt = (
            select(
                RegistrationCode,
                Role.name.label('role_name'),
                derived_status.label('derived_status'),
            )
            .join(Role, Role.id == RegistrationCode.role_id)
            .where(*where_clauses)
            .order_by(
                status_rank.asc(),
                RegistrationCode.created_at.desc(),
                RegistrationCode.id.desc(),
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        rows = (await self.session.execute(stmt)).all()

        for record, _, _ in rows:
            await self._emit_derived_status_events(record)
        if rows:
            await self.session.commit()

        items = [
            self._to_list_item(record=record, role_name=role_name, derived_status=derived)
            for record, role_name, derived in rows
        ]

        summary_where = [
            RegistrationCode.university_id == university_id,
            RegistrationCode.deleted_at.is_(None),
            RegistrationCode.archived_at.is_(None),
        ]
        summary_status = _status_sql(current)
        summary_stmt = (
            select(
                func.count().label('total_generated'),
                func.sum(case((summary_status == literal('active'), literal(1)), else_=literal(0))),
                func.sum(case((summary_status == literal('used'), literal(1)), else_=literal(0))),
                func.sum(
                    case((summary_status == literal('expired'), literal(1)), else_=literal(0))
                ),
                func.sum(
                    case((summary_status == literal('revoked'), literal(1)), else_=literal(0))
                ),
            )
            .select_from(RegistrationCode)
            .where(*summary_where)
        )
        summary_row = (await self.session.execute(summary_stmt)).one()
        summary = AccessCodeSummary(
            total_generated=int(summary_row[0] or 0),
            active=int(summary_row[1] or 0),
            used=int(summary_row[2] or 0),
            expired=int(summary_row[3] or 0),
            revoked=int(summary_row[4] or 0),
        )

        pagination = AccessCodePagination(
            page=page,
            page_size=page_size,
            total_items=total_items,
        )
        return AccessCodeListResponse(
            summary=summary,
            data=items,
            pagination=PaginationMeta(
                page=pagination.page,
                page_size=pagination.page_size,
                total_items=pagination.total_items,
                total_pages=pagination.total_pages,
            ),
        )

    async def get_access_code_detail(
        self,
        *,
        university_id: int,
        access_code_id: int,
        run_purge: bool = True,
    ) -> AccessCodeDetail:
        if run_purge:
            await self.purge_expired_archived_codes(university_id=university_id)
            await self.session.commit()

        created_alias = aliased(User)
        updated_alias = aliased(User)
        status_expression = _status_sql(now())
        stmt = (
            select(
                RegistrationCode,
                Role.name.label('role_name'),
                status_expression.label('derived_status'),
                created_alias,
                updated_alias,
            )
            .join(Role, Role.id == RegistrationCode.role_id)
            .outerjoin(created_alias, created_alias.id == RegistrationCode.created_by_user_id)
            .outerjoin(updated_alias, updated_alias.id == RegistrationCode.updated_by_user_id)
            .where(
                RegistrationCode.id == access_code_id,
                RegistrationCode.university_id == university_id,
                RegistrationCode.deleted_at.is_(None),
            )
            .limit(1)
        )
        row = (await self.session.execute(stmt)).first()
        if row is None:
            raise AccessCodeNotFoundError()

        record: RegistrationCode = row[0]
        if record.archived_at is not None and record.soft_delete_expires_at is not None:
            if ensure_timezone(record.soft_delete_expires_at) < now():
                await self._purge_code_if_expired(record)
                await self.session.commit()
                raise AccessCodeNotFoundError()

        await self._emit_derived_status_events(record)
        await self.session.commit()

        return self._to_detail(
            record=record,
            role_name=row[1],
            derived_status=row[2],
            created_by_user=row[3],
            updated_by_user=row[4],
        )

    async def create_access_code(
        self,
        *,
        university_id: int,
        actor_user: User,
        payload: AccessCodeCreateRequest,
        client_ip: str | None,
    ) -> AccessCodeDetail:
        role_name = RoleName(payload.role)
        role = await self._find_role(role_name)
        university = await self.session.get(University, university_id)
        if university is None:
            raise AccessCodeValidationError(
                code='ACCESS_CODE_TENANT_INVALID',
                message='University tenant was not found.',
                status_code=404,
            )

        current = now()
        expires_at = ensure_timezone(payload.expires_at) if payload.expires_at is not None else None
        self._validate_create_payload(expires_at=expires_at, current=current)

        code_value = await self._reserve_unique_code_value(
            university=university, role_name=role_name
        )
        created_code = RegistrationCode(
            university_id=university_id,
            role_id=role.id,
            code_value=code_value,
            max_uses=uses_limit_to_max_uses(payload.uses_limit),
            current_uses=0,
            status=RegistrationCodeStatus.ACTIVE.value,
            expires_at=expires_at,
            created_by_user_id=actor_user.id,
            updated_by_user_id=actor_user.id,
            updated_at=current,
            version=1,
        )
        self.session.add(created_code)
        await self.session.flush()
        await emit_access_code_audit_event(
            self.session,
            code=created_code,
            action='ACCESS_CODE_CREATED',
            actor_type='admin',
            actor_user=actor_user,
            ip_address=client_ip,
        )
        await self.session.commit()

        return await self.get_access_code_detail(
            university_id=university_id,
            access_code_id=created_code.id,
            run_purge=False,
        )

    async def create_access_code_preview(
        self,
        *,
        university_id: int,
        actor_user: User,
        payload: AccessCodePreviewRequest,
    ) -> AccessCodePreviewResponse:
        role_name = RoleName(payload.role)
        await self._find_role(role_name)
        university = await self.session.get(University, university_id)
        if university is None:
            raise AccessCodeValidationError(
                code='ACCESS_CODE_TENANT_INVALID',
                message='University tenant was not found.',
                status_code=404,
            )

        current = now()
        expires_at = ensure_timezone(payload.expires_at) if payload.expires_at is not None else None
        self._validate_create_payload(expires_at=expires_at, current=current)

        code_value = await self._reserve_unique_code_value(
            university=university, role_name=role_name
        )
        reservation_id = secrets.token_urlsafe(24)
        reservation = AccessCodePreviewReservation(
            reservation_id=reservation_id,
            university_id=university_id,
            actor_user_id=actor_user.id,
            code_value=code_value,
            role=role_name.value,
            uses_limit=payload.uses_limit,
            expires_at=expires_at,
            created_at=current,
        )
        await self._store_preview_reservation(reservation)
        return AccessCodePreviewResponse(
            reservation_id=reservation.reservation_id,
            code=reservation.code_value,
            role=reservation.role,  # type: ignore[arg-type]
            uses_limit=reservation.uses_limit,
            expires_at=reservation.expires_at,
            expires_in_seconds=self._preview_reservation_ttl_seconds(),
        )

    async def confirm_access_code_preview(
        self,
        *,
        university_id: int,
        actor_user: User,
        payload: AccessCodeConfirmRequest,
        client_ip: str | None,
    ) -> AccessCodeDetail:
        reservation_id = payload.reservation_id.strip()
        if not reservation_id:
            raise AccessCodePreviewExpiredError()

        reservation = await self._load_preview_reservation(reservation_id)
        if reservation is None:
            raise AccessCodePreviewExpiredError()
        if reservation.university_id != university_id or reservation.actor_user_id != actor_user.id:
            raise AccessCodePreviewExpiredError()

        role_name: RoleName
        try:
            role_name = RoleName(reservation.role)
        except ValueError as exc:  # pragma: no cover - defensive
            await self._discard_preview_reservation(reservation_id)
            raise AccessCodePreviewExpiredError() from exc

        role = await self._find_role(role_name)
        current = now()
        try:
            self._validate_create_payload(expires_at=reservation.expires_at, current=current)
        except AccessCodeValidationError:
            await self._discard_preview_reservation(reservation_id)
            raise

        existing_stmt = (
            select(RegistrationCode.id)
            .where(RegistrationCode.code_value == reservation.code_value)
            .limit(1)
        )
        existing_id = await self.session.scalar(existing_stmt)
        if existing_id is not None:
            await self._discard_preview_reservation(reservation_id)
            raise AccessCodeValidationError(
                code='ACCESS_CODE_GENERATION_FAILED',
                message='Reserved preview code is no longer available. Generate a new preview.',
                status_code=409,
            )

        created_code = RegistrationCode(
            university_id=university_id,
            role_id=role.id,
            code_value=reservation.code_value,
            max_uses=uses_limit_to_max_uses(reservation.uses_limit),
            current_uses=0,
            status=RegistrationCodeStatus.ACTIVE.value,
            expires_at=reservation.expires_at,
            created_by_user_id=actor_user.id,
            updated_by_user_id=actor_user.id,
            updated_at=current,
            version=1,
        )
        self.session.add(created_code)
        try:
            await self.session.flush()
        except IntegrityError as exc:
            await self.session.rollback()
            await self._discard_preview_reservation(reservation_id)
            raise AccessCodeValidationError(
                code='ACCESS_CODE_GENERATION_FAILED',
                message='Reserved preview code is no longer available. Generate a new preview.',
                status_code=409,
            ) from exc

        await emit_access_code_audit_event(
            self.session,
            code=created_code,
            action='ACCESS_CODE_CREATED',
            actor_type='admin',
            actor_user=actor_user,
            ip_address=client_ip,
        )
        await self.session.commit()
        await self._discard_preview_reservation(reservation_id)

        return await self.get_access_code_detail(
            university_id=university_id,
            access_code_id=created_code.id,
            run_purge=False,
        )

    async def discard_access_code_preview(
        self,
        *,
        university_id: int,
        actor_user: User,
        reservation_id: str,
    ) -> None:
        normalized_reservation_id = reservation_id.strip()
        if not normalized_reservation_id:
            return
        reservation = await self._load_preview_reservation(normalized_reservation_id)
        if reservation is None:
            return
        if reservation.university_id != university_id or reservation.actor_user_id != actor_user.id:
            return
        await self._discard_preview_reservation(normalized_reservation_id)

    async def _load_code_for_write(
        self, *, university_id: int, access_code_id: int
    ) -> RegistrationCode:
        stmt = select(RegistrationCode).where(
            RegistrationCode.id == access_code_id,
            RegistrationCode.university_id == university_id,
            RegistrationCode.deleted_at.is_(None),
        )
        if self._requires_mysql_for_update():
            stmt = stmt.with_for_update()
        code = await self.session.scalar(stmt)
        if code is None:
            raise AccessCodeNotFoundError()
        return code

    async def update_access_code(
        self,
        *,
        university_id: int,
        access_code_id: int,
        actor_user: User,
        payload: AccessCodeUpdateRequest,
        client_ip: str | None,
    ) -> AccessCodeDetail:
        current = now()
        code = await self._load_code_for_write(
            university_id=university_id, access_code_id=access_code_id
        )
        if code.version != payload.version:
            raise AccessCodeConflictError()
        if code.archived_at is not None:
            raise AccessCodeValidationError(
                code='ACCESS_CODE_ARCHIVED',
                message='Archived access codes cannot be modified.',
                status_code=409,
            )
        if build_access_code_status(code, current_time=current) != 'active':
            raise AccessCodeValidationError(
                code='ACCESS_CODE_TERMINAL',
                message='Only active access codes can be modified.',
                status_code=409,
            )

        uses_limit_provided = 'uses_limit' in payload.model_fields_set
        expires_at_provided = 'expires_at' in payload.model_fields_set
        if not uses_limit_provided and not expires_at_provided:
            raise AccessCodeValidationError(
                code='ACCESS_CODE_UPDATE_EMPTY',
                message='At least one update field must be provided.',
                status_code=422,
            )

        next_max_uses = code.max_uses
        if uses_limit_provided:
            next_max_uses = uses_limit_to_max_uses(payload.uses_limit)
            if next_max_uses < code.current_uses:
                raise AccessCodeValidationError(
                    code='ACCESS_CODE_LIMIT_INVALID',
                    message='Usage limit cannot be lower than current usage.',
                )

        next_expires_at = code.expires_at
        if expires_at_provided:
            next_expires_at = (
                ensure_timezone(payload.expires_at) if payload.expires_at is not None else None
            )
            if next_expires_at is not None and next_expires_at <= current:
                raise AccessCodeValidationError(
                    code='ACCESS_CODE_EXPIRY_INVALID',
                    message='Expiry date must be in the future.',
                )

        previous_limit = max_uses_to_uses_limit(code.max_uses)
        previous_expires_at = code.expires_at
        code.max_uses = next_max_uses
        code.expires_at = next_expires_at
        code.updated_by_user_id = actor_user.id
        code.updated_at = current
        code.version += 1
        await self._emit_derived_status_events(code)

        await emit_access_code_audit_event(
            self.session,
            code=code,
            action='ACCESS_CODE_UPDATED',
            actor_type='admin',
            actor_user=actor_user,
            ip_address=client_ip,
            details={
                'before': {
                    'usesLimit': previous_limit,
                    'expiresAt': (
                        ensure_timezone(previous_expires_at).isoformat()
                        if previous_expires_at is not None
                        else None
                    ),
                },
                'after': {
                    'usesLimit': max_uses_to_uses_limit(code.max_uses),
                    'expiresAt': (
                        ensure_timezone(code.expires_at).isoformat()
                        if code.expires_at is not None
                        else None
                    ),
                },
            },
        )
        await self.session.commit()

        return await self.get_access_code_detail(
            university_id=university_id,
            access_code_id=access_code_id,
            run_purge=False,
        )

    async def revoke_access_code(
        self,
        *,
        university_id: int,
        access_code_id: int,
        actor_user: User,
        version: int,
        client_ip: str | None,
    ) -> AccessCodeDetail:
        code = await self._load_code_for_write(
            university_id=university_id, access_code_id=access_code_id
        )
        if code.version != version:
            raise AccessCodeConflictError()
        if code.archived_at is not None:
            raise AccessCodeValidationError(
                code='ACCESS_CODE_ARCHIVED',
                message='Archived access codes cannot be revoked.',
                status_code=409,
            )
        if build_access_code_status(code) != 'active':
            raise AccessCodeValidationError(
                code='ACCESS_CODE_TERMINAL',
                message='Only active access codes can be revoked.',
                status_code=409,
            )

        code.status = RegistrationCodeStatus.INACTIVE.value
        code.updated_by_user_id = actor_user.id
        code.updated_at = now()
        code.version += 1

        await emit_access_code_audit_event(
            self.session,
            code=code,
            action='ACCESS_CODE_REVOKED',
            actor_type='admin',
            actor_user=actor_user,
            ip_address=client_ip,
        )
        await self.session.commit()

        return await self.get_access_code_detail(
            university_id=university_id,
            access_code_id=access_code_id,
            run_purge=False,
        )

    async def archive_access_code(
        self,
        *,
        university_id: int,
        access_code_id: int,
        actor_user: User,
        version: int,
        client_ip: str | None,
    ) -> None:
        timestamp = now()
        code = await self._load_code_for_write(
            university_id=university_id, access_code_id=access_code_id
        )
        if code.version != version:
            raise AccessCodeConflictError()
        if code.archived_at is not None:
            raise AccessCodeValidationError(
                code='ACCESS_CODE_ALREADY_ARCHIVED',
                message='Access code is already archived.',
                status_code=409,
            )
        if build_access_code_status(code, current_time=timestamp) == 'active':
            raise AccessCodeValidationError(
                code='ACCESS_CODE_NOT_TERMINAL',
                message='Only terminal access codes can be archived.',
                status_code=409,
            )

        code.archived_at = timestamp
        code.archived_by_user_id = actor_user.id
        code.soft_delete_expires_at = timestamp + timedelta(days=RESTORE_WINDOW_DAYS)
        code.updated_by_user_id = actor_user.id
        code.updated_at = timestamp
        code.version += 1

        await emit_access_code_audit_event(
            self.session,
            code=code,
            action='ACCESS_CODE_ARCHIVED',
            actor_type='admin',
            actor_user=actor_user,
            ip_address=client_ip,
            details={'restoreUntil': ensure_timezone(code.soft_delete_expires_at).isoformat()},
        )
        await self.session.commit()

    async def restore_access_code(
        self,
        *,
        university_id: int,
        access_code_id: int,
        actor_user: User,
        version: int,
        client_ip: str | None,
    ) -> AccessCodeDetail:
        timestamp = now()
        await self.purge_expired_archived_codes(university_id=university_id)
        code = await self._load_code_for_write(
            university_id=university_id, access_code_id=access_code_id
        )
        if code.version != version:
            raise AccessCodeConflictError()
        if code.archived_at is None:
            raise AccessCodeValidationError(
                code='ACCESS_CODE_NOT_ARCHIVED',
                message='Only archived access codes can be restored.',
                status_code=409,
            )
        if (
            code.soft_delete_expires_at is None
            or ensure_timezone(code.soft_delete_expires_at) < timestamp
        ):
            await self._purge_code_if_expired(code)
            await self.session.commit()
            raise AccessCodeNotFoundError()

        code.archived_at = None
        code.archived_by_user_id = None
        code.soft_delete_expires_at = None
        code.updated_by_user_id = actor_user.id
        code.updated_at = timestamp
        code.version += 1
        await self._emit_derived_status_events(code)

        await emit_access_code_audit_event(
            self.session,
            code=code,
            action='ACCESS_CODE_RESTORED',
            actor_type='admin',
            actor_user=actor_user,
            ip_address=client_ip,
        )
        await self.session.commit()

        return await self.get_access_code_detail(
            university_id=university_id,
            access_code_id=access_code_id,
            run_purge=False,
        )

    async def reactivate_access_code(
        self,
        *,
        university_id: int,
        access_code_id: int,
        actor_user: User,
        version: int,
        client_ip: str | None,
    ) -> AccessCodeDetail:
        timestamp = now()
        await self.purge_expired_archived_codes(university_id=university_id)
        code = await self._load_code_for_write(
            university_id=university_id, access_code_id=access_code_id
        )
        if code.version != version:
            raise AccessCodeConflictError()

        archived = code.archived_at is not None
        if archived:
            if (
                code.soft_delete_expires_at is None
                or ensure_timezone(code.soft_delete_expires_at) < timestamp
            ):
                await self._purge_code_if_expired(code)
                await self.session.commit()
                raise AccessCodeNotFoundError()
        elif code.status != RegistrationCodeStatus.INACTIVE.value:
            raise AccessCodeValidationError(
                code='ACCESS_CODE_NOT_REACTIVATABLE',
                message='Only revoked or archived access codes can be reactivated.',
                status_code=409,
            )

        expires_at = ensure_timezone(code.expires_at) if code.expires_at is not None else None
        exhausted = code.max_uses < MAX_USES_UNLIMITED and code.current_uses >= code.max_uses
        expired = expires_at is not None and expires_at <= timestamp
        if exhausted or expired:
            raise AccessCodeValidationError(
                code='ACCESS_CODE_REACTIVATE_NOT_ELIGIBLE',
                message=(
                    'This access code cannot be reactivated because it is already expired or has '
                    'reached its usage limit. Generate a new access code instead.'
                ),
                status_code=409,
                meta={
                    'reason': 'expired' if expired else 'used',
                },
            )

        code.status = RegistrationCodeStatus.ACTIVE.value
        if archived:
            code.archived_at = None
            code.archived_by_user_id = None
            code.soft_delete_expires_at = None
        code.updated_by_user_id = actor_user.id
        code.updated_at = timestamp
        code.version += 1

        await emit_access_code_audit_event(
            self.session,
            code=code,
            action='ACCESS_CODE_REACTIVATED',
            actor_type='admin',
            actor_user=actor_user,
            ip_address=client_ip,
        )
        await self.session.commit()

        return await self.get_access_code_detail(
            university_id=university_id,
            access_code_id=access_code_id,
            run_purge=False,
        )

    async def list_audit_log(
        self,
        *,
        university_id: int,
        access_code_id: int,
        page: int,
        page_size: int,
    ) -> AccessCodeAuditLogResponse:
        page = max(1, page)
        page_size = max(MIN_PAGE_SIZE, min(page_size, MAX_PAGE_SIZE))
        await self.purge_expired_archived_codes(university_id=university_id)
        await self.session.commit()

        code_stmt = select(RegistrationCode.id).where(
            RegistrationCode.id == access_code_id,
            RegistrationCode.university_id == university_id,
            RegistrationCode.deleted_at.is_(None),
        )
        code_id = await self.session.scalar(code_stmt)
        if code_id is None:
            raise AccessCodeNotFoundError()

        logs_stmt = (
            select(AuditLog)
            .where(
                AuditLog.university_id == university_id,
                AuditLog.target_entity == ACCESS_CODE_TARGET_ENTITY,
                AuditLog.target_id == access_code_id,
                AuditLog.action.in_(sorted(_AUDIT_ACTIONS)),
            )
            .order_by(AuditLog.timestamp.desc(), AuditLog.id.desc())
        )
        entries = (await self.session.execute(logs_stmt)).scalars().all()
        deduped: list[AuditLog] = []
        seen_dedup: set[str] = set()
        for entry in entries:
            if entry.action in _AUDIT_LOG_DEDUP_ACTIONS:
                if entry.action in seen_dedup:
                    continue
                seen_dedup.add(entry.action)
            deduped.append(entry)

        total_items = len(deduped)
        start = (page - 1) * page_size
        end = start + page_size
        paged_entries = deduped[start:end]

        user_ids = {
            int(entry.actor_user_id) for entry in paged_entries if entry.actor_user_id is not None
        }
        users_by_id: dict[int, User] = {}
        if user_ids:
            users_stmt = select(User).where(User.id.in_(sorted(user_ids)))
            users = (await self.session.execute(users_stmt)).scalars().all()
            users_by_id = {user.id: user for user in users}

        data: list[AccessCodeAuditLogEntry] = []
        for entry in paged_entries:
            details = entry.details if isinstance(entry.details, dict) else {}
            title = details.get('title') if isinstance(details.get('title'), str) else None
            description = (
                details.get('description') if isinstance(details.get('description'), str) else None
            )
            fallback_title, fallback_description = _default_audit_copy(entry.action)
            actor_type_raw = details.get('actorType')
            actor_type: AccessCodeAuditActorType
            if actor_type_raw in {'system', 'admin', 'user'}:
                actor_type = actor_type_raw
            elif entry.actor_user_id is not None:
                actor_type = 'admin'
            else:
                actor_type = 'system'

            actor_user_payload = details.get('actorUser')
            actor_user: UserSummary | None = None
            if actor_type in {'admin', 'user'}:
                if isinstance(actor_user_payload, dict):
                    actor_user_id = actor_user_payload.get('id')
                    actor_user_name = actor_user_payload.get('fullName')
                    if isinstance(actor_user_id, int) and isinstance(actor_user_name, str):
                        actor_user = UserSummary(id=actor_user_id, full_name=actor_user_name)
                if actor_user is None and entry.actor_user_id is not None:
                    user = users_by_id.get(int(entry.actor_user_id))
                    actor_user = _to_user_summary(user) if user is not None else None

            data.append(
                AccessCodeAuditLogEntry(
                    id=int(entry.id),
                    action=entry.action,  # type: ignore[arg-type]
                    title=(title or fallback_title).strip() or fallback_title,
                    description=(description or fallback_description).strip()
                    or fallback_description,
                    timestamp=entry.timestamp,
                    actor_type=actor_type,
                    actor_user=actor_user,
                )
            )

        pagination = AccessCodePagination(page=page, page_size=page_size, total_items=total_items)
        return AccessCodeAuditLogResponse(
            data=data,
            pagination=PaginationMeta(
                page=pagination.page,
                page_size=pagination.page_size,
                total_items=pagination.total_items,
                total_pages=pagination.total_pages,
            ),
        )
