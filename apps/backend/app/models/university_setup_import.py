from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import TYPE_CHECKING

from sqlalchemy import (
    JSON,
    BigInteger,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy import Enum as SAEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from app.db.base import Base

SQLBigInt = BigInteger().with_variant(Integer, 'sqlite')

if TYPE_CHECKING:
    from app.models.university import University
    from app.models.user import User


class UniversitySetupImportType(str, Enum):
    DEPARTMENTS_PROGRAMS = 'departments_programs'
    SUBJECTS = 'subjects'
    SUBJECT_OFFERINGS = 'subject_offerings'
    ENROLLMENTS = 'enrollments'
    USERS = 'users'
    HISTORICAL_EVALUATIONS = 'historical_evaluations'


class UniversitySetupImportStatus(str, Enum):
    ANALYSIS_QUEUED = 'analysis_queued'
    ANALYZING = 'analyzing'
    READY_FOR_APPLY = 'ready_for_apply'
    ANALYSIS_FAILED = 'analysis_failed'
    APPLY_QUEUED = 'apply_queued'
    APPLYING = 'applying'
    APPLY_FAILED = 'apply_failed'
    COMPLETED = 'completed'
    EXPIRED = 'expired'


class UniversitySetupImportRowStatus(str, Enum):
    VALID = 'valid'
    WARNING = 'warning'
    ERROR = 'error'


class UniversitySetupImportSession(Base):
    __tablename__ = 'university_setup_import_sessions'
    __table_args__ = (
        Index(
            'ix_univ_setup_import_sessions_university_type_created',
            'university_id',
            'import_type',
            'created_at',
        ),
        Index(
            'ix_univ_setup_import_sessions_university_status',
            'university_id',
            'status',
        ),
        Index('ix_univ_setup_import_sessions_expires_at', 'expires_at'),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    university_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=False,
    )
    created_by_user_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey('users.id', ondelete='SET NULL'),
        nullable=True,
    )
    import_type: Mapped[UniversitySetupImportType] = mapped_column(
        SAEnum(
            UniversitySetupImportType,
            name='university_setup_import_type',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    status: Mapped[UniversitySetupImportStatus] = mapped_column(
        SAEnum(
            UniversitySetupImportStatus,
            name='university_setup_import_status',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    source_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    source_content_type: Mapped[str | None] = mapped_column(String(255), nullable=True)
    source_file_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source_file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    source_file_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    metadata_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    duplicate_summary_json: Mapped[list[dict] | None] = mapped_column(JSON, nullable=True)
    result_summary_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    global_errors_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    rows_detected: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    valid_rows: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    warning_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    error_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    staged_row_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    analyze_job_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    apply_job_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    cleanup_job_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    last_error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    last_error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    university: Mapped[University] = relationship()
    created_by_user: Mapped[User | None] = relationship()
    rows: Mapped[list[UniversitySetupImportRow]] = relationship(
        back_populates='session',
        cascade='all, delete-orphan',
        order_by='UniversitySetupImportRow.row_number',
    )


class UniversitySetupImportRow(Base):
    __tablename__ = 'university_setup_import_rows'
    __table_args__ = (
        UniqueConstraint(
            'session_id',
            'row_number',
            name='uq_univ_setup_import_rows_session_row',
        ),
        Index(
            'ix_univ_setup_import_rows_session_status_rownum',
            'session_id',
            'row_status',
            'row_number',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    session_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('university_setup_import_sessions.id', ondelete='CASCADE'),
        nullable=False,
    )
    row_number: Mapped[int] = mapped_column(Integer, nullable=False)
    row_status: Mapped[UniversitySetupImportRowStatus] = mapped_column(
        SAEnum(
            UniversitySetupImportRowStatus,
            name='university_setup_import_row_status',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    messages_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    payload_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    session: Mapped[UniversitySetupImportSession] = relationship(back_populates='rows')


__all__ = [
    'UniversitySetupImportRow',
    'UniversitySetupImportRowStatus',
    'UniversitySetupImportSession',
    'UniversitySetupImportStatus',
    'UniversitySetupImportType',
]
