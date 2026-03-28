from __future__ import annotations

import asyncio
import socket
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import settings
from app.db.session import get_session
from app.models.user import User
from app.services.auth.dependencies import require_session_user
from app.services.auth.email import AuthEmailSender, MailSenderUnavailableError
from app.services.auth.rbac import ELEVATED_ROLES, fetch_role_names
from app.services.queue import EmailEnqueueError, enqueue_email_healthcheck_email
from app.services.queue.core import get_queue, get_rq_redis_connection

router = APIRouter(prefix='/admin/email', tags=['admin-email'])

SessionUser = Annotated[User, Depends(require_session_user)]


class EmailTestSendRequest(BaseModel):
    recipient_email: EmailStr = Field(..., alias='recipientEmail')
    mode: Literal['direct', 'queue'] = 'queue'

    model_config = ConfigDict(populate_by_name=True, str_strip_whitespace=True)


async def _is_platform_admin(session: AsyncSession, user: User) -> bool:
    roles = await fetch_role_names(session, user.id)
    return any(role in ELEVATED_ROLES for role in roles)


def _mail_config_complete() -> bool:
    return bool(settings.mail_server and settings.mail_port and settings.mail_from)


def _check_smtp_reachable() -> tuple[bool | None, str | None]:
    if not _mail_config_complete():
        return None, 'mail_not_configured'

    host = (settings.mail_server or '').strip()
    port = int(settings.mail_port or 0)
    if not host or port <= 0:
        return None, 'mail_not_configured'

    try:
        with socket.create_connection((host, port), timeout=5):
            return True, None
    except OSError as exc:
        return False, str(exc)


def _queue_stats(queue_name: str) -> tuple[dict[str, int] | None, str | None]:
    try:
        queue = get_queue(queue_name)
        return {
            'size': int(queue.count),
            'failedCount': int(len(queue.failed_job_registry)),
        }, None
    except Exception as exc:  # pragma: no cover - defensive diagnostics
        return None, str(exc)


@router.get('/health', summary='Inspect email dispatch prerequisites and queue health')
async def get_email_health(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    if not await _is_platform_admin(session, user):
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to view email health.',
            request_id=request_id,
        )

    redis_reachable = False
    redis_error: str | None = None
    try:
        redis_client = get_rq_redis_connection()
        redis_reachable = bool(await asyncio.to_thread(redis_client.ping))
    except Exception as exc:  # pragma: no cover - diagnostics guard
        redis_error = str(exc)

    email_queue_stats, email_queue_error = _queue_stats(settings.email_queue_name)
    default_queue_stats, default_queue_error = _queue_stats('default')
    smtp_reachable, smtp_error = await asyncio.to_thread(_check_smtp_reachable)

    payload: dict[str, Any] = {
        'mailConfigComplete': _mail_config_complete(),
        'redisReachable': redis_reachable,
        'smtpReachable': smtp_reachable,
        'queues': {
            settings.email_queue_name: email_queue_stats or {'size': 0, 'failedCount': 0},
            'default': default_queue_stats or {'size': 0, 'failedCount': 0},
        },
        'requestId': request_id,
    }

    checks: dict[str, Any] = {}
    if redis_error:
        checks['redisError'] = redis_error
    if smtp_error:
        checks['smtpError'] = smtp_error
    queue_errors: dict[str, str] = {}
    if email_queue_error:
        queue_errors[settings.email_queue_name] = email_queue_error
    if default_queue_error:
        queue_errors['default'] = default_queue_error
    if queue_errors:
        checks['queueErrors'] = queue_errors
    if checks:
        payload['checks'] = checks

    return JSONResponse(status_code=status.HTTP_200_OK, content=payload)


@router.post('/test-send', summary='Send or enqueue an email health-check message')
async def send_email_healthcheck(
    request: Request,
    payload: EmailTestSendRequest,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    if not await _is_platform_admin(session, user):
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to send email health checks.',
            request_id=request_id,
        )

    recipient = str(payload.recipient_email)

    if payload.mode == 'direct':
        try:
            sender = AuthEmailSender()
            await sender.send_email_healthcheck(
                recipient=recipient,
                request_id=request_id,
            )
        except MailSenderUnavailableError:
            return error_response(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                code='EMAIL_DELIVERY_FAILED',
                message='Email sending is not configured or unavailable.',
                request_id=request_id,
            )
        except Exception:  # pragma: no cover - runtime SMTP failures are environment-dependent
            return error_response(
                status_code=status.HTTP_502_BAD_GATEWAY,
                code='EMAIL_DELIVERY_FAILED',
                message='The SMTP provider rejected or failed the test email.',
                request_id=request_id,
            )

        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content={
                'mode': 'direct',
                'sent': True,
                'recipientEmail': recipient,
                'requestId': request_id,
            },
        )

    try:
        job_id = enqueue_email_healthcheck_email(recipient=recipient, request_id=request_id)
    except EmailEnqueueError:
        return error_response(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code='EMAIL_QUEUE_UNAVAILABLE',
            message='Could not enqueue the email test right now.',
            request_id=request_id,
        )

    return JSONResponse(
        status_code=status.HTTP_202_ACCEPTED,
        content={
            'mode': 'queue',
            'queued': True,
            'jobId': job_id,
            'recipientEmail': recipient,
            'requestId': request_id,
        },
    )
