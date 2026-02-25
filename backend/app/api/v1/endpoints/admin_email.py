from __future__ import annotations

import asyncio
import socket
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import settings
from app.db.session import get_session
from app.models.user import User
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import ELEVATED_ROLES, fetch_role_names
from app.services.queue.core import get_queue, get_rq_redis_connection

router = APIRouter(prefix='/admin/email', tags=['admin-email'])

SessionUser = Annotated[User, Depends(require_session_user)]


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


def _queue_size(queue_name: str) -> tuple[int | None, str | None]:
    try:
        queue = get_queue(queue_name)
        return int(queue.count), None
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

    email_queue_size, email_queue_error = _queue_size(settings.email_queue_name)
    default_queue_size, default_queue_error = _queue_size('default')
    smtp_reachable, smtp_error = await asyncio.to_thread(_check_smtp_reachable)

    payload: dict[str, Any] = {
        'mailConfigComplete': _mail_config_complete(),
        'redisReachable': redis_reachable,
        'smtpReachable': smtp_reachable,
        'queues': {
            settings.email_queue_name: {'size': email_queue_size},
            'default': {'size': default_queue_size},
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
