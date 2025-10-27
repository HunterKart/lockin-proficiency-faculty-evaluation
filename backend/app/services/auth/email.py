"""Email helper functions for authentication workflows."""

import base64
import builtins
import logging
from functools import lru_cache
from importlib import resources
from urllib.parse import urljoin

from fastapi import BackgroundTasks
from pydantic import EmailStr, SecretStr

if not hasattr(builtins, 'SecretStr'):  # Compatibility patch for fastapi-mail
    builtins.SecretStr = SecretStr

from fastapi_mail import ConnectionConfig, FastMail, MessageSchema

from app.core.config import settings
from app.services.auth._assets import __name__ as assets_package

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


@lru_cache(1)
def _embedded_logo_data_uri() -> str | None:
    """Load the packaged logo asset and return it as a data URI."""

    try:
        logo_bytes = resources.files(assets_package).joinpath('proficiency-logo.svg').read_bytes()
    except (FileNotFoundError, IsADirectoryError):  # pragma: no cover - defensive
        logger.warning('auth_email.logo_missing')
        return None

    encoded = base64.b64encode(logo_bytes).decode()
    return f'data:image/svg+xml;base64,{encoded}'


def _resolve_logo_url() -> str | None:
    """Return the configured logo URL or fall back to the embedded asset."""

    if settings.auth_email_logo_url:
        return settings.auth_email_logo_url
    return _embedded_logo_data_uri()


def _logo_markup(logo_url: str | None) -> str:
    """Return the HTML snippet for rendering the logo."""

    if logo_url:
        return (
            f'<img src="{logo_url}" alt="Proficiency" '
            'style="height:36px; width:auto; display:inline-block;" />'
        )
    return (
        '<span style="font-size:18px; font-weight:600; color:#2563eb; display:inline-block;">'
        'Proficiency'
        '</span>'
    )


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
        logo_url = _resolve_logo_url()
        # Simple, inbox-friendly layout inspired by the auth UI branding.
        body = f"""\
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
    <title>Reset your Proficiency password</title>
  </head>
  <body
    style="
      margin:0;
      padding:24px;
      background-color:#f4f6f8;
      font-family:Helvetica,Arial,sans-serif;
      color:#202124;
    "
  >
    <table
      role="presentation"
      cellspacing="0"
      cellpadding="0"
      border="0"
      align="center"
      style="width:100%; max-width:560px; margin:0 auto;"
    >
      <tr>
        <td style="padding:24px 32px; background-color:#ffffff; border-radius:16px;">
          <div style="text-align:center; margin-bottom:24px;">
            {_logo_markup(logo_url)}
          </div>
          <h1 style="margin:0 0 16px; font-size:24px; font-weight:600; color:#111827;">
            Password reset requested
          </h1>
          <p style="margin:0 0 16px; font-size:15px; line-height:1.6; color:#374151;">
            We received a request to reset your Proficiency password. Use the secure button below
            within the next 60 minutes to choose a new one.
          </p>
          <div style="text-align:center; margin:32px 0;">
            <a
              href="{reset_link}"
              style="
                display:inline-block;
                padding:12px 24px;
                background-color:#2563eb;
                color:#ffffff;
                text-decoration:none;
                font-weight:600;
                border-radius:999px;
              "
            >
              Reset your password
            </a>
          </div>
          <p style="margin:0 0 16px; font-size:14px; line-height:1.6; color:#6b7280;">
            Didn't ask for a reset? It's safe to ignore this email.
            Your password will stay the same.
          </p>
          <p style="margin:0; font-size:12px; line-height:1.6; color:#9ca3af;">
            If the button does not work, copy and paste this link into your browser:<br />
            <span style="word-break:break-all; color:#2563eb;">{reset_link}</span>
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>
"""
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
