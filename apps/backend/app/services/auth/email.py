"""Email helper functions for authentication workflows."""

import builtins
import logging
from functools import lru_cache
from importlib import resources
from io import BytesIO
from urllib.parse import quote, urljoin, urlparse

from fastapi import BackgroundTasks
from pydantic import SecretStr
from starlette.datastructures import UploadFile

if not hasattr(builtins, 'SecretStr'):  # Compatibility patch for fastapi-mail
    builtins.SecretStr = SecretStr

from fastapi_mail import ConnectionConfig, FastMail, MessageSchema

from app.core.config import settings
from app.services.auth._assets import __name__ as assets_package

logger = logging.getLogger(__name__)

RESET_EMAIL_SUBJECT = 'Reset your Proficiency password'
EMAIL_CHANGE_SUBJECT = 'Confirm your new Proficiency email'
SIGNUP_OTP_SUBJECT = 'Your Proficiency signup verification code'
EMAIL_HEALTHCHECK_SUBJECT = 'Proficiency email health check'
_INLINE_LOGO_CID = 'proficiency-logo'
_INLINE_LOGO_FILENAME = 'proficiency-logo.png'
_DISALLOWED_LOGO_HOSTS = {'localhost', '127.0.0.1', '0.0.0.0', '::1'}


class MailSenderUnavailableError(RuntimeError):
    """Raised when the mail client is not available or misconfigured."""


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
        USE_CREDENTIALS=settings.use_credentials,
        VALIDATE_CERTS=settings.validate_certs,
        TIMEOUT=settings.mail_timeout,
        LOCAL_HOSTNAME=settings.mail_local_hostname,
    )


@lru_cache(1)
def get_fastmail_client() -> FastMail:
    """Return a cached FastMail client."""

    return FastMail(get_mail_config())


def build_reset_password_link(token: str, *, flow: str | None = None) -> str:
    """Generate the frontend reset password URL from the token."""

    base_url = settings.frontend_base_url or ''
    path = f'/reset-password?token={token}'
    if flow:
        path = f'{path}&flow={quote(flow)}'
    return urljoin(base_url.rstrip('/') + '/', path.lstrip('/'))


def build_email_change_link(token: str) -> str:
    """Generate the frontend manage profile URL prefilled with the email-change token."""

    base_url = settings.frontend_base_url or ''
    path = f'/dashboard?view=profile&email_change_token={token}'
    return urljoin(base_url.rstrip('/') + '/', path.lstrip('/'))


@lru_cache(1)
def _load_embedded_logo_bytes() -> bytes | None:
    """Load the packaged logo asset bytes for inline embedding."""

    try:
        return resources.files(assets_package).joinpath(_INLINE_LOGO_FILENAME).read_bytes()
    except (FileNotFoundError, IsADirectoryError):  # pragma: no cover - defensive
        logger.warning('auth_email.logo_missing')
        return None


def _is_public_logo_url(value: str) -> bool:
    parsed = urlparse(value)
    if parsed.scheme not in {'http', 'https'}:
        return False
    host = (parsed.hostname or '').strip().lower()
    if not host or host in _DISALLOWED_LOGO_HOSTS:
        return False
    return True


def _build_inline_logo_attachment() -> dict[str, object] | None:
    logo_bytes = _load_embedded_logo_bytes()
    if logo_bytes is None:
        return None

    return {
        'file': UploadFile(file=BytesIO(logo_bytes), filename=_INLINE_LOGO_FILENAME),
        'mime_type': 'image',
        'mime_subtype': 'png',
        'headers': {
            'Content-ID': f'<{_INLINE_LOGO_CID}>',
            'Content-Disposition': f'inline; filename="{_INLINE_LOGO_FILENAME}"',
        },
    }


def _resolve_logo_rendering() -> tuple[str, list[dict[str, object]]]:
    configured_logo_url = (settings.auth_email_logo_url or '').strip()
    if configured_logo_url:
        if _is_public_logo_url(configured_logo_url):
            return _logo_markup(configured_logo_url), []
        logger.warning(
            'auth_email.logo_url_not_public',
            extra={'logo_url': configured_logo_url},
        )

    inline_attachment = _build_inline_logo_attachment()
    if inline_attachment is not None:
        return _logo_markup(f'cid:{_INLINE_LOGO_CID}'), [inline_attachment]

    return _logo_markup(None), []


def _logo_markup(logo_url: str | None) -> str:
    """Return the HTML snippet for rendering the logo."""

    if logo_url:
        return (
            f'<img src="{logo_url}" alt="Proficiency" '
            'style="height:88px; width:auto; display:inline-block;" />'
        )
    return (
        '<span style="font-size:18px; font-weight:600; color:#2563eb; display:inline-block;">'
        'Proficiency'
        '</span>'
    )


class AuthEmailSender:
    """Helper for dispatching authentication-related emails via FastMail."""

    def __init__(self, mail_client: FastMail | None = None) -> None:
        self._mail_error_reason: str | None = None
        try:
            self._mail = mail_client or get_fastmail_client()
        except RuntimeError as exc:  # pragma: no cover - configuration guard
            logger.warning('mail_configuration_missing', extra={'reason': str(exc)})
            self._mail = None
            self._mail_error_reason = str(exc)

    def _ensure_mail(self) -> FastMail:
        if self._mail is None:
            reason = self._mail_error_reason or 'mail client not configured'
            raise MailSenderUnavailableError(reason)
        return self._mail

    async def send_reset_password_email(
        self,
        *,
        recipient: str,
        token: str,
        flow: str | None = None,
        background_tasks: BackgroundTasks | None = None,
    ) -> None:
        """Queue a reset password email with the provided token."""

        try:
            mail = self._ensure_mail()
        except MailSenderUnavailableError as exc:
            logger.warning('email_sending_unavailable', extra={'reason': str(exc)})
            raise

        reset_link = build_reset_password_link(token, flow=flow)
        logo_markup, logo_attachments = _resolve_logo_rendering()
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
            {logo_markup}
          </div>
          <h1 style="margin:0 0 16px; font-size:24px; font-weight:600; color:#111827;">
            Password reset requested
          </h1>
          <p style="margin:0 0 16px; font-size:15px; line-height:1.6; color:#374151;">
            We received a request to reset your Proficiency password. Use the secure button below
            within the next 30 minutes to choose a new one.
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
            attachments=logo_attachments,
        )
        if background_tasks:
            background_tasks.add_task(mail.send_message, message)
        else:
            await mail.send_message(message)

    async def send_email_change_verification(
        self,
        *,
        recipient: str,
        token: str,
        new_email: str,
        background_tasks: BackgroundTasks | None = None,
    ) -> None:
        """Queue an email change verification email containing the token.

        This message instructs the user to copy the token into the Manage Profile page to confirm
        their new email address.
        """

        try:
            mail = self._ensure_mail()
        except MailSenderUnavailableError as exc:
            logger.warning('email_sending_unavailable', extra={'reason': str(exc)})
            raise

        logo_markup, logo_attachments = _resolve_logo_rendering()
        confirm_link = build_email_change_link(token)
        body = f"""\
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
    <title>Confirm your new Proficiency email</title>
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
            {logo_markup}
          </div>
          <h1 style="margin:0 0 16px; font-size:24px; font-weight:600; color:#111827;">
            Confirm your new email
          </h1>
          <p style="margin:0 0 16px; font-size:15px; line-height:1.6; color:#374151;">
            We received a request to change your Proficiency account email to
            <strong>{new_email}</strong>.
          </p>
          <p style="margin:0 0 16px; font-size:15px; line-height:1.6; color:#374151;">
            To confirm this change, copy the token below and paste it into the
            <em>Confirm email change</em> form on your Manage Profile page.
          </p>
          <div style="text-align:center; margin:24px 0;">
            <a
              href="{confirm_link}"
              style="
                display:inline-block;
                padding:12px 20px;
                background-color:#2563eb;
                color:#ffffff;
                text-decoration:none;
                font-weight:600;
                border-radius:999px;
              "
            >
              Confirm email change
            </a>
          </div>
          <div style="text-align:center; margin:24px 0;">
            <code
              style="
                display:inline-block;
                padding:10px 14px;
                background:#f3f4f6;
                border-radius:8px;
                font-size:16px;
                color:#111827;
              "
            >
              {token}
            </code>
          </div>
          <p style="margin:0 0 16px; font-size:14px; line-height:1.6; color:#6b7280;">
            If you didn't request this, you can ignore this message.
          </p>
        </td>
      </tr>
    </table>
  </body>
  </html>
"""
        message = MessageSchema(
            subject=EMAIL_CHANGE_SUBJECT,
            recipients=[recipient],
            body=body,
            subtype='html',
            attachments=logo_attachments,
        )
        if background_tasks:
            background_tasks.add_task(mail.send_message, message)
        else:
            await mail.send_message(message)

    async def send_manual_signup_otp(
        self,
        *,
        recipient: str,
        code: str,
        expires_in_minutes: int | None = None,
        background_tasks: BackgroundTasks | None = None,
    ) -> None:
        """Queue a manual signup OTP email with the provided 6-digit code."""

        try:
            mail = self._ensure_mail()
        except MailSenderUnavailableError as exc:
            logger.warning('email_sending_unavailable', extra={'reason': str(exc)})
            raise

        resolved_minutes = expires_in_minutes
        if resolved_minutes is None:
            resolved_minutes = max(1, settings.manual_signup_otp_ttl_seconds // 60)

        logo_markup, logo_attachments = _resolve_logo_rendering()
        body = f"""\
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
    <title>Verify your signup</title>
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
            {logo_markup}
          </div>
          <h1 style="margin:0 0 16px; font-size:24px; font-weight:600; color:#111827;">
            Verify your signup
          </h1>
          <p style="margin:0 0 16px; font-size:15px; line-height:1.6; color:#374151;">
            Enter the verification code below to finish activating your Proficiency account.
            This code expires in {resolved_minutes} minutes.
          </p>
          <div style="text-align:center; margin:24px 0;">
            <code
              style="
                display:inline-block;
                padding:12px 18px;
                background:#f3f4f6;
                border-radius:8px;
                font-size:20px;
                color:#111827;
                letter-spacing:4px;
              "
            >
              {code}
            </code>
          </div>
          <p style="margin:0; font-size:13px; line-height:1.6; color:#6b7280;">
            If you did not request this signup, you can safely ignore this email.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>
"""
        message = MessageSchema(
            subject=SIGNUP_OTP_SUBJECT,
            recipients=[recipient],
            body=body,
            subtype='html',
            attachments=logo_attachments,
        )
        if background_tasks:
            background_tasks.add_task(mail.send_message, message)
        else:
            await mail.send_message(message)

    async def send_email_healthcheck(
        self,
        *,
        recipient: str,
        request_id: str | None = None,
        background_tasks: BackgroundTasks | None = None,
    ) -> None:
        """Send a small admin-triggered email to verify SMTP delivery end-to-end."""

        try:
            mail = self._ensure_mail()
        except MailSenderUnavailableError as exc:
            logger.warning('email_sending_unavailable', extra={'reason': str(exc)})
            raise

        request_id_note = (
            f'<p style="margin:8px 0 0; color:#6b7280;">Request ID: {request_id}</p>'
            if request_id
            else ''
        )
        body = f"""\
<!DOCTYPE html>
<html lang="en">
  <body style="font-family:Helvetica,Arial,sans-serif; color:#111827; padding:24px;">
    <h1 style="font-size:20px; margin:0 0 12px;">Email health check</h1>
    <p style="margin:0;">
      This is a Proficiency admin-triggered test email to confirm SMTP delivery is working.
    </p>
    {request_id_note}
  </body>
</html>
"""
        message = MessageSchema(
            subject=EMAIL_HEALTHCHECK_SUBJECT,
            recipients=[recipient],
            body=body,
            subtype='html',
        )
        if background_tasks:
            background_tasks.add_task(mail.send_message, message)
        else:
            await mail.send_message(message)


def get_auth_email_sender() -> AuthEmailSender:
    """Dependency helper to provide an email sender instance."""

    return AuthEmailSender()
