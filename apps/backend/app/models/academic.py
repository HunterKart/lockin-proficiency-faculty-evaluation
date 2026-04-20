from __future__ import annotations

from datetime import datetime, time
from enum import StrEnum
from typing import TYPE_CHECKING

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Time,
    UniqueConstraint,
)
from sqlalchemy import (
    Enum as SAEnum,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from app.db.base import Base

SQLBigInt = BigInteger().with_variant(Integer, 'sqlite')


class TermSemester(StrEnum):
    FIRST = '1st Semester'
    SECOND = '2nd Semester'
    SUMMER = 'Summer'


class ModalityName(StrEnum):
    ONLINE = 'Online'
    FACE_TO_FACE = 'Face-to-Face'
    HYBRID = 'Hybrid'


class SubjectType(StrEnum):
    STANDARD = 'Standard'
    ELECTIVE = 'Elective'
    LAB = 'Lab'
    OTHER = 'Other'


class SchoolYear(Base):
    __tablename__ = 'school_years'
    __table_args__ = (
        UniqueConstraint(
            'university_id',
            'year_start',
            'year_end',
            name='uq_school_year_university',
        ),
        Index(
            'ix_school_years_university_active_years',
            'university_id',
            'is_active',
            'year_start',
            'year_end',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    university_id: Mapped[int | None] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=True,
        index=True,
    )
    year_start: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    year_end: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default='1'
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default='1')

    terms: Mapped[list[SchoolTerm]] = relationship(
        back_populates='school_year',
        cascade='all, delete-orphan',
    )


class SchoolTerm(Base):
    __tablename__ = 'school_terms'

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    school_year_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('school_years.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    university_id: Mapped[int | None] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=True,
        index=True,
    )
    semester: Mapped[TermSemester] = mapped_column(
        SAEnum(
            TermSemester,
            name='school_term_semester',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )

    school_year: Mapped[SchoolYear] = relationship(back_populates='terms')
    periods: Mapped[list[EvaluationPeriod]] = relationship(
        'EvaluationPeriod',
        back_populates='term',
    )
    subject_offerings: Mapped[list[SubjectOffering]] = relationship(
        back_populates='school_term',
        cascade='all, delete-orphan',
    )


class Modality(Base):
    __tablename__ = 'modalities'

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    name: Mapped[ModalityName] = mapped_column(
        SAEnum(
            ModalityName,
            name='modality_name',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        unique=True,
    )

    periods: Mapped[list[EvaluationPeriod]] = relationship(
        'EvaluationPeriod',
        back_populates='modality',
    )
    subject_offerings: Mapped[list[SubjectOffering]] = relationship(
        back_populates='modality',
    )


class Subject(Base):
    __tablename__ = 'subjects'

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    university_id: Mapped[int] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    subject_name_abbreviated: Mapped[str] = mapped_column(String(50), nullable=False)
    subject_full_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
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

    offerings: Mapped[list[SubjectOffering]] = relationship(
        back_populates='subject',
        cascade='all, delete-orphan',
    )
    archived_by_user: Mapped[User | None] = relationship('User', foreign_keys=[archived_by_user_id])


class SubjectOffering(Base):
    __tablename__ = 'subject_offerings'
    __table_args__ = (
        UniqueConstraint(
            'university_id',
            'edp_code',
            name='uq_subject_offerings_university_edp_code',
        ),
        UniqueConstraint(
            'university_id',
            'school_term_id',
            'historical_edp_code',
            name='uq_subject_offerings_university_term_hist_edp',
        ),
        Index(
            'ix_subject_offerings_assignment_lookup',
            'university_id',
            'school_term_id',
            'modality_id',
        ),
        Index(
            'ix_subject_offerings_faculty_term',
            'faculty_id',
            'school_term_id',
        ),
        Index(
            'ix_subject_offerings_university_term_hist_edp',
            'university_id',
            'school_term_id',
            'historical_edp_code',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    university_id: Mapped[int] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    subject_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('subjects.id', ondelete='CASCADE'),
        nullable=False,
    )
    faculty_id: Mapped[int] = mapped_column(
        ForeignKey('users.id', ondelete='CASCADE'),
        nullable=False,
    )
    school_term_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('school_terms.id', ondelete='CASCADE'),
        nullable=False,
    )
    modality_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        ForeignKey('modalities.id', ondelete='SET NULL'),
        nullable=True,
    )
    edp_code: Mapped[str] = mapped_column(String(50), nullable=False)
    historical_edp_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    subject_type: Mapped[SubjectType] = mapped_column(
        SAEnum(
            SubjectType,
            name='subject_type',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    start_time: Mapped[time | None] = mapped_column(Time(), nullable=True)
    end_time: Mapped[time | None] = mapped_column(Time(), nullable=True)
    days: Mapped[str | None] = mapped_column(String(32), nullable=True)
    room: Mapped[str | None] = mapped_column(String(120), nullable=True)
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

    subject: Mapped[Subject] = relationship(back_populates='offerings')
    faculty: Mapped[User] = relationship('User', foreign_keys=[faculty_id])
    archived_by_user: Mapped[User | None] = relationship('User', foreign_keys=[archived_by_user_id])
    school_term: Mapped[SchoolTerm] = relationship(back_populates='subject_offerings')
    modality: Mapped[Modality | None] = relationship(back_populates='subject_offerings')
    enrollments: Mapped[list[Enrollment]] = relationship(
        back_populates='subject_offering',
        cascade='all, delete-orphan',
    )
    evaluation_tasks: Mapped[list[EvaluationTask]] = relationship(
        'EvaluationTask',
        back_populates='subject_offering',
    )
    evaluation_submissions: Mapped[list[EvaluationSubmission]] = relationship(
        'EvaluationSubmission',
        back_populates='subject_offering',
    )
    evaluation_task_drafts: Mapped[list[EvaluationTaskDraft]] = relationship(
        'EvaluationTaskDraft',
        back_populates='subject_offering',
    )


class Enrollment(Base):
    __tablename__ = 'enrollments'
    __table_args__ = (
        UniqueConstraint(
            'student_id',
            'subject_offering_id',
            name='uq_enrollments_student_offering',
        ),
        Index(
            'ix_enrollments_university_student',
            'university_id',
            'student_id',
        ),
        Index('ix_enrollments_subject_offering_id', 'subject_offering_id'),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    university_id: Mapped[int] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    student_id: Mapped[int] = mapped_column(
        ForeignKey('users.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    subject_offering_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('subject_offerings.id', ondelete='CASCADE'),
        nullable=False,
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

    student: Mapped[User] = relationship('User', foreign_keys=[student_id])
    archived_by_user: Mapped[User | None] = relationship('User', foreign_keys=[archived_by_user_id])
    subject_offering: Mapped[SubjectOffering] = relationship(back_populates='enrollments')


if TYPE_CHECKING:  # pragma: no cover
    from app.models.evaluations import (
        EvaluationPeriod,
        EvaluationSubmission,
        EvaluationTask,
        EvaluationTaskDraft,
    )
    from app.models.user import User


__all__ = [
    'Enrollment',
    'Modality',
    'ModalityName',
    'SchoolTerm',
    'SchoolYear',
    'Subject',
    'SubjectOffering',
    'SubjectType',
    'TermSemester',
]
