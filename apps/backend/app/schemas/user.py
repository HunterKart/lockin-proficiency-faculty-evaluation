from __future__ import annotations

from fastapi_users import schemas
from pydantic import ConfigDict, EmailStr, Field

from app.models.user import UserStatus


class UserRead(schemas.BaseUser[int]):
    email: EmailStr | None = None
    university_id: int
    university_name: str | None = None
    school_id: str
    first_name: str
    last_name: str
    middle_name: str | None = None
    username: str
    status: UserStatus
    token_version: int
    profile_image_path: str | None = None

    model_config = ConfigDict(from_attributes=True)


class UserCreate(schemas.BaseUserCreate):
    university_id: int = Field(..., description='Tenant identifier for the user')
    school_id: str = Field(..., description='University-issued identifier')
    first_name: str
    last_name: str
    middle_name: str | None = None
    username: str
    status: UserStatus | None = None
    token_version: int | None = None


class UserUpdate(schemas.BaseUserUpdate):
    university_id: int | None = None
    school_id: str | None = None
    first_name: str | None = None
    last_name: str | None = None
    middle_name: str | None = None
    username: str | None = None
    status: UserStatus | None = None
    token_version: int | None = None
