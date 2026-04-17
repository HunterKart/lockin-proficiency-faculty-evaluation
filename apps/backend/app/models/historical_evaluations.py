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
    Numeric,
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
    from app.models.evaluations import (
        EvaluationPeriod,
        EvaluationSubmission,
        EvaluationTemplate,
        EvaluationTemplateVersion,
        TemplateQuestion,
    )
    from app.models.university import University
    from app.models.user import User


class HistoricalEvaluationSourceKind(str, Enum):
    IMPORTED_FILE = 'imported_file'
    AUTO_ARCHIVED_SUBMISSION = 'auto_archived_submission'


class HistoricalEvaluationEducationLevel(str, Enum):
    BASIC_ED = 'basic_ed'
    SENIOR_HIGH = 'senior_high'
    COLLEGE = 'college'


class HistoricalEvaluationImportMode(str, Enum):
    STUDENTS_ONLY = 'students_only'
    SEPARATE = 'separate'
    SHARED = 'shared'


class HistoricalEvaluationEvaluatorSource(str, Enum):
    STUDENT = 'student'
    DEPARTMENT_HEAD = 'department_head'


class HistoricalTaxonomyResolutionStatus(str, Enum):
    PROVIDED = 'provided'
    CONFIRMED = 'confirmed'
    UNRESOLVED = 'unresolved'


class HistoricalEvaluationArchive(Base):
    __tablename__ = 'historical_evaluation_archives'
    __table_args__ = (
        Index(
            'ix_hist_eval_archives_university_created',
            'university_id',
            'created_at',
        ),
        Index(
            'ix_hist_eval_archives_university_term',
            'university_id',
            'academic_year_label',
            'semester_label',
        ),
        UniqueConstraint(
            'university_id',
            'archive_fingerprint',
            name='uq_hist_eval_archives_university_fingerprint',
        ),
        Index('ix_hist_eval_archives_source_period_id', 'source_period_id'),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    university_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    source_kind: Mapped[HistoricalEvaluationSourceKind] = mapped_column(
        SAEnum(
            HistoricalEvaluationSourceKind,
            name='historical_evaluation_source_kind',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    source_label: Mapped[str] = mapped_column(String(255), nullable=False)
    education_level: Mapped[HistoricalEvaluationEducationLevel] = mapped_column(
        SAEnum(
            HistoricalEvaluationEducationLevel,
            name='historical_evaluation_education_level',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    academic_year_label: Mapped[str] = mapped_column(String(32), nullable=False)
    semester_label: Mapped[str] = mapped_column(String(32), nullable=False)
    group_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    import_mode: Mapped[HistoricalEvaluationImportMode | None] = mapped_column(
        SAEnum(
            HistoricalEvaluationImportMode,
            name='historical_evaluation_import_mode',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    evaluator_source: Mapped[HistoricalEvaluationEvaluatorSource | None] = mapped_column(
        SAEnum(
            HistoricalEvaluationEvaluatorSource,
            name='historical_evaluation_evaluator_source',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    archive_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    template_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('evaluation_templates.id', ondelete='RESTRICT'),
        nullable=False,
    )
    template_version_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        ForeignKey('evaluation_template_versions.id', ondelete='SET NULL'),
        nullable=True,
        index=True,
    )
    template_version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    template_name_snapshot: Mapped[str] = mapped_column(String(255), nullable=False)
    source_period_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        ForeignKey('evaluation_periods.id', ondelete='SET NULL'),
        nullable=True,
    )
    created_by_user_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey('users.id', ondelete='SET NULL'),
        nullable=True,
    )
    row_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    warning_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    error_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    records: Mapped[list[HistoricalEvaluationRecord]] = relationship(
        back_populates='archive',
        cascade='all, delete-orphan',
    )
    university: Mapped[University] = relationship()
    template: Mapped[EvaluationTemplate] = relationship()
    template_version: Mapped[EvaluationTemplateVersion | None] = relationship()
    source_period: Mapped[EvaluationPeriod | None] = relationship()
    created_by_user: Mapped[User | None] = relationship()


class HistoricalEvaluationRecord(Base):
    __tablename__ = 'historical_evaluation_records'
    __table_args__ = (
        Index('ix_hist_eval_records_archive_id', 'archive_id'),
        Index('ix_hist_eval_records_student_user_id', 'student_user_id'),
        Index('ix_hist_eval_records_faculty_user_id', 'faculty_user_id'),
        Index('ix_hist_eval_records_subject_offering_id', 'subject_offering_id'),
        Index('ix_hist_eval_records_source_submission_id', 'source_submission_id'),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    archive_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('historical_evaluation_archives.id', ondelete='CASCADE'),
        nullable=False,
    )
    source_row_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    student_school_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    student_first_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    student_last_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    faculty_school_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    faculty_first_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    faculty_last_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    subject_offering_edp_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    subject_title: Mapped[str | None] = mapped_column(String(255), nullable=True)
    subject_sub_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    major_department_label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    department_label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    program_label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    resolved_major_department_label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    resolved_department_label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    major_department_resolution_status: Mapped[HistoricalTaxonomyResolutionStatus] = mapped_column(
        SAEnum(
            HistoricalTaxonomyResolutionStatus,
            name='historical_taxonomy_resolution_status',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=HistoricalTaxonomyResolutionStatus.UNRESOLVED,
        server_default=HistoricalTaxonomyResolutionStatus.UNRESOLVED.value,
    )
    department_resolution_status: Mapped[HistoricalTaxonomyResolutionStatus] = mapped_column(
        SAEnum(
            HistoricalTaxonomyResolutionStatus,
            name='historical_taxonomy_resolution_status',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=HistoricalTaxonomyResolutionStatus.UNRESOLVED,
        server_default=HistoricalTaxonomyResolutionStatus.UNRESOLVED.value,
    )
    class_section_label: Mapped[str | None] = mapped_column(String(120), nullable=True)
    active_term_label: Mapped[str | None] = mapped_column(String(64), nullable=True)
    registered_on: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    raw_row_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    student_user_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey('users.id', ondelete='SET NULL'),
        nullable=True,
    )
    faculty_user_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey('users.id', ondelete='SET NULL'),
        nullable=True,
    )
    subject_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        ForeignKey('subjects.id', ondelete='SET NULL'),
        nullable=True,
    )
    subject_offering_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        ForeignKey('subject_offerings.id', ondelete='SET NULL'),
        nullable=True,
    )
    major_department_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey('major_departments.id', ondelete='SET NULL'),
        nullable=True,
        index=True,
    )
    department_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey('departments.id', ondelete='SET NULL'),
        nullable=True,
        index=True,
    )
    program_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey('programs.id', ondelete='SET NULL'),
        nullable=True,
        index=True,
    )
    source_submission_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        ForeignKey('evaluation_submissions.id', ondelete='SET NULL'),
        nullable=True,
    )

    archive: Mapped[HistoricalEvaluationArchive] = relationship(back_populates='records')
    sections: Mapped[list[HistoricalEvaluationSection]] = relationship(
        back_populates='record',
        cascade='all, delete-orphan',
    )
    open_responses: Mapped[list[HistoricalEvaluationOpenResponse]] = relationship(
        back_populates='record',
        cascade='all, delete-orphan',
        order_by='HistoricalEvaluationOpenResponse.response_order',
    )
    student_user: Mapped[User | None] = relationship(foreign_keys=[student_user_id])
    faculty_user: Mapped[User | None] = relationship(foreign_keys=[faculty_user_id])
    source_submission: Mapped[EvaluationSubmission | None] = relationship()


class HistoricalEvaluationSection(Base):
    __tablename__ = 'historical_evaluation_sections'
    __table_args__ = (
        UniqueConstraint(
            'record_id',
            'section_number',
            name='uq_hist_eval_sections_record_num',
        ),
        Index('ix_hist_eval_sections_record_id', 'record_id'),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    record_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('historical_evaluation_records.id', ondelete='CASCADE'),
        nullable=False,
    )
    section_number: Mapped[int] = mapped_column(Integer, nullable=False)
    rating_values_csv: Mapped[str] = mapped_column(Text, nullable=False)
    section_score: Mapped[float | None] = mapped_column(Numeric(12, 9), nullable=True)

    record: Mapped[HistoricalEvaluationRecord] = relationship(back_populates='sections')


class HistoricalEvaluationOpenResponse(Base):
    __tablename__ = 'historical_evaluation_open_responses'
    __table_args__ = (
        UniqueConstraint(
            'record_id',
            'response_order',
            name='uq_hist_eval_open_responses_record_order',
        ),
        Index('ix_hist_eval_open_responses_record_id', 'record_id'),
        Index(
            'ix_hist_eval_open_responses_template_question_id',
            'template_question_id',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    record_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('historical_evaluation_records.id', ondelete='CASCADE'),
        nullable=False,
    )
    response_order: Mapped[int] = mapped_column(Integer, nullable=False)
    response_text: Mapped[str] = mapped_column(Text, nullable=False)
    question_prompt_snapshot: Mapped[str | None] = mapped_column(Text, nullable=True)
    template_question_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        ForeignKey('template_questions.id', ondelete='SET NULL'),
        nullable=True,
    )

    record: Mapped[HistoricalEvaluationRecord] = relationship(back_populates='open_responses')
    template_question: Mapped[TemplateQuestion | None] = relationship()


__all__ = [
    'HistoricalEvaluationArchive',
    'HistoricalEvaluationEducationLevel',
    'HistoricalEvaluationEvaluatorSource',
    'HistoricalEvaluationImportMode',
    'HistoricalEvaluationOpenResponse',
    'HistoricalEvaluationRecord',
    'HistoricalEvaluationSection',
    'HistoricalEvaluationSourceKind',
    'HistoricalTaxonomyResolutionStatus',
]
