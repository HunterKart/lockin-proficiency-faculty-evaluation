from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import TYPE_CHECKING

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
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
    from app.models.department import Department
    from app.models.document import Document
    from app.models.major_department import MajorDepartment
    from app.models.notification import Notification
    from app.models.program import Program
    from app.models.registration_code import RegistrationCode
    from app.models.signup_email_otp import SignupEmailOtp
    from app.models.user import User
    from app.models.verification_token import VerificationToken


class RegistrationRequestStatus(str, Enum):
    PENDING_REVIEW = 'pending_review'
    PENDING_CONTRACT = 'pending_contract'
    APPROVED = 'approved'
    REJECTED = 'rejected'
    ARCHIVED = 'archived'


class RegistrationClaimStatus(str, Enum):
    UNCLAIMED = 'unclaimed'
    ACTIVE = 'active'
    EXPIRED = 'expired'


class RegistrationDecisionOutcome(str, Enum):
    APPROVED = 'approved'
    REJECTED = 'rejected'


class UniversityRegistrationRequest(Base):
    """Tracks onboarding requests for new university tenants."""

    __tablename__ = 'university_registration_requests'

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    university_name: Mapped[str] = mapped_column(String(255), nullable=False)
    acronym: Mapped[str] = mapped_column(String(30), nullable=False)
    registrant_first_name: Mapped[str] = mapped_column(String(100), nullable=False)
    registrant_last_name: Mapped[str] = mapped_column(String(100), nullable=False)
    registrant_job_title: Mapped[str] = mapped_column(String(150), nullable=False)
    registrant_email: Mapped[str] = mapped_column(String(255), nullable=False)
    registrant_phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    has_authority: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    accepted_terms: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    public_lookup_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    street: Mapped[str] = mapped_column(String(255), nullable=False)
    city: Mapped[str] = mapped_column(String(100), nullable=False)
    country: Mapped[str] = mapped_column(String(100), nullable=False)
    province: Mapped[str] = mapped_column(String(100), nullable=False)
    country_iso2: Mapped[str | None] = mapped_column(String(2), nullable=True)
    state_iso2: Mapped[str | None] = mapped_column(String(255), nullable=True)
    state_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    city_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    postal_code: Mapped[str] = mapped_column(String(20), nullable=False)
    official_website: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status: Mapped[str] = mapped_column(
        SAEnum(
            RegistrationRequestStatus,
            name='registration_request_status',
            values_callable=lambda e: [m.value for m in e],
        ),
        nullable=False,
        default=RegistrationRequestStatus.PENDING_REVIEW.value,
        server_default=RegistrationRequestStatus.PENDING_REVIEW.value,
    )
    claim_status: Mapped[str] = mapped_column(
        SAEnum(
            RegistrationClaimStatus,
            name='registration_claim_status',
            values_callable=lambda e: [m.value for m in e],
        ),
        nullable=False,
        default=RegistrationClaimStatus.UNCLAIMED.value,
        server_default=RegistrationClaimStatus.UNCLAIMED.value,
    )
    claimed_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey('users.id', ondelete='SET NULL'),
        nullable=True,
    )
    claim_started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    claim_last_active_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    decision_outcome: Mapped[str | None] = mapped_column(
        SAEnum(
            RegistrationDecisionOutcome,
            name='registration_decision_outcome',
            values_callable=lambda e: [m.value for m in e],
        ),
        nullable=True,
    )
    decision_code: Mapped[str | None] = mapped_column(String(100), nullable=True)
    decision_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    decision_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey('users.id', ondelete='SET NULL'),
        nullable=True,
    )
    decision_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    resubmission_of_request_id: Mapped[int | None] = mapped_column(
        ForeignKey('university_registration_requests.id', ondelete='SET NULL'),
        nullable=True,
    )
    latest_child_request_id: Mapped[int | None] = mapped_column(
        ForeignKey('university_registration_requests.id', ondelete='SET NULL'),
        nullable=True,
    )
    resubmission_sequence: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    approval_email_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    activation_completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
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
    claimed_by: Mapped[User | None] = relationship(
        'User',
        foreign_keys=[claimed_by_user_id],
    )
    decided_by: Mapped[User | None] = relationship(
        'User',
        foreign_keys=[decision_by_user_id],
    )
    parent_request: Mapped[UniversityRegistrationRequest | None] = relationship(
        'UniversityRegistrationRequest',
        remote_side=[id],
        foreign_keys=[resubmission_of_request_id],
        post_update=True,
    )
    latest_child_request: Mapped[UniversityRegistrationRequest | None] = relationship(
        'UniversityRegistrationRequest',
        remote_side=[id],
        foreign_keys=[latest_child_request_id],
        post_update=True,
    )
    documents: Mapped[list[Document]] = relationship(
        'Document',
        back_populates='request',
        cascade='all, delete-orphan',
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
    street: Mapped[str] = mapped_column(String(255), nullable=False)
    city: Mapped[str] = mapped_column(String(100), nullable=False)
    country: Mapped[str] = mapped_column(String(100), nullable=False)
    province: Mapped[str] = mapped_column(String(100), nullable=False)
    postal_code: Mapped[str] = mapped_column(String(20), nullable=False)
    official_website: Mapped[str | None] = mapped_column(String(255), nullable=True)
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
    activated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    registration_request: Mapped[UniversityRegistrationRequest | None] = relationship(
        back_populates='university',
    )
    users: Mapped[list[User]] = relationship(back_populates='university')
    major_departments: Mapped[list[MajorDepartment]] = relationship(
        back_populates='university',
        cascade='all, delete-orphan',
    )
    departments: Mapped[list[Department]] = relationship(
        back_populates='university',
        cascade='all, delete-orphan',
    )
    programs: Mapped[list[Program]] = relationship(
        back_populates='university',
        cascade='all, delete-orphan',
    )
    registration_codes: Mapped[list[RegistrationCode]] = relationship(
        back_populates='university',
        cascade='all, delete-orphan',
    )
    signup_email_otps: Mapped[list[SignupEmailOtp]] = relationship(
        cascade='all, delete-orphan',
    )
    verification_tokens: Mapped[list[VerificationToken]] = relationship(
        back_populates='university',
        cascade='all, delete-orphan',
    )
    audit_logs: Mapped[list[AuditLog]] = relationship(
        back_populates='university',
        cascade='all, delete-orphan',
    )
    notifications: Mapped[list[Notification]] = relationship(
        back_populates='university',
        cascade='all, delete-orphan',
    )
