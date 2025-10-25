from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends

from app.models.user import User
from app.schemas.user import UserRead
from app.services.auth.dependencies import require_session_user

router = APIRouter(tags=['auth'])

SessionUser = Annotated[User, Depends(require_session_user)]


@router.get('/me', response_model=UserRead, summary='Get current user profile')
async def read_current_user(user: SessionUser) -> UserRead:
    """Return the active user's profile information."""

    return UserRead.model_validate(user)
