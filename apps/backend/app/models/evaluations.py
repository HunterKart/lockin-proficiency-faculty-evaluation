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
    PrimaryKeyConstraint,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy import (
    Enum as SAEnum,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from app.db.base import Base

SQLBigInt = BigInteger().with_variant(Integer, 'sqlite')

if TYPE_CHECKING:
    from app.models.academic import (
        Modality,
        SchoolTerm,
        SubjectOffering,
    )  # pragma: no cover
    from app.models.user import User  # pragma: no cover


class IntendedEvaluator(str, Enum):
    STUDENT = 'student'
    DEPARTMENT_HEAD = 'department_head'
    SHARED = 'shared'


class LikertScale(str, Enum):
    FOUR_POINT = '4_point'
    FIVE_POINT = '5_point'
    SEVEN_POINT = '7_point'


class TemplateStatus(str, Enum):
    DRAFT = 'draft'
    ACTIVE = 'active'
    ASSIGNED = 'assigned'
    ARCHIVED = 'archived'


class PeriodState(str, Enum):
    SCHEDULED = 'scheduled'
    ACTIVE = 'active'
    ENDED = 'ended'
    ARCHIVED = 'archived'


class AssignmentState(str, Enum):
    SCHEDULED = 'scheduled'
    ACTIVE = 'active'
    RELEASED = 'released'


class TemplateMode(str, Enum):
    SHARED = 'shared'
    SEPARATE = 'separate'


class TaskStatus(str, Enum):
    PENDING = 'pending'
    STARTED = 'started'
    SUBMITTED = 'submitted'
    EXPIRED = 'expired'


class SubmissionFlagType(str, Enum):
    LOW_VARIANCE = 'low_variance'
    EMPTY_OPEN_ENDED = 'empty_open_ended'
    RECYCLED_CONTENT = 'recycled_content'
    MANUAL_REVIEW = 'manual_review'


class SubmissionFlagDetector(str, Enum):
    CLIENT = 'client'
    SERVER = 'server'


class EvaluationTemplate(Base):
    """Top-level evaluation template definition."""

    __tablename__ = 'evaluation_templates'
    __table_args__ = (
        UniqueConstraint(
            'university_id',
            'code',
            name='uq_evaluation_templates_university_code',
        ),
        UniqueConstraint(
            'university_id',
            'name',
            name='uq_evaluation_templates_university_name',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    university_id: Mapped[int] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    code: Mapped[str] = mapped_column(String(32), nullable=False, unique=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    intended_evaluator: Mapped[IntendedEvaluator] = mapped_column(
        SAEnum(
            IntendedEvaluator,
            name='evaluation_intended_evaluator',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    likert_scale: Mapped[LikertScale] = mapped_column(
        SAEnum(
            LikertScale,
            name='evaluation_likert_scale',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    status: Mapped[TemplateStatus] = mapped_column(
        SAEnum(
            TemplateStatus,
            name='evaluation_template_status',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=TemplateStatus.DRAFT,
        server_default=TemplateStatus.DRAFT.value,
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default='1')
    soft_delete_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    locked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[int] = mapped_column(
        ForeignKey('users.id', ondelete='RESTRICT'),
        nullable=False,
    )
    updated_by: Mapped[int | None] = mapped_column(
        ForeignKey('users.id', ondelete='SET NULL'),
        nullable=True,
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

    created_by_user: Mapped[User] = relationship(
        'User',
        foreign_keys=[created_by],
        lazy='joined',
    )
    updated_by_user: Mapped[User | None] = relationship(
        'User',
        foreign_keys=[updated_by],
        lazy='joined',
    )
    criteria: Mapped[list[TemplateCriterion]] = relationship(
        back_populates='template',
        cascade='all, delete-orphan',
        order_by='TemplateCriterion.order_index',
    )
    questions: Mapped[list[TemplateQuestion]] = relationship(
        back_populates='template',
        cascade='all, delete-orphan',
        order_by='TemplateQuestion.order_index',
    )
    versions: Mapped[list[EvaluationTemplateVersion]] = relationship(
        back_populates='template',
        cascade='all, delete-orphan',
        order_by='EvaluationTemplateVersion.version_number',
    )


class EvaluationTemplateVersion(Base):
    """Immutable snapshot used for evaluator tasks."""

    __tablename__ = 'evaluation_template_versions'
    __table_args__ = (
        UniqueConstraint('template_id', 'version_number', name='uq_template_versions_template'),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    template_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_templates.id', ondelete='CASCADE'),
        nullable=False,
    )
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    payload: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    template: Mapped[EvaluationTemplate] = relationship(back_populates='versions')


class TemplateCriterion(Base):
    """Weighted criteria per template."""

    __tablename__ = 'template_criteria'
    __table_args__ = (
        UniqueConstraint('template_id', 'order_index', name='uq_template_criteria_order'),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    template_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_templates.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    order_index: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    weight_pct: Mapped[float] = mapped_column(Numeric(5, 2), nullable=False)

    template: Mapped[EvaluationTemplate] = relationship(back_populates='criteria')
    questions: Mapped[list[TemplateQuestion]] = relationship(back_populates='criterion')


class QuestionType(str, Enum):
    LIKERT = 'likert'
    OPEN_ENDED = 'open_ended'


class TemplateQuestion(Base):
    """Ordered list of questions tied to a criterion or at template level."""

    __tablename__ = 'template_questions'
    __table_args__ = (
        UniqueConstraint('template_id', 'order_index', name='uq_template_questions_order'),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    template_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_templates.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    criterion_id: Mapped[int | None] = mapped_column(
        ForeignKey('template_criteria.id', ondelete='SET NULL'),
        nullable=True,
    )
    type: Mapped[QuestionType] = mapped_column(
        SAEnum(
            QuestionType,
            name='evaluation_question_type',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    placeholder: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    order_index: Mapped[int] = mapped_column(Integer, nullable=False)

    template: Mapped[EvaluationTemplate] = relationship(back_populates='questions')
    criterion: Mapped[TemplateCriterion | None] = relationship(back_populates='questions')


class EvaluationPeriod(Base):
    """Represents a window for collecting submissions."""

    __tablename__ = 'evaluation_periods'
    __table_args__ = (
        CheckConstraint(
            "assessment_period IN ('midterm', 'final')",
            name='ck_evaluation_periods_assessment_period',
        ),
        Index(
            'ix_evaluation_periods_slice_state_window',
            'university_id',
            'term_id',
            'modality_id',
            'assessment_period',
            'state',
            'start_at',
            'end_at',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    university_id: Mapped[int] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    term_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('school_terms.id', ondelete='RESTRICT'),
        nullable=False,
    )
    assessment_period: Mapped[str] = mapped_column(String(32), nullable=False)
    state: Mapped[PeriodState] = mapped_column(
        SAEnum(
            PeriodState,
            name='evaluation_period_state',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=PeriodState.SCHEDULED,
        server_default=PeriodState.SCHEDULED.value,
    )
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    template_mode: Mapped[TemplateMode] = mapped_column(
        SAEnum(
            TemplateMode,
            name='evaluation_template_mode',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=TemplateMode.SEPARATE,
        server_default=TemplateMode.SEPARATE.value,
    )
    notification_enabled: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default='1',
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default='1')
    summary_snapshot: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_by: Mapped[int] = mapped_column(
        ForeignKey('users.id', ondelete='RESTRICT'),
        nullable=False,
    )
    updated_by: Mapped[int | None] = mapped_column(
        ForeignKey('users.id', ondelete='SET NULL'),
        nullable=True,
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

    modality_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('modalities.id', ondelete='RESTRICT'),
        nullable=False,
    )
    assignments: Mapped[list[EvaluationPeriodTemplate]] = relationship(
        back_populates='period',
        cascade='all, delete-orphan',
    )
    term: Mapped[SchoolTerm] = relationship(back_populates='periods')
    modality: Mapped[Modality] = relationship(back_populates='periods')


class EvaluationPeriodTemplate(Base):
    """Mapping between period and template per evaluator role."""

    __tablename__ = 'evaluation_period_templates'
    __table_args__ = (
        PrimaryKeyConstraint('period_id', 'evaluator_role', name='pk_evaluation_period_templates'),
        Index('ix_evaluation_period_templates_template_id', 'template_id'),
        Index('ix_evaluation_period_templates_template_version_id', 'template_version_id'),
    )

    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
    )
    template_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_templates.id', ondelete='RESTRICT'),
        nullable=False,
    )
    template_version_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_template_versions.id', ondelete='RESTRICT'),
        nullable=False,
    )
    evaluator_role: Mapped[IntendedEvaluator] = mapped_column(
        SAEnum(
            IntendedEvaluator,
            name='evaluation_period_template_role',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    assigned_state: Mapped[AssignmentState] = mapped_column(
        SAEnum(
            AssignmentState,
            name='evaluation_assignment_state',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=AssignmentState.SCHEDULED,
        server_default=AssignmentState.SCHEDULED.value,
    )
    assigned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    released_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    assigned_by: Mapped[int] = mapped_column(
        ForeignKey('users.id', ondelete='RESTRICT'),
        nullable=False,
    )

    period: Mapped[EvaluationPeriod] = relationship(back_populates='assignments')
    template: Mapped[EvaluationTemplate] = relationship()
    template_version: Mapped[EvaluationTemplateVersion] = relationship()


class EvaluationTask(Base):
    """Evaluator-specific pending work."""

    __tablename__ = 'evaluation_tasks'
    __table_args__ = (
        UniqueConstraint(
            'period_id',
            'evaluator_role',
            'evaluator_id',
            'identity_key',
            name='uq_evaluation_tasks_identity',
        ),
        CheckConstraint(
            "(evaluator_role = 'student' AND subject_id IS NOT NULL "
            'AND subject_offering_id IS NOT NULL) '
            "OR (evaluator_role = 'department_head' AND subject_id IS NULL "
            'AND subject_offering_id IS NULL)',
            name='ck_evaluation_tasks_role_offering',
        ),
        Index(
            'ix_evaluation_tasks_evaluator_status_due',
            'evaluator_role',
            'evaluator_id',
            'status',
            'due_at',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    template_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_templates.id', ondelete='RESTRICT'),
        nullable=False,
    )
    template_version_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_template_versions.id', ondelete='RESTRICT'),
        nullable=False,
    )
    evaluator_id: Mapped[int] = mapped_column(
        ForeignKey('users.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    evaluator_role: Mapped[IntendedEvaluator] = mapped_column(
        SAEnum(
            IntendedEvaluator,
            name='evaluation_task_role',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    faculty_id: Mapped[int] = mapped_column(
        SQLBigInt,
        nullable=False,
        comment='FK to faculty/user profile when available',
    )
    identity_key: Mapped[str] = mapped_column(String(128), nullable=False)
    subject_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        nullable=True,
        comment='FK to subjects when available',
    )
    subject_offering_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        ForeignKey('subject_offerings.id', ondelete='RESTRICT'),
        nullable=True,
        index=True,
        comment='FK to subject_offerings for student-owned evaluation tasks',
    )
    status: Mapped[TaskStatus] = mapped_column(
        SAEnum(
            TaskStatus,
            name='evaluation_task_status',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=TaskStatus.PENDING,
        server_default=TaskStatus.PENDING.value,
    )
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    period: Mapped[EvaluationPeriod] = relationship()
    template_version: Mapped[EvaluationTemplateVersion] = relationship()
    subject_offering: Mapped[SubjectOffering | None] = relationship(
        back_populates='evaluation_tasks'
    )
    draft: Mapped[EvaluationTaskDraft | None] = relationship(
        back_populates='task',
        uselist=False,
    )
    submission: Mapped[EvaluationSubmission | None] = relationship(
        back_populates='task',
        uselist=False,
    )


class EvaluationSubmission(Base):
    """Stored evaluator responses linked to a task snapshot."""

    __tablename__ = 'evaluation_submissions'
    __table_args__ = (
        UniqueConstraint('task_id', name='uq_evaluation_submissions_task'),
        CheckConstraint(
            "(evaluator_role = 'student' AND subject_id IS NOT NULL "
            'AND subject_offering_id IS NOT NULL) '
            "OR (evaluator_role = 'department_head' AND subject_id IS NULL "
            'AND subject_offering_id IS NULL)',
            name='ck_evaluation_submissions_role_offering',
        ),
        Index(
            'ix_evaluation_submissions_evaluator_submitted',
            'evaluator_role',
            'evaluator_id',
            'submitted_at',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    task_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_tasks.id', ondelete='RESTRICT'),
        nullable=False,
    )
    template_version_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_template_versions.id', ondelete='RESTRICT'),
        nullable=False,
    )
    period_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_periods.id', ondelete='CASCADE'),
        nullable=False,
    )
    evaluator_id: Mapped[int] = mapped_column(
        ForeignKey('users.id', ondelete='CASCADE'),
        nullable=False,
    )
    evaluator_role: Mapped[IntendedEvaluator] = mapped_column(
        SAEnum(
            IntendedEvaluator,
            name='evaluation_submission_role',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    faculty_id: Mapped[int] = mapped_column(
        SQLBigInt,
        nullable=False,
        comment='FK to faculty/user profile when available',
    )
    subject_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        nullable=True,
        comment='FK to subjects when available',
    )
    subject_offering_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        ForeignKey('subject_offerings.id', ondelete='RESTRICT'),
        nullable=True,
        index=True,
        comment='FK to subject_offerings for student-owned evaluation submissions',
    )
    overall_score: Mapped[float | None] = mapped_column(Numeric(5, 2), nullable=True)
    nudges_triggered: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    validation_summary: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    low_confidence: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    recycled_content: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    flag_summary: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    task: Mapped[EvaluationTask] = relationship(back_populates='submission')
    period: Mapped[EvaluationPeriod] = relationship()
    template_version: Mapped[EvaluationTemplateVersion] = relationship()
    subject_offering: Mapped[SubjectOffering | None] = relationship(
        back_populates='evaluation_submissions'
    )
    items: Mapped[list[EvaluationSubmissionItem]] = relationship(
        back_populates='submission',
        cascade='all, delete-orphan',
    )
    flags: Mapped[list[EvaluationSubmissionFlag]] = relationship(
        back_populates='submission',
        cascade='all, delete-orphan',
    )


class EvaluationSubmissionItem(Base):
    """Individual question responses for auditing."""

    __tablename__ = 'evaluation_submission_items'

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    submission_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_submissions.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    template_question_id: Mapped[int | None] = mapped_column(
        ForeignKey('template_questions.id', ondelete='SET NULL'),
        nullable=True,
    )
    question_prompt: Mapped[str] = mapped_column(Text, nullable=False)
    criterion_title: Mapped[str | None] = mapped_column(String(255), nullable=True)
    response_type: Mapped[QuestionType] = mapped_column(
        SAEnum(
            QuestionType,
            name='evaluation_response_type',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    likert_value: Mapped[int | None] = mapped_column(Integer, nullable=True)
    text_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    validation_metadata: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    submission: Mapped[EvaluationSubmission] = relationship(back_populates='items')


class EvaluationTaskDraft(Base):
    """Mutable in-progress evaluator answers for a pending task."""

    __tablename__ = 'evaluation_task_drafts'
    __table_args__ = (
        UniqueConstraint('task_id', name='uq_evaluation_task_drafts_task'),
        CheckConstraint(
            'progress_pct >= 0 AND progress_pct <= 100',
            name='ck_evaluation_task_drafts_progress',
        ),
        CheckConstraint(
            "(evaluator_role = 'student' AND subject_id IS NOT NULL "
            'AND subject_offering_id IS NOT NULL) '
            "OR (evaluator_role = 'department_head' AND subject_id IS NULL "
            'AND subject_offering_id IS NULL)',
            name='ck_evaluation_task_drafts_role_offering',
        ),
        Index(
            'ix_evaluation_task_drafts_evaluator_saved',
            'evaluator_role',
            'evaluator_id',
            'last_saved_at',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    task_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_tasks.id', ondelete='RESTRICT'),
        nullable=False,
    )
    evaluator_id: Mapped[int] = mapped_column(
        ForeignKey('users.id', ondelete='CASCADE'),
        nullable=False,
    )
    evaluator_role: Mapped[IntendedEvaluator] = mapped_column(
        SAEnum(
            IntendedEvaluator,
            name='evaluation_task_draft_role',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    faculty_id: Mapped[int] = mapped_column(
        SQLBigInt,
        nullable=False,
        comment='FK to faculty/user profile when available',
    )
    subject_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        nullable=True,
        comment='FK to subjects when available',
    )
    subject_offering_id: Mapped[int | None] = mapped_column(
        SQLBigInt,
        ForeignKey('subject_offerings.id', ondelete='RESTRICT'),
        nullable=True,
        index=True,
        comment='FK to subject_offerings for student-owned evaluation drafts',
    )
    draft_payload: Mapped[dict] = mapped_column(JSON, nullable=False)
    progress_pct: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default='0',
    )
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_saved_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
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

    task: Mapped[EvaluationTask] = relationship(back_populates='draft')
    subject_offering: Mapped[SubjectOffering | None] = relationship(
        back_populates='evaluation_task_drafts'
    )


class EvaluationSubmissionFlag(Base):
    """Integrity flags captured during or after submission."""

    __tablename__ = 'evaluation_submission_flags'

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    submission_id: Mapped[int] = mapped_column(
        ForeignKey('evaluation_submissions.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    flag_type: Mapped[SubmissionFlagType] = mapped_column(
        SAEnum(
            SubmissionFlagType,
            name='evaluation_submission_flag_type',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    confidence: Mapped[float | None] = mapped_column(Numeric(5, 2), nullable=True)
    context: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    detected_by: Mapped[SubmissionFlagDetector] = mapped_column(
        SAEnum(
            SubmissionFlagDetector,
            name='evaluation_submission_flag_detector',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    detected_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    submission: Mapped[EvaluationSubmission] = relationship(back_populates='flags')


__all__ = [
    'AssignmentState',
    'EvaluationPeriod',
    'EvaluationPeriodTemplate',
    'EvaluationSubmission',
    'EvaluationSubmissionFlag',
    'EvaluationSubmissionItem',
    'EvaluationTask',
    'EvaluationTaskDraft',
    'EvaluationTemplate',
    'EvaluationTemplateVersion',
    'IntendedEvaluator',
    'LikertScale',
    'PeriodState',
    'QuestionType',
    'SubmissionFlagDetector',
    'SubmissionFlagType',
    'TaskStatus',
    'TemplateCriterion',
    'TemplateQuestion',
    'TemplateStatus',
]
