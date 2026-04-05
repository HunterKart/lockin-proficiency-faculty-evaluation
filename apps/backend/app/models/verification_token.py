from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import JSON, DateTime, ForeignKey, String, func
from sqlalchemy import Enum as SAEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.timezone import now
from app.db.base import Base

if TYPE_CHECKING:
    from app.models.university import University
    from app.models.user import User


class VerificationIntent(str, Enum):
    RESET_PASSWORD = 'RESET_PASSWORD'
    VERIFY_EMAIL = 'VERIFY_EMAIL'
    HIGH_RISK_APPROVAL = 'HIGH_RISK_APPROVAL'
    UNIVERSITY_ACTIVATION = 'UNIVERSITY_ACTIVATION'
    UNIVERSITY_ADMIN_INVITATION = 'UNIVERSITY_ADMIN_INVITATION'


class VerificationToken(Base):
    """Durable verification token with single-use semantics."""

    __tablename__ = 'verification_tokens'

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid4()),
    )
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey('users.id', ondelete='CASCADE'),
        nullable=True,
        index=True,
    )
    university_id: Mapped[int | None] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=True,
        index=True,
    )
    intent: Mapped[VerificationIntent] = mapped_column(
        SAEnum(VerificationIntent, name='verification_intent'),
        nullable=False,
    )
    jti: Mapped[str] = mapped_column(String(36), nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    metadata_json: Mapped[dict | None] = mapped_column('metadata', JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    user: Mapped[User | None] = relationship(back_populates='verification_tokens')
    university: Mapped[University | None] = relationship(back_populates='verification_tokens')

    def mark_used(self, at: datetime | None = None) -> None:
        """Convenience helper to mark token as used."""
        self.used_at = at or now()
