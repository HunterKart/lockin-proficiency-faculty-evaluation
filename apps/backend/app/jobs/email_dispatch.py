from __future__ import annotations

import asyncio
import logging

from app.services.auth.email import AuthEmailSender
from app.services.evaluations.email import get_evaluation_assignment_email_sender
from app.services.registration.email import get_registration_email_sender

logger = logging.getLogger(__name__)


def send_reset_password_email_job(
    *,
    recipient: str,
    token: str,
    flow: str | None = None,
    request_id: str | None = None,
) -> None:
    logger.info('email_job.reset_password_started', extra={'request_id': request_id})
    sender = AuthEmailSender()
    try:
        asyncio.run(sender.send_reset_password_email(recipient=recipient, token=token, flow=flow))
    except Exception:
        logger.exception(
            'email_job.reset_password_failed',
            extra={'request_id': request_id, 'recipient': recipient},
        )
        raise
    logger.info(
        'email_job.reset_password_sent',
        extra={'request_id': request_id, 'recipient': recipient},
    )


def send_email_change_verification_job(
    *,
    recipient: str,
    token: str,
    new_email: str,
    request_id: str | None = None,
) -> None:
    logger.info('email_job.email_change_started', extra={'request_id': request_id})
    sender = AuthEmailSender()
    try:
        asyncio.run(
            sender.send_email_change_verification(
                recipient=recipient,
                token=token,
                new_email=new_email,
            )
        )
    except Exception:
        logger.exception(
            'email_job.email_change_failed',
            extra={'request_id': request_id, 'recipient': recipient},
        )
        raise
    logger.info(
        'email_job.email_change_sent',
        extra={'request_id': request_id, 'recipient': recipient},
    )


def send_manual_signup_otp_job(
    *,
    recipient: str,
    code: str,
    expires_in_minutes: int,
    request_id: str | None = None,
) -> None:
    logger.info('email_job.manual_signup_otp_started', extra={'request_id': request_id})
    sender = AuthEmailSender()
    try:
        asyncio.run(
            sender.send_manual_signup_otp(
                recipient=recipient,
                code=code,
                expires_in_minutes=expires_in_minutes,
            )
        )
    except Exception:
        logger.exception(
            'email_job.manual_signup_otp_failed',
            extra={'request_id': request_id, 'recipient': recipient},
        )
        raise
    logger.info(
        'email_job.manual_signup_otp_sent',
        extra={'request_id': request_id, 'recipient': recipient},
    )


def send_email_healthcheck_job(
    *,
    recipient: str,
    request_id: str | None = None,
) -> None:
    logger.info('email_job.healthcheck_started', extra={'request_id': request_id})
    sender = AuthEmailSender()
    try:
        asyncio.run(
            sender.send_email_healthcheck(
                recipient=recipient,
                request_id=request_id,
            )
        )
    except Exception:
        logger.exception(
            'email_job.healthcheck_failed',
            extra={'request_id': request_id, 'recipient': recipient},
        )
        raise
    logger.info(
        'email_job.healthcheck_sent',
        extra={'request_id': request_id, 'recipient': recipient},
    )


def send_registration_confirmation_email_job(
    *,
    recipient_email: str,
    registrant_name: str,
    university_name: str,
    request_id: int,
    review_eta: str,
    request_trace_id: str | None = None,
) -> None:
    sender = get_registration_email_sender()
    asyncio.run(
        sender.send_confirmation_email(
            recipient_email=recipient_email,
            registrant_name=registrant_name,
            university_name=university_name,
            request_id=request_id,
            review_eta=review_eta,
        )
    )
    logger.info(
        'email_job.registration_confirmation_sent',
        extra={'request_id': request_trace_id, 'registration_request_id': request_id},
    )


def send_registration_approval_email_job(
    *,
    recipient_email: str,
    registrant_name: str,
    university_name: str,
    request_id: int,
    activation_link: str,
    reason_label: str,
    reason_note: str | None = None,
    request_trace_id: str | None = None,
) -> None:
    sender = get_registration_email_sender()
    asyncio.run(
        sender.send_approval_email(
            recipient_email=recipient_email,
            registrant_name=registrant_name,
            university_name=university_name,
            request_id=request_id,
            activation_link=activation_link,
            reason_label=reason_label,
            reason_note=reason_note,
        )
    )
    logger.info(
        'email_job.registration_approval_sent',
        extra={'request_id': request_trace_id, 'registration_request_id': request_id},
    )


def send_registration_rejection_email_job(
    *,
    recipient_email: str,
    registrant_name: str,
    university_name: str,
    request_id: int,
    reason: str,
    request_trace_id: str | None = None,
) -> None:
    sender = get_registration_email_sender()
    asyncio.run(
        sender.send_rejection_email(
            recipient_email=recipient_email,
            registrant_name=registrant_name,
            university_name=university_name,
            request_id=request_id,
            reason=reason,
        )
    )
    logger.info(
        'email_job.registration_rejection_sent',
        extra={'request_id': request_trace_id, 'registration_request_id': request_id},
    )


def send_university_admin_invitation_email_job(
    *,
    recipient_email: str,
    admin_name: str,
    university_name: str,
    invitation_link: str,
    request_trace_id: str | None = None,
) -> None:
    sender = get_registration_email_sender()
    asyncio.run(
        sender.send_university_admin_invitation_email(
            recipient_email=recipient_email,
            admin_name=admin_name,
            university_name=university_name,
            invitation_link=invitation_link,
        )
    )
    logger.info(
        'email_job.university_admin_invitation_sent',
        extra={'request_id': request_trace_id, 'recipient': recipient_email},
    )


def send_evaluation_assignment_notification_email_job(
    *,
    recipient_email: str,
    subject: str,
    content: str,
    request_id: str | None = None,
) -> None:
    logger.info(
        'email_job.evaluation_assignment_started',
        extra={'request_id': request_id, 'recipient': recipient_email},
    )
    sender = get_evaluation_assignment_email_sender()
    try:
        asyncio.run(
            sender.send_assignment_notification_email(
                recipient_email=recipient_email,
                subject=subject,
                content=content,
            )
        )
    except Exception:
        logger.exception(
            'email_job.evaluation_assignment_failed',
            extra={'request_id': request_id, 'recipient': recipient_email},
        )
        raise
    logger.info(
        'email_job.evaluation_assignment_sent',
        extra={'request_id': request_id, 'recipient': recipient_email},
    )


__all__ = [
    'send_email_change_verification_job',
    'send_evaluation_assignment_notification_email_job',
    'send_email_healthcheck_job',
    'send_manual_signup_otp_job',
    'send_registration_approval_email_job',
    'send_registration_confirmation_email_job',
    'send_registration_rejection_email_job',
    'send_university_admin_invitation_email_job',
    'send_reset_password_email_job',
]
