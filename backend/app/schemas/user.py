from __future__ import annotations

from typing import Optional

from fastapi_users import schemas
from pydantic import ConfigDict, Field

from app.models.user import UserStatus


class UserRead(schemas.BaseUser[int]):
    university_id: int
    school_id: str
    first_name: str
    last_name: str
    middle_name: Optional[str] = None
    username: str
    status: UserStatus
    token_version: int

    model_config = ConfigDict(from_attributes=True)


class UserCreate(schemas.BaseUserCreate):
    university_id: int = Field(..., description='Tenant identifier for the user')
    school_id: str = Field(..., description='University-issued identifier')
    first_name: str
    last_name: str
    middle_name: Optional[str] = None
    username: str
    status: Optional[UserStatus] = None
    token_version: Optional[int] = None


class UserUpdate(schemas.BaseUserUpdate):
    university_id: Optional[int] = None
    school_id: Optional[str] = None
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    middle_name: Optional[str] = None
    username: Optional[str] = None
    status: Optional[UserStatus] = None
    token_version: Optional[int] = None
