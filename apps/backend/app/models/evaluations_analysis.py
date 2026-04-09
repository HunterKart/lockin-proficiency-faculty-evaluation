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
from app.models.evaluations import TemplateMode

SQLBigInt = BigInteger().with_variant(Integer, 'sqlite')

if TYPE_CHECKING:
    from app.models.evaluations import (
        EvaluationPeriod,
        EvaluationSubmission,
        EvaluationSubmissionItem,
    )


class AnalysisRunStatus(str, Enum):
    PENDING = 'pending'
    IN_PROGRESS = 'in_progress'
    COMPLETED = 'completed'
    COMPLETED_PARTIAL = 'completed_partial'
    FAILED = 'failed'


class AnalysisBatchStatus(str, Enum):
    PENDING = 'pending'
    IN_PROGRESS = 'in_progress'
    COMPLETED = 'completed'
    SKIPPED = 'skipped'
    FAILED = 'failed'


class AnalysisEvaluatorRole(str, Enum):
    STUDENT = 'student'
    DEPARTMENT_HEAD = 'department_head'


class AnalysisScoreComposition(str, Enum):
    COMPOSITE = 'composite'
    QUANTITATIVE_ONLY = 'quantitative_only'
    QUALITATIVE_ONLY = 'qualitative_only'
    SINGLE_SOURCE_STUDENT = 'single_source_student'
    SINGLE_SOURCE_DEPARTMENT_HEAD = 'single_source_department_head'


class AnalysisSource(str, Enum):
    PRIMARY = 'primary'
    GEMINI = 'gemini'
    PRIMARY_FALLBACK = 'primary_fallback'


class AnalysisSentimentLabel(str, Enum):
    NEGATIVE = 'negative'
    NEUTRAL = 'neutral'
    POSITIVE = 'positive'


class AnalysisSkipReason(str, Enum):
    EMPTY_RESPONSE = 'empty_response'
    BELOW_MINIMUM_LENGTH = 'below_minimum_length'


class AnalysisKeyphraseSentimentSource(str, Enum):
    INHERITED = 'inherited'
    ANALYZED = 'analyzed'


class AnalysisScopeLevel(str, Enum):
    PERIOD = 'period'
    SEMESTER = 'semester'
    ACADEMIC_YEAR = 'academic_year'


class AnalysisScopeSourceKind(str, Enum):
    LIVE_PERIOD = 'live_period'
    HISTORICAL_ARCHIVE = 'historical_archive'


class EvaluationAnalysisScope(Base):
    __tablename__ = 'evaluation_analysis_scopes'
    __table_args__ = (
        UniqueConstraint(
            'university_id',
            'scope_level',
            'academic_year_label',
            'semester_label',
            'assessment_period',
            name='uq_eval_analysis_scopes_scope',
        ),
        CheckConstraint(
            "(scope_level = 'period' AND semester_label <> '' AND assessment_period <> '') "
            "OR (scope_level = 'semester' AND semester_label <> '' AND assessment_period = '') "
            "OR (scope_level = 'academic_year' AND semester_label = '' AND assessment_period = '')",
            name='ck_eval_analysis_scopes_fields',
        ),
        Index(
            'ix_eval_analysis_scopes_university_lookup',
            'university_id',
            'scope_level',
            'academic_year_label',
            'semester_label',
            'assessment_period',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    university_id: Mapped[int] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    scope_level: Mapped[AnalysisScopeLevel] = mapped_column(
        SAEnum(
            AnalysisScopeLevel,
            name='evaluation_analysis_scope_level',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    academic_year_label: Mapped[str] = mapped_column(String(32), nullable=False)
    semester_label: Mapped[str] = mapped_column(String(32), nullable=False, server_default='')
    assessment_period: Mapped[str] = mapped_column(String(32), nullable=False, server_default='')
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

    sources: Mapped[list[EvaluationAnalysisScopeSource]] = relationship(
        back_populates='scope',
        cascade='all, delete-orphan',
    )


class EvaluationAnalysisScopeSource(Base):
    __tablename__ = 'evaluation_analysis_scope_sources'
    __table_args__ = (
        UniqueConstraint(
            'scope_id',
            'period_id',
            name='uq_eval_analysis_scope_sources_period',
        ),
        UniqueConstraint(
            'scope_id',
            'historical_archive_id',
            name='uq_eval_analysis_scope_sources_archive',
        ),
        CheckConstraint(
            (
                "((source_kind = 'live_period' AND period_id IS NOT NULL "
                'AND historical_archive_id IS NULL) '
                "OR (source_kind = 'historical_archive' AND period_id IS NULL "
                'AND historical_archive_id IS NOT NULL))'
            ),
            name='ck_eval_analysis_scope_sources_kind',
        ),
        Index('ix_eval_analysis_scope_sources_scope_id', 'scope_id'),
        Index('ix_eval_analysis_scope_sources_period_id', 'period_id'),
        Index('ix_eval_analysis_scope_sources_archive_id', 'historical_archive_id'),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    scope_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_analysis_scopes.id', ondelete='CASCADE'),
        nullable=False,
    )
    source_kind: Mapped[AnalysisScopeSourceKind] = mapped_column(
        SAEnum(
            AnalysisScopeSourceKind,
            name='evaluation_analysis_scope_source_kind',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    period_id: Mapped[int | None] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=True,
    )
    historical_archive_id: Mapped[int | None] = mapped_column(
        ForeignKey('historical_evaluation_archives.id', ondelete='CASCADE'),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    scope: Mapped[EvaluationAnalysisScope] = relationship(back_populates='sources')
    period: Mapped[EvaluationPeriod | None] = relationship(foreign_keys=[period_id])


class EvaluationAnalysisRun(Base):
    __tablename__ = 'evaluation_analysis_runs'
    __table_args__ = (
        UniqueConstraint('period_id', name='uq_eval_analysis_runs_period_id'),
        CheckConstraint(
            'score_composition IS NULL OR score_composition IN '
            "('composite', 'quantitative_only', 'qualitative_only', "
            "'single_source_student', 'single_source_department_head')",
            name='ck_eval_analysis_runs_score_comp',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
    )
    status: Mapped[AnalysisRunStatus] = mapped_column(
        SAEnum(
            AnalysisRunStatus,
            name='evaluation_analysis_run_status',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=AnalysisRunStatus.PENDING,
        server_default=AnalysisRunStatus.PENDING.value,
    )
    form_config_type: Mapped[TemplateMode | None] = mapped_column(
        SAEnum(
            TemplateMode,
            name='evaluation_analysis_form_config_type',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    score_composition: Mapped[AnalysisScoreComposition | None] = mapped_column(
        SAEnum(
            AnalysisScoreComposition,
            name='evaluation_analysis_score_composition',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    batch_size: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    batch_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    batches_completed: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    batches_skipped: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    no_responses: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default='0')
    weight_normalization_applied: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default='0'
    )
    original_weights: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    normalized_weights: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    faculty_with_no_results: Mapped[list[int] | None] = mapped_column(JSON, nullable=True)
    error_summary: Mapped[list[dict] | None] = mapped_column(JSON, nullable=True)
    triggered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    period: Mapped[EvaluationPeriod] = relationship()
    batches: Mapped[list[EvaluationAnalysisBatch]] = relationship(
        back_populates='run',
        cascade='all, delete-orphan',
    )

    @property
    def has_incomplete_results_warning(self) -> bool:
        return self.status is AnalysisRunStatus.COMPLETED_PARTIAL


class EvaluationAnalysisBatch(Base):
    __tablename__ = 'evaluation_analysis_batches'
    __table_args__ = (
        UniqueConstraint('run_id', 'batch_index', name='uq_eval_analysis_batches_run_idx'),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_analysis_runs.id', ondelete='CASCADE'),
        nullable=False,
    )
    batch_index: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[AnalysisBatchStatus] = mapped_column(
        SAEnum(
            AnalysisBatchStatus,
            name='evaluation_analysis_batch_status',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=AnalysisBatchStatus.PENDING,
        server_default=AnalysisBatchStatus.PENDING.value,
    )
    response_id_start: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    response_id_end: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    retry_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    error_tier: Mapped[str | None] = mapped_column(String(16), nullable=True)
    error_summary: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    run: Mapped[EvaluationAnalysisRun] = relationship(back_populates='batches')


class EvaluationAnalysisQuantitativeAccumulator(Base):
    __tablename__ = 'evaluation_analysis_quantitative_accumulators'
    __table_args__ = (
        UniqueConstraint(
            'run_id',
            'faculty_id',
            'template_question_id',
            'evaluator_role',
            name='uq_eval_analysis_accums_scope',
        ),
        Index(
            'ix_eval_analysis_accums_period_faculty_role',
            'period_id',
            'faculty_id',
            'evaluator_role',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_analysis_runs.id', ondelete='CASCADE'),
        nullable=False,
    )
    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
    )
    faculty_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    template_question_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('template_questions.id', ondelete='CASCADE'),
        nullable=False,
    )
    criterion_id: Mapped[int | None] = mapped_column(SQLBigInt, nullable=True)
    evaluator_role: Mapped[AnalysisEvaluatorRole] = mapped_column(
        SAEnum(
            AnalysisEvaluatorRole,
            name='evaluation_analysis_evaluator_role',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    quantitative_sum: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False)
    response_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    question_average: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class EvaluationAnalysisSubjectQuantitativeAccumulator(Base):
    __tablename__ = 'evaluation_analysis_subject_quantitative_accumulators'
    __table_args__ = (
        UniqueConstraint(
            'run_id',
            'faculty_id',
            'subject_id',
            'template_question_id',
            name='uq_eval_analysis_subject_accums_scope',
        ),
        Index(
            'ix_eval_analysis_subject_accums_period_faculty_subject',
            'period_id',
            'faculty_id',
            'subject_id',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_analysis_runs.id', ondelete='CASCADE'),
        nullable=False,
    )
    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
    )
    faculty_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    subject_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    template_question_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('template_questions.id', ondelete='CASCADE'),
        nullable=False,
    )
    criterion_id: Mapped[int | None] = mapped_column(SQLBigInt, nullable=True)
    evaluator_role: Mapped[AnalysisEvaluatorRole] = mapped_column(
        SAEnum(
            AnalysisEvaluatorRole,
            name='evaluation_analysis_subject_evaluator_role',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    quantitative_sum: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False)
    response_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    question_average: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class EvaluationAnalysisQuantitativeCriterionAccumulator(Base):
    __tablename__ = 'evaluation_analysis_quantitative_criterion_accumulators'
    __table_args__ = (
        UniqueConstraint(
            'run_id',
            'faculty_id',
            'criterion_id',
            'evaluator_role',
            name='uq_eval_analysis_criterion_accums_scope',
        ),
        Index(
            'ix_eval_analysis_criterion_accums_period_faculty_role',
            'period_id',
            'faculty_id',
            'evaluator_role',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_analysis_runs.id', ondelete='CASCADE'),
        nullable=False,
    )
    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
    )
    faculty_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    criterion_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('template_criteria.id', ondelete='CASCADE'),
        nullable=False,
    )
    evaluator_role: Mapped[AnalysisEvaluatorRole] = mapped_column(
        SAEnum(
            AnalysisEvaluatorRole,
            name='evaluation_analysis_criterion_evaluator_role',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    question_average_map: Mapped[dict] = mapped_column(JSON, nullable=False)
    criterion_average: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False)
    criterion_weight: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False)
    criterion_weight_normalized: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False)
    weighted_sum: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False)
    question_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class EvaluationAnalysisQualitativeResponse(Base):
    __tablename__ = 'evaluation_analysis_responses'
    __table_args__ = (
        UniqueConstraint(
            'run_id', 'submission_item_id', name='uq_eval_analysis_responses_run_item'
        ),
        CheckConstraint(
            "(analysis_source = 'primary_fallback' AND low_confidence = 1) "
            "OR (analysis_source IN ('primary', 'gemini') AND low_confidence = 0)",
            name='ck_eval_analysis_responses_low_confidence',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_analysis_runs.id', ondelete='CASCADE'),
        nullable=False,
    )
    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
    )
    response_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_submissions.id', ondelete='CASCADE'),
        nullable=False,
    )
    submission_item_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_submission_items.id', ondelete='CASCADE'),
        nullable=False,
    )
    template_question_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        ForeignKey('template_questions.id', ondelete='SET NULL'),
        nullable=True,
    )
    faculty_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    subject_id: Mapped[int | None] = mapped_column(SQLBigInt, nullable=True)
    subject_offering_id: Mapped[int | None] = mapped_column(SQLBigInt, nullable=True)
    evaluator_role: Mapped[AnalysisEvaluatorRole] = mapped_column(
        SAEnum(
            AnalysisEvaluatorRole,
            name='evaluation_analysis_response_role',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    raw_text: Mapped[str] = mapped_column(Text, nullable=False)
    skipped: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default='0')
    skip_reason: Mapped[AnalysisSkipReason | None] = mapped_column(
        SAEnum(
            AnalysisSkipReason,
            name='evaluation_analysis_skip_reason',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    truncated: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default='0')
    primary_sentiment_label: Mapped[AnalysisSentimentLabel | None] = mapped_column(
        SAEnum(
            AnalysisSentimentLabel,
            name='evaluation_analysis_primary_label',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    primary_sentiment_distribution: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    primary_confidence_score: Mapped[float | None] = mapped_column(Numeric(6, 4), nullable=True)
    sentiment_label: Mapped[AnalysisSentimentLabel | None] = mapped_column(
        SAEnum(
            AnalysisSentimentLabel,
            name='evaluation_analysis_authoritative_label',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    sentiment_distribution: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    confidence_score: Mapped[float | None] = mapped_column(Numeric(6, 4), nullable=True)
    analysis_source: Mapped[AnalysisSource] = mapped_column(
        SAEnum(
            AnalysisSource,
            name='evaluation_analysis_source',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=AnalysisSource.PRIMARY,
        server_default=AnalysisSource.PRIMARY.value,
    )
    low_confidence: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default='0')
    qualitative_score: Mapped[float | None] = mapped_column(Numeric(6, 4), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    submission: Mapped[EvaluationSubmission] = relationship(foreign_keys=[response_id])
    submission_item: Mapped[EvaluationSubmissionItem] = relationship()
    keyphrases: Mapped[list[EvaluationAnalysisKeyphrase]] = relationship(
        back_populates='qualitative_response',
        cascade='all, delete-orphan',
    )


class EvaluationAnalysisKeyphrase(Base):
    __tablename__ = 'evaluation_analysis_keyphrases'
    __table_args__ = (
        UniqueConstraint(
            'analysis_response_id',
            'keyphrase_index',
            name='uq_eval_analysis_keyphrases_resp_idx',
        ),
        CheckConstraint(
            "(sentiment_source = 'inherited' AND analysis_source IS NULL "
            'AND confidence_score IS NULL) '
            "OR (sentiment_source = 'analyzed' AND analysis_source IS NOT NULL)",
            name='ck_analysis_keyphrases_source_contract',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    qualitative_response_id: Mapped[int] = mapped_column(
        'analysis_response_id',
        ForeignKey('evaluation_analysis_responses.id', ondelete='CASCADE'),
        nullable=False,
    )
    keyphrase_index: Mapped[int] = mapped_column(Integer, nullable=False)
    keyphrase_text: Mapped[str] = mapped_column(String(255), nullable=False)
    normalized_keyphrase: Mapped[str | None] = mapped_column(String(255), nullable=True)
    sentiment_source: Mapped[AnalysisKeyphraseSentimentSource] = mapped_column(
        SAEnum(
            AnalysisKeyphraseSentimentSource,
            name='evaluation_analysis_keyphrase_sentiment_source',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    sentiment_label: Mapped[AnalysisSentimentLabel | None] = mapped_column(
        SAEnum(
            AnalysisSentimentLabel,
            name='evaluation_analysis_keyphrase_label',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    analysis_source: Mapped[AnalysisSource | None] = mapped_column(
        SAEnum(
            AnalysisSource,
            name='evaluation_analysis_keyphrase_source',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    confidence_score: Mapped[float | None] = mapped_column(Numeric(6, 4), nullable=True)
    low_confidence: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default='0')
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    qualitative_response: Mapped[EvaluationAnalysisQualitativeResponse] = relationship(
        back_populates='keyphrases'
    )


class EvaluationFacultyQuantitativeResult(Base):
    __tablename__ = 'evaluation_analysis_faculty_quantitative_results'

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_analysis_runs.id', ondelete='CASCADE'),
        nullable=False,
    )
    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
    )
    faculty_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    question_averages: Mapped[dict] = mapped_column(JSON, nullable=False)
    criterion_averages: Mapped[dict] = mapped_column(JSON, nullable=False)
    quantitative_score: Mapped[float | None] = mapped_column(Numeric(10, 4), nullable=True)
    quantitative_score_normalized: Mapped[float | None] = mapped_column(
        Numeric(10, 4), nullable=True
    )
    completion_rate: Mapped[float | None] = mapped_column(Numeric(10, 4), nullable=True)
    submitted_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    expected_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    score_composition: Mapped[AnalysisScoreComposition] = mapped_column(
        SAEnum(
            AnalysisScoreComposition,
            name='evaluation_analysis_faculty_quantitative_score_composition',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    partial_fallback: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default='0')
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class EvaluationFacultyQualitativeResult(Base):
    __tablename__ = 'evaluation_analysis_faculty_qualitative_results'

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_analysis_runs.id', ondelete='CASCADE'),
        nullable=False,
    )
    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
    )
    faculty_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    qualitative_score: Mapped[float | None] = mapped_column(Numeric(10, 4), nullable=True)
    dominant_sentiment: Mapped[AnalysisSentimentLabel | None] = mapped_column(
        SAEnum(
            AnalysisSentimentLabel,
            name='evaluation_analysis_faculty_qualitative_label',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    sentiment_distribution_summary: Mapped[dict] = mapped_column(JSON, nullable=False)
    top_keywords: Mapped[list[dict]] = mapped_column(JSON, nullable=False)
    low_confidence_response_count: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default='0'
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class EvaluationFacultyResult(Base):
    __tablename__ = 'evaluation_analysis_faculty_composite_results'

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_analysis_runs.id', ondelete='CASCADE'),
        nullable=False,
    )
    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
    )
    faculty_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    overall_score: Mapped[float | None] = mapped_column(Numeric(10, 4), nullable=True)
    score_composition: Mapped[AnalysisScoreComposition] = mapped_column(
        SAEnum(
            AnalysisScoreComposition,
            name='evaluation_analysis_faculty_result_score_composition',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    partial_fallback: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default='0')
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class EvaluationSubjectResult(Base):
    __tablename__ = 'evaluation_analysis_subject_results'
    __table_args__ = (
        CheckConstraint(
            "score_composition = 'quantitative_only'",
            name='ck_eval_analysis_subject_results_score_comp',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_analysis_runs.id', ondelete='CASCADE'),
        nullable=False,
    )
    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
    )
    faculty_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    subject_id: Mapped[int] = mapped_column(SQLBigInt, nullable=False)
    quantitative_score_normalized: Mapped[float | None] = mapped_column(
        Numeric(10, 4), nullable=True
    )
    overall_score: Mapped[float | None] = mapped_column(Numeric(10, 4), nullable=True)
    score_composition: Mapped[AnalysisScoreComposition] = mapped_column(
        SAEnum(
            AnalysisScoreComposition,
            name='evaluation_analysis_subject_result_score_composition',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=AnalysisScoreComposition.QUANTITATIVE_ONLY,
        server_default=AnalysisScoreComposition.QUANTITATIVE_ONLY.value,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class EvaluationDepartmentResult(Base):
    __tablename__ = 'evaluation_analysis_department_results'

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_analysis_runs.id', ondelete='CASCADE'),
        nullable=False,
    )
    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
    )
    department_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('departments.id', ondelete='CASCADE'),
        nullable=False,
    )
    dept_overall_score: Mapped[float | None] = mapped_column(Numeric(10, 4), nullable=True)
    criterion_averages: Mapped[dict] = mapped_column(JSON, nullable=False)
    dominant_sentiment: Mapped[AnalysisSentimentLabel | None] = mapped_column(
        SAEnum(
            AnalysisSentimentLabel,
            name='evaluation_analysis_department_result_label',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    faculty_evaluated_count: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default='0'
    )
    faculty_total_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default='0')
    score_composition: Mapped[AnalysisScoreComposition | None] = mapped_column(
        SAEnum(
            AnalysisScoreComposition,
            name='evaluation_analysis_department_result_score_composition',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class EvaluationUniversityResult(Base):
    __tablename__ = 'evaluation_analysis_university_results'

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_analysis_runs.id', ondelete='CASCADE'),
        nullable=False,
    )
    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
    )
    university_overall_score: Mapped[float | None] = mapped_column(Numeric(10, 4), nullable=True)
    department_score_breakdown: Mapped[dict] = mapped_column(JSON, nullable=False)
    criterion_averages: Mapped[dict] = mapped_column(JSON, nullable=False)
    dominant_sentiment: Mapped[AnalysisSentimentLabel | None] = mapped_column(
        SAEnum(
            AnalysisSentimentLabel,
            name='evaluation_analysis_university_result_label',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    departments_evaluated_count: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default='0'
    )
    departments_total_count: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default='0'
    )
    total_faculty_evaluated: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default='0'
    )
    score_composition: Mapped[AnalysisScoreComposition | None] = mapped_column(
        SAEnum(
            AnalysisScoreComposition,
            name='evaluation_analysis_university_result_score_composition',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


__all__ = [
    'AnalysisBatchStatus',
    'AnalysisKeyphraseSentimentSource',
    'AnalysisRunStatus',
    'AnalysisScopeLevel',
    'AnalysisScoreComposition',
    'AnalysisScopeSourceKind',
    'AnalysisSource',
    'EvaluationAnalysisScope',
    'EvaluationAnalysisScopeSource',
    'EvaluationAnalysisBatch',
    'EvaluationAnalysisKeyphrase',
    'EvaluationAnalysisQualitativeResponse',
    'EvaluationAnalysisQuantitativeCriterionAccumulator',
    'EvaluationAnalysisQuantitativeAccumulator',
    'EvaluationAnalysisSubjectQuantitativeAccumulator',
    'EvaluationAnalysisRun',
    'EvaluationDepartmentResult',
    'EvaluationFacultyQualitativeResult',
    'EvaluationFacultyQuantitativeResult',
    'EvaluationFacultyResult',
    'EvaluationSubjectResult',
    'EvaluationUniversityResult',
]
