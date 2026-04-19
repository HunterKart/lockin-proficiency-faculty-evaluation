from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import uuid4

import anyio
import jwt
from fastapi_users.jwt import generate_jwt
from fastapi_users.password import PasswordHelper
from jwt import PyJWTError
from sniffio import current_async_library
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.identifiers import (
    derive_username_from_acronym_school_id,
    normalize_person_name,
    normalize_school_id,
)
from app.core.timezone import ensure_timezone, now
from app.models.department import Department
from app.models.program import Program
from app.models.registration_code import RegistrationCode, RegistrationCodeStatus
from app.models.role import Role, RoleName
from app.models.signup_email_otp import SignupEmailOtp
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.models.verification_token import VerificationIntent, VerificationToken
from app.schemas import manual_signup as signup_schemas
from app.services.auth.manual_signup_tokens import (
    InvalidAccessTicket,
    create_access_ticket,
    create_pending_signup_token,
    decode_access_ticket,
    decode_pending_signup_token,
)
from app.services.auth.otp import (
    generate_otp_code,
    hash_otp_code,
    is_expired,
    is_locked,
    verify_otp_code,
)
from app.services.auth.user_manager import UserManager
from app.services.enrollment_listing import EnrollmentListingSyncService
from app.services.queue import (
    EmailEnqueueError,
    enqueue_manual_signup_otp_email,
    enqueue_reset_password_email,
)
from app.services.registration.access_codes import (
    MAX_USES_UNLIMITED,
    emit_access_code_audit_event,
)

ELIGIBLE_ROLE_NAMES = {
    RoleName.STUDENT.value,
    RoleName.FACULTY.value,
    RoleName.DEPARTMENT_HEAD.value,
}
PASSWORD_HELPER = PasswordHelper()
logger = logging.getLogger(__name__)

_manual_signup_locks: dict[str, dict[int, anyio.Lock]] = {}


def _get_manual_signup_lock(lock_key: int) -> anyio.Lock:
    backend = current_async_library()
    locks_for_backend = _manual_signup_locks.setdefault(backend, {})
    lock = locks_for_backend.get(lock_key)
    if lock is None:
        lock = anyio.Lock()
        locks_for_backend[lock_key] = lock
    return lock


def _format_integrity_error(exc: IntegrityError) -> str:
    orig = exc.orig
    if orig is None:
        return str(exc)
    if hasattr(orig, 'args') and orig.args:
        return ' '.join(str(arg) for arg in orig.args if arg is not None)
    return str(orig)


class ManualSignupError(RuntimeError):
    def __init__(
        self,
        *,
        status_code: int,
        code: str,
        message: str,
        meta: dict[str, object] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.meta = meta


@dataclass(slots=True)
class ValidatedDetails:
    ticket: str
    university_id: int
    role_name: str
    registration_code_id: int
    school_id: str
    email: str
    first_name: str
    last_name: str
    username: str
    department_id: int
    program_id: int | None


@dataclass(slots=True)
class CreateAccountOutcome:
    response: signup_schemas.SignupCreateAccountResponse
    pending_token: str
    pending_expires_at: datetime


@dataclass(slots=True)
class ResumePendingOutcome:
    response: signup_schemas.PendingSignupStatusResponse
    pending_token: str
    pending_expires_at: datetime


def _access_code_error() -> ManualSignupError:
    return ManualSignupError(
        status_code=400,
        code='ACCESS_CODE_INVALID',
        message='Invalid or expired access code.',
    )


def _access_code_exhausted_error() -> ManualSignupError:
    return ManualSignupError(
        status_code=409,
        code='ACCESS_CODE_EXHAUSTED',
        message='Access code is no longer available.',
    )


def _ticket_error() -> ManualSignupError:
    return ManualSignupError(
        status_code=400,
        code='INVALID_TICKET',
        message='Invalid or expired ticket.',
    )


def _details_conflict_error(conflict: str) -> ManualSignupError:
    if conflict == 'email':
        return ManualSignupError(
            status_code=409,
            code='EMAIL_IN_USE',
            message='This email is already in use. Enter a different email address.',
            meta={'field': 'email'},
        )
    if conflict == 'school_id':
        return ManualSignupError(
            status_code=409,
            code='SCHOOL_ID_IN_USE',
            message='This University/School ID is already in use. Enter a different ID.',
            meta={'field': 'schoolId'},
        )
    if conflict == 'username':
        return ManualSignupError(
            status_code=409,
            code='USERNAME_IN_USE',
            message=(
                'We could not generate a unique username for this University/School ID. '
                'Use a different ID or contact support.'
            ),
            meta={'field': 'username'},
        )
    return ManualSignupError(
        status_code=409,
        code='DETAILS_CONFLICT',
        message=(
            'One or more details are already in use. Update your email or '
            'University/School ID and try again.'
        ),
    )


def _pending_resume_error() -> ManualSignupError:
    return ManualSignupError(
        status_code=401,
        code='PENDING_RESUME_INVALID',
        message='Invalid credentials or not eligible for pending signup.',
    )


def _pending_password_reset_error() -> ManualSignupError:
    return ManualSignupError(
        status_code=400,
        code='PENDING_PASSWORD_RESET_INVALID',
        message='Reset request is invalid or expired.',
    )


def _pending_password_invalid_error() -> ManualSignupError:
    return ManualSignupError(
        status_code=401,
        code='PENDING_PASSWORD_INVALID',
        message='Password is incorrect. Please enter the password you set for this signup.',
    )


def _password_error(message: str) -> ManualSignupError:
    return ManualSignupError(
        status_code=400,
        code='PASSWORD_INVALID',
        message=message,
    )


def _validate_password(password: str, confirm: str) -> None:
    if password != confirm:
        raise _password_error('Passwords do not match.')
    if not 8 <= len(password) <= 25:
        raise _password_error('Password must be between 8 and 25 characters long.')
    if not re.search(r'[A-Za-z]', password):
        raise _password_error('Password must contain at least one letter.')
    if not re.search(r'[0-9]', password):
        raise _password_error('Password must contain at least one number.')
    if not re.search(r'[^A-Za-z0-9]', password):
        raise _password_error('Password must contain at least one symbol.')


class ManualSignupService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def _requires_sqlite_signup_lock(self) -> bool:
        try:
            bind = self._session.get_bind()
        except Exception:  # pragma: no cover - defensive
            return False
        return bind.dialect.name == 'sqlite'

    def _requires_mysql_for_update(self) -> bool:
        try:
            bind = self._session.get_bind()
        except Exception:  # pragma: no cover - defensive
            return False
        return bind.dialect.name == 'mysql'

    @staticmethod
    def _normalize_access_code(value: str) -> str:
        return (value or '').strip().upper()

    def _decode_ticket(self, ticket: str):
        try:
            return decode_access_ticket(ticket)
        except InvalidAccessTicket as exc:
            raise _ticket_error() from exc

    @staticmethod
    def _log_conflict(conflict: str, *, context: str) -> None:
        logger.info(
            'manual_signup.conflict',
            extra={'conflict': conflict, 'context': context},
        )

    @staticmethod
    def _extract_integrity_conflict(exc: IntegrityError) -> str | None:
        message = _format_integrity_error(exc).lower()
        if 'uq_users_university_school_id' in message:
            return 'school_id'
        if 'uq_users_university_username' in message:
            return 'username'
        if 'users.email' in message or 'ix_users_email' in message or 'users_email' in message:
            return 'email'
        return None

    async def _get_university_acronym(self, university_id: int) -> str:
        result = await self._session.execute(
            select(University.acronym).where(University.id == university_id).limit(1)
        )
        acronym = result.scalar_one_or_none()
        if not acronym:
            raise ManualSignupError(
                status_code=400,
                code='UNIVERSITY_INVALID',
                message='University context is invalid for this signup request.',
            )
        return str(acronym)

    async def _derive_username(self, *, university_id: int, school_id: str) -> str:
        acronym = await self._get_university_acronym(university_id)
        try:
            return derive_username_from_acronym_school_id(acronym, school_id)
        except ValueError as exc:
            raise ManualSignupError(
                status_code=400,
                code='USERNAME_INVALID',
                message=str(exc),
            ) from exc

    @staticmethod
    def _is_future(timestamp: datetime | None) -> bool:
        if timestamp is None:
            return False
        current = now()
        if timestamp.tzinfo is None:
            return timestamp > current.replace(tzinfo=None)
        return ensure_timezone(timestamp) > current

    @staticmethod
    def _format_timestamp(timestamp: datetime | None) -> str | None:
        if timestamp is None:
            return None
        if timestamp.tzinfo is None:
            return timestamp.isoformat()
        return ensure_timezone(timestamp).isoformat()

    @staticmethod
    def _email_or_username(identifier: str) -> tuple[str, str]:
        normalized = (identifier or '').strip()
        return normalized, normalized.lower()

    async def _get_user_by_identifier(self, identifier: str) -> User | None:
        raw_identifier, normalized_email = self._email_or_username(identifier)
        if not raw_identifier:
            return None
        email_match = await self._session.execute(
            select(User).where(func.lower(User.email) == normalized_email).limit(1)
        )
        user = email_match.scalar_one_or_none()
        if user is not None:
            return user
        username_match = await self._session.execute(
            select(User).where(User.username == raw_identifier).limit(1)
        )
        return username_match.scalar_one_or_none()

    def _decode_reset_token_payload(self, token: str) -> dict[str, object]:
        try:
            return jwt.decode(
                token,
                UserManager.reset_password_token_secret,
                algorithms=['HS256'],
                audience=UserManager.reset_password_token_audience,
                options={'verify_exp': False},
            )
        except PyJWTError as exc:
            raise _pending_password_reset_error() from exc

    def _next_resend_available_at(self, issued_at: datetime, resend_count: int) -> datetime:
        schedule = settings.manual_signup_resend_cooldown_schedule_seconds
        if not schedule:
            return issued_at
        index = min(resend_count, len(schedule) - 1)
        return issued_at + timedelta(seconds=schedule[index])

    def _next_verify_locked_until(self, attempts: int, issued_at: datetime) -> datetime | None:
        free_attempts = settings.manual_signup_wrong_otp_free_attempts
        if attempts <= free_attempts:
            return None
        schedule = settings.manual_signup_wrong_otp_lock_schedule_seconds
        if not schedule:
            return issued_at
        index = min(attempts - free_attempts - 1, len(schedule) - 1)
        lock_seconds = schedule[index]
        return issued_at + timedelta(seconds=lock_seconds)

    async def _get_pending_user_and_otp(self, token: str) -> tuple[User, SignupEmailOtp]:
        try:
            payload = decode_pending_signup_token(token)
        except Exception as exc:
            raise ManualSignupError(
                status_code=401,
                code='PENDING_TOKEN_INVALID',
                message='Pending signup token is missing or invalid.',
            ) from exc

        user = await self._session.get(User, payload.user_id)
        if user is None or user.status != UserStatus.UNVERIFIED or user.is_active:
            raise ManualSignupError(
                status_code=401,
                code='PENDING_TOKEN_INVALID',
                message='Pending signup token is missing or invalid.',
            )

        result = await self._session.execute(
            select(SignupEmailOtp).where(SignupEmailOtp.user_id == user.id)
        )
        otp_record = result.scalar_one_or_none()
        if otp_record is None:
            raise ManualSignupError(
                status_code=401,
                code='PENDING_TOKEN_INVALID',
                message='Pending signup token is missing or invalid.',
            )

        return user, otp_record

    async def _get_user_role_name(self, user_id: int) -> str:
        result = await self._session.execute(
            select(Role.name)
            .join(UserRole, UserRole.role_id == Role.id)
            .where(UserRole.user_id == user_id)
            .limit(1)
        )
        role_name = result.scalar_one_or_none()
        if not role_name:
            raise ManualSignupError(
                status_code=400,
                code='ROLE_INVALID',
                message='Invalid role for manual signup.',
            )
        return str(role_name)

    async def _check_pending_conflicts(
        self,
        *,
        user: User,
        school_id: str,
        username: str,
    ) -> None:
        school_match = await self._session.execute(
            select(User.id)
            .where(User.university_id == user.university_id)
            .where(User.school_id == school_id)
            .limit(1)
        )
        existing_school_user_id = school_match.scalar_one_or_none()
        if existing_school_user_id is not None and int(existing_school_user_id) != int(user.id):
            self._log_conflict('school_id', context='pending_details_update')
            raise _details_conflict_error('school_id')

        username_match = await self._session.execute(
            select(User.id)
            .where(User.university_id == user.university_id)
            .where(func.lower(User.username) == username)
            .limit(1)
        )
        existing_username_user_id = username_match.scalar_one_or_none()
        if existing_username_user_id is not None and int(existing_username_user_id) != int(user.id):
            self._log_conflict('username', context='pending_details_update')
            raise _details_conflict_error('username')

    async def _reclaim_stale_pending_signups_for_code(
        self, *, code_record: RegistrationCode
    ) -> int:
        """Delete stale pending signups and reclaim access-code usage counters."""

        reclaim_after_seconds = max(0, settings.manual_signup_pending_reclaim_seconds)
        if reclaim_after_seconds == 0:
            return 0

        cutoff = now() - timedelta(seconds=reclaim_after_seconds)
        result = await self._session.execute(
            select(User, SignupEmailOtp)
            .join(SignupEmailOtp, SignupEmailOtp.user_id == User.id)
            .where(
                User.registration_code_id == code_record.id,
                User.status == UserStatus.UNVERIFIED,
                User.is_active.is_(False),
                User.is_verified.is_(False),
            )
        )
        stale_user_ids: list[int] = []
        for candidate_user, candidate_otp in result.all():
            last_activity = candidate_otp.last_sent_at or candidate_otp.created_at
            if ensure_timezone(last_activity) < cutoff:
                stale_user_ids.append(int(candidate_user.id))
        if not stale_user_ids:
            return 0

        users_result = await self._session.execute(select(User).where(User.id.in_(stale_user_ids)))
        for stale_user in users_result.scalars().all():
            await self._session.delete(stale_user)
        reclaimed = len(stale_user_ids)
        code_record.current_uses = max(int(code_record.current_uses) - reclaimed, 0)
        logger.info(
            'manual_signup.stale_pending_reclaimed',
            extra={
                'registration_code_id': code_record.id,
                'reclaimed_users': reclaimed,
            },
        )
        return reclaimed

    async def _find_reusable_pending_signup(
        self,
        *,
        details: ValidatedDetails,
    ) -> tuple[User, SignupEmailOtp] | None:
        """Resolve a recoverable pending signup to avoid duplicate rows and code usage."""

        result = await self._session.execute(
            select(User, SignupEmailOtp)
            .join(SignupEmailOtp, SignupEmailOtp.user_id == User.id)
            .where(
                User.university_id == details.university_id,
                User.registration_code_id == details.registration_code_id,
                User.status == UserStatus.UNVERIFIED,
                User.is_active.is_(False),
                User.is_verified.is_(False),
                or_(
                    and_(User.email.is_not(None), func.lower(User.email) == details.email),
                    User.school_id == details.school_id,
                    User.username == details.username,
                ),
            )
            .order_by(User.id.asc())
            .limit(2)
        )
        rows = result.all()
        if len(rows) != 1:
            return None
        user, otp = rows[0]
        return user, otp

    async def _enqueue_manual_signup_otp(
        self,
        *,
        recipient: str,
        code: str,
        flow: str,
        request_id: str | None = None,
    ) -> None:
        try:
            enqueue_manual_signup_otp_email(
                recipient=recipient,
                code=code,
                expires_in_minutes=max(1, settings.manual_signup_otp_ttl_seconds // 60),
                flow=flow,
                request_id=request_id,
            )
        except EmailEnqueueError as exc:
            logger.warning(
                'manual_signup.otp_email_enqueue_failed',
                extra={
                    'recipient': recipient,
                    'reason': str(exc),
                    'flow': flow,
                    'request_id': request_id,
                },
            )
            raise ManualSignupError(
                status_code=503,
                code='EMAIL_DELIVERY_FAILED',
                message="We couldn't send the verification email right now. Please try again.",
            ) from exc

    async def _maybe_issue_otp(
        self,
        *,
        user: User,
        otp_record: SignupEmailOtp | None,
        email: str,
        send_email: bool = True,
        request_id: str | None = None,
    ) -> tuple[SignupEmailOtp, bool, str | None]:
        issued_at = now()
        resend_locked = otp_record and self._is_future(otp_record.resend_locked_until)
        resend_available = otp_record and self._is_future(otp_record.resend_available_at)
        if otp_record and (resend_locked or resend_available):
            return otp_record, False, None

        otp_code = generate_otp_code()
        otp_hash = hash_otp_code(otp_code)
        otp_expires_at = issued_at + timedelta(seconds=settings.manual_signup_otp_ttl_seconds)

        if otp_record is None:
            resend_available_at = self._next_resend_available_at(issued_at, 0)
            otp_record = SignupEmailOtp(
                user_id=user.id,
                university_id=user.university_id,
                email=email,
                code_hash=otp_hash,
                expires_at=otp_expires_at,
                verification_attempts=0,
                verify_locked_until=None,
                last_sent_at=issued_at,
                resend_count=0,
                resend_available_at=resend_available_at,
                resend_locked_until=None,
                email_change_count=0,
                email_change_locked_until=None,
            )
            self._session.add(otp_record)
        else:
            otp_record.code_hash = otp_hash
            otp_record.expires_at = otp_expires_at
            otp_record.verification_attempts = 0
            otp_record.verify_locked_until = None
            otp_record.last_sent_at = issued_at

            new_resend_count = otp_record.resend_count + 1
            otp_record.resend_count = new_resend_count
            if new_resend_count >= settings.manual_signup_resend_lock_attempts:
                lock_until = issued_at + timedelta(
                    seconds=settings.manual_signup_resend_lock_seconds
                )
                otp_record.resend_locked_until = lock_until
                otp_record.resend_available_at = lock_until
            else:
                otp_record.resend_locked_until = None
                otp_record.resend_available_at = self._next_resend_available_at(
                    issued_at, new_resend_count
                )

        if send_email:
            await self._enqueue_manual_signup_otp(
                recipient=email,
                code=otp_code,
                flow='manual_signup.otp.issue',
                request_id=request_id,
            )

        return otp_record, True, otp_code

    async def _ensure_department(self, *, university_id: int, department_id: int) -> Department:
        department = await self._session.get(Department, department_id)
        if department is None or department.university_id != university_id:
            raise ManualSignupError(
                status_code=400,
                code='INVALID_DEPARTMENT',
                message='Select a valid department.',
            )
        return department

    async def _ensure_program(
        self,
        *,
        university_id: int,
        department_id: int,
        program_id: int | None,
        role_name: str,
    ) -> Program | None:
        if role_name == RoleName.STUDENT.value:
            if program_id is None:
                raise ManualSignupError(
                    status_code=400,
                    code='PROGRAM_REQUIRED',
                    message='Select a program.',
                )
        else:
            if program_id is not None:
                raise ManualSignupError(
                    status_code=400,
                    code='PROGRAM_NOT_ALLOWED',
                    message='Program selection is not required for this role.',
                )
            return None

        program = await self._session.get(Program, program_id)
        if (
            program is None
            or program.university_id != university_id
            or program.department_id != department_id
        ):
            raise ManualSignupError(
                status_code=400,
                code='INVALID_PROGRAM',
                message='Select a valid program.',
            )
        return program

    async def _check_conflicts(
        self,
        *,
        university_id: int,
        email: str,
        school_id: str,
        username: str,
    ) -> None:
        email_match = await self._session.execute(
            select(User.id).where(func.lower(User.email) == email).limit(1)
        )
        if email_match.scalar_one_or_none() is not None:
            self._log_conflict('email', context='details_confirm')
            raise _details_conflict_error('email')

        school_match = await self._session.execute(
            select(User.id)
            .where(User.university_id == university_id, User.school_id == school_id)
            .limit(1)
        )
        if school_match.scalar_one_or_none() is not None:
            self._log_conflict('school_id', context='details_confirm')
            raise _details_conflict_error('school_id')

        username_match = await self._session.execute(
            select(User.id)
            .where(
                User.university_id == university_id,
                func.lower(User.username) == username,
            )
            .limit(1)
        )
        if username_match.scalar_one_or_none() is not None:
            self._log_conflict('username', context='details_confirm')
            raise _details_conflict_error('username')

    async def _get_role_id(self, role_name: str) -> int:
        result = await self._session.execute(select(Role.id).where(Role.name == role_name).limit(1))
        role_id = result.scalar_one_or_none()
        if role_id is None:
            raise ManualSignupError(
                status_code=400,
                code='ROLE_INVALID',
                message='Invalid role for manual signup.',
            )
        return int(role_id)

    async def _validate_details(
        self,
        payload: signup_schemas.SignupDetailsConfirmRequest
        | signup_schemas.SignupCreateAccountRequest,
        *,
        skip_conflict_check: bool = False,
    ) -> ValidatedDetails:
        ticket_payload = self._decode_ticket(payload.ticket)
        role_name = ticket_payload.role

        department_id = payload.details.department_id
        await self._ensure_department(
            university_id=ticket_payload.university_id,
            department_id=department_id,
        )
        await self._ensure_program(
            university_id=ticket_payload.university_id,
            department_id=department_id,
            program_id=payload.details.program_id,
            role_name=role_name,
        )

        try:
            normalized_school_id = normalize_school_id(payload.details.school_id)
            normalized_first_name = normalize_person_name(
                payload.details.first_name, field_label='First name'
            )
            normalized_last_name = normalize_person_name(
                payload.details.last_name, field_label='Last name'
            )
        except ValueError as exc:
            raise ManualSignupError(
                status_code=400,
                code='DETAILS_INVALID',
                message=str(exc),
            ) from exc

        normalized_username = await self._derive_username(
            university_id=ticket_payload.university_id,
            school_id=normalized_school_id,
        )

        normalized_email = (payload.details.email or '').strip().lower()
        if not normalized_email:
            raise ManualSignupError(
                status_code=400,
                code='EMAIL_INVALID',
                message='Email is required.',
            )

        if not skip_conflict_check:
            await self._check_conflicts(
                university_id=ticket_payload.university_id,
                email=normalized_email,
                school_id=normalized_school_id,
                username=normalized_username,
            )

        return ValidatedDetails(
            ticket=payload.ticket,
            university_id=ticket_payload.university_id,
            role_name=role_name,
            registration_code_id=ticket_payload.registration_code_id,
            school_id=normalized_school_id,
            email=normalized_email,
            first_name=normalized_first_name,
            last_name=normalized_last_name,
            username=normalized_username,
            department_id=department_id,
            program_id=payload.details.program_id,
        )

    async def verify_access_code(
        self, payload: signup_schemas.AccessCodeVerifyRequest
    ) -> signup_schemas.AccessCodeVerifyResponse:
        normalized_code = self._normalize_access_code(payload.access_code)
        if not normalized_code:
            raise _access_code_error()

        stmt = (
            select(RegistrationCode, Role, University)
            .join(Role, RegistrationCode.role_id == Role.id)
            .join(University, RegistrationCode.university_id == University.id)
            .where(func.upper(RegistrationCode.code_value) == normalized_code)
            .limit(1)
        )
        result = await self._session.execute(stmt)
        row = result.first()
        if row is None:
            raise _access_code_error()

        code_record, role_record, university = row

        if role_record.name not in ELIGIBLE_ROLE_NAMES:
            raise _access_code_error()
        if code_record.status != RegistrationCodeStatus.ACTIVE.value:
            raise _access_code_error()
        if code_record.expires_at:
            current = now()
            expires_at = code_record.expires_at
            if expires_at.tzinfo is None:
                if expires_at <= current.replace(tzinfo=None):
                    raise _access_code_error()
            elif ensure_timezone(expires_at) <= current:
                raise _access_code_error()
        if code_record.current_uses >= code_record.max_uses:
            reclaimed = await self._reclaim_stale_pending_signups_for_code(code_record=code_record)
            if reclaimed > 0:
                await self._session.commit()
                await self._session.refresh(code_record)
            if code_record.current_uses >= code_record.max_uses:
                raise _access_code_exhausted_error()

        departments_result = await self._session.execute(
            select(Department)
            .where(Department.university_id == university.id)
            .order_by(Department.name.asc())
        )
        departments = [
            signup_schemas.DepartmentSummary(id=dept.id, name=dept.name)
            for dept in departments_result.scalars().all()
        ]

        ticket, ticket_expires_at = create_access_ticket(
            code_record.id,
            university.id,
            role_record.name,
        )

        return signup_schemas.AccessCodeVerifyResponse(
            ticket=ticket,
            ticket_expires_at=ticket_expires_at,
            role=role_record.name,
            university=signup_schemas.UniversitySummary(
                id=university.id,
                name=university.name,
                acronym=university.acronym,
            ),
            departments=departments,
            programs_lookup=signup_schemas.ProgramsLookup(mode='byDepartment'),
        )

    async def list_programs(
        self, *, ticket: str, department_id: int
    ) -> list[signup_schemas.ProgramSummary]:
        ticket_payload = self._decode_ticket(ticket)
        department = await self._ensure_department(
            university_id=ticket_payload.university_id,
            department_id=department_id,
        )
        programs_result = await self._session.execute(
            select(Program)
            .where(
                Program.university_id == ticket_payload.university_id,
                Program.department_id == department.id,
            )
            .order_by(Program.program_code.asc())
        )
        return [
            signup_schemas.ProgramSummary(
                id=program.id,
                department_id=program.department_id,
                name=program.name,
                program_code=program.program_code,
            )
            for program in programs_result.scalars().all()
        ]

    async def confirm_details(
        self, payload: signup_schemas.SignupDetailsConfirmRequest
    ) -> signup_schemas.SignupDetailsConfirmResponse:
        await self._validate_details(payload)
        return signup_schemas.SignupDetailsConfirmResponse(ok=True)

    async def create_account(
        self,
        payload: signup_schemas.SignupCreateAccountRequest,
        *,
        client_ip: str | None = None,
        request_id: str | None = None,
    ) -> CreateAccountOutcome:
        _validate_password(payload.password, payload.confirm_password)

        lock_key: int | None = None
        if self._requires_sqlite_signup_lock():
            lock_key = self._decode_ticket(payload.ticket).registration_code_id

        otp_code = generate_otp_code()
        otp_hash = hash_otp_code(otp_code)
        issued_at = now()
        resend_schedule = settings.manual_signup_resend_cooldown_schedule_seconds
        first_cooldown = resend_schedule[0] if resend_schedule else 0
        user: User | None = None
        otp_record: SignupEmailOtp | None = None
        details: ValidatedDetails | None = None

        try:

            async def _run_transaction() -> None:
                nonlocal user, otp_record, details

                async with self._session.begin():
                    details = await self._validate_details(payload, skip_conflict_check=True)
                    if self._requires_mysql_for_update():
                        stmt = (
                            select(RegistrationCode)
                            .where(RegistrationCode.id == details.registration_code_id)
                            .with_for_update()
                        )
                        result = await self._session.execute(stmt)
                        code_record = result.scalar_one_or_none()
                    else:
                        code_record = await self._session.get(
                            RegistrationCode, details.registration_code_id
                        )
                    if code_record is None:
                        raise _access_code_error()
                    if code_record.status != RegistrationCodeStatus.ACTIVE.value:
                        raise _access_code_error()
                    if code_record.expires_at:
                        current = now()
                        expires_at = code_record.expires_at
                        if expires_at.tzinfo is None:
                            if expires_at <= current.replace(tzinfo=None):
                                raise _access_code_error()
                        elif ensure_timezone(expires_at) <= current:
                            raise _access_code_error()

                    await self._reclaim_stale_pending_signups_for_code(code_record=code_record)

                    reusable = await self._find_reusable_pending_signup(details=details)
                    if reusable is not None:
                        user, otp_record = reusable
                        user.department_id = details.department_id
                        user.program_id = details.program_id
                        user.school_id = details.school_id
                        user.first_name = details.first_name
                        user.last_name = details.last_name
                        user.username = details.username
                        user.email = details.email
                        user.hashed_password = PASSWORD_HELPER.hash(payload.password)
                        user.registration_code_id = details.registration_code_id
                        user.status = UserStatus.UNVERIFIED
                        user.is_active = False
                        user.is_verified = False

                        otp_record.email = details.email
                        otp_record.code_hash = otp_hash
                        otp_record.expires_at = issued_at + timedelta(
                            seconds=settings.manual_signup_otp_ttl_seconds
                        )
                        otp_record.verification_attempts = 0
                        otp_record.verify_locked_until = None
                        otp_record.last_sent_at = issued_at
                        otp_record.resend_count = 0
                        otp_record.resend_available_at = issued_at + timedelta(
                            seconds=first_cooldown
                        )
                        otp_record.resend_locked_until = None
                        otp_record.email_change_count = 0
                        otp_record.email_change_locked_until = None

                        self._session.add_all([user, otp_record])
                        await EnrollmentListingSyncService(self._session).refresh_for_user_ids(
                            university_id=details.university_id,
                            user_ids=[int(user.id)],
                        )
                    else:
                        if int(code_record.current_uses) >= int(code_record.max_uses):
                            raise ManualSignupError(
                                status_code=409,
                                code='ACCESS_CODE_EXHAUSTED',
                                message='Access code is no longer available.',
                            )
                        code_record.current_uses = int(code_record.current_uses) + 1
                        self._session.add(code_record)

                        user = User(
                            university_id=details.university_id,
                            department_id=details.department_id,
                            program_id=details.program_id,
                            registration_code_id=details.registration_code_id,
                            school_id=details.school_id,
                            first_name=details.first_name,
                            last_name=details.last_name,
                            username=details.username,
                            email=details.email,
                            hashed_password=PASSWORD_HELPER.hash(payload.password),
                            status=UserStatus.UNVERIFIED,
                            is_active=False,
                            is_verified=False,
                            token_version=1,
                        )
                        self._session.add(user)
                        await self._session.flush()

                        role_id = await self._get_role_id(details.role_name)
                        self._session.add(UserRole(user_id=user.id, role_id=role_id))

                        otp_record = SignupEmailOtp(
                            user_id=user.id,
                            university_id=details.university_id,
                            email=details.email,
                            code_hash=otp_hash,
                            expires_at=issued_at
                            + timedelta(seconds=settings.manual_signup_otp_ttl_seconds),
                            verification_attempts=0,
                            verify_locked_until=None,
                            last_sent_at=issued_at,
                            resend_count=0,
                            resend_available_at=issued_at + timedelta(seconds=first_cooldown),
                            resend_locked_until=None,
                            email_change_count=0,
                            email_change_locked_until=None,
                        )
                        self._session.add(otp_record)

                    await emit_access_code_audit_event(
                        self._session,
                        code=code_record,
                        action='ACCESS_CODE_REDEEMED',
                        actor_type='user',
                        actor_user=user,
                        ip_address=client_ip,
                    )
                    if (
                        code_record.max_uses < MAX_USES_UNLIMITED
                        and code_record.current_uses >= code_record.max_uses
                    ):
                        await emit_access_code_audit_event(
                            self._session,
                            code=code_record,
                            action='ACCESS_CODE_MAX_USAGE_REACHED',
                            actor_type='system',
                            ip_address=client_ip,
                            idempotent=True,
                        )

                    await self._enqueue_manual_signup_otp(
                        recipient=details.email,
                        code=otp_code,
                        flow='manual_signup.create_account',
                        request_id=request_id,
                    )

            if lock_key is not None:
                lock = _get_manual_signup_lock(lock_key)
                async with lock:
                    await _run_transaction()
            else:
                await _run_transaction()
        except IntegrityError as exc:
            logger.info(
                'manual_signup.create_account_integrity_error %s',
                _format_integrity_error(exc),
            )
            logger.debug(
                'manual_signup.create_account_integrity_error_context %s %s',
                exc.statement,
                exc.params,
            )
            conflict = self._extract_integrity_conflict(exc)
            if conflict:
                self._log_conflict(conflict, context='create_account')
                raise _details_conflict_error(conflict) from exc
            raise _details_conflict_error('details') from exc

        if user is None or otp_record is None or details is None:
            raise ManualSignupError(
                status_code=500,
                code='MANUAL_SIGNUP_INCOMPLETE',
                message='Unable to complete manual signup creation.',
            )

        pending_token, pending_expires_at = create_pending_signup_token(
            user.id,
            details.university_id,
        )
        response = signup_schemas.SignupCreateAccountResponse(
            pending=True,
            email=details.email,
            otp_expires_at=otp_record.expires_at,
            resend_available_at=otp_record.resend_available_at,
        )
        return CreateAccountOutcome(
            response=response,
            pending_token=pending_token,
            pending_expires_at=pending_expires_at,
        )

    async def get_pending_status(self, token: str) -> signup_schemas.PendingSignupStatusResponse:
        try:
            payload = decode_pending_signup_token(token)
        except Exception as exc:  # pragma: no cover - mapping handled by caller
            raise ManualSignupError(
                status_code=401,
                code='PENDING_TOKEN_INVALID',
                message='Pending signup token is missing or invalid.',
            ) from exc

        result = await self._session.execute(
            select(SignupEmailOtp).where(SignupEmailOtp.user_id == payload.user_id)
        )
        otp_record = result.scalar_one_or_none()
        if otp_record is None:
            raise ManualSignupError(
                status_code=401,
                code='PENDING_TOKEN_INVALID',
                message='Pending signup token is missing or invalid.',
            )

        return signup_schemas.PendingSignupStatusResponse(
            email=otp_record.email,
            otp_expires_at=otp_record.expires_at,
            resend_available_at=otp_record.resend_available_at,
            verify_locked_until=otp_record.verify_locked_until,
            resend_locked_until=otp_record.resend_locked_until,
            email_change_locked_until=otp_record.email_change_locked_until,
            email_change_remaining=max(
                settings.manual_signup_email_change_limit - otp_record.email_change_count,
                0,
            ),
        )

    async def discard_pending(
        self, token: str | None
    ) -> signup_schemas.PendingSignupDiscardResponse:
        if not token:
            return signup_schemas.PendingSignupDiscardResponse(ok=True, cleaned=False)

        try:
            payload = decode_pending_signup_token(token)
        except Exception:
            return signup_schemas.PendingSignupDiscardResponse(ok=True, cleaned=False)

        cleaned = False
        discarded_user_id: int | None = None
        discarded_registration_code_id: int | None = None

        async with self._session.begin():
            if self._requires_mysql_for_update():
                user_stmt = select(User).where(User.id == payload.user_id).with_for_update()
                user = (await self._session.execute(user_stmt)).scalar_one_or_none()
            else:
                user = await self._session.get(User, payload.user_id)

            if user is None:
                return signup_schemas.PendingSignupDiscardResponse(ok=True, cleaned=False)
            if user.status != UserStatus.UNVERIFIED or user.is_active or user.is_verified:
                return signup_schemas.PendingSignupDiscardResponse(ok=True, cleaned=False)

            registration_code_id = user.registration_code_id
            if registration_code_id is not None:
                if self._requires_mysql_for_update():
                    code_stmt = (
                        select(RegistrationCode)
                        .where(RegistrationCode.id == registration_code_id)
                        .with_for_update()
                    )
                    code_record = (await self._session.execute(code_stmt)).scalar_one_or_none()
                else:
                    code_record = await self._session.get(RegistrationCode, registration_code_id)

                if code_record is not None:
                    code_record.current_uses = max(int(code_record.current_uses) - 1, 0)
                    self._session.add(code_record)

            discarded_user_id = int(user.id)
            discarded_registration_code_id = registration_code_id
            await self._session.delete(user)
            cleaned = True

        if cleaned:
            logger.info(
                'manual_signup.pending_discarded',
                extra={
                    'user_id': discarded_user_id,
                    'registration_code_id': discarded_registration_code_id,
                },
            )

        return signup_schemas.PendingSignupDiscardResponse(ok=True, cleaned=cleaned)

    async def list_pending_programs(
        self, *, token: str, department_id: int
    ) -> list[signup_schemas.ProgramSummary]:
        user, _ = await self._get_pending_user_and_otp(token)
        role_name = await self._get_user_role_name(user.id)
        if role_name != RoleName.STUDENT.value:
            return []

        department = await self._ensure_department(
            university_id=user.university_id,
            department_id=department_id,
        )
        programs_result = await self._session.execute(
            select(Program)
            .where(
                Program.university_id == user.university_id,
                Program.department_id == department.id,
            )
            .order_by(Program.program_code.asc())
        )
        return [
            signup_schemas.ProgramSummary(
                id=program.id,
                department_id=program.department_id,
                name=program.name,
                program_code=program.program_code,
            )
            for program in programs_result.scalars().all()
        ]

    async def get_pending_details(self, token: str) -> signup_schemas.PendingSignupDetailsResponse:
        user, _ = await self._get_pending_user_and_otp(token)
        role_name = await self._get_user_role_name(user.id)
        university_acronym = await self._get_university_acronym(user.university_id)

        departments_result = await self._session.execute(
            select(Department)
            .where(Department.university_id == user.university_id)
            .order_by(Department.name.asc())
        )
        departments = [
            signup_schemas.DepartmentSummary(id=dept.id, name=dept.name)
            for dept in departments_result.scalars().all()
        ]

        department_id = int(user.department_id) if user.department_id is not None else 0
        programs: list[signup_schemas.ProgramSummary] = []
        if department_id:
            programs = await self.list_pending_programs(token=token, department_id=department_id)

        return signup_schemas.PendingSignupDetailsResponse(
            role=role_name,
            university_acronym=university_acronym,
            email=user.email,
            school_id=user.school_id,
            first_name=user.first_name,
            last_name=user.last_name,
            username=user.username,
            department_id=department_id,
            program_id=int(user.program_id) if user.program_id is not None else None,
            departments=departments,
            programs=programs,
        )

    async def update_pending_details(
        self,
        *,
        token: str,
        payload: signup_schemas.PendingSignupDetailsUpdateRequest,
    ) -> signup_schemas.PendingSignupDetailsResponse:
        user, _ = await self._get_pending_user_and_otp(token)
        role_name = await self._get_user_role_name(user.id)

        await self._ensure_department(
            university_id=user.university_id,
            department_id=payload.department_id,
        )
        await self._ensure_program(
            university_id=user.university_id,
            department_id=payload.department_id,
            program_id=payload.program_id,
            role_name=role_name,
        )

        try:
            normalized_school_id = normalize_school_id(payload.school_id)
            normalized_first_name = normalize_person_name(
                payload.first_name, field_label='First name'
            )
            normalized_last_name = normalize_person_name(payload.last_name, field_label='Last name')
        except ValueError as exc:
            raise ManualSignupError(
                status_code=400,
                code='DETAILS_INVALID',
                message=str(exc),
            ) from exc

        normalized_username = await self._derive_username(
            university_id=user.university_id,
            school_id=normalized_school_id,
        )

        await self._check_pending_conflicts(
            user=user,
            school_id=normalized_school_id,
            username=normalized_username,
        )

        user.school_id = normalized_school_id
        user.first_name = normalized_first_name
        user.last_name = normalized_last_name
        user.username = normalized_username
        user.department_id = payload.department_id
        user.program_id = payload.program_id if role_name == RoleName.STUDENT.value else None
        self._session.add(user)
        await EnrollmentListingSyncService(self._session).refresh_for_user_ids(
            university_id=int(user.university_id),
            user_ids=[int(user.id)],
        )
        await self._session.commit()

        return await self.get_pending_details(token)

    async def verify_otp(
        self, token: str, payload: signup_schemas.OtpVerifyRequest
    ) -> signup_schemas.OtpVerifyResponse:
        try:
            pending_payload = decode_pending_signup_token(token)
        except Exception as exc:
            raise ManualSignupError(
                status_code=401,
                code='PENDING_TOKEN_INVALID',
                message='Pending signup token is missing or invalid.',
            ) from exc

        result = await self._session.execute(
            select(SignupEmailOtp).where(SignupEmailOtp.user_id == pending_payload.user_id)
        )
        otp_record = result.scalar_one_or_none()
        if otp_record is None:
            raise ManualSignupError(
                status_code=401,
                code='PENDING_TOKEN_INVALID',
                message='Pending signup token is missing or invalid.',
            )

        if is_expired(otp_record.expires_at):
            raise ManualSignupError(
                status_code=400,
                code='OTP_EXPIRED',
                message='Verification code has expired.',
            )

        if is_locked(otp_record.verify_locked_until):
            raise ManualSignupError(
                status_code=400,
                code='OTP_LOCKED',
                message='Too many incorrect attempts. Try again later.',
                meta={'verifyLockedUntil': self._format_timestamp(otp_record.verify_locked_until)},
            )

        if not verify_otp_code(payload.code, otp_record.code_hash):
            otp_record.verification_attempts += 1
            locked_until = self._next_verify_locked_until(
                otp_record.verification_attempts,
                now(),
            )
            otp_record.verify_locked_until = locked_until
            self._session.add(otp_record)
            await self._session.commit()
            if locked_until is not None:
                raise ManualSignupError(
                    status_code=400,
                    code='OTP_LOCKED',
                    message='Too many incorrect attempts. Try again later.',
                    meta={'verifyLockedUntil': self._format_timestamp(locked_until)},
                )
            raise ManualSignupError(
                status_code=400,
                code='OTP_INVALID',
                message='Invalid or expired verification code.',
            )

        user = await self._session.get(User, otp_record.user_id)
        if user is None:
            raise ManualSignupError(
                status_code=400,
                code='OTP_INVALID',
                message='Invalid or expired verification code.',
            )

        user.status = UserStatus.ACTIVE
        user.is_active = True
        user.is_verified = True
        self._session.add(user)
        await self._session.delete(otp_record)
        await self._session.commit()

        return signup_schemas.OtpVerifyResponse(activated=True)

    async def resume_pending(
        self, payload: signup_schemas.PendingSignupResumeRequest
    ) -> ResumePendingOutcome:
        user = await self._get_user_by_identifier(payload.identifier)
        if user is None:
            raise _pending_resume_error()
        if user.status != UserStatus.UNVERIFIED or user.is_active:
            raise _pending_resume_error()
        if not user.email:
            raise _pending_resume_error()

        verified, updated_hash = PASSWORD_HELPER.verify_and_update(
            payload.password,
            user.hashed_password,
        )
        if not verified:
            raise _pending_resume_error()
        if updated_hash is not None:
            user.hashed_password = updated_hash
            self._session.add(user)

        result = await self._session.execute(
            select(SignupEmailOtp).where(SignupEmailOtp.user_id == user.id)
        )
        otp_record = result.scalar_one_or_none()
        if otp_record is None or is_expired(otp_record.expires_at):
            otp_record, _, _ = await self._maybe_issue_otp(
                user=user,
                otp_record=otp_record,
                email=user.email,
            )

        if otp_record is None:
            raise ManualSignupError(
                status_code=500,
                code='MANUAL_SIGNUP_INCOMPLETE',
                message='Unable to resume pending signup.',
            )

        await self._session.commit()

        pending_token, pending_expires_at = create_pending_signup_token(
            user.id,
            user.university_id,
        )
        response = signup_schemas.PendingSignupStatusResponse(
            email=otp_record.email,
            otp_expires_at=otp_record.expires_at,
            resend_available_at=otp_record.resend_available_at,
            verify_locked_until=otp_record.verify_locked_until,
            resend_locked_until=otp_record.resend_locked_until,
            email_change_locked_until=otp_record.email_change_locked_until,
            email_change_remaining=max(
                settings.manual_signup_email_change_limit - otp_record.email_change_count,
                0,
            ),
        )

        return ResumePendingOutcome(
            response=response,
            pending_token=pending_token,
            pending_expires_at=pending_expires_at,
        )

    async def request_pending_password_reset(
        self, payload: signup_schemas.PendingPasswordResetRequest
    ) -> signup_schemas.PendingPasswordResetRequestResponse:
        user = await self._get_user_by_identifier(payload.identifier)
        if user is None or user.status != UserStatus.UNVERIFIED or user.is_active or not user.email:
            return signup_schemas.PendingPasswordResetRequestResponse(
                message='If the account exists, reset instructions will be sent shortly.'
            )

        await self._session.execute(
            update(VerificationToken)
            .where(
                VerificationToken.user_id == user.id,
                VerificationToken.intent == VerificationIntent.RESET_PASSWORD,
                VerificationToken.used_at.is_(None),
            )
            .values(used_at=now()),
        )

        token_jti = str(uuid4())
        token_payload = {
            'sub': str(user.id),
            'password_fgpt': PASSWORD_HELPER.hash(user.hashed_password),
            'aud': UserManager.reset_password_token_audience,
            'jti': token_jti,
        }
        token = generate_jwt(
            token_payload,
            UserManager.reset_password_token_secret,
            UserManager.reset_password_token_lifetime_seconds,
        )
        expires_at = now() + timedelta(seconds=UserManager.reset_password_token_lifetime_seconds)
        record = VerificationToken(
            user_id=user.id,
            university_id=user.university_id,
            intent=VerificationIntent.RESET_PASSWORD,
            jti=token_jti,
            expires_at=expires_at,
        )
        self._session.add(record)
        await self._session.commit()

        try:
            enqueue_reset_password_email(
                recipient=user.email,
                token=token,
                flow='manual-signup-pending',
            )
        except EmailEnqueueError as exc:
            logger.warning(
                'manual_signup.pending_reset_enqueue_failed',
                extra={'user_id': user.id, 'reason': str(exc)},
            )

        return signup_schemas.PendingPasswordResetRequestResponse(
            message='If the account exists, reset instructions will be sent shortly.'
        )

    async def confirm_pending_password_reset(
        self, payload: signup_schemas.PendingPasswordResetConfirmRequest
    ) -> signup_schemas.PendingPasswordResetConfirmResponse:
        _validate_password(payload.new_password, payload.confirm_password)

        token_payload = self._decode_reset_token_payload(payload.token)
        try:
            user_id = int(token_payload['sub'])
            password_fgpt = str(token_payload['password_fgpt'])
            token_jti = str(token_payload['jti'])
        except (KeyError, TypeError, ValueError) as exc:
            raise _pending_password_reset_error() from exc

        result = await self._session.execute(
            select(VerificationToken)
            .where(
                VerificationToken.jti == token_jti,
                VerificationToken.intent == VerificationIntent.RESET_PASSWORD,
            )
            .limit(1)
        )
        token_record = result.scalar_one_or_none()
        if token_record is None or token_record.user_id != user_id:
            raise _pending_password_reset_error()

        current_time = now()
        if token_record.used_at is not None:
            raise _pending_password_reset_error()
        expires_at = token_record.expires_at
        if expires_at.tzinfo is None:
            if expires_at <= current_time.replace(tzinfo=None):
                raise _pending_password_reset_error()
        else:
            if ensure_timezone(expires_at) <= current_time:
                raise _pending_password_reset_error()

        user = await self._session.get(User, user_id)
        if user is None:
            raise _pending_password_reset_error()
        if user.status != UserStatus.UNVERIFIED or user.is_active:
            raise _pending_password_reset_error()

        valid_fingerprint, _ = PASSWORD_HELPER.verify_and_update(
            user.hashed_password,
            password_fgpt,
        )
        if not valid_fingerprint:
            raise _pending_password_reset_error()

        same_password, _ = PASSWORD_HELPER.verify_and_update(
            payload.new_password,
            user.hashed_password,
        )
        if same_password:
            raise _password_error('New password must be different from your current password.')

        user.hashed_password = PASSWORD_HELPER.hash(payload.new_password)
        user.token_version += 1
        token_record.mark_used(current_time)
        self._session.add_all([user, token_record])
        await self._session.commit()

        return signup_schemas.PendingPasswordResetConfirmResponse(ok=True)

    async def resend_otp(
        self,
        token: str,
        _payload: signup_schemas.OtpResendRequest | None,
        *,
        request_id: str | None = None,
    ) -> signup_schemas.OtpResendResponse:
        otp_record: SignupEmailOtp | None = None
        async with self._session.begin():
            user, otp_record = await self._get_pending_user_and_otp(token)

            if is_locked(otp_record.resend_locked_until):
                raise ManualSignupError(
                    status_code=400,
                    code='OTP_RESEND_LOCKED',
                    message='Resend is temporarily locked. Please wait before trying again.',
                    meta={
                        'resendLockedUntil': self._format_timestamp(otp_record.resend_locked_until)
                    },
                )

            if self._is_future(otp_record.resend_available_at):
                raise ManualSignupError(
                    status_code=400,
                    code='OTP_RESEND_COOLDOWN',
                    message='Please wait before requesting another code.',
                    meta={
                        'resendAvailableAt': self._format_timestamp(otp_record.resend_available_at)
                    },
                )

            otp_record, sent, otp_code = await self._maybe_issue_otp(
                user=user,
                otp_record=otp_record,
                email=otp_record.email,
                send_email=False,
            )
            if not sent:
                raise ManualSignupError(
                    status_code=400,
                    code='OTP_RESEND_COOLDOWN',
                    message='Please wait before requesting another code.',
                    meta={
                        'resendAvailableAt': self._format_timestamp(otp_record.resend_available_at)
                    },
                )

            if otp_code is None:
                raise ManualSignupError(
                    status_code=500,
                    code='MANUAL_SIGNUP_INCOMPLETE',
                    message='Unable to resend verification code.',
                )

            await self._enqueue_manual_signup_otp(
                recipient=otp_record.email,
                code=otp_code,
                flow='manual_signup.otp.resend',
                request_id=request_id,
            )

        if otp_record is None:  # pragma: no cover - defensive guard
            raise ManualSignupError(
                status_code=500,
                code='MANUAL_SIGNUP_INCOMPLETE',
                message='Unable to resend verification code.',
            )

        return signup_schemas.OtpResendResponse(
            otp_expires_at=otp_record.expires_at,
            resend_available_at=otp_record.resend_available_at,
            resend_locked_until=otp_record.resend_locked_until,
        )

    async def change_email(
        self,
        token: str,
        payload: signup_schemas.SignupEmailChangeRequest,
        *,
        request_id: str | None = None,
    ) -> signup_schemas.SignupEmailChangeResponse:
        user, otp_record = await self._get_pending_user_and_otp(token)

        current_time = now()
        if is_locked(otp_record.email_change_locked_until):
            otp_record.email_change_locked_until = current_time + timedelta(
                seconds=settings.manual_signup_email_change_lock_seconds
            )
            self._session.add(otp_record)
            await self._session.commit()
            raise ManualSignupError(
                status_code=400,
                code='EMAIL_CHANGE_LOCKED',
                message='Email changes are temporarily locked. Please wait before trying again.',
                meta={
                    'emailChangeLockedUntil': self._format_timestamp(
                        otp_record.email_change_locked_until
                    )
                },
            )
        try:
            old_email = (payload.old_email or '').strip().lower()
            new_email = (payload.new_email or '').strip().lower()
            if not old_email or not new_email:
                raise ManualSignupError(
                    status_code=400,
                    code='EMAIL_INVALID',
                    message='Email is required.',
                )
            if old_email != otp_record.email.lower():
                raise ManualSignupError(
                    status_code=400,
                    code='EMAIL_MISMATCH',
                    message='Email does not match the current pending signup.',
                )
            if old_email == new_email:
                raise ManualSignupError(
                    status_code=400,
                    code='EMAIL_INVALID',
                    message='New email must be different from your current email.',
                )

            verified, updated_hash = PASSWORD_HELPER.verify_and_update(
                payload.password,
                user.hashed_password,
            )
            if not verified:
                raise _pending_password_invalid_error()
            if updated_hash is not None:
                user.hashed_password = updated_hash
                self._session.add(user)

            email_match = await self._session.execute(
                select(User.id).where(func.lower(User.email) == new_email).limit(1)
            )
            existing_user_id = email_match.scalar_one_or_none()
            if existing_user_id is not None and existing_user_id != user.id:
                self._log_conflict('email', context='email_change')
                raise _details_conflict_error('email')

            otp_code = generate_otp_code()
            otp_hash = hash_otp_code(otp_code)
            otp_record.code_hash = otp_hash
            otp_record.expires_at = current_time + timedelta(
                seconds=settings.manual_signup_otp_ttl_seconds
            )
            otp_record.verification_attempts = 0
            otp_record.verify_locked_until = None
            otp_record.last_sent_at = current_time
            otp_record.email = new_email
            otp_record.resend_available_at = self._next_resend_available_at(
                current_time, otp_record.resend_count
            )

            otp_record.email_change_count += 1
            if otp_record.email_change_count >= settings.manual_signup_email_change_limit:
                otp_record.email_change_locked_until = current_time + timedelta(
                    seconds=settings.manual_signup_email_change_lock_seconds
                )
            else:
                otp_record.email_change_locked_until = None

            user.email = new_email
            self._session.add_all([user, otp_record])

            await self._enqueue_manual_signup_otp(
                recipient=new_email,
                code=otp_code,
                flow='manual_signup.email_change',
                request_id=request_id,
            )
        except ManualSignupError:
            await self._session.rollback()
            raise
        except Exception:
            await self._session.rollback()
            raise

        await self._session.commit()

        return signup_schemas.SignupEmailChangeResponse(
            email=new_email,
            otp_expires_at=otp_record.expires_at,
            resend_available_at=otp_record.resend_available_at,
            email_change_locked_until=otp_record.email_change_locked_until,
        )


__all__ = [
    'CreateAccountOutcome',
    'ManualSignupError',
    'ManualSignupService',
]
