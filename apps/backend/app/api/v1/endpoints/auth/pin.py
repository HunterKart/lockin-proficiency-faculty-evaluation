from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import JSONResponse
from fastapi_users.password import PasswordHelper
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response, neutral_auth_error_response
from app.core.config import settings
from app.core.rate_limiter import limiter
from app.models.role import RoleName
from app.models.user import User
from app.schemas.auth import (
    ForgotPasswordPolicyHints,
    PinChangeRequest,
    PinChangeResponse,
)
from app.services.auth.audit import AuditEvent, AuthAuditAction, log_auth_event
from app.services.auth.dependencies import require_session_user
from app.services.auth.pin_change_policy import (
    PinChangePolicyService,
    get_pin_change_policy_service,
)
from app.services.auth.rbac import fetch_role_names
from app.services.auth.user_manager import UserManager, get_user_manager
from app.services.security.verification_provider import (
    TurnstileVerificationService,
    get_turnstile_verification_service,
)

router = APIRouter(tags=['auth'])

_password_helper = PasswordHelper()


def _client_ip(request: Request) -> str:
    if request.client:
        return request.client.host or ''
    return ''


def _passthrough_policy() -> ForgotPasswordPolicyHints:
    # Align with password.py policy_passthrough_hints()
    return ForgotPasswordPolicyHints(accepted=True, attempt_index=1)


@router.post(
    '/pin/change',
    response_model=PinChangeResponse,
    status_code=status.HTTP_200_OK,
    summary='Change six-digit PIN (re-auth)',
)
@limiter.limit(settings.auth_pin_change_rate_limit)
async def change_pin(
    request: Request,
    payload: PinChangeRequest,
    user: User = Depends(require_session_user),  # noqa: B008
    user_manager: UserManager = Depends(get_user_manager),  # noqa: B008
    policy: PinChangePolicyService = Depends(get_pin_change_policy_service),  # noqa: B008
    verifier: TurnstileVerificationService = Depends(get_turnstile_verification_service),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    ip_address = _client_ip(request)

    session: AsyncSession = user_manager.user_db.session

    roles = await fetch_role_names(session, user.id)
    if RoleName.UNIVERSITY_ADMIN not in roles and RoleName.PLATFORM_ADMIN not in roles:
        await log_auth_event(
            session,
            AuditEvent(
                action=AuthAuditAction.PIN_CHANGE_FAILURE,
                ip_address=ip_address,
                university_id=user.university_id,
                actor_user_id=user.id,
                details={
                    'reason': 'forbidden',
                    **({'request_id': request_id} if request_id else {}),
                },
            ),
        )
        await session.commit()
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to perform this action.',
            request_id=request_id,
        )

    if not user.pin_hash:
        await log_auth_event(
            session,
            AuditEvent(
                action=AuthAuditAction.PIN_CHANGE_FAILURE,
                ip_address=ip_address,
                university_id=user.university_id,
                actor_user_id=user.id,
                details={
                    'reason': 'pin_not_configured',
                    **({'request_id': request_id} if request_id else {}),
                },
            ),
        )
        await session.commit()
        return neutral_auth_error_response(
            status_code=status.HTTP_400_BAD_REQUEST, request_id=request_id
        )

    verified, updated_hash = _password_helper.verify_and_update(payload.current_pin, user.pin_hash)
    if not verified:
        await log_auth_event(
            session,
            AuditEvent(
                action=AuthAuditAction.PIN_CHANGE_FAILURE,
                ip_address=ip_address,
                university_id=user.university_id,
                actor_user_id=user.id,
                details={
                    'reason': 'invalid_current_pin',
                    **({'request_id': request_id} if request_id else {}),
                },
            ),
        )
        await session.commit()
        return neutral_auth_error_response(
            status_code=status.HTTP_400_BAD_REQUEST, request_id=request_id
        )
    if updated_hash is not None:
        user.pin_hash = updated_hash
        await session.flush()

    same_as_current, _ = _password_helper.verify_and_update(payload.new_pin, user.pin_hash)
    if same_as_current:
        await log_auth_event(
            session,
            AuditEvent(
                action=AuthAuditAction.PIN_CHANGE_FAILURE,
                ip_address=ip_address,
                university_id=user.university_id,
                actor_user_id=user.id,
                details={
                    'reason': 'same_as_current',
                    **({'request_id': request_id} if request_id else {}),
                },
            ),
        )
        await session.commit()
        return neutral_auth_error_response(
            status_code=status.HTTP_400_BAD_REQUEST, request_id=request_id
        )

    idempotency_key = payload.idempotency_key or request.headers.get('Idempotency-Key')
    if idempotency_key:
        idempotency_key = idempotency_key.strip() or None

    identifier = f'user:{user.id}'

    if not settings.auth_pin_change_policy_enabled:
        hashed = _password_helper.hash(payload.new_pin)
        user.pin_hash = hashed
        user.token_version = user.token_version + 1
        await user_manager.clear_user_sessions(user.id)
        await session.commit()
        response = PinChangeResponse(
            policy=_passthrough_policy(),
            request_id=request_id,
            changed=True,
        )
        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content=response.model_dump(by_alias=True, mode='json'),
        )

    result = await policy.process_request(
        identifier,
        ip_address=ip_address or None,
        idempotency_key=idempotency_key,
        verification_token=payload.verification_token,
        verify=verifier.verify,
    )

    if not result.dispatch:
        response = PinChangeResponse(
            policy=result.response.policy,
            request_id=request_id,
            changed=False,
        )
        return JSONResponse(
            status_code=status.HTTP_202_ACCEPTED,
            content=response.model_dump(by_alias=True, mode='json'),
        )

    hashed = _password_helper.hash(payload.new_pin)
    user.pin_hash = hashed
    user.token_version = user.token_version + 1
    await user_manager.clear_user_sessions(user.id)
    await policy.mark_action_completed(identifier)
    await session.commit()

    await log_auth_event(
        session,
        AuditEvent(
            action=AuthAuditAction.PIN_CHANGE_SUCCESS,
            ip_address=ip_address,
            university_id=user.university_id,
            actor_user_id=user.id,
            details={**({'request_id': request_id} if request_id else {})},
        ),
    )
    await session.commit()

    response = PinChangeResponse(
        policy=result.response.policy,
        request_id=request_id,
        changed=True,
    )
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=response.model_dump(by_alias=True, mode='json'),
    )
