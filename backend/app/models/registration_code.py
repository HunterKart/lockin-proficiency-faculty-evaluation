from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy import Enum as SAEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.role import Role
    from app.models.university import University
    from app.models.user import User


class RegistrationCodeStatus(str, Enum):
    ACTIVE = 'active'
    INACTIVE = 'inactive'


class RegistrationCode(Base):
    """Access code for manual signup eligibility."""

    __tablename__ = 'registration_codes'
    __table_args__ = (UniqueConstraint('code_value', name='uq_registration_codes_code_value'),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    university_id: Mapped[int] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    role_id: Mapped[int] = mapped_column(
        ForeignKey('roles.id', ondelete='CASCADE'),
        nullable=False,
    )
    code_value: Mapped[str] = mapped_column(String(64), nullable=False)
    max_uses: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default='1')
    current_uses: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default='0',
    )
    status: Mapped[str] = mapped_column(
        SAEnum(
            RegistrationCodeStatus,
            name='registration_code_status',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=RegistrationCodeStatus.ACTIVE.value,
        server_default=RegistrationCodeStatus.ACTIVE.value,
    )
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    university: Mapped[University] = relationship(back_populates='registration_codes')
    role: Mapped[Role] = relationship()
    users: Mapped[list[User]] = relationship(back_populates='registration_code')


__all__ = ['RegistrationCode', 'RegistrationCodeStatus']
