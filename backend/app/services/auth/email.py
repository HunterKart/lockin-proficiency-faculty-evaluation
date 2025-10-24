"""Email helper functions for authentication workflows."""

from __future__ import annotations

import builtins
import logging
from functools import lru_cache
from urllib.parse import urljoin

from fastapi import BackgroundTasks
from pydantic import EmailStr, SecretStr

if not hasattr(builtins, 'SecretStr'):  # Compatibility patch for fastapi-mail
    builtins.SecretStr = SecretStr

from fastapi_mail import ConnectionConfig, FastMail, MessageSchema

from app.core.config import settings

logger = logging.getLogger(__name__)

RESET_EMAIL_SUBJECT = 'Reset your Proficiency password'


@lru_cache(1)
def get_mail_config() -> ConnectionConfig:
    """Build a reusable mail configuration from settings."""

    if not settings.mail_server or not settings.mail_port or not settings.mail_from:
        raise RuntimeError('Mail configuration is incomplete; cannot send auth emails.')

    use_starttls = settings.mail_tls is None or settings.mail_tls is True
    use_ssl = settings.mail_tls is False

    return ConnectionConfig(
        MAIL_USERNAME=settings.mail_username,
        MAIL_PASSWORD=settings.mail_password,
        MAIL_FROM=settings.mail_from,
        MAIL_FROM_NAME=settings.mail_from_name,
        MAIL_SERVER=settings.mail_server,
        MAIL_PORT=settings.mail_port,
        MAIL_STARTTLS=use_starttls,
        MAIL_SSL_TLS=use_ssl,
        USE_CREDENTIALS=bool(settings.mail_username),
        VALIDATE_CERTS=True,
    )


@lru_cache(1)
def get_fastmail_client() -> FastMail:
    """Return a cached FastMail client."""

    return FastMail(get_mail_config())


def build_reset_password_link(token: str) -> str:
    """Generate the frontend reset password URL from the token."""

    base_url = settings.frontend_base_url or ''
    path = f'/reset-password?token={token}'
    return urljoin(base_url.rstrip('/') + '/', path.lstrip('/'))


class AuthEmailSender:
    """Helper for dispatching authentication-related emails via FastMail."""

    def __init__(self, mail_client: FastMail | None = None) -> None:
        try:
            self._mail = mail_client or get_fastmail_client()
        except RuntimeError as exc:  # pragma: no cover - configuration guard
            logger.warning('mail_configuration_missing', extra={'reason': str(exc)})
            self._mail = None

    async def send_reset_password_email(
        self,
        *,
        recipient: EmailStr,
        token: str,
        background_tasks: BackgroundTasks | None = None,
    ) -> None:
        """Queue a reset password email with the provided token."""

        if self._mail is None:
            logger.warning('email_sending_skipped', extra={'reason': 'mail client not configured'})
            return

        reset_link = build_reset_password_link(token)
        body = (
            '<p>You requested to reset your Proficiency password.</p>'
            f'<p><a href="{reset_link}">Click here to choose a new password</a>. '
            'This link expires in 60 minutes.</p>'
            '<p>If you did not request this, you can ignore this email.</p>'
        )
        message = MessageSchema(
            subject=RESET_EMAIL_SUBJECT,
            recipients=[recipient],
            body=body,
            subtype='html',
        )
        if background_tasks:
            background_tasks.add_task(self._mail.send_message, message)
        else:
            await self._mail.send_message(message)


def get_auth_email_sender() -> AuthEmailSender:
    """Dependency helper to provide an email sender instance."""

    return AuthEmailSender()
