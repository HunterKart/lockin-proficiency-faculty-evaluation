from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    JSON,
    DateTime,
    ForeignKey,
    String,
    Text,
    func,
)
from sqlalchemy import (
    Enum as SAEnum,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.audit_log import AuditLog
    from app.models.user import User
    from app.models.verification_token import VerificationToken


class UniversityRegistrationRequest(Base):
    """Tracks onboarding requests for new university tenants."""

    __tablename__ = 'university_registration_requests'

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    university_name: Mapped[str] = mapped_column(String(255), nullable=False)
    acronym: Mapped[str] = mapped_column(String(30), nullable=False)
    contact_person_name: Mapped[str] = mapped_column(String(255), nullable=False)
    contact_person_email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    street: Mapped[str | None] = mapped_column(String(255), nullable=True)
    city: Mapped[str | None] = mapped_column(String(100), nullable=True)
    country: Mapped[str | None] = mapped_column(String(100), nullable=True)
    postal_code: Mapped[str | None] = mapped_column(String(20), nullable=True)
    status: Mapped[str] = mapped_column(
        SAEnum(
            'submitted', 'in_review', 'approved', 'rejected', name='registration_request_status'
        ),
        nullable=False,
        default='submitted',
        server_default='submitted',
    )
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    details: Mapped[dict | None] = mapped_column(JSON, nullable=True)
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

    university: Mapped[University | None] = relationship(
        back_populates='registration_request',
        uselist=False,
    )


class University(Base):
    """Tenant institutions participating in Proficiency."""

    __tablename__ = 'universities'

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    university_registration_requests_id: Mapped[int | None] = mapped_column(
        ForeignKey('university_registration_requests.id', ondelete='SET NULL'),
        nullable=True,
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    acronym: Mapped[str] = mapped_column(String(30), nullable=False)
    street: Mapped[str | None] = mapped_column(String(255), nullable=True)
    city: Mapped[str | None] = mapped_column(String(100), nullable=True)
    country: Mapped[str | None] = mapped_column(String(100), nullable=True)
    postal_code: Mapped[str | None] = mapped_column(String(20), nullable=True)
    logo_path: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status: Mapped[str] = mapped_column(
        SAEnum('pending', 'active', 'inactive', name='university_status'),
        nullable=False,
        default='pending',
        server_default='pending',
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

    registration_request: Mapped[UniversityRegistrationRequest | None] = relationship(
        back_populates='university',
    )
    users: Mapped[list[User]] = relationship(back_populates='university')
    verification_tokens: Mapped[list[VerificationToken]] = relationship(
        back_populates='university',
        cascade='all, delete-orphan',
    )
    audit_logs: Mapped[list[AuditLog]] = relationship(
        back_populates='university',
        cascade='all, delete-orphan',
    )
