from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import TYPE_CHECKING

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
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
from app.models.evaluations_analysis import (
    AnalysisEvaluatorRole,
    AnalysisKeyphraseSentimentSource,
    AnalysisScopeLevel,
    AnalysisSentimentLabel,
    AnalysisSkipReason,
    AnalysisSource,
)

SQLBigInt = BigInteger().with_variant(Integer, 'sqlite')

if TYPE_CHECKING:
    from app.models.academic import Subject, SubjectOffering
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


class HistoricalEvaluationAnalysisStatus(str, Enum):
    STORED = 'stored'
    ANALYZING = 'analyzing'
    ANALYZED = 'analyzed'
    FAILED = 'failed'


class HistoricalEvaluationLinkageStatus(str, Enum):
    UNLINKED = 'unlinked'
    PARTIALLY_LINKED = 'partially_linked'
    FULLY_LINKED = 'fully_linked'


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
            'scope_level',
            'academic_year_label',
            'semester_label',
            'assessment_period_label',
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
    scope_level: Mapped[AnalysisScopeLevel] = mapped_column(
        SAEnum(
            AnalysisScopeLevel,
            name='historical_evaluation_scope_level',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=AnalysisScopeLevel.SEMESTER,
        server_default=AnalysisScopeLevel.SEMESTER.value,
    )
    academic_year_label: Mapped[str] = mapped_column(String(32), nullable=False)
    semester_label: Mapped[str] = mapped_column(String(32), nullable=False, server_default='')
    assessment_period_label: Mapped[str] = mapped_column(
        String(32), nullable=False, server_default=''
    )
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
    analysis_status: Mapped[HistoricalEvaluationAnalysisStatus] = mapped_column(
        SAEnum(
            HistoricalEvaluationAnalysisStatus,
            name='historical_evaluation_analysis_status',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=HistoricalEvaluationAnalysisStatus.STORED,
        server_default=HistoricalEvaluationAnalysisStatus.STORED.value,
    )
    linkage_status: Mapped[HistoricalEvaluationLinkageStatus] = mapped_column(
        SAEnum(
            HistoricalEvaluationLinkageStatus,
            name='historical_evaluation_linkage_status',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=HistoricalEvaluationLinkageStatus.UNLINKED,
        server_default=HistoricalEvaluationLinkageStatus.UNLINKED.value,
    )
    unmatched_student_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default='0',
    )
    unmatched_faculty_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default='0',
    )
    unmatched_subject_offering_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default='0',
    )
    analysis_error_summary: Mapped[list[dict] | None] = mapped_column(JSON, nullable=True)
    analyzed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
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
    analyzed_responses: Mapped[list[HistoricalEvaluationAnalysisResponse]] = relationship(
        back_populates='archive',
        cascade='all, delete-orphan',
    )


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
    analyzed_response: Mapped[HistoricalEvaluationAnalysisResponse | None] = relationship(
        back_populates='open_response',
        cascade='all, delete-orphan',
        uselist=False,
    )


class HistoricalEvaluationAnalysisResponse(Base):
    __tablename__ = 'historical_evaluation_analysis_responses'
    __table_args__ = (
        UniqueConstraint(
            'open_response_id',
            name='uq_hist_eval_analysis_responses_open_response',
        ),
        Index('ix_hist_eval_analysis_responses_archive_id', 'archive_id'),
        Index('ix_hist_eval_analysis_responses_record_id', 'record_id'),
        Index('ix_hist_eval_analysis_responses_faculty_user_id', 'faculty_user_id'),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    archive_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('historical_evaluation_archives.id', ondelete='CASCADE'),
        nullable=False,
    )
    record_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('historical_evaluation_records.id', ondelete='CASCADE'),
        nullable=False,
    )
    open_response_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('historical_evaluation_open_responses.id', ondelete='CASCADE'),
        nullable=False,
    )
    template_question_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        ForeignKey('template_questions.id', ondelete='SET NULL'),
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
    evaluator_role: Mapped[AnalysisEvaluatorRole] = mapped_column(
        SAEnum(
            AnalysisEvaluatorRole,
            name='historical_evaluation_analysis_response_role',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=AnalysisEvaluatorRole.STUDENT,
        server_default=AnalysisEvaluatorRole.STUDENT.value,
    )
    raw_text: Mapped[str] = mapped_column(Text, nullable=False)
    skipped: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default='0')
    skip_reason: Mapped[AnalysisSkipReason | None] = mapped_column(
        SAEnum(
            AnalysisSkipReason,
            name='historical_evaluation_analysis_skip_reason',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    truncated: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default='0')
    primary_sentiment_label: Mapped[AnalysisSentimentLabel | None] = mapped_column(
        SAEnum(
            AnalysisSentimentLabel,
            name='historical_evaluation_analysis_primary_label',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    primary_sentiment_distribution: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    primary_confidence_score: Mapped[float | None] = mapped_column(Numeric(6, 4), nullable=True)
    sentiment_label: Mapped[AnalysisSentimentLabel | None] = mapped_column(
        SAEnum(
            AnalysisSentimentLabel,
            name='historical_evaluation_analysis_authoritative_label',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    sentiment_distribution: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    confidence_score: Mapped[float | None] = mapped_column(Numeric(6, 4), nullable=True)
    analysis_source: Mapped[AnalysisSource] = mapped_column(
        SAEnum(
            AnalysisSource,
            name='historical_evaluation_analysis_source',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=AnalysisSource.PRIMARY,
        server_default=AnalysisSource.PRIMARY.value,
    )
    low_confidence: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default='0')
    qualitative_score: Mapped[float | None] = mapped_column(Numeric(6, 4), nullable=True)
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

    archive: Mapped[HistoricalEvaluationArchive] = relationship(back_populates='analyzed_responses')
    record: Mapped[HistoricalEvaluationRecord] = relationship()
    open_response: Mapped[HistoricalEvaluationOpenResponse] = relationship(
        back_populates='analyzed_response'
    )
    faculty_user: Mapped[User | None] = relationship(foreign_keys=[faculty_user_id])
    subject: Mapped[Subject | None] = relationship(foreign_keys=[subject_id])
    subject_offering: Mapped[SubjectOffering | None] = relationship(
        foreign_keys=[subject_offering_id]
    )
    keyphrases: Mapped[list[HistoricalEvaluationAnalysisKeyphrase]] = relationship(
        back_populates='qualitative_response',
        cascade='all, delete-orphan',
    )


class HistoricalEvaluationAnalysisKeyphrase(Base):
    __tablename__ = 'historical_evaluation_analysis_keyphrases'
    __table_args__ = (
        UniqueConstraint(
            'analysis_response_id',
            'keyphrase_index',
            name='uq_hist_eval_analysis_keyphrases_idx',
        ),
        CheckConstraint(
            "(sentiment_source = 'inherited' AND analysis_source IS NULL "
            'AND confidence_score IS NULL) '
            "OR (sentiment_source = 'analyzed' AND analysis_source IS NOT NULL)",
            name='ck_hist_eval_analysis_keyphrases_source',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    qualitative_response_id: Mapped[int] = mapped_column(
        'analysis_response_id',
        ForeignKey('historical_evaluation_analysis_responses.id', ondelete='CASCADE'),
        nullable=False,
    )
    keyphrase_index: Mapped[int] = mapped_column(Integer, nullable=False)
    keyphrase_text: Mapped[str] = mapped_column(String(255), nullable=False)
    normalized_keyphrase: Mapped[str | None] = mapped_column(String(255), nullable=True)
    sentiment_source: Mapped[AnalysisKeyphraseSentimentSource] = mapped_column(
        SAEnum(
            AnalysisKeyphraseSentimentSource,
            name='historical_evaluation_analysis_keyphrase_sentiment_source',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    sentiment_label: Mapped[AnalysisSentimentLabel | None] = mapped_column(
        SAEnum(
            AnalysisSentimentLabel,
            name='historical_evaluation_analysis_keyphrase_label',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    analysis_source: Mapped[AnalysisSource | None] = mapped_column(
        SAEnum(
            AnalysisSource,
            name='historical_evaluation_analysis_keyphrase_source',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    confidence_score: Mapped[float | None] = mapped_column(Numeric(6, 4), nullable=True)
    low_confidence: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default='0')
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    qualitative_response: Mapped[HistoricalEvaluationAnalysisResponse] = relationship(
        back_populates='keyphrases'
    )


__all__ = [
    'HistoricalEvaluationArchive',
    'HistoricalEvaluationAnalysisKeyphrase',
    'HistoricalEvaluationAnalysisResponse',
    'HistoricalEvaluationAnalysisStatus',
    'HistoricalEvaluationEducationLevel',
    'HistoricalEvaluationLinkageStatus',
    'HistoricalEvaluationOpenResponse',
    'HistoricalEvaluationRecord',
    'HistoricalEvaluationSection',
    'HistoricalEvaluationSourceKind',
]
