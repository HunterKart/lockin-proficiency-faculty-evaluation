from __future__ import annotations

from enum import Enum
from typing import TYPE_CHECKING

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.user_role import UserRole


class RoleName(str, Enum):
    STUDENT = 'student'
    FACULTY = 'faculty'
    DEPARTMENT_HEAD = 'department_head'
    UNIVERSITY_ADMIN = 'university_admin'
    PLATFORM_ADMIN = 'platform_admin'


class Role(Base):
    """Static, seeded role definitions."""

    __tablename__ = 'roles'

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(50), nullable=False, unique=True)

    user_roles: Mapped[list[UserRole]] = relationship(
        back_populates='role',
        cascade='all, delete-orphan',
    )
