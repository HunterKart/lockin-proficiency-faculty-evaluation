from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, ForeignKey, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.major_department import MajorDepartment
    from app.models.program import Program
    from app.models.university import University
    from app.models.user import User


class Department(Base):
    """Academic department scoped to a university."""

    __tablename__ = 'departments'

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    university_id: Mapped[int] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    major_department_id: Mapped[int] = mapped_column(
        ForeignKey('major_departments.id', ondelete='RESTRICT'),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    short_name: Mapped[str | None] = mapped_column(String(50), nullable=True)
    head_user_id: Mapped[int | None] = mapped_column(
        ForeignKey('users.id', ondelete='SET NULL'),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    archived_by_user_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey('users.id', ondelete='SET NULL'),
        nullable=True,
    )

    university: Mapped[University] = relationship(back_populates='departments')
    major_department: Mapped[MajorDepartment] = relationship(back_populates='departments')
    archived_by_user: Mapped[User | None] = relationship(foreign_keys=[archived_by_user_id])
    programs: Mapped[list[Program]] = relationship(
        back_populates='department',
        cascade='all, delete-orphan',
    )
    users: Mapped[list[User]] = relationship(
        back_populates='department',
        foreign_keys='User.department_id',
    )


__all__ = ['Department']
