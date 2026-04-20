from __future__ import annotations

import builtins
import logging
import re
from functools import lru_cache
from html import escape
from importlib import resources
from typing import Any

from fastapi_mail import FastMail, MessageSchema
from pydantic import SecretStr

if not hasattr(builtins, 'SecretStr'):  # pragma: no cover - compatibility guard
    builtins.SecretStr = SecretStr

from app.core.config import settings
from app.services.auth.email import (  # type: ignore[attr-defined]
    MailSenderUnavailableError,
    get_fastmail_client,
)
from app.services.registration._assets import __name__ as assets_package

logger = logging.getLogger(__name__)


@lru_cache(1)
def _mail_client() -> FastMail:
    """Return a cached FastMail instance."""

    return get_fastmail_client()


@lru_cache(maxsize=8)
def _load_template(name: str) -> str:
    """Load an embedded HTML template."""

    try:
        return resources.files(assets_package).joinpath(name).read_text(encoding='utf-8')
    except FileNotFoundError:  # pragma: no cover - defensive
        logger.error('registration_email.template_missing', extra={'template': name})
        raise


PLACEHOLDER_PATTERN = re.compile(r'\{([a-zA-Z_][a-zA-Z0-9_]*)\}')


def _render_template(name: str, context: dict[str, Any]) -> str:
    """Render an HTML template with the provided context."""

    template = _load_template(name)
    placeholders = set(PLACEHOLDER_PATTERN.findall(template))
    missing_keys = sorted(key for key in placeholders if key not in context)
    if missing_keys:
        missing = missing_keys[0]
        logger.error(
            'registration_email.template_key_missing',
            extra={'template': name, 'missing': missing},
        )
        raise KeyError(missing)

    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        return str(context.get(key, ''))

    return PLACEHOLDER_PATTERN.sub(_replace, template)


def _render_optional_note_html(note: str | None) -> str:
    cleaned_note = (note or '').strip()
    if not cleaned_note:
        return ''
    safe_note = escape(cleaned_note).replace('\n', '<br />')
    return f'<p class="note-detail">{safe_note}</p>'


class RegistrationEmailSender:
    """Facade for dispatching registration-related emails."""

    def __init__(self, mail_client: FastMail | None = None) -> None:
        self._mail_error_reason: str | None = None
        try:
            self._mail = mail_client or _mail_client()
        except RuntimeError as exc:  # pragma: no cover - mail misconfiguration guard
            logger.warning('registration_email.mail_disabled', extra={'reason': str(exc)})
            self._mail = None
            self._mail_error_reason = str(exc)

    def _ensure_mail(self) -> FastMail:
        if self._mail is None:
            reason = self._mail_error_reason or 'mail client not configured'
            raise MailSenderUnavailableError(reason)
        return self._mail

    async def send_confirmation_email(
        self,
        *,
        recipient_email: str,
        registrant_name: str,
        university_name: str,
        request_id: int,
        review_eta: str,
    ) -> None:
        """Send the registrant a confirmation email after submission."""

        try:
            mail = self._ensure_mail()
        except MailSenderUnavailableError:
            raise

        body = _render_template(
            'confirmation_email.html',
            {
                'registrant_name': registrant_name,
                'university_name': university_name,
                'review_eta': review_eta,
            },
        )

        message = MessageSchema(
            subject=settings.registration_confirmation_subject,
            recipients=[recipient_email],
            body=body,
            subtype='html',
        )
        await mail.send_message(message)

    async def send_approval_email(
        self,
        *,
        recipient_email: str,
        registrant_name: str,
        university_name: str,
        request_id: int,
        activation_link: str,
        reason_label: str,
        reason_note: str | None = None,
    ) -> None:
        """Send an approval email with activation instructions."""

        try:
            mail = self._ensure_mail()
        except MailSenderUnavailableError:
            raise

        body = _render_template(
            'approval_email.html',
            {
                'registrant_name': registrant_name,
                'university_name': university_name,
                'request_id': request_id,
                'activation_link': activation_link,
                'reason_label': reason_label,
                'additional_note_html': _render_optional_note_html(reason_note),
            },
        )

        message = MessageSchema(
            subject=settings.registration_approval_subject,
            recipients=[recipient_email],
            body=body,
            subtype='html',
        )
        await mail.send_message(message)

    async def send_university_admin_invitation_email(
        self,
        *,
        recipient_email: str,
        admin_name: str,
        university_name: str,
        invitation_link: str,
    ) -> None:
        """Send an invitation email to an additional university admin."""

        try:
            mail = self._ensure_mail()
        except MailSenderUnavailableError:
            raise

        body = _render_template(
            'university_admin_invitation_email.html',
            {
                'admin_name': admin_name,
                'university_name': university_name,
                'invitation_link': invitation_link,
            },
        )

        message = MessageSchema(
            subject=settings.university_admin_invitation_subject,
            recipients=[recipient_email],
            body=body,
            subtype='html',
        )
        await mail.send_message(message)

    async def send_rejection_email(
        self,
        *,
        recipient_email: str,
        registrant_name: str,
        university_name: str,
        request_id: int,
        reason: str,
    ) -> None:
        """Send a rejection email with the recorded reason."""

        try:
            mail = self._ensure_mail()
        except MailSenderUnavailableError:
            raise

        additional_note_html = ''
        safe_reason = escape(reason)

        body = _render_template(
            'rejection_email.html',
            {
                'registrant_name': registrant_name,
                'university_name': university_name,
                'request_id': request_id,
                'reason_label': safe_reason,
                'reason_note': reason,
                'additional_note_html': additional_note_html,
            },
        )

        message = MessageSchema(
            subject=settings.registration_rejection_subject,
            recipients=[recipient_email],
            body=body,
            subtype='html',
        )
        await mail.send_message(message)


@lru_cache(1)
def get_registration_email_sender() -> RegistrationEmailSender:
    """Return a cached email sender instance."""

    return RegistrationEmailSender()


__all__ = [
    'MailSenderUnavailableError',
    'RegistrationEmailSender',
    'get_registration_email_sender',
]
