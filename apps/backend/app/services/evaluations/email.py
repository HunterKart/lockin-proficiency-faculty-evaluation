from __future__ import annotations

import builtins
import logging
from functools import lru_cache
from html import escape

from fastapi_mail import FastMail, MessageSchema
from pydantic import SecretStr

if not hasattr(builtins, 'SecretStr'):  # pragma: no cover - compatibility guard
    builtins.SecretStr = SecretStr

from app.services.auth.email import MailSenderUnavailableError, get_fastmail_client

logger = logging.getLogger(__name__)


def _render_assignment_email_html(*, subject: str, content: str) -> str:
    safe_subject = escape(subject)
    safe_content = escape(content)
    return f"""\
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
    <title>{safe_subject}</title>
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
        <td style="padding:24px 28px; background-color:#ffffff; border-radius:12px;">
          <p
            style="
              margin:0 0 12px;
              font-size:12px;
              font-weight:600;
              letter-spacing:0.04em;
              text-transform:uppercase;
              color:#6b7280;
            "
          >
            Proficiency
          </p>
          <h1 style="margin:0 0 14px; font-size:22px; line-height:1.3; color:#111827;">
            {safe_subject}
          </h1>
          <p style="margin:0; font-size:15px; line-height:1.7; color:#374151;">
            {safe_content}
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>
"""


@lru_cache(1)
def _mail_client() -> FastMail:
    return get_fastmail_client()


class EvaluationAssignmentEmailSender:
    """Send assignment notification emails through the shared FastMail transport."""

    def __init__(self, mail_client: FastMail | None = None) -> None:
        self._mail_error_reason: str | None = None
        try:
            self._mail = mail_client or _mail_client()
        except RuntimeError as exc:  # pragma: no cover - configuration guard
            logger.warning('evaluation_email.mail_disabled', extra={'reason': str(exc)})
            self._mail = None
            self._mail_error_reason = str(exc)

    def _ensure_mail(self) -> FastMail:
        if self._mail is None:
            raise MailSenderUnavailableError(
                self._mail_error_reason or 'mail client not configured'
            )
        return self._mail

    async def send_assignment_notification_email(
        self,
        *,
        recipient_email: str,
        subject: str,
        content: str,
    ) -> None:
        mail = self._ensure_mail()
        message = MessageSchema(
            subject=subject,
            recipients=[recipient_email],
            body=_render_assignment_email_html(subject=subject, content=content),
            subtype='html',
        )
        await mail.send_message(message)


@lru_cache(1)
def get_evaluation_assignment_email_sender() -> EvaluationAssignmentEmailSender:
    return EvaluationAssignmentEmailSender()


__all__ = [
    'EvaluationAssignmentEmailSender',
    'MailSenderUnavailableError',
    'get_evaluation_assignment_email_sender',
]
