from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, DateTime, ForeignKey, String, UniqueConstraint, func
from sqlalchemy import Enum as SAEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import expression

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.audit_log import AuditLog  # pragma: no cover
    from app.models.department import Department  # pragma: no cover
    from app.models.document import Document  # pragma: no cover
    from app.models.program import Program  # pragma: no cover
    from app.models.registration_code import RegistrationCode  # pragma: no cover
    from app.models.signup_email_otp import SignupEmailOtp  # pragma: no cover
    from app.models.university import University  # pragma: no cover
    from app.models.user_preferences import UserPreferences  # pragma: no cover
    from app.models.user_role import UserRole  # pragma: no cover
    from app.models.verification_token import VerificationToken  # pragma: no cover


class UserStatus(str, Enum):
    ACTIVE = 'active'
    INACTIVE = 'inactive'
    UNVERIFIED = 'unverified'
    LOCKED = 'locked'


class User(Base):
    """User account within a specific university tenant."""

    __tablename__ = 'users'
    __table_args__ = (
        UniqueConstraint('university_id', 'school_id', name='uq_users_university_school_id'),
        UniqueConstraint('university_id', 'username', name='uq_users_university_username'),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    university_id: Mapped[int] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    department_id: Mapped[int | None] = mapped_column(
        ForeignKey('departments.id', ondelete='SET NULL'),
        nullable=True,
        index=True,
    )
    school_id: Mapped[str] = mapped_column(String(100), nullable=False)
    first_name: Mapped[str] = mapped_column(String(100), nullable=False)
    last_name: Mapped[str] = mapped_column(String(100), nullable=False)
    middle_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    username: Mapped[str] = mapped_column(String(50), nullable=False)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True, unique=True, index=True)
    hashed_password: Mapped[str] = mapped_column('password_hash', String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=expression.true(),
    )
    is_superuser: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=expression.false(),
    )
    is_verified: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=expression.false(),
    )
    pin_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status: Mapped[UserStatus] = mapped_column(
        SAEnum(
            UserStatus,
            name='user_status',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
            validate_strings=True,
        ),
        nullable=False,
        default=UserStatus.UNVERIFIED,
        server_default=UserStatus.UNVERIFIED.value,
    )
    bruteforce_locked_until: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    profile_image_path: Mapped[str | None] = mapped_column(String(255), nullable=True)
    program_id: Mapped[int | None] = mapped_column(
        ForeignKey('programs.id', ondelete='SET NULL'),
        nullable=True,
    )
    registration_code_id: Mapped[int | None] = mapped_column(
        ForeignKey('registration_codes.id', ondelete='SET NULL'),
        nullable=True,
    )
    token_version: Mapped[int] = mapped_column(
        nullable=False,
        default=1,
        server_default='1',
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

    university: Mapped[University] = relationship(back_populates='users')
    department: Mapped[Department | None] = relationship(
        back_populates='users',
        foreign_keys=[department_id],
    )
    program: Mapped[Program | None] = relationship(
        back_populates='users',
        foreign_keys=[program_id],
    )
    registration_code: Mapped[RegistrationCode | None] = relationship(
        back_populates='users',
        foreign_keys=[registration_code_id],
    )
    signup_email_otp: Mapped[SignupEmailOtp | None] = relationship(
        back_populates='user',
        uselist=False,
        cascade='all, delete-orphan',
    )
    user_roles: Mapped[list[UserRole]] = relationship(
        back_populates='user',
        cascade='all, delete-orphan',
    )
    verification_tokens: Mapped[list[VerificationToken]] = relationship(
        back_populates='user',
        cascade='all, delete-orphan',
    )
    audit_logs: Mapped[list[AuditLog]] = relationship(
        back_populates='user',
        cascade='all, delete-orphan',
    )
    uploaded_documents: Mapped[list[Document]] = relationship(
        back_populates='uploaded_by',
        cascade='all, delete-orphan',
    )
    preferences: Mapped[UserPreferences | None] = relationship(
        back_populates='user',
        uselist=False,
        cascade='all, delete-orphan',
        single_parent=True,
    )
