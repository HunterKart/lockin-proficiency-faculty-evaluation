from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy import Enum as SAEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.department import Department
    from app.models.university import University
    from app.models.user import User


class MajorDepartmentEducationLevel(str, Enum):
    BASIC_ED = 'basic_ed'
    SENIOR_HIGH = 'senior_high'
    COLLEGE = 'college'


class MajorDepartment(Base):
    """Top-level academic grouping scoped to a university."""

    __tablename__ = 'major_departments'
    __table_args__ = (
        UniqueConstraint(
            'university_id',
            'name',
            name='uq_major_departments_university_name',
        ),
        UniqueConstraint(
            'university_id',
            'code',
            name='uq_major_departments_university_code',
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    university_id: Mapped[int] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    education_level: Mapped[MajorDepartmentEducationLevel | None] = mapped_column(
        SAEnum(
            MajorDepartmentEducationLevel,
            name='major_department_education_level',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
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

    university: Mapped[University] = relationship(back_populates='major_departments')
    archived_by_user: Mapped[User | None] = relationship(foreign_keys=[archived_by_user_id])
    departments: Mapped[list[Department]] = relationship(
        back_populates='major_department',
    )


__all__ = ['MajorDepartment', 'MajorDepartmentEducationLevel']
