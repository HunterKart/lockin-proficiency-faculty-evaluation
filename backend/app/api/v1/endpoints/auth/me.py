from __future__ import annotations

from fastapi import APIRouter, Depends

from app.models.user import User
from app.schemas.user import UserRead
from app.services.auth.user_manager import current_active_user


router = APIRouter(tags=['auth'])


@router.get('/me', response_model=UserRead, summary='Get current user profile')
async def read_current_user(user: User = Depends(current_active_user)) -> UserRead:
    """Return the active user's profile information."""

    return UserRead.model_validate(user)
