from __future__ import annotations

import re
from collections.abc import AsyncIterator
from typing import Optional

from fastapi import Depends, Request
from fastapi.security import OAuth2PasswordRequestForm
from fastapi_users import BaseUserManager, FastAPIUsers, IntegerIDMixin, exceptions as user_exceptions
from fastapi_users.authentication import AuthenticationBackend, CookieTransport, JWTStrategy
from fastapi_users.exceptions import InvalidPasswordException, UserInactive
from fastapi_users_db_sqlalchemy import SQLAlchemyUserDatabase
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.session import get_session
from app.models.user import User, UserStatus

DEFAULT_SESSION_TTL_SECONDS = settings.access_token_expire_minutes * 60
AUTH_COOKIE_NAME = 'proficiency-auth'


async def get_user_db(session: AsyncSession = Depends(get_session)) -> AsyncIterator[SQLAlchemyUserDatabase]:
    """Provide a SQLAlchemy user database instance."""

    yield SQLAlchemyUserDatabase(session, User)


class UserManager(IntegerIDMixin, BaseUserManager[User, int]):
    """Customize FastAPI Users manager with password policy and username login."""

    reset_password_token_secret = settings.secret_key
    verification_token_secret = settings.secret_key

    async def validate_password(self, password: str, user: Optional[User] = None) -> None:
        """Enforce password complexity: 8–16 chars with letter, number, and symbol."""

        if not 8 <= len(password) <= 16:
            raise InvalidPasswordException(reason='Password must be between 8 and 16 characters long.')

        if not re.search(r'[A-Za-z]', password):
            raise InvalidPasswordException(reason='Password must contain at least one letter.')
        if not re.search(r'[0-9]', password):
            raise InvalidPasswordException(reason='Password must contain at least one number.')
        if not re.search(r'[^A-Za-z0-9]', password):
            raise InvalidPasswordException(reason='Password must contain at least one symbol.')

    async def authenticate(self, credentials: OAuth2PasswordRequestForm) -> Optional[User]:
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

        if not user.is_active or user.status in {UserStatus.INACTIVE, UserStatus.LOCKED}:
            raise UserInactive()

        return user

    async def _get_by_username(self, username: str) -> Optional[User]:
        """Resolve user via username lookup."""

        stmt = select(User).where(User.username == username)
        result = await self.user_db.session.execute(stmt)
        return result.scalar_one_or_none()

    async def on_after_register(self, user: User, request: Optional[Request] = None) -> None:  # pragma: no cover - side effects only
        """Hook for post-registration events (auditing queued later)."""

    async def on_after_forgot_password(self, user: User, token: str, request: Optional[Request] = None) -> None:  # pragma: no cover
        """Hook reserved for audit logging once mail helper is ready."""

    async def on_after_request_verify(self, user: User, token: str, request: Optional[Request] = None) -> None:  # pragma: no cover
        """Hook reserved for audit logging once verification emails are wired."""


cookie_transport = CookieTransport(
    cookie_name=AUTH_COOKIE_NAME,
    cookie_max_age=DEFAULT_SESSION_TTL_SECONDS,
    cookie_path='/',
    cookie_secure=False,
    cookie_httponly=True,
    cookie_samesite='lax',
)


def get_jwt_strategy(lifetime_seconds: int = DEFAULT_SESSION_TTL_SECONDS) -> JWTStrategy:
    """Construct a JWT strategy for the configured secret."""

    return JWTStrategy(secret=settings.secret_key, lifetime_seconds=lifetime_seconds)


auth_backend = AuthenticationBackend(
    name='cookie',
    transport=cookie_transport,
    get_strategy=get_jwt_strategy,
)


async def get_user_manager(user_db: SQLAlchemyUserDatabase = Depends(get_user_db)) -> AsyncIterator[UserManager]:
    """Provide a user manager dependency for FastAPI Users."""

    yield UserManager(user_db)


fastapi_users = FastAPIUsers[User, int](
    get_user_manager,
    [auth_backend],
)

current_active_user = fastapi_users.current_user(active=True)
current_superuser = fastapi_users.current_user(active=True, superuser=True)
