"""User management endpoints placeholder.

This module provides the API router for user-facing endpoints. Detailed route
implementations will be introduced in later phases of the Authenticated Shell
Foundation feature.
"""

import hashlib
import logging
from datetime import timedelta
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Request, UploadFile, status
from fastapi.responses import JSONResponse
from PIL import Image
from pydantic import BaseModel
from sqlalchemy import and_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import settings
from app.core.identifiers import normalize_email, normalize_person_name
from app.core.rate_limiter import limiter
from app.core.timezone import ensure_timezone, now
from app.db.session import get_session
from app.models.user import User, UserStatus
from app.models.user_preferences import ThemeMode, UserPreferences
from app.models.verification_token import VerificationIntent, VerificationToken
from app.schemas.auth import (
    EmailChangeResponse,
    EmailChangeStartRequest,
    ForgotPasswordPolicyHints,
)
from app.schemas.user import UserRead, UserUpdate
from app.services.auth.dependencies import require_session_user
from app.services.auth.email_change_policy import (
    EmailChangePolicyService,
    get_email_change_policy_service,
)
from app.services.auth.user_manager import UserManager, get_user_manager
from app.services.queue import (
    EmailEnqueueError,
    enqueue_email_change_verification_email,
)
from app.services.security.verification_provider import (
    TurnstileVerificationService,
    get_turnstile_verification_service,
)

router = APIRouter(prefix='/users', tags=['users'])
logger = logging.getLogger(__name__)


@router.patch(
    '/me',
    response_model=UserRead,
    status_code=status.HTTP_200_OK,
    summary='Update current user profile',
)
async def update_current_user(
    request: Request,
    payload: UserUpdate,
    user: User = Depends(require_session_user),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UserRead:
    """Update the authenticated user's basic profile fields.

    Allowed fields: first_name, last_name, middle_name.
    """

    request_id = getattr(request.state, 'request_id', None)

    if 'username' in payload.model_fields_set:
        submitted_username = (payload.username or '').strip().lower()
        current_username = (user.username or '').strip().lower()
        if submitted_username != current_username:
            return error_response(
                status_code=status.HTTP_400_BAD_REQUEST,
                code='USER_USERNAME_IMMUTABLE',
                message='Username cannot be changed after account creation.',
                request_id=request_id,
                meta={'field': 'username'},
            )

    # Only allow specific editable fields from the payload.
    allowed_fields = {'first_name', 'last_name', 'middle_name'}
    update_data = {
        key: value
        for key, value in payload.model_dump(exclude_none=True).items()
        if key in allowed_fields
    }

    try:
        if 'first_name' in update_data:
            update_data['first_name'] = normalize_person_name(
                str(update_data['first_name']),
                field_label='First name',
            )
        if 'last_name' in update_data:
            update_data['last_name'] = normalize_person_name(
                str(update_data['last_name']),
                field_label='Last name',
            )
        if 'middle_name' in update_data:
            raw_middle_name = str(update_data['middle_name'])
            if not raw_middle_name.strip():
                update_data['middle_name'] = None
            else:
                update_data['middle_name'] = normalize_person_name(
                    raw_middle_name,
                    field_label='Middle name',
                    max_length=100,
                )
    except ValueError as exc:
        message = str(exc)
        lowered = message.lower()
        if lowered.startswith('first name'):
            code = 'USER_FIRST_NAME_INVALID'
            field = 'first_name'
        elif lowered.startswith('last name'):
            code = 'USER_LAST_NAME_INVALID'
            field = 'last_name'
        elif lowered.startswith('middle name'):
            code = 'USER_MIDDLE_NAME_INVALID'
            field = 'middle_name'
        else:
            code = 'USER_PROFILE_INVALID'
            field = None
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code=code,
            message=message,
            request_id=request_id,
            meta={'field': field} if field else None,
        )

    for field, value in update_data.items():
        setattr(user, field, value)

    session.add(user)
    await session.flush()
    await session.commit()

    return UserRead.model_validate(user)


class EmailChangeConfirmRequest(BaseModel):
    token: str


@router.post(
    '/me/email/change-initiate',
    response_model=EmailChangeResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary='Initiate email change (verification required)',
)
@limiter.limit(settings.auth_email_change_rate_limit)
async def initiate_email_change(
    request: Request,
    payload: EmailChangeStartRequest,
    user: User = Depends(require_session_user),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
    user_manager: UserManager = Depends(get_user_manager),  # noqa: B008
    policy: EmailChangePolicyService = Depends(get_email_change_policy_service),  # noqa: B008
    verifier: TurnstileVerificationService = Depends(get_turnstile_verification_service),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    db_user = await session.get(User, user.id)
    if db_user is None:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='USER_NOT_FOUND',
            message='The user could not be found.',
            request_id=request_id,
        )
    user = db_user
    user_id = db_user.id
    current_email = normalize_email(user.email) if user.email else None
    provided_old_email = (
        normalize_email(str(payload.old_email)) if payload.old_email is not None else None
    )
    new_email = normalize_email(str(payload.new_email))

    # Verify old_email matches current unless no email on file
    if current_email and provided_old_email != current_email:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='EMAIL_OLD_MISMATCH',
            message='The current email you entered does not match your account.',
            request_id=request_id,
        )

    # Reject if same as current
    if current_email and new_email == current_email:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='EMAIL_SAME_AS_CURRENT',
            message='Use a different email address than your current one.',
            request_id=request_id,
        )

    # Verify the user's current password before proceeding
    provided_password = str(payload.current_password)
    verified, updated_password_hash = user_manager.password_helper.verify_and_update(
        provided_password,
        user.hashed_password,
    )
    if not verified:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='EMAIL_CHANGE_PASSWORD_INVALID',
            message='The password you entered is incorrect.',
            request_id=request_id,
        )
    # If password hash needs upgrading, persist the updated hash.
    if updated_password_hash is not None:
        user.hashed_password = updated_password_hash
        session.add(user)
        await session.flush()

    # Reject if email taken by another user
    exists_stmt = select(User).where(and_(User.email == new_email, User.id != user.id))
    if (await session.execute(exists_stmt)).scalar_one_or_none() is not None:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='EMAIL_TAKEN',
            message='This email is already in use. Try a different one.',
            request_id=request_id,
        )

    ip_address = _client_ip(request)
    idempotency_key = payload.idempotency_key or request.headers.get('Idempotency-Key')
    if idempotency_key:
        idempotency_key = idempotency_key.strip() or None

    policy_hints: ForgotPasswordPolicyHints

    if settings.auth_email_change_policy_enabled:
        result = await policy.process_request(
            new_email,
            ip_address=ip_address or None,
            idempotency_key=idempotency_key,
            verification_token=payload.verification_token,
            verify=verifier.verify,
        )
        policy_hints = result.response.policy
        if not result.dispatch:
            response = EmailChangeResponse(policy=policy_hints, request_id=request_id)
            return JSONResponse(
                status_code=status.HTTP_202_ACCEPTED,
                content=response.model_dump(by_alias=True, mode='json'),
            )
    else:
        policy_hints = ForgotPasswordPolicyHints(accepted=True, attempt_index=1)

    if policy_hints.accepted:
        # Mark prior pending email-change tokens as used to ensure a single pending request.
        await session.execute(
            update(VerificationToken)
            .where(
                VerificationToken.user_id == user.id,
                VerificationToken.intent == VerificationIntent.VERIFY_EMAIL,
                VerificationToken.used_at.is_(None),
            )
            .values(used_at=now())
        )

        expires_at = now() + timedelta(minutes=60)
        record = VerificationToken(
            user_id=user.id,
            university_id=user.university_id,
            intent=VerificationIntent.VERIFY_EMAIL,
            jti=str(uuid4()),
            expires_at=expires_at,
            metadata_json={'new_email': new_email},
        )
        session.add(record)
        await session.flush()

        try:
            enqueue_email_change_verification_email(
                recipient=new_email,
                token=record.id,
                new_email=new_email,
                request_id=request_id,
            )
        except EmailEnqueueError as exc:
            await session.rollback()
            logger.warning(
                'email_change.email_enqueue_failed',
                extra={
                    'user_id': user_id,
                    'reason': str(exc),
                    'request_id': request_id,
                },
            )
            return error_response(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                code='EMAIL_DELIVERY_FAILED',
                message='We could not send the verification email. Try again later.',
                request_id=request_id,
            )

        await session.commit()

    response = EmailChangeResponse(policy=policy_hints, request_id=request_id)
    return JSONResponse(
        status_code=status.HTTP_202_ACCEPTED,
        content=response.model_dump(by_alias=True, mode='json'),
    )


@router.post(
    '/me/email/change-confirm',
    status_code=status.HTTP_200_OK,
    summary='Confirm email change with token',
)
async def confirm_email_change(
    request: Request,
    payload: EmailChangeConfirmRequest,
    user: User = Depends(require_session_user),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
    policy: EmailChangePolicyService = Depends(get_email_change_policy_service),  # noqa: B008
) -> dict[str, str]:
    request_id = getattr(request.state, 'request_id', None)
    db_user = await session.get(User, user.id)
    if db_user is None:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='USER_NOT_FOUND',
            message='The user could not be found.',
            request_id=request_id,
        )
    user = db_user
    token_id = payload.token.strip()

    token = await session.get(VerificationToken, token_id)
    if token is None:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='EMAIL_CHANGE_TOKEN_INVALID',
            message='The email change link is invalid or has expired.',
            request_id=request_id,
        )
    current_time = now()
    expires_at = ensure_timezone(token.expires_at)
    if (
        token.user_id != user.id
        or token.intent != VerificationIntent.VERIFY_EMAIL
        or token.used_at is not None
        or expires_at <= current_time
        or not token.metadata_json
        or 'new_email' not in token.metadata_json
    ):
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='EMAIL_CHANGE_TOKEN_INVALID',
            message='The email change link is invalid or has expired.',
            request_id=request_id,
        )

    new_email = str(token.metadata_json.get('new_email', '')).strip().lower()
    if not new_email:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='EMAIL_CHANGE_TOKEN_INVALID',
            message='The email change link is invalid or has expired.',
            request_id=request_id,
        )

    # Enforce uniqueness at confirmation time as well.
    exists_stmt = select(User).where(and_(User.email == new_email, User.id != user.id))
    if (await session.execute(exists_stmt)).scalar_one_or_none() is not None:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='EMAIL_TAKEN',
            message='This email is already in use. Try a different one.',
            request_id=request_id,
        )

    user.email = new_email
    token.used_at = current_time
    if not user.is_verified:
        user.is_verified = True
    if user.status == UserStatus.UNVERIFIED:
        user.status = UserStatus.ACTIVE
    session.add_all([user, token])
    await session.commit()
    if settings.auth_email_change_policy_enabled:
        await policy.mark_action_completed(normalize_email(new_email))
    return {'email': new_email}


@router.get(
    '/me/email/change-status',
    status_code=status.HTTP_200_OK,
    summary='Get pending email change status',
)
async def email_change_status(
    user: User = Depends(require_session_user),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> dict[str, object]:
    current_time = now()
    stmt = (
        select(VerificationToken)
        .where(
            VerificationToken.user_id == user.id,
            VerificationToken.intent == VerificationIntent.VERIFY_EMAIL,
            VerificationToken.used_at.is_(None),
            VerificationToken.expires_at > current_time,
        )
        .limit(1)
    )
    result = await session.execute(stmt)
    token = result.scalar_one_or_none()

    if token and token.metadata_json and 'new_email' in token.metadata_json:
        return {'pending': True, 'new_email': token.metadata_json.get('new_email')}
    return {'pending': False}


def _client_ip(request: Request) -> str | None:
    if request.client:
        return request.client.host or None
    return None


class PreferencesRead(BaseModel):
    theme_mode: ThemeMode
    panel_collapsed: bool
    admin_group_state: dict[str, object] | None = None


class PreferencesUpdate(BaseModel):
    theme_mode: ThemeMode | None = None
    panel_collapsed: bool | None = None
    admin_group_state: dict[str, object] | None = None


@router.get(
    '/me/preferences',
    response_model=PreferencesRead,
    status_code=status.HTTP_200_OK,
    summary='Get current user preferences',
)
async def get_preferences(
    request: Request,
    user: User = Depends(require_session_user),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> PreferencesRead:
    request_id = getattr(request.state, 'request_id', None)
    db_user = await session.get(User, user.id)
    if db_user is None:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='USER_NOT_FOUND',
            message='The user could not be found.',
            request_id=request_id,
        )
    prefs = await session.get(UserPreferences, user.id)
    if prefs is None:
        return PreferencesRead(
            theme_mode=ThemeMode.SYSTEM, panel_collapsed=False, admin_group_state=None
        )
    return PreferencesRead(
        theme_mode=prefs.theme_mode,
        panel_collapsed=prefs.panel_collapsed,
        admin_group_state=prefs.admin_group_state,
    )


@router.put(
    '/me/preferences',
    response_model=PreferencesRead,
    status_code=status.HTTP_200_OK,
    summary='Update current user preferences',
)
async def update_preferences(
    request: Request,
    payload: PreferencesUpdate,
    user: User = Depends(require_session_user),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> PreferencesRead:
    request_id = getattr(request.state, 'request_id', None)
    db_user = await session.get(User, user.id)
    if db_user is None:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='USER_NOT_FOUND',
            message='The user could not be found.',
            request_id=request_id,
        )

    prefs = await session.get(UserPreferences, user.id)
    if prefs is None:
        prefs = UserPreferences(user_id=user.id)

    data = payload.model_dump(exclude_none=True)
    if 'theme_mode' in data:
        prefs.theme_mode = data['theme_mode']
    if 'panel_collapsed' in data:
        prefs.panel_collapsed = data['panel_collapsed']
    if 'admin_group_state' in data:
        prefs.admin_group_state = data['admin_group_state']

    session.add(prefs)
    await session.commit()

    return PreferencesRead(
        theme_mode=prefs.theme_mode,
        panel_collapsed=prefs.panel_collapsed,
        admin_group_state=prefs.admin_group_state,
    )


def _profile_images_dir() -> Path:
    # endpoints/users.py → v1 → api → app
    app_dir = Path(__file__).resolve().parents[3]
    target = app_dir / 'static' / 'uploads' / 'profile_images'
    target.mkdir(parents=True, exist_ok=True)
    return target


def _normalized_profile_url(filename: str) -> str:
    return f'/static/uploads/profile_images/{filename}'


@router.post(
    '/me/profile-image',
    status_code=status.HTTP_201_CREATED,
    summary='Upload/replace profile image',
)
async def upload_profile_image(
    request: Request,
    file: UploadFile = File(...),  # noqa: B008
    user: User = Depends(require_session_user),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> dict[str, str]:
    request_id = getattr(request.state, 'request_id', None)
    db_user = await session.get(User, user.id)
    if db_user is None:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='USER_NOT_FOUND',
            message='The user could not be found.',
            request_id=request_id,
        )
    user = db_user

    content_type = (file.content_type or '').lower()
    if content_type not in {'image/png', 'image/jpeg', 'image/jpg'}:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='PROFILE_IMAGE_TYPE_INVALID',
            message='Only PNG or JPEG images are allowed.',
            request_id=request_id,
        )

    raw = await file.read()
    logger.info(
        'profile_image.upload_attempt',
        extra={
            'user_id': user.id,
            'size': len(raw),
            'content_type': content_type,
            'request_id': request_id,
        },
    )
    max_bytes = 5 * 1024 * 1024
    if len(raw) > max_bytes:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='PROFILE_IMAGE_TOO_LARGE',
            message='The image is too large. Maximum size is 5 MB.',
            request_id=request_id,
        )

    # Validate via Pillow and normalize extension
    try:
        img = Image.open(BytesIO(raw))
        img.verify()  # type: ignore[attr-defined]
    except Exception:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='PROFILE_IMAGE_INVALID',
            message='We could not read the image file. Try a different PNG or JPEG.',
            request_id=request_id,
        )

    fmt = (getattr(img, 'format', None) or '').upper()
    ext = '.jpg' if fmt == 'JPEG' else '.png' if fmt == 'PNG' else None
    if ext is None:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='PROFILE_IMAGE_TYPE_INVALID',
            message='Only PNG or JPEG images are allowed.',
            request_id=request_id,
        )

    digest = hashlib.sha1(raw).hexdigest()[:12]
    filename = f'{user.id}-{digest}{ext}'
    rel_path = f'uploads/profile_images/{filename}'

    images_dir = _profile_images_dir()
    target_path = images_dir / filename

    if user.profile_image_path:
        existing_name = Path(user.profile_image_path).name
        existing_path = images_dir / existing_name
        if existing_path != target_path:
            try:
                existing_path.unlink(missing_ok=True)
                logger.info(
                    'profile_image.previous_removed',
                    extra={
                        'user_id': user.id,
                        'path': str(existing_path),
                        'request_id': request_id,
                    },
                )
            except Exception as exc:  # pragma: no cover - best-effort cleanup
                logger.warning(
                    'profile_image.previous_remove_failed',
                    extra={
                        'user_id': user.id,
                        'path': str(existing_path),
                        'reason': str(exc),
                    },
                )

    target_path.write_bytes(raw)
    logger.info(
        'profile_image.upload_success',
        extra={'user_id': user.id, 'path': str(target_path), 'request_id': request_id},
    )

    user.profile_image_path = rel_path
    session.add(user)
    await session.commit()

    return {'url': _normalized_profile_url(filename)}


@router.delete(
    '/me/profile-image',
    status_code=status.HTTP_204_NO_CONTENT,
    summary='Remove current profile image',
)
async def delete_profile_image(
    user: User = Depends(require_session_user),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> None:
    db_user = await session.get(User, user.id)
    if db_user is None:
        return None
    user = db_user
    images_dir = _profile_images_dir()
    if user.profile_image_path:
        try:
            (images_dir / Path(user.profile_image_path).name).unlink(missing_ok=True)  # type: ignore[arg-type]
        except Exception:
            pass
        user.profile_image_path = None
        session.add(user)
        await session.commit()
    return None
