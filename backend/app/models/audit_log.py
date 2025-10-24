from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    BigInteger,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.university import University  # pragma: no cover
    from app.models.user import User  # pragma: no cover


class AuditLog(Base):
    """Immutable security and activity log entries."""

    __tablename__ = 'audit_logs'
    __table_args__ = (
        Index('ix_audit_logs_action', 'action'),
        Index('ix_audit_logs_target', 'target_entity', 'target_id'),
        Index('ix_audit_logs_actor', 'actor_user_id'),
    )

    id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, 'sqlite'),
        primary_key=True,
        autoincrement=True,
    )
    university_id: Mapped[int | None] = mapped_column(
        ForeignKey('universities.id', ondelete='SET NULL'),
        nullable=True,
    )
    actor_user_id: Mapped[int | None] = mapped_column(
        ForeignKey('users.id', ondelete='SET NULL'),
        nullable=True,
    )
    action: Mapped[str] = mapped_column(String(100), nullable=False)
    target_entity: Mapped[str | None] = mapped_column(String(100), nullable=True)
    target_id: Mapped[int | None] = mapped_column(nullable=True)
    details: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    ip_address: Mapped[str] = mapped_column(String(45), nullable=False)
    timestamp: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    university: Mapped['University | None'] = relationship(back_populates='audit_logs')
    user: Mapped['User | None'] = relationship(back_populates='audit_logs')
