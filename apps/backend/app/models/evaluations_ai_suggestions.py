from __future__ import annotations

from datetime import datetime
from enum import Enum

from sqlalchemy import JSON, BigInteger, DateTime, Index, Integer, String
from sqlalchemy import Enum as SAEnum
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from app.db.base import Base

SQLBigInt = BigInteger().with_variant(Integer, 'sqlite')


class AISuggestionActorRole(str, Enum):
    FACULTY = 'faculty'
    DEPARTMENT_HEAD = 'department_head'


class AISuggestionScopeMode(str, Enum):
    SELF = 'self'
    FACULTY = 'faculty'


class EvaluationAISuggestionRun(Base):
    __tablename__ = 'evaluation_ai_suggestion_runs'
    __table_args__ = (
        Index(
            'ix_ai_suggestion_runs_owner',
            'generated_by_user_id',
            'actor_role',
            'created_at',
        ),
        Index(
            'ix_ai_suggestion_runs_fingerprint',
            'generated_by_user_id',
            'actor_role',
            'filter_fingerprint',
            'created_at',
        ),
        Index(
            'ix_ai_suggestion_runs_status',
            'generated_by_user_id',
            'actor_role',
            'archived_at',
            'created_at',
        ),
        Index(
            'ix_ai_suggestion_runs_target',
            'generated_for_user_id',
            'scope_mode',
            'created_at',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    university_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    generated_by_user_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    generated_for_user_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    actor_role: Mapped[AISuggestionActorRole] = mapped_column(
        SAEnum(
            AISuggestionActorRole,
            name='ai_suggestion_actor_role',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    scope_mode: Mapped[AISuggestionScopeMode] = mapped_column(
        SAEnum(
            AISuggestionScopeMode,
            name='ai_suggestion_scope_mode',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    period_id: Mapped[int | None] = mapped_column(SQLBigInt, nullable=True)
    timeframe_id: Mapped[int | None] = mapped_column(SQLBigInt, nullable=True)
    analysis_run_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    subject_id: Mapped[int | None] = mapped_column(SQLBigInt, nullable=True)
    evaluator_source: Mapped[str] = mapped_column(String(32), nullable=False)
    filter_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    filter_context_label: Mapped[str] = mapped_column(String(255), nullable=False)
    respondent_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    model_name: Mapped[str] = mapped_column(String(128), nullable=False)
    snapshot_payload: Mapped[dict] = mapped_column(JSON, nullable=False)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    archived_by_user_id: Mapped[int | None] = mapped_column(SQLBigInt, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
