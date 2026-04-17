from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, SmallInteger, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.academic import SQLBigInt


class EnrollmentListing(Base):
    __tablename__ = 'enrollment_listing'
    __table_args__ = (
        Index(
            'ix_enrollment_listing_university_status_term',
            'university_id',
            'archived_at',
            'school_term_id',
        ),
        Index(
            'ix_enrollment_listing_university_current_scope',
            'university_id',
            'school_year_is_active',
            'school_year_end',
            'archived_at',
        ),
    )

    enrollment_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('enrollments.id', ondelete='CASCADE'),
        primary_key=True,
    )
    university_id: Mapped[int] = mapped_column(nullable=False, index=True)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    student_id: Mapped[int] = mapped_column(nullable=False)
    department_id: Mapped[int | None] = mapped_column(nullable=True)
    program_id: Mapped[int | None] = mapped_column(nullable=True)
    student_school_id: Mapped[str] = mapped_column(String(100), nullable=False)
    student_first_name: Mapped[str] = mapped_column(String(100), nullable=False)
    student_last_name: Mapped[str] = mapped_column(String(100), nullable=False)
    student_name: Mapped[str] = mapped_column(String(255), nullable=False)
    department_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    program_name: Mapped[str | None] = mapped_column(String(255), nullable=True)

    subject_offering_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    subject_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    faculty_id: Mapped[int] = mapped_column(nullable=False)
    school_term_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    school_year_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    school_year_start: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    school_year_end: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    school_year_is_active: Mapped[bool] = mapped_column(Boolean, nullable=False)
    semester_label: Mapped[str] = mapped_column(String(32), nullable=False)
    academic_term_label: Mapped[str] = mapped_column(String(64), nullable=False)
    edp_code: Mapped[str] = mapped_column(String(50), nullable=False)
    course_code: Mapped[str] = mapped_column(String(50), nullable=False)
    descriptive_title: Mapped[str | None] = mapped_column(String(255), nullable=True)
    instructor_first_name: Mapped[str] = mapped_column(String(100), nullable=False)
    instructor_last_name: Mapped[str] = mapped_column(String(100), nullable=False)
    instructor_name: Mapped[str] = mapped_column(String(255), nullable=False)
    schedule_label: Mapped[str | None] = mapped_column(String(255), nullable=True)


__all__ = ['EnrollmentListing']
