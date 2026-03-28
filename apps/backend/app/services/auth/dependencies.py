from __future__ import annotations

from typing import Annotated

from fastapi import Depends, HTTPException, status

from app.models.user import User
from app.services.auth.strategy import SessionContext, require_session_context
from app.services.auth.user_manager import current_active_user

SessionUser = Annotated[User, Depends(current_active_user)]
SessionContextDep = Annotated[SessionContext, Depends(require_session_context)]


async def require_session_user(
    user: SessionUser,
    context: SessionContextDep,
) -> User:
    """Ensure the authenticated request was issued via the session store."""

    if context.token_type != 'session' or context.record is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail='Unauthorized')
    return user
