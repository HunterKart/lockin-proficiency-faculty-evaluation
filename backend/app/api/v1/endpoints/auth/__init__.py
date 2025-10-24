"""Authentication endpoints package."""

# Contract reference: specs/003-tenant-auth-rbac/contracts/openapi.yaml

from fastapi import APIRouter

from app.api.v1.endpoints.auth import login, me, pin_verify, session
from app.schemas.user import UserRead
from app.services.auth.user_manager import fastapi_users


router = APIRouter()

auth_router = APIRouter(prefix='/auth', tags=['auth'])

# FastAPI Users built-in routers we rely on while custom flows are implemented.
auth_router.include_router(fastapi_users.get_verify_router(UserRead))
auth_router.include_router(fastapi_users.get_reset_password_router())
# Custom endpoints
auth_router.include_router(login.router)
auth_router.include_router(session.router)
auth_router.include_router(pin_verify.router)
auth_router.include_router(me.router)

router.include_router(auth_router)
