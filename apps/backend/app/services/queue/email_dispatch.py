from __future__ import annotations

from app.core.config import settings
from app.jobs import email_dispatch as jobs
from app.services.queue.core import enqueue_email_job


def enqueue_reset_password_email(
    *,
    recipient: str,
    token: str,
    flow: str | None = None,
    request_id: str | None = None,
) -> str:
    dispatch_flow = flow or 'auth.forgot_password'
    return enqueue_email_job(
        jobs.send_reset_password_email_job,
        queue_name=settings.email_queue_name,
        kwargs={
            'recipient': recipient,
            'token': token,
            'flow': flow,
            'request_id': request_id,
        },
        flow=dispatch_flow,
        request_id=request_id,
        recipient=recipient,
        dedupe_key=token,
    )


def enqueue_email_change_verification_email(
    *,
    recipient: str,
    token: str,
    new_email: str,
    request_id: str | None = None,
) -> str:
    return enqueue_email_job(
        jobs.send_email_change_verification_job,
        queue_name=settings.email_queue_name,
        kwargs={
            'recipient': recipient,
            'token': token,
            'new_email': new_email,
            'request_id': request_id,
        },
        flow='auth.email_change',
        request_id=request_id,
        recipient=recipient,
        dedupe_key=token,
    )


def enqueue_email_healthcheck_email(
    *,
    recipient: str,
    request_id: str | None = None,
) -> str:
    return enqueue_email_job(
        jobs.send_email_healthcheck_job,
        queue_name=settings.email_queue_name,
        kwargs={
            'recipient': recipient,
            'request_id': request_id,
        },
        flow='admin.email_healthcheck',
        request_id=request_id,
        recipient=recipient,
    )


def enqueue_manual_signup_otp_email(
    *,
    recipient: str,
    code: str,
    expires_in_minutes: int,
    flow: str,
    request_id: str | None = None,
) -> str:
    dedupe_key = f'{recipient.lower()}:{code}'
    return enqueue_email_job(
        jobs.send_manual_signup_otp_job,
        queue_name=settings.email_queue_name,
        kwargs={
            'recipient': recipient,
            'code': code,
            'expires_in_minutes': expires_in_minutes,
            'request_id': request_id,
        },
        flow=flow,
        request_id=request_id,
        recipient=recipient,
        dedupe_key=dedupe_key,
    )


def enqueue_registration_confirmation_email(
    *,
    recipient_email: str,
    registrant_name: str,
    university_name: str,
    request_id_value: int,
    review_eta: str,
    request_id: str | None = None,
) -> str:
    dedupe_key = f'registration-confirm:{request_id_value}'
    return enqueue_email_job(
        jobs.send_registration_confirmation_email_job,
        queue_name=settings.email_queue_name,
        kwargs={
            'recipient_email': recipient_email,
            'registrant_name': registrant_name,
            'university_name': university_name,
            'request_id': request_id_value,
            'review_eta': review_eta,
            'request_trace_id': request_id,
        },
        flow='registration.confirmation',
        request_id=request_id,
        recipient=recipient_email,
        dedupe_key=dedupe_key,
    )


def enqueue_registration_approval_email(
    *,
    recipient_email: str,
    registrant_name: str,
    university_name: str,
    request_id_value: int,
    activation_link: str,
    reason_label: str,
    reason_note: str | None = None,
    request_id: str | None = None,
) -> str:
    dedupe_key = f'registration-approval:{request_id_value}'
    return enqueue_email_job(
        jobs.send_registration_approval_email_job,
        queue_name=settings.email_queue_name,
        kwargs={
            'recipient_email': recipient_email,
            'registrant_name': registrant_name,
            'university_name': university_name,
            'request_id': request_id_value,
            'activation_link': activation_link,
            'reason_label': reason_label,
            'reason_note': reason_note,
            'request_trace_id': request_id,
        },
        flow='registration.approval',
        request_id=request_id,
        recipient=recipient_email,
        dedupe_key=dedupe_key,
    )


def enqueue_registration_rejection_email(
    *,
    recipient_email: str,
    registrant_name: str,
    university_name: str,
    request_id_value: int,
    reason: str,
    request_id: str | None = None,
) -> str:
    dedupe_key = f'registration-rejection:{request_id_value}'
    return enqueue_email_job(
        jobs.send_registration_rejection_email_job,
        queue_name=settings.email_queue_name,
        kwargs={
            'recipient_email': recipient_email,
            'registrant_name': registrant_name,
            'university_name': university_name,
            'request_id': request_id_value,
            'reason': reason,
            'request_trace_id': request_id,
        },
        flow='registration.rejection',
        request_id=request_id,
        recipient=recipient_email,
        dedupe_key=dedupe_key,
    )


def enqueue_university_admin_invitation_email(
    *,
    recipient_email: str,
    admin_name: str,
    university_name: str,
    invitation_link: str,
    request_id: str | None = None,
) -> str:
    dedupe_key = f'university-admin-invitation:{recipient_email.lower()}:{invitation_link}'
    return enqueue_email_job(
        jobs.send_university_admin_invitation_email_job,
        queue_name=settings.email_queue_name,
        kwargs={
            'recipient_email': recipient_email,
            'admin_name': admin_name,
            'university_name': university_name,
            'invitation_link': invitation_link,
            'request_trace_id': request_id,
        },
        flow='university_admin.invitation',
        request_id=request_id,
        recipient=recipient_email,
        dedupe_key=dedupe_key,
    )


__all__ = [
    'enqueue_email_change_verification_email',
    'enqueue_email_healthcheck_email',
    'enqueue_manual_signup_otp_email',
    'enqueue_registration_approval_email',
    'enqueue_registration_confirmation_email',
    'enqueue_registration_rejection_email',
    'enqueue_university_admin_invitation_email',
    'enqueue_reset_password_email',
]
