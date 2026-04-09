from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_session
from app.models.university import University
from app.models.user import User
from app.schemas.user import UserRead
from app.services.auth.dependencies import require_session_user

router = APIRouter(tags=['auth'])

SessionUser = Annotated[User, Depends(require_session_user)]


@router.get('/me', response_model=UserRead, summary='Get current user profile')
async def read_current_user(
    user: SessionUser,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> UserRead:
    """Return the active user's profile information."""

    university_name = await session.scalar(
        select(University.name).where(University.id == user.university_id)
    )

    return UserRead.model_validate(user).model_copy(update={'university_name': university_name})
