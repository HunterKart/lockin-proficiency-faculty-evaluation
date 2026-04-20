from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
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

if TYPE_CHECKING:  # pragma: no cover - import-time guard
    from app.models.university import University


class NotificationStatus(str, Enum):
    UNREAD = 'unread'
    READ = 'read'
    ARCHIVED = 'archived'


class Notification(Base):
    """Lightweight in-app notification for platform-admin events."""

    __tablename__ = 'notifications'

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    university_id: Mapped[int | None] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=True,
    )
    recipient_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    recipient_type: Mapped[str] = mapped_column(String(50), nullable=False)
    actor_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    actor_type: Mapped[str | None] = mapped_column(String(50), nullable=True)
    action_type: Mapped[str] = mapped_column(String(100), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    delivery_methods: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    metadata_: Mapped[dict[str, Any] | None] = mapped_column(
        'metadata',
        JSON,
        nullable=True,
    )
    status: Mapped[str] = mapped_column(
        SAEnum(
            NotificationStatus,
            name='notification_status',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=NotificationStatus.UNREAD.value,
        server_default=NotificationStatus.UNREAD.value,
    )
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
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

    university: Mapped[University | None] = relationship(back_populates='notifications')


__all__ = ['Notification', 'NotificationStatus']
