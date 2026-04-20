from __future__ import annotations

import logging
import re
from collections.abc import AsyncIterator
from datetime import timedelta
from typing import Annotated, Any
from uuid import uuid4

import jwt
from fastapi import Depends, Request
from fastapi.security import OAuth2PasswordRequestForm
from fastapi_users import BaseUserManager, FastAPIUsers, IntegerIDMixin
from fastapi_users import exceptions as user_exceptions
from fastapi_users.authentication import (
    AuthenticationBackend,
    CookieTransport,
    JWTStrategy,
)
from fastapi_users.exceptions import InvalidPasswordException, UserInactive
from fastapi_users.jwt import generate_jwt
from fastapi_users_db_sqlalchemy import SQLAlchemyUserDatabase
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.identifiers import normalize_email
from app.core.timezone import ensure_timezone, now
from app.db.session import get_session
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.models.verification_token import VerificationIntent, VerificationToken
from app.services.auth import session_store as session_store_module
from app.services.auth.audit import AuditEvent, AuthAuditAction, log_auth_event
from app.services.auth.forgot_policy import ForgotPasswordPolicyService
from app.services.auth.session_store import AuthSessionStore
from app.services.auth.strategy import AuthSessionStrategy
from app.services.queue import EmailEnqueueError, enqueue_reset_password_email

DEFAULT_SESSION_TTL_SECONDS = settings.auth_access_session_ttl_seconds
AUTH_COOKIE_NAME = 'proficiency-auth'
REFRESH_COOKIE_NAME = 'proficiency-refresh'
# Backward compatibility for modules that still import the legacy constant name.
REMEMBER_COOKIE_NAME = REFRESH_COOKIE_NAME

logger = logging.getLogger(__name__)


class ResetTokenAlreadyUsedError(Exception):
    """Raised when a reset token has already been consumed."""

    def __init__(self, token: VerificationToken) -> None:
        self.token = token


class ResetTokenExpiredError(Exception):
    """Raised when a reset token has expired."""

    def __init__(self, token: VerificationToken) -> None:
        self.token = token


class ResetPasswordReuseError(Exception):
    """Raised when the new password matches the current password."""

    def __init__(self, user: User) -> None:
        self.user = user


async def get_user_db(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> AsyncIterator[SQLAlchemyUserDatabase]:
    """Provide a SQLAlchemy user database instance."""

    yield SQLAlchemyUserDatabase(session, User)


class UserManager(IntegerIDMixin, BaseUserManager[User, int]):
    """Customize FastAPI Users manager with password policy and username login."""

    reset_password_token_secret = settings.secret_key
    verification_token_secret = settings.secret_key
    reset_password_token_lifetime_seconds = 30 * 60

    async def validate_password(self, password: str, user: User | None = None) -> None:
        """Enforce password complexity: 8–25 chars with letter, number, and symbol."""

        if not 8 <= len(password) <= 25:
            raise InvalidPasswordException(
                reason='Password must be between 8 and 25 characters long.'
            )

        if not re.search(r'[A-Za-z]', password):
            raise InvalidPasswordException(reason='Password must contain at least one letter.')
        if not re.search(r'[0-9]', password):
            raise InvalidPasswordException(reason='Password must contain at least one number.')
        if not re.search(r'[^A-Za-z0-9]', password):
            raise InvalidPasswordException(reason='Password must contain at least one symbol.')

    async def authenticate(self, credentials: OAuth2PasswordRequestForm) -> User | None:
        """Allow login using either email (case-insensitive) or username."""

        identifier = (credentials.username or '').strip()
        if not identifier:
            self.password_helper.hash(credentials.password)
            return None

        try:
            user = await self.get_by_email(identifier)
        except user_exceptions.UserNotExists:
            user = await self._get_by_username(identifier)

        if user is None:
            self.password_helper.hash(credentials.password)
            return None

        verified, updated_password_hash = self.password_helper.verify_and_update(
            credentials.password,
            user.hashed_password,
        )
        if not verified:
            return None

        if updated_password_hash is not None:
            await self.user_db.update(user, {'hashed_password': updated_password_hash})

        if not await self.is_auth_permitted(user):
            raise UserInactive()

        return user

    async def is_auth_permitted(self, user: User) -> bool:
        if not user.is_active or user.status in {
            UserStatus.INACTIVE,
            UserStatus.LOCKED,
        }:
            return False
        if user.university_id is None:
            return True

        roles_result = await self.user_db.session.execute(
            select(Role.name)
            .join(UserRole, UserRole.role_id == Role.id)
            .where(UserRole.user_id == user.id)
        )
        roles = {RoleName(row[0]) for row in roles_result.all()}
        if RoleName.PLATFORM_ADMIN in roles:
            return True

        university = await self.user_db.session.get(University, user.university_id)
        if university is None:
            return False
        return university.status != 'inactive'

    async def forgot_password(
        self, user: User, request: Request | None = None
    ) -> None:  # pragma: no cover - exercised via integration tests
        """Generate a single-use reset token backed by the verification_tokens table."""

        if not user.is_active:
            raise user_exceptions.UserInactive()

        await self._invalidate_existing_reset_tokens(user.id)

        token_jti = str(uuid4())
        token_payload = {
            'sub': str(user.id),
            'password_fgpt': self.password_helper.hash(user.hashed_password),
            'aud': self.reset_password_token_audience,
            'jti': token_jti,
        }
        token = generate_jwt(
            token_payload,
            self.reset_password_token_secret,
            self.reset_password_token_lifetime_seconds,
        )
        expires_at = now() + timedelta(seconds=self.reset_password_token_lifetime_seconds)
        record = VerificationToken(
            user_id=user.id,
            university_id=user.university_id,
            intent=VerificationIntent.RESET_PASSWORD,
            jti=token_jti,
            expires_at=expires_at,
        )
        self.user_db.session.add(record)
        await self.user_db.session.flush()

        await self.on_after_forgot_password(user, token, request)

    async def _get_by_username(self, username: str) -> User | None:
        """Resolve user via username lookup."""

        stmt = select(User).where(User.username == username)
        result = await self.user_db.session.execute(stmt)
        return result.scalar_one_or_none()

    async def _invalidate_existing_reset_tokens(self, user_id: int) -> None:
        """Mark any outstanding reset tokens as used to enforce single-use semantics."""

        current_time = now()
        await self.user_db.session.execute(
            update(VerificationToken)
            .where(
                VerificationToken.user_id == user_id,
                VerificationToken.intent == VerificationIntent.RESET_PASSWORD,
                VerificationToken.used_at.is_(None),
            )
            .values(used_at=current_time),
        )

    async def on_after_register(
        self, user: User, request: Request | None = None
    ) -> None:  # pragma: no cover - side effects only
        """Hook for post-registration events (auditing queued later)."""

    async def on_after_forgot_password(
        self, user: User, token: str, request: Request | None = None
    ) -> None:  # pragma: no cover
        """Send reset email and record audit trail."""

        request_id = getattr(request.state, 'request_id', None) if request else None
        try:
            enqueue_reset_password_email(
                recipient=user.email,
                token=token,
                request_id=request_id,
            )
        except EmailEnqueueError as exc:  # pragma: no cover - defensive: never block flow
            logger.warning(
                'forgot_password.email_enqueue_failed',
                extra={
                    'user_id': user.id,
                    'reason': str(exc),
                    'request_id': request_id,
                },
            )

        ip_address = ''
        if request and request.client:
            ip_address = request.client.host or ''

        details = {'request_id': request_id} if request_id else None
        await log_auth_event(
            self.user_db.session,
            AuditEvent(
                action=AuthAuditAction.FORGOT_PASSWORD_SENT,
                ip_address=ip_address,
                university_id=user.university_id,
                actor_user_id=user.id,
                details=details,
            ),
        )
        await self.user_db.session.commit()

    async def reset_password(
        self, token: str, password: str, request: Request | None = None
    ) -> User:
        """Reset a user's password with single-use token enforcement."""

        user, token_record = await self._validate_reset_password_token(token)

        await self.validate_password(password, user)
        same_password, _ = self.password_helper.verify_and_update(
            password,
            user.hashed_password,
        )
        if same_password:
            raise ResetPasswordReuseError(user)

        updated_user = await self._update(
            user,
            {
                'password': password,
                'token_version': user.token_version + 1,
            },
        )

        token_record.mark_used(now())
        self.user_db.session.add(token_record)
        await self.user_db.session.flush()

        await self.clear_user_sessions(updated_user.id)

        await self.on_after_reset_password(updated_user, request)

        return updated_user

    async def validate_reset_password_token(self, token: str) -> None:
        """Ensure a reset token is currently valid without consuming it."""

        await self._validate_reset_password_token(token)

    def _decode_reset_token_payload(self, token: str) -> dict[str, Any]:
        """Decode a reset token without enforcing expiry (handled via DB record)."""

        try:
            return jwt.decode(
                token,
                self.reset_password_token_secret,
                algorithms=['HS256'],
                audience=self.reset_password_token_audience,
                options={'verify_exp': False},
            )
        except jwt.PyJWTError as exc:
            raise user_exceptions.InvalidResetPasswordToken() from exc

    async def _get_reset_token_record(self, jti: str) -> VerificationToken | None:
        """Fetch a persisted verification token by its identifier."""

        stmt = (
            select(VerificationToken)
            .where(
                VerificationToken.jti == jti,
                VerificationToken.intent == VerificationIntent.RESET_PASSWORD,
            )
            .limit(1)
        )
        result = await self.user_db.session.execute(stmt)
        return result.scalar_one_or_none()

    async def _validate_reset_password_token(self, token: str) -> tuple[User, VerificationToken]:
        """Shared validation flow used by both validation and reset handlers."""

        payload = self._decode_reset_token_payload(token)
        try:
            user_id = payload['sub']
            password_fingerprint = payload['password_fgpt']
            token_jti = payload['jti']
        except KeyError as exc:  # pragma: no cover - defensive
            raise user_exceptions.InvalidResetPasswordToken() from exc

        try:
            parsed_id = self.parse_id(user_id)
        except user_exceptions.InvalidID as exc:
            raise user_exceptions.InvalidResetPasswordToken() from exc

        token_record = await self._get_reset_token_record(token_jti)
        if token_record is None or token_record.user_id != parsed_id:
            raise user_exceptions.InvalidResetPasswordToken()

        current_time = now()
        if token_record.used_at is not None:
            raise ResetTokenAlreadyUsedError(token_record)
        expires_at = token_record.expires_at
        expires_at = ensure_timezone(expires_at)
        if expires_at <= current_time:
            raise ResetTokenExpiredError(token_record)

        user = await self.get(parsed_id)

        valid_password_fingerprint, _ = self.password_helper.verify_and_update(
            user.hashed_password,
            password_fingerprint,
        )
        if not valid_password_fingerprint:
            raise user_exceptions.InvalidResetPasswordToken()

        if not user.is_active:
            raise user_exceptions.UserInactive()

        return user, token_record

    async def clear_user_sessions(self, user_id: int) -> None:
        """Clear any cached session mappings for the given user."""

        store: AuthSessionStore = session_store_module.get_session_store()
        try:
            await store.clear_user_sessions(user_id)
        except Exception as exc:  # pragma: no cover - defensive logging
            logger.warning(
                'auth_sessions.clear_failed',
                extra={'user_id': user_id, 'reason': str(exc)},
            )

    async def on_after_reset_password(
        self, user: User, request: Request | None = None
    ) -> None:  # pragma: no cover - exercised via integration tests
        """Log password reset success for auditing."""

        request_id = getattr(request.state, 'request_id', None) if request else None
        ip_address = ''
        if request and request.client:
            ip_address = request.client.host or ''

        details = {'request_id': request_id} if request_id else None
        await log_auth_event(
            self.user_db.session,
            AuditEvent(
                action=AuthAuditAction.RESET_SUCCESS,
                ip_address=ip_address,
                university_id=user.university_id,
                actor_user_id=user.id,
                details=details,
            ),
        )

        if settings.auth_forgot_policy_enabled:
            identifier = normalize_email(user.email)
            try:
                policy_service = ForgotPasswordPolicyService()
                await policy_service.mark_reset_completed(identifier)
            except Exception as exc:  # pragma: no cover - defensive logging
                logger.warning(
                    'forgot_password.cooldown_restart_failed',
                    extra={'user_id': user.id, 'reason': str(exc)},
                )

    async def on_after_request_verify(
        self, user: User, token: str, request: Request | None = None
    ) -> None:  # pragma: no cover
        """Hook reserved for audit logging once verification emails are wired."""


cookie_transport = CookieTransport(
    cookie_name=AUTH_COOKIE_NAME,
    cookie_max_age=None,
    cookie_path='/',
    cookie_domain=settings.auth_cookie_domain,
    cookie_secure=settings.auth_cookie_secure,
    cookie_httponly=True,
    cookie_samesite='lax',
)


def get_session_strategy() -> AuthSessionStrategy:
    """Construct the session-backed authentication strategy."""

    legacy = JWTStrategy(secret=settings.secret_key, lifetime_seconds=None)
    return AuthSessionStrategy(
        session_store=session_store_module.get_session_store(),
        legacy_strategy=legacy,
        legacy_grace_seconds=settings.auth_legacy_cookie_grace_seconds,
    )


auth_backend = AuthenticationBackend(
    name='session',
    transport=cookie_transport,
    get_strategy=get_session_strategy,
)


async def get_user_manager(
    user_db: Annotated[SQLAlchemyUserDatabase, Depends(get_user_db)],
) -> AsyncIterator[UserManager]:
    """Provide a user manager dependency for FastAPI Users."""

    yield UserManager(user_db)


fastapi_users = FastAPIUsers[User, int](
    get_user_manager,
    [auth_backend],
)

current_active_user = fastapi_users.current_user(active=True)
current_superuser = fastapi_users.current_user(active=True, superuser=True)
optional_active_user = fastapi_users.current_user(optional=True, active=True)
