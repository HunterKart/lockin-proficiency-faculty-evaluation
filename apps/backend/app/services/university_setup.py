from __future__ import annotations

import csv
import hashlib
import json
import re
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, time
from io import BytesIO, StringIO
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Literal
from zipfile import ZIP_DEFLATED, ZipFile

from fastapi import UploadFile
from fastapi_users.password import PasswordHelper
from openpyxl import load_workbook
from redis.exceptions import RedisError
from sqlalchemy import (
    Select,
    String,
    and_,
    case,
    cast,
    distinct,
    func,
    or_,
    select,
    update,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

from app.core.config import get_settings, settings
from app.core.identifiers import (
    derive_username_from_acronym_school_id,
    normalize_person_name,
    normalize_school_id,
)
from app.core.timezone import PREFERRED_TIMEZONE, ensure_timezone, now
from app.jobs.evaluation_analysis import (
    mark_analysis_run_enqueue_failure,
    queue_analysis_run_job,
)
from app.models.academic import (
    Enrollment,
    Modality,
    SchoolTerm,
    SchoolYear,
    Subject,
    SubjectOffering,
    SubjectType,
    TermSemester,
)
from app.models.department import Department
from app.models.enrollment_listing import EnrollmentListing, EnrollmentTermSummaryProjection
from app.models.evaluations import (
    EvaluationSubmission,
    EvaluationTask,
    EvaluationTaskDraft,
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    QuestionType,
)
from app.models.historical_evaluations import (
    HistoricalEvaluationArchive,
    HistoricalEvaluationEvaluatorSource,
    HistoricalEvaluationImportMode,
    HistoricalEvaluationOpenResponse,
    HistoricalEvaluationRecord,
    HistoricalEvaluationSection,
    HistoricalEvaluationSourceKind,
    HistoricalTaxonomyResolutionStatus,
)
from app.models.major_department import MajorDepartment
from app.models.program import Program
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.university_setup_import import (
    UniversitySetupImportRow,
    UniversitySetupImportRowStatus,
    UniversitySetupImportSession,
    UniversitySetupImportStatus,
    UniversitySetupImportType,
)
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.schemas.university_setup import (
    DepartmentCreateRequest,
    DepartmentRead,
    DepartmentsProgramsImportAnalyzeResponse,
    DepartmentsProgramsImportApplyRequest,
    DepartmentsProgramsImportApplyResponse,
    DepartmentsProgramsImportDuplicateMatch,
    DepartmentsProgramsImportRowPreview,
    DepartmentsProgramsImportSessionLookupResponse,
    DepartmentsProgramsImportSessionResponse,
    DepartmentsProgramsImportSessionRowsResponse,
    DepartmentsProgramsResponse,
    DepartmentUpdateRequest,
    EnrollmentClosedTermArchiveOption,
    EnrollmentClosedTermArchivePreviewResponse,
    EnrollmentClosedTermArchiveResponse,
    EnrollmentCreateRequest,
    EnrollmentImportAnalyzeResponse,
    EnrollmentImportApplyRequest,
    EnrollmentImportApplyResponse,
    EnrollmentImportDuplicateMatch,
    EnrollmentImportRowPreview,
    EnrollmentImportSessionLookupResponse,
    EnrollmentImportSessionResponse,
    EnrollmentImportSessionRowsResponse,
    EnrollmentRead,
    EnrollmentsResponse,
    EnrollmentStudentOption,
    EnrollmentSubjectOfferingOption,
    EnrollmentTermDetailResponse,
    EnrollmentTermRecordsResponse,
    EnrollmentTermsResponse,
    EnrollmentTermSummary,
    EnrollmentUpdateRequest,
    HeadUserOption,
    HistoricalEvaluationArchiveGroupRead,
    HistoricalEvaluationArchiveGroupsResponse,
    HistoricalEvaluationOpenResponseInput,
    HistoricalEvaluationSectionInput,
    HistoricalEvaluationsImportApplyRequest,
    HistoricalEvaluationsImportApplyResponse,
    HistoricalEvaluationsImportDuplicateCandidate,
    HistoricalEvaluationsImportMetadata,
    HistoricalEvaluationsImportRevalidateRequest,
    HistoricalEvaluationsImportRowPreview,
    HistoricalEvaluationsImportSessionLookupResponse,
    HistoricalEvaluationsImportSessionResponse,
    HistoricalEvaluationsImportSessionRowsResponse,
    HistoricalImportRowResolutionInput,
    HistoricalTaxonomyMappingInput,
    HistoricalTaxonomyMappingOption,
    HistoricalTaxonomyMappingSummary,
    MajorDepartmentCreateRequest,
    MajorDepartmentOption,
    MajorDepartmentUpdateRequest,
    ProgramCreateRequest,
    ProgramRead,
    ProgramUpdateRequest,
    SubjectCreateRequest,
    SubjectOfferingCreateRequest,
    SubjectOfferingFacultyOption,
    SubjectOfferingRead,
    SubjectOfferingsImportAnalyzeResponse,
    SubjectOfferingsImportApplyRequest,
    SubjectOfferingsImportApplyResponse,
    SubjectOfferingsImportDuplicateMatch,
    SubjectOfferingsImportInstructorConflict,
    SubjectOfferingsImportRowPreview,
    SubjectOfferingsImportSessionLookupResponse,
    SubjectOfferingsImportSessionResponse,
    SubjectOfferingsImportSessionRowsResponse,
    SubjectOfferingsResponse,
    SubjectOfferingSubjectOption,
    SubjectOfferingUpdateRequest,
    SubjectRead,
    SubjectsImportAnalyzeResponse,
    SubjectsImportApplyRequest,
    SubjectsImportApplyResponse,
    SubjectsImportDuplicateMatch,
    SubjectsImportRowPreview,
    SubjectsImportSessionLookupResponse,
    SubjectsImportSessionResponse,
    SubjectsImportSessionRowsResponse,
    SubjectsResponse,
    SubjectUpdateRequest,
    UniversitySetupScopeTermOption,
    UniversitySetupTermScopeMeta,
)
from app.schemas.university_setup_imports import (
    UniversitySetupImportOverviewResponse,
    UniversitySetupImportPagination,
    UniversitySetupReadinessResponse,
    UniversitySetupReadinessStatus,
)
from app.services.auth.throttling import get_redis_client
from app.services.enrollment_listing import EnrollmentListingSyncService
from app.services.evaluations.analysis_runs import EvaluationAnalysisRunService
from app.services.evaluations.analysis_timeframes import (
    EvaluationAnalysisTimeframeService,
)
from app.services.university_setup_import_limits import (
    get_university_setup_import_limit,
)
from app.services.university_setup_import_notifications import (
    create_import_outcome_notification,
)
from app.services.university_setup_imports import (
    DISCARDABLE_IMPORT_STATUSES,
    RETRYABLE_APPLY_STATUSES,
    ImportReviewFilter,
    UniversitySetupImportFileError,
    UniversitySetupImportRowRecord,
    UniversitySetupImportSessionService,
    stage_import_upload,
)

DEPARTMENT_NAME_DUPLICATE_MESSAGE = 'This department name already exists for your university.'
DEPARTMENT_CODE_DUPLICATE_MESSAGE = 'This department code already exists for your university.'
PROGRAM_DUPLICATE_MESSAGE = 'This program code already exists for your university.'
PROGRAM_NAME_DUPLICATE_MESSAGE = 'This program name already exists for your university.'
MAJOR_DEPARTMENT_NAME_DUPLICATE_MESSAGE = (
    'This major department name already exists for your university.'
)
HISTORICAL_DUPLICATE_WARNING_MESSAGE = (
    'This row looks like a duplicate of an earlier row in the same file.'
)


def _search_query_tokens(value: str | None) -> list[str]:
    return [token for token in (value or '').strip().split() if token]


def _build_tokenized_ilike_filter(
    query: str | None,
    *columns,
):
    tokens = _search_query_tokens(query)
    if not tokens:
        return None
    return and_(
        *[
            or_(*[column.ilike(f'%{token}%') for column in columns])  # type: ignore[union-attr]
            for token in tokens
        ]
    )


def _import_session_has_staged_rows(
    import_session: UniversitySetupImportSession,
) -> bool:
    return int(getattr(import_session, 'staged_row_count', 0) or 0) > 0


def _active_school_year_filter(school_year_column) -> object:
    current_year = now().year
    return and_(
        school_year_column.is_active.is_(True),
        school_year_column.year_end >= current_year,
    )


def _term_recency_order_expression(term_column):
    return case(
        (term_column == TermSemester.FIRST.value, 0),
        (term_column == TermSemester.SECOND.value, 1),
        (term_column == TermSemester.SUMMER.value, 2),
        else_=-1,
    )


def _historical_semester_sort_key(label: str | None) -> tuple[int, str]:
    normalized = (label or '').strip().lower()
    order = {
        '1st semester': 0,
        'first semester': 0,
        '2nd semester': 1,
        'second semester': 1,
        'summer': 2,
    }.get(normalized, 99)
    return (order, normalized)


def _historical_filename_slug(value: str | None, *, fallback: str) -> str:
    slug = re.sub(r'[^a-z0-9]+', '-', (value or '').strip().lower()).strip('-')
    return slug or fallback


def _sorted_distinct_strings(values: Iterable[str | None]) -> list[str]:
    return sorted({value.strip() for value in values if isinstance(value, str) and value.strip()})


MAJOR_DEPARTMENT_CODE_DUPLICATE_MESSAGE = (
    'This major department code already exists for your university.'
)
SUBJECT_DUPLICATE_MESSAGE = 'This subject code already exists for your university.'
SUBJECT_OFFERING_DUPLICATE_MESSAGE = 'This offering code already exists for your university.'
DEPARTMENT_IMPORT_REQUIRED_HEADERS = [
    'row_type',
    'code',
    'name',
    'major_department_code',
    'department_code',
]
DEPARTMENT_IMPORT_OPTIONAL_HEADERS = [
    'head_school_id',
    'head_first_name',
    'head_last_name',
]
DEPARTMENT_IMPORT_HEADERS = [
    *DEPARTMENT_IMPORT_REQUIRED_HEADERS,
    *DEPARTMENT_IMPORT_OPTIONAL_HEADERS,
]
DEPARTMENT_IMPORT_HEADER_ALIASES = {
    'row_type': 'row_type',
    'code': 'code',
    'entity_code': 'code',
    'name': 'name',
    'entity_name': 'name',
    'major_department_code': 'major_department_code',
    'major_department_alias': 'major_department_code',
    'department_code': 'department_code',
    'department_alias': 'department_code',
    'head_school_id': 'head_school_id',
    'head_first_name': 'head_first_name',
    'head_last_name': 'head_last_name',
}
SUBJECT_IMPORT_HEADERS = ['subject_code', 'subject_title']
SUBJECT_IMPORT_HEADER_ALIASES = {
    'subject_code': 'subject_code',
    'course_code': 'subject_code',
    'subject_title': 'subject_title',
    'descriptive_title': 'subject_title',
}
SUBJECT_OFFERING_IMPORT_REQUIRED_HEADERS = [
    'academic_year',
    'term',
    'delivery_mode',
    'offering_code',
    'subject_code',
    'faculty_school_id',
    'subject_type',
    'days',
    'start_time',
    'end_time',
    'room',
]
SUBJECT_OFFERING_IMPORT_OPTIONAL_HEADERS = ['previous_offering_code']
SUBJECT_OFFERING_IMPORT_HEADERS = [
    *SUBJECT_OFFERING_IMPORT_REQUIRED_HEADERS,
    *SUBJECT_OFFERING_IMPORT_OPTIONAL_HEADERS,
]
SUBJECT_OFFERING_IMPORT_HEADER_ALIASES = {
    'academic_year': 'academic_year',
    'academic_year_label': 'academic_year',
    'semester': 'term',
    'term': 'term',
    'delivery_mode': 'delivery_mode',
    'modality': 'delivery_mode',
    'offering_code': 'offering_code',
    'edp_code': 'offering_code',
    'previous_offering_code': 'previous_offering_code',
    'historical_edp_code': 'previous_offering_code',
    'subject_code': 'subject_code',
    'faculty_school_id': 'faculty_school_id',
    'subject_type': 'subject_type',
    'days': 'days',
    'start_time': 'start_time',
    'end_time': 'end_time',
    'room': 'room',
}
ENROLLMENT_IMPORT_HEADERS = ['student_school_id', 'offering_code']
ENROLLMENT_IMPORT_OPTIONAL_HEADER_ALIASES = {
    'student_first_name': 'student_first_name',
    'student_last_name': 'student_last_name',
    'student_name': 'student_name',
    'major_department': 'major_department_label',
    'major_department_label': 'major_department_label',
    'department': 'department_label',
    'department_label': 'department_label',
    'program': 'program_label',
    'program_label': 'program_label',
    'subject_code': 'subject_code',
    'course_code': 'subject_code',
    'subject_title': 'subject_title',
    'descriptive_title': 'subject_title',
    'days': 'days',
    'start_time': 'start_time',
    'end_time': 'end_time',
    'room': 'room',
    'academic_year': 'academic_year_label',
    'academic_year_label': 'academic_year_label',
    'semester': 'semester_label',
    'semester_label': 'semester_label',
}
HISTORICAL_IMPORT_BASE_TEMPLATE_HEADERS = [
    'student_school_id',
    'student_last_name',
    'student_first_name',
    'major_department',
    'department',
    'program',
    'class_section',
    'offering_code',
    'subject_title',
    'subject_type',
    'faculty_school_id',
    'faculty_last_name',
    'faculty_first_name',
    'term',
    'registered_on',
]
HISTORICAL_EXPORT_BASE_HEADERS = [
    'academic_year',
    'semester',
    'import_mode',
    'evaluator_source',
    'major_department',
    'department',
    'program',
    'class_section',
    'evaluation_form_template_name',
    'evaluation_form_template_version',
    'student_school_id',
    'student_last_name',
    'student_first_name',
    'offering_code',
    'subject_title',
    'subject_type',
    'faculty_school_id',
    'faculty_last_name',
    'faculty_first_name',
    'term',
    'registered_on',
]
PASSWORD_HELPER = PasswordHelper()
HISTORICAL_IMPORT_HEADER_ALIASES = {
    'student_school_id': 'student_school_id',
    'stud_id': 'student_school_id',
    'student_last_name': 'student_last_name',
    'last_name': 'student_last_name',
    'student_first_name': 'student_first_name',
    'first_name': 'student_first_name',
    'major_department': 'major_department_label',
    'major_department_label': 'major_department_label',
    'dept': 'major_department_label',
    'department': 'department_label',
    'department_label': 'department_label',
    'course_department_abbr': 'department_label',
    'program': 'program_label',
    'program_label': 'program_label',
    'course_abbr': 'program_label',
    'section': 'class_section_label',
    'section_label': 'class_section_label',
    'class_section': 'class_section_label',
    'class_section_label': 'class_section_label',
    'subject_offering_edp_code': 'subject_offering_edp_code',
    'offering_code': 'subject_offering_edp_code',
    'edp_code': 'subject_offering_edp_code',
    'subject_title': 'subject_title',
    'description': 'subject_title',
    'subject_type': 'subject_sub_type',
    'subject_sub_type': 'subject_sub_type',
    'sub_type': 'subject_sub_type',
    'faculty_school_id': 'faculty_school_id',
    'instructor': 'faculty_school_id',
    'faculty_last_name': 'faculty_last_name',
    'faculty_lname': 'faculty_last_name',
    'faculty_first_name': 'faculty_first_name',
    'faculty_fname': 'faculty_first_name',
    'term': 'active_term_label',
    'active_term': 'active_term_label',
    'active_term_label': 'active_term_label',
    'registered_on': 'registered_on',
    'eval_comments': 'open_response_1',
    'open_response_1': 'open_response_1',
}
HISTORICAL_IMPORT_REQUIRED_HEADERS = (
    'student_school_id',
    'student_last_name',
    'student_first_name',
    'subject_offering_edp_code',
    'subject_title',
    'faculty_last_name',
    'faculty_first_name',
    'registered_on',
)
HISTORICAL_BASIC_ED_TOKENS = frozenset(
    {
        'be',
        'bed',
        'basic ed',
        'basic education',
        'elem',
        'elementary',
        'grade school',
        'gs',
        'jh',
        'jhs',
        'junior high',
        'junior high school',
        'kinder',
        'kindergarten',
        'prep',
        'preparatory',
        'primary',
    }
)
HISTORICAL_SENIOR_HIGH_TOKENS = frozenset(
    {
        'shs',
        'senior high',
        'senior high school',
        'grade 11',
        'grade 12',
        'g11',
        'g12',
    }
)
HISTORICAL_COLLEGE_TOKENS = frozenset(
    {
        'college',
        'tertiary',
        'undergraduate',
    }
)


HISTORICAL_LIKERT_SCALE_LIMITS = {
    '4_point': (1, 4),
    '5_point': (1, 5),
    '7_point': (1, 7),
}


@dataclass(slots=True)
class _DepartmentsProgramsImportRow:
    row_number: int
    row_type: Literal['major_department', 'department', 'program']
    entity_code: str
    entity_name: str
    major_department_alias: str | None
    department_alias: str | None
    head_school_id: str | None
    head_first_name: str | None
    head_last_name: str | None
    missing_optional_headers: tuple[str, ...] = ()


@dataclass(slots=True)
class _DepartmentsProgramsValidationResult:
    rows: list[DepartmentsProgramsImportRowPreview]
    duplicate_matches: list[DepartmentsProgramsImportDuplicateMatch]
    global_errors: list[str]
    rows_detected: int
    valid_rows: int
    warning_count: int
    error_count: int


@dataclass(slots=True)
class _SubjectsImportRow:
    row_number: int
    subject_code: str
    subject_title: str | None


@dataclass(slots=True)
class _SubjectsImportValidationResult:
    rows: list[SubjectsImportRowPreview]
    duplicate_matches: list[SubjectsImportDuplicateMatch]
    global_errors: list[str]
    rows_detected: int
    valid_rows: int
    warning_count: int
    error_count: int


@dataclass(slots=True)
class _SubjectOfferingsImportRow:
    row_number: int
    academic_year_label: str
    semester: str
    modality: str
    edp_code: str
    historical_edp_code: str | None
    subject_code: str
    faculty_school_id: str
    subject_type: str
    days: str
    start_time: str
    end_time: str
    room: str


@dataclass(slots=True)
class _SubjectOfferingsImportValidationResult:
    rows: list[SubjectOfferingsImportRowPreview]
    duplicate_matches: list[SubjectOfferingsImportDuplicateMatch]
    instructor_conflicts: list[SubjectOfferingsImportInstructorConflict]
    global_errors: list[str]
    rows_detected: int
    valid_rows: int
    warning_count: int
    error_count: int


@dataclass(slots=True)
class _ExistingSubjectOfferingImportSummary:
    offering: SubjectOffering
    course_code: str
    descriptive_title: str | None
    academic_term_label: str
    academic_year_label: str
    semester_label: str
    historical_edp_code: str | None


@dataclass(slots=True)
class _EnrollmentImportRow:
    row_number: int
    student_school_id: str
    edp_code: str
    student_name: str | None = None
    student_first_name: str | None = None
    student_last_name: str | None = None
    major_department_label: str | None = None
    department_label: str | None = None
    program_label: str | None = None
    subject_code: str | None = None
    subject_title: str | None = None
    days: str | None = None
    start_time: str | None = None
    end_time: str | None = None
    room: str | None = None
    academic_year_label: str | None = None
    semester_label: str | None = None


@dataclass(slots=True)
class _EnrollmentImportValidationResult:
    rows: list[EnrollmentImportRowPreview]
    duplicate_matches: list[EnrollmentImportDuplicateMatch]
    global_errors: list[str]
    rows_detected: int
    valid_rows: int
    warning_count: int
    error_count: int


@dataclass(slots=True)
class _HistoricalEvaluationImportMetadata:
    source_label: str
    academic_year_label: str
    semester_label: str
    major_department_id: int
    major_department_label: str
    group_id: str | None
    import_mode: HistoricalEvaluationImportMode
    evaluator_source: HistoricalEvaluationEvaluatorSource
    template_id: int
    template_version_number: int
    template_context: _HistoricalEvaluationTemplateContext


@dataclass(slots=True)
class _HistoricalTaxonomyMappingEntry:
    label_type: Literal['major_department', 'department', 'program']
    source_label: str
    matched_id: int | None
    matched_label: str | None
    matched_automatically: bool
    options: list[HistoricalTaxonomyMappingOption]


@dataclass(slots=True)
class _HistoricalTaxonomyOptionContext:
    major_departments: list[tuple[int, str, str | None]]
    departments: list[tuple[int, str, str | None, int | None]]
    programs: list[tuple[int, str, str | None, int | None]]


@dataclass(slots=True)
class _HistoricalEvaluationTemplateCriterionContext:
    section_number: int
    criterion_id: int
    criterion_title: str
    question_count: int


@dataclass(slots=True)
class _HistoricalEvaluationTemplateOpenQuestionContext:
    response_order: int
    template_question_id: int
    prompt: str
    is_required: bool


@dataclass(slots=True)
class _HistoricalEvaluationTemplateContext:
    likert_scale: str
    criteria: list[_HistoricalEvaluationTemplateCriterionContext]
    open_questions: list[_HistoricalEvaluationTemplateOpenQuestionContext]


@dataclass(slots=True)
class _HistoricalEvaluationSectionRow:
    section_number: int
    rating_values_csv: str
    section_score_raw: str | None
    section_score: float | None


@dataclass(slots=True)
class _HistoricalEvaluationOpenResponseRow:
    response_order: int
    response_text: str | None


@dataclass(slots=True)
class _HistoricalEvaluationImportRow:
    row_number: int
    student_school_id: str | None
    student_last_name: str
    student_first_name: str
    subject_offering_edp_code: str | None
    subject_title: str
    subject_sub_type: str | None
    faculty_school_id: str | None
    faculty_last_name: str
    faculty_first_name: str
    major_department_label: str
    department_label: str | None
    program_label: str | None
    class_section_label: str | None
    active_term_label: str | None
    registered_on_raw: str
    registered_on: datetime | None
    sections: list[_HistoricalEvaluationSectionRow]
    open_responses: list[_HistoricalEvaluationOpenResponseRow]


@dataclass(slots=True)
class _HistoricalEvaluationImportValidationResult:
    rows: list[HistoricalEvaluationsImportRowPreview]
    duplicate_candidates: list[HistoricalEvaluationsImportDuplicateCandidate]
    global_errors: list[str]
    rows_detected: int
    valid_rows: int
    warning_count: int
    error_count: int


@dataclass(slots=True)
class _HistoricalRowResolution:
    row_number: int
    department_target_id: int | None
    major_department_target_id: int | None


@dataclass(slots=True)
class _HistoricalRowResolvedTaxonomy:
    resolved_department_label: str | None
    resolved_department_id: int | None
    department_resolution_status: HistoricalTaxonomyResolutionStatus
    resolved_major_department_label: str | None
    resolved_major_department_id: int | None
    major_department_resolution_status: HistoricalTaxonomyResolutionStatus
    suggested_department_id: int | None = None
    suggested_department_label: str | None = None
    suggested_major_department_id: int | None = None
    suggested_major_department_label: str | None = None


@dataclass(slots=True)
class _DepartmentImportContext:
    department: Department
    action: Literal['created', 'updated', 'skipped', 'existing']


@dataclass(slots=True)
class _ProgramImportContext:
    program: Program
    action: Literal['created', 'updated', 'skipped']


@dataclass(slots=True)
class _HistoricalArchiveCsvExport:
    headers: tuple[str, ...]
    rows: list[list[str]]


@dataclass(slots=True)
class UniversitySetupServiceError(Exception):
    status_code: int
    code: str
    message: str


async def _read_import_file_bytes(*, file: UploadFile, import_kind: str) -> bytes:
    limit = get_university_setup_import_limit(import_kind)
    if getattr(file, 'size', None) is not None and int(file.size or 0) > limit.max_bytes:
        raise UniversitySetupServiceError(
            status_code=413,
            code='IMPORT_FILE_TOO_LARGE',
            message=limit.message,
        )

    raw = await file.read()
    if len(raw) > limit.max_bytes:
        raise UniversitySetupServiceError(
            status_code=413,
            code='IMPORT_FILE_TOO_LARGE',
            message=limit.message,
        )
    return raw


class UniversitySetupService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _resolve_subject_offerings_scope_meta(
        self,
        *,
        university_id: int,
        subject_id: int | None = None,
        faculty_id: int | None = None,
        search_filter: object | None = None,
    ) -> UniversitySetupTermScopeMeta:
        subject_alias = aliased(Subject)
        faculty_alias = aliased(User)
        school_term_alias = aliased(SchoolTerm)
        school_year_alias = aliased(SchoolYear)
        filters = [
            SubjectOffering.university_id == university_id,
            SubjectOffering.archived_at.is_(None),
        ]
        if subject_id is not None:
            filters.append(SubjectOffering.subject_id == subject_id)
        if faculty_id is not None:
            filters.append(SubjectOffering.faculty_id == faculty_id)
        if search_filter is not None:
            filters.append(search_filter)

        matching_records = (
            select(SubjectOffering.id)
            .select_from(SubjectOffering)
            .join(subject_alias, SubjectOffering.subject_id == subject_alias.id)
            .join(faculty_alias, SubjectOffering.faculty_id == faculty_alias.id)
            .join(
                school_term_alias,
                SubjectOffering.school_term_id == school_term_alias.id,
            )
            .join(
                school_year_alias,
                school_term_alias.school_year_id == school_year_alias.id,
            )
            .where(*filters)
        )
        has_any_records = bool(
            await self._session.scalar(
                select(func.count()).select_from(matching_records.subquery())
            )
        )
        if not has_any_records:
            return UniversitySetupTermScopeMeta()

        current_scope_has_records = bool(
            await self._session.scalar(
                select(func.count()).select_from(
                    matching_records.where(_active_school_year_filter(school_year_alias)).subquery()
                )
            )
        )
        latest_term_result = await self._session.execute(
            select(
                school_term_alias.id,
                school_term_alias.semester,
                school_year_alias.year_start,
                school_year_alias.year_end,
            )
            .select_from(SubjectOffering)
            .join(subject_alias, SubjectOffering.subject_id == subject_alias.id)
            .join(faculty_alias, SubjectOffering.faculty_id == faculty_alias.id)
            .join(
                school_term_alias,
                SubjectOffering.school_term_id == school_term_alias.id,
            )
            .join(
                school_year_alias,
                school_term_alias.school_year_id == school_year_alias.id,
            )
            .where(*filters)
            .group_by(
                school_term_alias.id,
                school_term_alias.semester,
                school_year_alias.year_start,
                school_year_alias.year_end,
            )
            .order_by(
                school_year_alias.year_start.desc(),
                school_year_alias.year_end.desc(),
                _term_recency_order_expression(cast(school_term_alias.semester, String)).desc(),
            )
            .limit(1)
        )
        latest_term_row = latest_term_result.first()
        latest_term_semester = (
            latest_term_row.semester.value
            if latest_term_row is not None and hasattr(latest_term_row.semester, 'value')
            else latest_term_row.semester
            if latest_term_row is not None
            else None
        )
        latest_term_with_data = (
            UniversitySetupScopeTermOption(
                school_term_id=int(latest_term_row.id),
                academic_term_label=(
                    f'{latest_term_row.year_start}-{latest_term_row.year_end} · '
                    f'{latest_term_semester}'
                ),
            )
            if latest_term_row is not None
            else None
        )
        return UniversitySetupTermScopeMeta(
            has_any_records=True,
            current_scope_has_records=current_scope_has_records,
            latest_term_with_data=latest_term_with_data,
            recommended_default_term_filter=(
                'current'
                if current_scope_has_records or latest_term_with_data is None
                else str(latest_term_with_data.school_term_id)
            ),
        )

    async def _resolve_enrollments_scope_meta(
        self,
        *,
        university_id: int,
        status_filter: Literal['active', 'archived', 'all'] = 'active',
        search_filter: object | None = None,
    ) -> UniversitySetupTermScopeMeta:
        filters = [EnrollmentListing.university_id == university_id]
        if status_filter == 'active':
            filters.append(EnrollmentListing.archived_at.is_(None))
        elif status_filter == 'archived':
            filters.append(EnrollmentListing.archived_at.is_not(None))
        if search_filter is not None:
            filters.append(search_filter)

        has_any_records = bool(
            await self._session.scalar(
                select(func.count(EnrollmentListing.enrollment_id)).where(*filters)
            )
        )
        if not has_any_records:
            return UniversitySetupTermScopeMeta()

        current_scope_has_records = bool(
            await self._session.scalar(
                select(func.count(EnrollmentListing.enrollment_id)).where(
                    *filters,
                    and_(
                        EnrollmentListing.school_year_is_active.is_(True),
                        EnrollmentListing.school_year_end >= now().year,
                    ),
                )
            )
        )
        latest_term_result = await self._session.execute(
            select(
                EnrollmentListing.school_term_id,
                EnrollmentListing.academic_term_label,
                EnrollmentListing.school_year_start,
                EnrollmentListing.school_year_end,
                EnrollmentListing.semester_label,
            )
            .where(*filters)
            .group_by(
                EnrollmentListing.school_term_id,
                EnrollmentListing.academic_term_label,
                EnrollmentListing.school_year_start,
                EnrollmentListing.school_year_end,
                EnrollmentListing.semester_label,
            )
            .order_by(
                EnrollmentListing.school_year_start.desc(),
                EnrollmentListing.school_year_end.desc(),
                _term_recency_order_expression(EnrollmentListing.semester_label).desc(),
            )
            .limit(1)
        )
        latest_term_row = latest_term_result.first()
        latest_term_with_data = (
            UniversitySetupScopeTermOption(
                school_term_id=int(latest_term_row.school_term_id),
                academic_term_label=latest_term_row.academic_term_label,
            )
            if latest_term_row is not None
            else None
        )
        return UniversitySetupTermScopeMeta(
            has_any_records=True,
            current_scope_has_records=current_scope_has_records,
            latest_term_with_data=latest_term_with_data,
            recommended_default_term_filter=(
                'current'
                if current_scope_has_records or latest_term_with_data is None
                else str(latest_term_with_data.school_term_id)
            ),
        )

    async def _get_setup_readiness_cache(
        self,
        *,
        university_id: int,
    ) -> UniversitySetupReadinessResponse | None:
        if settings.redis_url == 'memory://':
            return None
        try:
            cached = await get_redis_client().get(f'university-setup:readiness:{university_id}')
        except RedisError:
            return None
        if not cached:
            return None
        try:
            return UniversitySetupReadinessResponse.model_validate_json(cached)
        except Exception:
            return None

    async def _set_setup_readiness_cache(
        self,
        *,
        university_id: int,
        payload: UniversitySetupReadinessResponse,
    ) -> None:
        if settings.redis_url == 'memory://':
            return
        try:
            await get_redis_client().set(
                f'university-setup:readiness:{university_id}',
                payload.model_dump_json(),
                ex=settings.university_setup_readiness_cache_ttl_seconds,
            )
        except RedisError:
            return

    async def list_departments_programs(
        self,
        *,
        university_id: int | None,
        search_query: str = '',
        major_department_id: int | None = None,
        page: int = 1,
        page_size: int = 25,
    ) -> DepartmentsProgramsResponse:
        if university_id is None:
            return DepartmentsProgramsResponse(
                departments=[],
                major_departments=[],
                head_users=[],
                pagination=_build_pagination(page=1, page_size=page_size, total_items=0),
            )

        major_departments_result = await self._session.execute(
            select(MajorDepartment)
            .where(
                MajorDepartment.university_id == university_id,
                MajorDepartment.archived_at.is_(None),
            )
            .order_by(MajorDepartment.name.asc())
        )
        major_departments = major_departments_result.scalars().all()

        major_department = aliased(MajorDepartment)
        head_user = aliased(User)
        base_filters = [
            Department.university_id == university_id,
            Department.archived_at.is_(None),
            major_department.archived_at.is_(None),
        ]
        if major_department_id is not None:
            base_filters.append(Department.major_department_id == major_department_id)
        normalized_query = search_query.strip()
        if normalized_query:
            pattern = f'%{normalized_query}%'
            base_filters.append(
                or_(
                    Department.name.ilike(pattern),
                    Department.short_name.ilike(pattern),
                    major_department.name.ilike(pattern),
                    head_user.first_name.ilike(pattern),
                    head_user.last_name.ilike(pattern),
                    Program.name.ilike(pattern),
                    Program.program_code.ilike(pattern),
                )
            )

        total_items = int(
            await self._session.scalar(
                select(func.count(distinct(Department.id)))
                .select_from(Department)
                .join(
                    major_department,
                    Department.major_department_id == major_department.id,
                )
                .outerjoin(head_user, Department.head_user_id == head_user.id)
                .outerjoin(Program, Program.department_id == Department.id)
                .where(*base_filters)
            )
            or 0
        )
        pagination = _build_pagination(page=page, page_size=page_size, total_items=total_items)
        major_name_sort = func.min(major_department.name).label('major_name_sort')
        department_name_sort = func.min(Department.name).label('department_name_sort')
        page_ids_result = await self._session.execute(
            select(
                Department.id.label('department_id'),
                major_name_sort,
                department_name_sort,
            )
            .join(major_department, Department.major_department_id == major_department.id)
            .outerjoin(head_user, Department.head_user_id == head_user.id)
            .outerjoin(Program, Program.department_id == Department.id)
            .where(*base_filters)
            .group_by(Department.id)
            .order_by(major_name_sort.asc(), department_name_sort.asc(), Department.id.asc())
            .offset((pagination.page - 1) * pagination.page_size)
            .limit(pagination.page_size)
        )
        page_ids = [row.department_id for row in page_ids_result.all()]
        if not page_ids:
            return DepartmentsProgramsResponse(
                departments=[],
                major_departments=[
                    MajorDepartmentOption(
                        id=item.id,
                        name=item.name,
                        short_name=item.code,
                    )
                    for item in major_departments
                ],
                head_users=[],
                pagination=pagination,
            )

        departments_result = await self._session.execute(
            select(
                Department,
                major_department.name,
                head_user.first_name,
                head_user.last_name,
            )
            .join(major_department, Department.major_department_id == major_department.id)
            .outerjoin(head_user, Department.head_user_id == head_user.id)
            .options(selectinload(Department.programs))
            .where(Department.id.in_(page_ids))
            .order_by(major_department.name.asc(), Department.name.asc())
        )

        department_rows_by_id: dict[int, DepartmentRead] = {}
        for (
            department,
            major_name,
            head_first_name,
            head_last_name,
        ) in departments_result.all():
            programs = sorted(
                [item for item in department.programs if item.archived_at is None],
                key=lambda item: (item.program_code.lower(), item.name.lower()),
            )
            department_rows_by_id[department.id] = DepartmentRead(
                id=department.id,
                name=department.name,
                short_name=department.short_name,
                major_department_id=department.major_department_id,
                major_department_name=major_name,
                head_user_id=department.head_user_id,
                head_display_name=_full_name(head_first_name, head_last_name),
                programs=[
                    ProgramRead(
                        id=program.id,
                        department_id=program.department_id,
                        name=program.name,
                        program_code=program.program_code,
                        archived_at=None,
                    )
                    for program in programs
                ],
                archived_at=None,
            )
        department_rows = [
            department_rows_by_id[department_id]
            for department_id in page_ids
            if department_id in department_rows_by_id
        ]

        assigned_department = aliased(Department)
        head_users_result = await self._session.execute(
            select(
                User.id,
                User.first_name,
                User.last_name,
                Role.name,
                assigned_department.name,
            )
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .outerjoin(assigned_department, assigned_department.id == User.department_id)
            .where(
                User.university_id == university_id,
                User.is_active.is_(True),
                Role.name == RoleName.DEPARTMENT_HEAD.value,
            )
            .order_by(User.last_name.asc(), User.first_name.asc(), Role.name.asc())
        )
        grouped_users: dict[int, HeadUserOption] = {}
        for (
            user_id,
            first_name,
            last_name,
            role_name,
            assigned_department_name,
        ) in head_users_result.all():
            existing = grouped_users.get(user_id)
            if existing is None:
                existing = HeadUserOption(
                    id=user_id,
                    full_name=_full_name(first_name, last_name) or f'User {user_id}',
                    role_names=[],
                    assigned_department_name=assigned_department_name,
                )
                grouped_users[user_id] = existing
            if role_name not in existing.role_names:
                existing.role_names.append(role_name)

        return DepartmentsProgramsResponse(
            departments=department_rows,
            major_departments=[
                MajorDepartmentOption(
                    id=item.id,
                    name=item.name,
                    short_name=item.code,
                )
                for item in major_departments
            ],
            head_users=sorted(grouped_users.values(), key=lambda item: item.full_name.lower()),
            pagination=pagination,
        )

    async def analyze_departments_programs_import(
        self,
        *,
        university_id: int | None,
        file: UploadFile,
    ) -> DepartmentsProgramsImportAnalyzeResponse:
        if university_id is None:
            return DepartmentsProgramsImportAnalyzeResponse(
                rows_detected=0,
                valid_rows=0,
                warning_count=0,
                error_count=1,
                global_errors=['Your account is not linked to a university.'],
            )

        rows, global_errors = await _parse_departments_programs_import_file(file)
        validation = await self._validate_departments_programs_import_rows(
            university_id=university_id,
            rows=rows,
            global_errors=global_errors,
        )
        return DepartmentsProgramsImportAnalyzeResponse(
            rows_detected=validation.rows_detected,
            valid_rows=validation.valid_rows,
            warning_count=validation.warning_count,
            error_count=validation.error_count,
            global_errors=validation.global_errors,
            rows=validation.rows,
            duplicate_matches=validation.duplicate_matches,
        )

    async def apply_departments_programs_import(
        self,
        *,
        university_id: int | None,
        payload: DepartmentsProgramsImportApplyRequest,
    ) -> DepartmentsProgramsImportApplyResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )

        rows = [
            _DepartmentsProgramsImportRow(
                row_number=item.row_number,
                row_type=item.row_type,
                entity_code=item.entity_code,
                entity_name=item.entity_name,
                major_department_alias=_normalize_optional(item.major_department_alias),
                department_alias=_normalize_optional(item.department_alias),
                head_school_id=_normalize_optional(item.head_school_id),
                head_first_name=_normalize_optional(item.head_first_name),
                head_last_name=_normalize_optional(item.head_last_name),
                missing_optional_headers=(),
            )
            for item in payload.rows
        ]
        validation = await self._validate_departments_programs_import_rows(
            university_id=university_id,
            rows=rows,
            global_errors=[],
        )
        if validation.error_count > 0 or validation.global_errors:
            raise UniversitySetupServiceError(
                status_code=400,
                code='IMPORT_VALIDATION_FAILED',
                message='Resolve all import errors before applying the file.',
            )

        existing_major_departments = await self._load_major_departments_by_code(
            university_id=university_id
        )
        (
            existing_departments,
            ambiguous_department_aliases,
        ) = await self._load_departments_by_short_name(university_id=university_id)
        existing_programs = await self._load_programs_by_code(university_id=university_id)
        existing_users_by_school_id = await self._load_users_by_school_id(
            university_id=university_id
        )
        existing_users_by_username = await self._load_users_by_username(university_id=university_id)
        department_head_role = await self._load_department_head_role()
        university_acronym = await self._load_university_acronym(university_id=university_id)
        if ambiguous_department_aliases:
            raise UniversitySetupServiceError(
                status_code=400,
                code='IMPORT_VALIDATION_FAILED',
                message='Resolve duplicate existing department codes before importing.',
            )

        major_department_rows = [row for row in rows if row.row_type == 'major_department']
        department_rows = [row for row in rows if row.row_type == 'department']
        program_rows = [row for row in rows if row.row_type == 'program']
        department_context_by_alias: dict[str, _DepartmentImportContext] = {}

        major_departments_created = 0
        major_departments_updated = 0
        major_departments_skipped = 0
        departments_created = 0
        departments_updated = 0
        departments_skipped = 0
        programs_created = 0
        programs_updated = 0
        programs_skipped = 0
        head_users_created = 0
        head_users_updated = 0
        head_users_skipped = 0
        updated_department_ids: set[int] = set()
        updated_program_ids: set[int] = set()
        updated_user_ids: set[int] = set()

        for row in major_department_rows:
            alias = _normalized_key(row.entity_code)
            if alias is None:
                continue
            existing_major_department = existing_major_departments.get(alias)
            if existing_major_department is None:
                major_department = MajorDepartment(
                    university_id=university_id,
                    name=row.entity_name,
                    code=row.entity_code,
                )
                self._session.add(major_department)
                await self._session.flush()
                existing_major_departments[alias] = major_department
                major_departments_created += 1
                continue

            if payload.duplicate_mode == 'replace':
                existing_major_department.name = row.entity_name
                existing_major_department.code = row.entity_code
                major_departments_updated += 1
            else:
                major_departments_skipped += 1

        for row in department_rows:
            alias = _normalized_key(row.entity_code)
            if alias is None:
                continue
            major_department = existing_major_departments[
                _normalized_key(row.major_department_alias)
            ]
            existing_department = existing_departments.get(alias)
            if existing_department is None:
                department = Department(
                    university_id=university_id,
                    major_department_id=major_department.id,
                    name=row.entity_name,
                    short_name=row.entity_code,
                    head_user_id=None,
                )
                self._session.add(department)
                await self._session.flush()
                departments_created += 1
                department_context_by_alias[alias] = _DepartmentImportContext(
                    department=department,
                    action='created',
                )
                existing_departments[alias] = department
            elif payload.duplicate_mode == 'replace':
                existing_department.name = row.entity_name
                existing_department.short_name = row.entity_code
                existing_department.major_department_id = major_department.id
                updated_department_ids.add(int(existing_department.id))
                departments_updated += 1
                department_context_by_alias[alias] = _DepartmentImportContext(
                    department=existing_department,
                    action='updated',
                )
            else:
                departments_skipped += 1
                department_context_by_alias[alias] = _DepartmentImportContext(
                    department=existing_department,
                    action='skipped',
                )

            department_context = department_context_by_alias[alias]
            if (
                department_context.action == 'skipped'
                or _normalized_key(row.head_school_id) is None
            ):
                if (
                    department_context.action == 'skipped'
                    and _normalized_key(row.head_school_id) is not None
                ):
                    head_users_skipped += 1
                continue

            normalized_head_school_id = self._normalize_import_head_school_id(
                row.head_school_id or ''
            )
            normalized_head_first_name = self._normalize_import_head_name(
                row.head_first_name or '',
                label='Head first name',
            )
            normalized_head_last_name = self._normalize_import_head_name(
                row.head_last_name or '',
                label='Head last name',
            )
            normalized_head_school_key = _normalized_key(normalized_head_school_id)
            if normalized_head_school_key is None:
                raise UniversitySetupServiceError(
                    status_code=400,
                    code='IMPORT_VALIDATION_FAILED',
                    message='Resolve all import errors before applying the file.',
                )
            username = derive_username_from_acronym_school_id(
                university_acronym,
                normalized_head_school_id,
            )
            username_key = _normalized_key(username)
            existing_head_user = existing_users_by_school_id.get(normalized_head_school_key)
            conflicting_username_user = (
                existing_users_by_username.get(username_key) if username_key is not None else None
            )
            if existing_head_user is None and conflicting_username_user is not None:
                raise UniversitySetupServiceError(
                    status_code=400,
                    code='IMPORT_VALIDATION_FAILED',
                    message='Resolve all import errors before applying the file.',
                )

            if existing_head_user is None:
                head_user = User(
                    university_id=university_id,
                    department_id=department_context.department.id,
                    program_id=None,
                    school_id=normalized_head_school_id,
                    first_name=normalized_head_first_name,
                    last_name=normalized_head_last_name,
                    middle_name=None,
                    username=username,
                    email=None,
                    hashed_password=PASSWORD_HELPER.hash(username),
                    is_active=True,
                    is_superuser=False,
                    is_verified=True,
                    status=UserStatus.ACTIVE,
                    token_version=1,
                )
                self._session.add(head_user)
                await self._session.flush()
                self._session.add(UserRole(user_id=head_user.id, role_id=department_head_role.id))
                await self._assign_import_head_user(
                    university_id=university_id,
                    department=department_context.department,
                    head_user=head_user,
                )
                existing_users_by_school_id[normalized_head_school_key] = head_user
                if username_key is not None:
                    existing_users_by_username[username_key] = head_user
                head_users_created += 1
                continue

            if payload.duplicate_mode == 'skip':
                head_users_skipped += 1
                continue

            existing_head_user.school_id = normalized_head_school_id
            existing_head_user.first_name = normalized_head_first_name
            existing_head_user.last_name = normalized_head_last_name
            existing_head_user.middle_name = None
            existing_head_user.username = username
            existing_head_user.is_active = True
            existing_head_user.is_verified = True
            existing_head_user.status = UserStatus.ACTIVE
            await self._ensure_import_head_user_role(
                user=existing_head_user,
                role_id=department_head_role.id,
            )
            await self._assign_import_head_user(
                university_id=university_id,
                department=department_context.department,
                head_user=existing_head_user,
            )
            if username_key is not None:
                existing_users_by_username[username_key] = existing_head_user
            updated_user_ids.add(int(existing_head_user.id))
            head_users_updated += 1

        for row in program_rows:
            alias = _normalized_key(row.department_alias)
            if alias is None:
                continue
            department_context = department_context_by_alias.get(alias)
            if department_context is None:
                existing_department = existing_departments.get(alias)
                if existing_department is None:
                    raise UniversitySetupServiceError(
                        status_code=400,
                        code='IMPORT_VALIDATION_FAILED',
                        message='Resolve all import errors before applying the file.',
                    )
                department_context = _DepartmentImportContext(
                    department=existing_department,
                    action='existing',
                )
            existing_program = existing_programs.get(_normalized_key(row.entity_code))
            if existing_program is None:
                program = Program(
                    university_id=university_id,
                    department_id=department_context.department.id,
                    name=row.entity_name,
                    program_code=row.entity_code,
                )
                self._session.add(program)
                await self._session.flush()
                programs_created += 1
                existing_programs[_normalized_key(row.entity_code)] = program
                continue

            if payload.duplicate_mode == 'replace':
                existing_program.name = row.entity_name
                existing_program.program_code = row.entity_code
                existing_program.department_id = department_context.department.id
                updated_program_ids.add(int(existing_program.id))
                programs_updated += 1
            else:
                programs_skipped += 1

        sync_service = EnrollmentListingSyncService(self._session)
        await sync_service.refresh_for_department_ids(
            university_id=university_id,
            department_ids=updated_department_ids,
        )
        await sync_service.refresh_for_program_ids(
            university_id=university_id,
            program_ids=updated_program_ids,
        )
        await sync_service.refresh_for_user_ids(
            university_id=university_id,
            user_ids=updated_user_ids,
        )
        try:
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            message = str(getattr(exc, 'orig', exc)).lower()
            if 'uq_programs_university_code' in message or (
                'programs.university_id, programs.program_code' in message
            ):
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='PROGRAM_CONFLICT',
                    message=PROGRAM_DUPLICATE_MESSAGE,
                ) from exc
            if 'uq_major_departments_university_code' in message or (
                'major_departments.university_id, major_departments.code' in message
            ):
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='MAJOR_DEPARTMENT_CODE_CONFLICT',
                    message=MAJOR_DEPARTMENT_CODE_DUPLICATE_MESSAGE,
                ) from exc
            raise

        return DepartmentsProgramsImportApplyResponse(
            rows_detected=validation.rows_detected,
            valid_rows=validation.valid_rows,
            warning_count=validation.warning_count,
            error_count=0,
            major_departments_created=major_departments_created,
            major_departments_updated=major_departments_updated,
            major_departments_skipped=major_departments_skipped,
            departments_created=departments_created,
            departments_updated=departments_updated,
            departments_skipped=departments_skipped,
            programs_created=programs_created,
            programs_updated=programs_updated,
            programs_skipped=programs_skipped,
            head_users_created=head_users_created,
            head_users_updated=head_users_updated,
            head_users_skipped=head_users_skipped,
        )

    async def list_subjects(
        self,
        *,
        university_id: int | None,
        search_query: str = '',
        page: int = 1,
        page_size: int = 25,
    ) -> SubjectsResponse:
        if university_id is None:
            return SubjectsResponse(
                subjects=[],
                pagination=_build_pagination(page=1, page_size=page_size, total_items=0),
            )
        filters = [
            Subject.university_id == university_id,
            Subject.archived_at.is_(None),
        ]
        normalized_query = search_query.strip()
        if normalized_query:
            pattern = f'%{normalized_query}%'
            filters.append(
                or_(
                    Subject.subject_name_abbreviated.ilike(pattern),
                    Subject.subject_full_name.ilike(pattern),
                )
            )
        total_items = int(
            await self._session.scalar(select(func.count(Subject.id)).where(*filters)) or 0
        )
        pagination = _build_pagination(page=page, page_size=page_size, total_items=total_items)
        result = await self._session.execute(
            select(Subject)
            .where(*filters)
            .order_by(
                Subject.subject_name_abbreviated.asc(),
                Subject.subject_full_name.asc(),
                Subject.id.asc(),
            )
            .offset((pagination.page - 1) * pagination.page_size)
            .limit(pagination.page_size)
        )
        return SubjectsResponse(
            subjects=[
                SubjectRead(
                    id=int(subject.id),
                    course_code=subject.subject_name_abbreviated,
                    descriptive_title=subject.subject_full_name,
                    archived_at=None,
                )
                for subject in result.scalars().all()
            ],
            pagination=pagination,
        )

    async def list_subject_offerings(
        self,
        *,
        university_id: int | None,
        search_query: str = '',
        subject_id: int | None = None,
        faculty_id: int | None = None,
        school_term_id: int | None = None,
        current_only: bool = False,
        include_options: bool = False,
        include_records: bool = True,
        page: int = 1,
        page_size: int = 25,
    ) -> SubjectOfferingsResponse:
        if university_id is None:
            return SubjectOfferingsResponse(
                offerings=[],
                subjects=[],
                faculty=[],
                pagination=_build_pagination(page=1, page_size=page_size, total_items=0),
                scope_meta=UniversitySetupTermScopeMeta(),
            )

        subject_alias = aliased(Subject)
        faculty_alias = aliased(User)
        school_term_alias = aliased(SchoolTerm)
        school_year_alias = aliased(SchoolYear)
        modality_alias = aliased(Modality)

        base_filters = [
            SubjectOffering.university_id == university_id,
            SubjectOffering.archived_at.is_(None),
        ]
        if subject_id is not None:
            base_filters.append(SubjectOffering.subject_id == subject_id)
        if faculty_id is not None:
            base_filters.append(SubjectOffering.faculty_id == faculty_id)
        if school_term_id is not None:
            base_filters.append(SubjectOffering.school_term_id == school_term_id)
        elif current_only:
            base_filters.append(_active_school_year_filter(school_year_alias))
        search_filter = _build_tokenized_ilike_filter(
            search_query,
            SubjectOffering.edp_code,
            subject_alias.subject_name_abbreviated,
            subject_alias.subject_full_name,
            faculty_alias.first_name,
            faculty_alias.last_name,
            SubjectOffering.room,
        )
        if search_filter is not None:
            base_filters.append(search_filter)
        scope_meta = await self._resolve_subject_offerings_scope_meta(
            university_id=university_id,
            subject_id=subject_id,
            faculty_id=faculty_id,
            search_filter=search_filter,
        )

        pagination = _build_pagination(page=page, page_size=page_size, total_items=0)
        offerings: list[SubjectOfferingRead] = []
        if include_records:
            total_items = int(
                await self._session.scalar(
                    select(func.count(SubjectOffering.id))
                    .select_from(SubjectOffering)
                    .join(subject_alias, SubjectOffering.subject_id == subject_alias.id)
                    .join(faculty_alias, SubjectOffering.faculty_id == faculty_alias.id)
                    .join(
                        school_term_alias,
                        SubjectOffering.school_term_id == school_term_alias.id,
                    )
                    .join(
                        school_year_alias,
                        school_term_alias.school_year_id == school_year_alias.id,
                    )
                    .outerjoin(modality_alias, SubjectOffering.modality_id == modality_alias.id)
                    .where(*base_filters)
                )
                or 0
            )
            pagination = _build_pagination(page=page, page_size=page_size, total_items=total_items)
            offerings_result = await self._session.execute(
                select(
                    SubjectOffering,
                    subject_alias.subject_name_abbreviated,
                    subject_alias.subject_full_name,
                    faculty_alias.first_name,
                    faculty_alias.last_name,
                    school_term_alias.id,
                    school_term_alias.semester,
                    school_year_alias.year_start,
                    school_year_alias.year_end,
                    modality_alias.id,
                    modality_alias.name,
                )
                .join(subject_alias, SubjectOffering.subject_id == subject_alias.id)
                .join(faculty_alias, SubjectOffering.faculty_id == faculty_alias.id)
                .join(
                    school_term_alias,
                    SubjectOffering.school_term_id == school_term_alias.id,
                )
                .join(
                    school_year_alias,
                    school_term_alias.school_year_id == school_year_alias.id,
                )
                .outerjoin(modality_alias, SubjectOffering.modality_id == modality_alias.id)
                .where(*base_filters)
                .order_by(
                    school_year_alias.year_start.desc(),
                    school_year_alias.year_end.desc(),
                    school_term_alias.id.desc(),
                    SubjectOffering.edp_code.asc(),
                )
                .offset((pagination.page - 1) * pagination.page_size)
                .limit(pagination.page_size)
            )

            offerings = [
                SubjectOfferingRead(
                    id=int(offering.id),
                    edp_code=offering.edp_code,
                    historical_edp_code=offering.historical_edp_code,
                    subject_id=int(offering.subject_id),
                    course_code=course_code,
                    descriptive_title=descriptive_title,
                    days=offering.days,
                    start_time=_format_time_value(offering.start_time),
                    end_time=_format_time_value(offering.end_time),
                    room=offering.room,
                    subject_type=offering.subject_type.value
                    if hasattr(offering.subject_type, 'value')
                    else str(offering.subject_type),
                    faculty_id=int(offering.faculty_id),
                    instructor_name=_full_name(first_name, last_name)
                    or f'User {offering.faculty_id}',
                    school_term_id=int(term_id),
                    academic_term_label=(
                        f'{year_start}-{year_end} · '
                        f'{semester.value if hasattr(semester, "value") else semester}'
                    ),
                    modality_id=int(modality_id) if modality_id is not None else None,
                    modality_label=modality_name.value
                    if hasattr(modality_name, 'value')
                    else modality_name,
                    archived_at=None,
                )
                for (
                    offering,
                    course_code,
                    descriptive_title,
                    first_name,
                    last_name,
                    term_id,
                    semester,
                    year_start,
                    year_end,
                    modality_id,
                    modality_name,
                ) in offerings_result.all()
            ]

        subjects: list[SubjectOfferingSubjectOption] = []
        faculty: list[SubjectOfferingFacultyOption] = []
        if include_options:
            subjects_result = await self._session.execute(
                select(Subject)
                .where(
                    Subject.university_id == university_id,
                    Subject.archived_at.is_(None),
                )
                .order_by(
                    Subject.subject_name_abbreviated.asc(),
                    Subject.subject_full_name.asc(),
                )
            )
            faculty_result = await self._session.execute(
                select(distinct(User.id), User.first_name, User.last_name)
                .join(UserRole, UserRole.user_id == User.id)
                .join(Role, Role.id == UserRole.role_id)
                .where(
                    User.university_id == university_id,
                    User.is_active.is_(True),
                    Role.name.in_([RoleName.FACULTY.value, RoleName.DEPARTMENT_HEAD.value]),
                )
                .order_by(User.last_name.asc(), User.first_name.asc())
            )
            subjects = [
                SubjectOfferingSubjectOption(
                    id=int(subject.id),
                    course_code=subject.subject_name_abbreviated,
                    descriptive_title=subject.subject_full_name,
                )
                for subject in subjects_result.scalars().all()
                if subject.archived_at is None
            ]
            faculty = [
                SubjectOfferingFacultyOption(
                    id=int(user_id),
                    full_name=_full_name(first_name, last_name) or f'User {user_id}',
                )
                for user_id, first_name, last_name in faculty_result.all()
            ]

        return SubjectOfferingsResponse(
            offerings=offerings,
            subjects=subjects,
            faculty=faculty,
            pagination=pagination,
            scope_meta=scope_meta,
        )

    async def list_enrollment_terms(
        self,
        *,
        university_id: int | None,
        search_query: str = '',
        term_state: Literal['all', 'current', 'historical'] = 'all',
        page: int = 1,
        page_size: int = 25,
    ) -> EnrollmentTermsResponse:
        if university_id is None:
            return EnrollmentTermsResponse(
                terms=[],
                pagination=_build_pagination(page=1, page_size=page_size, total_items=0),
            )

        filters = [EnrollmentTermSummaryProjection.university_id == university_id]
        if term_state == 'current':
            filters.append(
                and_(
                    EnrollmentTermSummaryProjection.school_year_is_active.is_(True),
                    EnrollmentTermSummaryProjection.school_year_end >= now().year,
                )
            )
        elif term_state == 'historical':
            filters.append(
                or_(
                    EnrollmentTermSummaryProjection.school_year_is_active.is_(False),
                    EnrollmentTermSummaryProjection.school_year_end < now().year,
                )
            )

        search_filter = _build_tokenized_ilike_filter(
            search_query,
            EnrollmentTermSummaryProjection.academic_term_label,
            EnrollmentTermSummaryProjection.semester_label,
            cast(EnrollmentTermSummaryProjection.school_year_start, String),
            cast(EnrollmentTermSummaryProjection.school_year_end, String),
        )
        if search_filter is not None:
            filters.append(search_filter)

        total_items = int(
            await self._session.scalar(
                select(func.count(EnrollmentTermSummaryProjection.school_term_id)).where(*filters)
            )
            or 0
        )
        pagination = _build_pagination(page=page, page_size=page_size, total_items=total_items)
        result = await self._session.execute(
            select(EnrollmentTermSummaryProjection)
            .where(*filters)
            .order_by(
                EnrollmentTermSummaryProjection.school_year_start.desc(),
                EnrollmentTermSummaryProjection.school_year_end.desc(),
                _term_recency_order_expression(
                    EnrollmentTermSummaryProjection.semester_label
                ).desc(),
            )
            .offset((pagination.page - 1) * pagination.page_size)
            .limit(pagination.page_size)
        )

        return EnrollmentTermsResponse(
            terms=[
                self._serialize_enrollment_term_summary(row=row) for row in result.scalars().all()
            ],
            pagination=pagination,
        )

    async def get_enrollment_term_detail(
        self,
        *,
        university_id: int | None,
        school_term_id: int,
    ) -> EnrollmentTermDetailResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='ENROLLMENT_TERM_NOT_FOUND',
                message='Enrollment term not found.',
            )

        term = await self._load_enrollment_term_summary(
            university_id=university_id,
            school_term_id=school_term_id,
        )
        return EnrollmentTermDetailResponse(term=term)

    async def list_enrollment_term_records(
        self,
        *,
        university_id: int | None,
        school_term_id: int,
        search_query: str = '',
        page: int = 1,
        page_size: int = 25,
    ) -> EnrollmentTermRecordsResponse:
        if university_id is None:
            return EnrollmentTermRecordsResponse(
                records=[],
                pagination=_build_pagination(page=1, page_size=page_size, total_items=0),
            )

        await self._load_enrollment_term_summary(
            university_id=university_id,
            school_term_id=school_term_id,
        )

        filters = [
            EnrollmentListing.university_id == university_id,
            EnrollmentListing.school_term_id == school_term_id,
        ]
        search_filter = _build_tokenized_ilike_filter(
            search_query,
            EnrollmentListing.student_school_id,
            EnrollmentListing.student_first_name,
            EnrollmentListing.student_last_name,
            EnrollmentListing.edp_code,
            EnrollmentListing.course_code,
            EnrollmentListing.descriptive_title,
            EnrollmentListing.instructor_first_name,
            EnrollmentListing.instructor_last_name,
        )
        if search_filter is not None:
            filters.append(search_filter)

        total_items = int(
            await self._session.scalar(
                select(func.count(EnrollmentListing.enrollment_id)).where(*filters)
            )
            or 0
        )
        pagination = _build_pagination(page=page, page_size=page_size, total_items=total_items)
        result = await self._session.execute(
            select(EnrollmentListing)
            .where(*filters)
            .order_by(
                EnrollmentListing.archived_at.is_not(None).asc(),
                EnrollmentListing.edp_code.asc(),
                EnrollmentListing.student_last_name.asc(),
                EnrollmentListing.student_first_name.asc(),
                EnrollmentListing.enrollment_id.asc(),
            )
            .offset((pagination.page - 1) * pagination.page_size)
            .limit(pagination.page_size)
        )

        return EnrollmentTermRecordsResponse(
            records=[
                self._serialize_enrollment_listing(listing=listing)
                for listing in result.scalars().all()
            ],
            pagination=pagination,
        )

    async def list_enrollments(
        self,
        *,
        university_id: int | None,
        search_query: str = '',
        status_filter: Literal['active', 'archived', 'all'] = 'active',
        school_term_id: int | None = None,
        current_only: bool = False,
        include_options: bool = False,
        include_records: bool = True,
        page: int = 1,
        page_size: int = 25,
    ) -> EnrollmentsResponse:
        if university_id is None:
            return EnrollmentsResponse(
                enrollments=[],
                students=[],
                subject_offerings=[],
                pagination=_build_pagination(page=1, page_size=page_size, total_items=0),
                scope_meta=UniversitySetupTermScopeMeta(),
            )

        filters = [EnrollmentListing.university_id == university_id]
        if status_filter == 'active':
            filters.append(EnrollmentListing.archived_at.is_(None))
        elif status_filter == 'archived':
            filters.append(EnrollmentListing.archived_at.is_not(None))
        if school_term_id is not None:
            filters.append(EnrollmentListing.school_term_id == school_term_id)
        elif current_only:
            filters.append(
                and_(
                    EnrollmentListing.school_year_is_active.is_(True),
                    EnrollmentListing.school_year_end >= now().year,
                )
            )

        search_filter = _build_tokenized_ilike_filter(
            search_query,
            EnrollmentListing.student_school_id,
            EnrollmentListing.student_first_name,
            EnrollmentListing.student_last_name,
            EnrollmentListing.edp_code,
            EnrollmentListing.course_code,
            EnrollmentListing.descriptive_title,
            EnrollmentListing.instructor_first_name,
            EnrollmentListing.instructor_last_name,
        )
        if search_filter is not None:
            filters.append(search_filter)
        scope_meta = await self._resolve_enrollments_scope_meta(
            university_id=university_id,
            status_filter=status_filter,
            search_filter=search_filter,
        )

        pagination = _build_pagination(page=page, page_size=page_size, total_items=0)
        enrollments: list[EnrollmentRead] = []
        if include_records:
            total_items = int(
                await self._session.scalar(
                    select(func.count(EnrollmentListing.enrollment_id)).where(*filters)
                )
                or 0
            )
            pagination = _build_pagination(page=page, page_size=page_size, total_items=total_items)

            result = await self._session.execute(
                select(EnrollmentListing)
                .where(*filters)
                .order_by(
                    EnrollmentListing.archived_at.is_not(None).asc(),
                    EnrollmentListing.school_year_start.desc(),
                    EnrollmentListing.school_term_id.desc(),
                    EnrollmentListing.edp_code.asc(),
                    EnrollmentListing.student_last_name.asc(),
                    EnrollmentListing.student_first_name.asc(),
                    EnrollmentListing.enrollment_id.asc(),
                )
                .offset((pagination.page - 1) * pagination.page_size)
                .limit(pagination.page_size)
            )

            enrollments = [
                self._serialize_enrollment_listing(listing=listing)
                for listing in result.scalars().all()
            ]

        student_options: list[EnrollmentStudentOption] = []
        subject_offering_options: list[EnrollmentSubjectOfferingOption] = []
        if include_options:
            student_options = await self._load_enrollment_student_options(
                university_id=university_id
            )
            subject_offering_options = await self._load_enrollment_subject_offering_options(
                university_id=university_id,
                school_term_id=school_term_id,
                current_only=current_only and school_term_id is None,
            )

        return EnrollmentsResponse(
            enrollments=enrollments,
            students=student_options,
            subject_offerings=subject_offering_options,
            pagination=pagination,
            scope_meta=scope_meta,
        )

    async def preview_closed_term_enrollment_archive(
        self,
        *,
        university_id: int | None,
    ) -> EnrollmentClosedTermArchivePreviewResponse:
        if university_id is None:
            return EnrollmentClosedTermArchivePreviewResponse()

        current_year = now().year
        result = await self._session.execute(
            select(
                EnrollmentListing.school_term_id,
                EnrollmentListing.school_year_start,
                EnrollmentListing.school_year_end,
                EnrollmentListing.semester_label,
                func.count(EnrollmentListing.enrollment_id),
            )
            .where(
                EnrollmentListing.university_id == university_id,
                EnrollmentListing.archived_at.is_(None),
                EnrollmentListing.school_year_end < current_year,
            )
            .group_by(
                EnrollmentListing.school_term_id,
                EnrollmentListing.school_year_start,
                EnrollmentListing.school_year_end,
                EnrollmentListing.semester_label,
            )
            .order_by(
                EnrollmentListing.school_year_start.desc(),
                EnrollmentListing.school_term_id.desc(),
            )
        )
        terms = [
            EnrollmentClosedTermArchiveOption(
                school_term_id=int(school_term_id),
                academic_term_label=f'{year_start}-{year_end} · {semester_label}',
                active_enrollment_count=int(active_enrollment_count),
            )
            for (
                school_term_id,
                year_start,
                year_end,
                semester_label,
                active_enrollment_count,
            ) in result.all()
        ]
        return EnrollmentClosedTermArchivePreviewResponse(
            terms=terms,
            total_eligible_enrollments=sum(item.active_enrollment_count for item in terms),
        )

    async def list_enrollment_student_options(
        self,
        *,
        university_id: int | None,
        search_query: str = '',
        limit: int = 25,
    ) -> list[EnrollmentStudentOption]:
        if university_id is None:
            return []
        return await self._load_enrollment_student_options(
            university_id=university_id,
            search_query=search_query,
            limit=limit,
        )

    async def list_enrollment_subject_offering_options(
        self,
        *,
        university_id: int | None,
        search_query: str = '',
        school_term_id: int | None = None,
        current_only: bool = False,
        limit: int = 25,
    ) -> list[EnrollmentSubjectOfferingOption]:
        if university_id is None:
            return []
        return await self._load_enrollment_subject_offering_options(
            university_id=university_id,
            search_query=search_query,
            school_term_id=school_term_id,
            current_only=current_only,
            limit=limit,
        )

    async def _load_enrollment_student_options(
        self,
        *,
        university_id: int,
        search_query: str = '',
        limit: int = 25,
    ) -> list[EnrollmentStudentOption]:
        department_alias = aliased(Department)
        program_alias = aliased(Program)
        statement = (
            select(
                User.id,
                User.school_id,
                User.first_name,
                User.last_name,
                department_alias.name,
                program_alias.name,
            )
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .outerjoin(
                department_alias,
                and_(
                    department_alias.id == User.department_id,
                    department_alias.archived_at.is_(None),
                ),
            )
            .outerjoin(
                program_alias,
                and_(
                    program_alias.id == User.program_id,
                    program_alias.archived_at.is_(None),
                ),
            )
            .where(
                User.university_id == university_id,
                User.is_active.is_(True),
                User.status == UserStatus.ACTIVE.value,
                Role.name == RoleName.STUDENT.value,
            )
            .order_by(User.last_name.asc(), User.first_name.asc(), User.school_id.asc())
        )
        search_filter = _build_tokenized_ilike_filter(
            search_query,
            User.school_id,
            User.first_name,
            User.last_name,
            department_alias.name,
            program_alias.name,
        )
        if search_filter is not None:
            statement = statement.where(search_filter)
        result = await self._session.execute(statement.limit(limit))
        return [
            EnrollmentStudentOption(
                id=int(user_id),
                school_id=school_id or '',
                full_name=_full_name(first_name, last_name) or f'User {user_id}',
                department_name=department_name,
                program_name=program_name,
            )
            for (
                user_id,
                school_id,
                first_name,
                last_name,
                department_name,
                program_name,
            ) in result.all()
        ]

    async def _load_enrollment_subject_offering_options(
        self,
        *,
        university_id: int,
        search_query: str = '',
        school_term_id: int | None = None,
        current_only: bool = False,
        limit: int = 25,
    ) -> list[EnrollmentSubjectOfferingOption]:
        subject_alias = aliased(Subject)
        faculty_alias = aliased(User)
        school_term_alias = aliased(SchoolTerm)
        school_year_alias = aliased(SchoolYear)
        filters = [
            SubjectOffering.university_id == university_id,
            SubjectOffering.archived_at.is_(None),
            subject_alias.archived_at.is_(None),
        ]
        if school_term_id is not None:
            filters.append(SubjectOffering.school_term_id == school_term_id)
        elif current_only:
            filters.append(_active_school_year_filter(school_year_alias))
        search_filter = _build_tokenized_ilike_filter(
            search_query,
            SubjectOffering.edp_code,
            subject_alias.subject_name_abbreviated,
            subject_alias.subject_full_name,
            faculty_alias.first_name,
            faculty_alias.last_name,
            SubjectOffering.room,
        )
        if search_filter is not None:
            filters.append(search_filter)
        result = await self._session.execute(
            select(
                SubjectOffering.id,
                SubjectOffering.edp_code,
                SubjectOffering.days,
                SubjectOffering.start_time,
                SubjectOffering.end_time,
                SubjectOffering.room,
                subject_alias.subject_name_abbreviated,
                subject_alias.subject_full_name,
                faculty_alias.first_name,
                faculty_alias.last_name,
                school_term_alias.semester,
                school_year_alias.year_start,
                school_year_alias.year_end,
            )
            .join(subject_alias, subject_alias.id == SubjectOffering.subject_id)
            .join(faculty_alias, faculty_alias.id == SubjectOffering.faculty_id)
            .join(
                school_term_alias,
                school_term_alias.id == SubjectOffering.school_term_id,
            )
            .join(
                school_year_alias,
                school_year_alias.id == school_term_alias.school_year_id,
            )
            .where(*filters)
            .order_by(
                school_year_alias.year_start.desc(),
                school_term_alias.id.desc(),
                SubjectOffering.edp_code.asc(),
            )
            .limit(limit)
        )
        return [
            EnrollmentSubjectOfferingOption(
                id=int(offering_id),
                edp_code=edp_code,
                course_code=course_code,
                descriptive_title=descriptive_title,
                instructor_name=_full_name(first_name, last_name) or f'User {offering_id}',
                academic_term_label=(
                    f'{year_start}-{year_end} · '
                    f'{semester.value if hasattr(semester, "value") else semester}'
                ),
                schedule_label=_format_schedule_label(
                    days=days,
                    start_time=start_time,
                    end_time=end_time,
                    room=room,
                ),
            )
            for (
                offering_id,
                edp_code,
                days,
                start_time,
                end_time,
                room,
                course_code,
                descriptive_title,
                first_name,
                last_name,
                semester,
                year_start,
                year_end,
            ) in result.all()
        ]

    async def list_subject_offering_subject_options(
        self,
        *,
        university_id: int | None,
        search_query: str = '',
        limit: int = 25,
    ) -> list[SubjectOfferingSubjectOption]:
        if university_id is None:
            return []
        statement = (
            select(Subject)
            .where(Subject.university_id == university_id, Subject.archived_at.is_(None))
            .order_by(Subject.subject_name_abbreviated.asc(), Subject.subject_full_name.asc())
        )
        search_filter = _build_tokenized_ilike_filter(
            search_query,
            Subject.subject_name_abbreviated,
            Subject.subject_full_name,
        )
        if search_filter is not None:
            statement = statement.where(search_filter)
        subjects_result = await self._session.execute(statement.limit(limit))
        return [
            SubjectOfferingSubjectOption(
                id=int(subject.id),
                course_code=subject.subject_name_abbreviated,
                descriptive_title=subject.subject_full_name,
            )
            for subject in subjects_result.scalars().all()
            if subject.archived_at is None
        ]

    async def list_subject_offering_faculty_options(
        self,
        *,
        university_id: int | None,
        search_query: str = '',
        limit: int = 25,
    ) -> list[SubjectOfferingFacultyOption]:
        if university_id is None:
            return []
        statement = (
            select(distinct(User.id), User.first_name, User.last_name)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.university_id == university_id,
                User.is_active.is_(True),
                Role.name.in_([RoleName.FACULTY.value, RoleName.DEPARTMENT_HEAD.value]),
            )
            .order_by(User.last_name.asc(), User.first_name.asc())
        )
        search_filter = _build_tokenized_ilike_filter(search_query, User.first_name, User.last_name)
        if search_filter is not None:
            statement = statement.where(search_filter)
        faculty_result = await self._session.execute(statement.limit(limit))
        return [
            SubjectOfferingFacultyOption(
                id=int(user_id),
                full_name=_full_name(first_name, last_name) or f'User {user_id}',
            )
            for user_id, first_name, last_name in faculty_result.all()
        ]

    def _serialize_enrollment(
        self,
        *,
        enrollment: Enrollment,
        student: User,
        offering: SubjectOffering,
        subject: Subject,
        faculty: User,
        school_term: SchoolTerm,
        school_year: SchoolYear,
        department_name: str | None,
        program_name: str | None,
    ) -> EnrollmentRead:
        semester_label = (
            school_term.semester.value
            if hasattr(school_term.semester, 'value')
            else str(school_term.semester)
        )
        return EnrollmentRead(
            id=int(enrollment.id),
            student_id=int(student.id),
            student_school_id=student.school_id or '',
            student_name=_full_name(student.first_name, student.last_name) or f'User {student.id}',
            department_name=department_name,
            program_name=program_name,
            subject_offering_id=int(offering.id),
            edp_code=offering.edp_code,
            course_code=subject.subject_name_abbreviated,
            descriptive_title=subject.subject_full_name,
            instructor_name=_full_name(faculty.first_name, faculty.last_name)
            or f'User {faculty.id}',
            academic_term_label=(
                f'{school_year.year_start}-{school_year.year_end} · {semester_label}'
            ),
            schedule_label=_format_schedule_label(
                days=offering.days,
                start_time=offering.start_time,
                end_time=offering.end_time,
                room=offering.room,
            ),
            archived_at=(
                enrollment.archived_at.isoformat() if enrollment.archived_at is not None else None
            ),
        )

    def _serialize_enrollment_listing(self, *, listing: EnrollmentListing) -> EnrollmentRead:
        return EnrollmentRead(
            id=int(listing.enrollment_id),
            student_id=int(listing.student_id),
            student_school_id=listing.student_school_id,
            student_name=listing.student_name,
            department_name=listing.department_name,
            program_name=listing.program_name,
            subject_offering_id=int(listing.subject_offering_id),
            edp_code=listing.edp_code,
            course_code=listing.course_code,
            descriptive_title=listing.descriptive_title,
            instructor_name=listing.instructor_name,
            academic_term_label=listing.academic_term_label,
            schedule_label=listing.schedule_label,
            archived_at=listing.archived_at.isoformat()
            if listing.archived_at is not None
            else None,
        )

    async def _load_enrollment_term_summary(
        self,
        *,
        university_id: int,
        school_term_id: int,
    ) -> EnrollmentTermSummary:
        result = await self._session.execute(
            select(EnrollmentTermSummaryProjection)
            .where(
                EnrollmentTermSummaryProjection.university_id == university_id,
                EnrollmentTermSummaryProjection.school_term_id == school_term_id,
            )
            .limit(1)
        )
        row = result.scalar_one_or_none()
        if row is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='ENROLLMENT_TERM_NOT_FOUND',
                message='Enrollment term not found.',
            )
        return self._serialize_enrollment_term_summary(row=row)

    def _serialize_enrollment_term_summary(self, *, row) -> EnrollmentTermSummary:
        is_current_term = bool(row.school_year_is_active) and int(row.school_year_end) >= now().year
        return EnrollmentTermSummary(
            school_term_id=int(row.school_term_id),
            academic_term_label=row.academic_term_label,
            term_state='current' if is_current_term else 'historical',
            record_count=int(row.record_count or 0),
            student_count=int(row.student_count or 0),
            subject_offering_count=int(row.subject_offering_count or 0),
            active_record_count=int(row.active_record_count or 0),
            archived_record_count=int(row.archived_record_count or 0),
            last_record_added_at=row.last_record_added_at.isoformat()
            if row.last_record_added_at is not None
            else None,
            last_record_updated_at=row.last_record_updated_at.isoformat()
            if row.last_record_updated_at is not None
            else None,
        )

    async def _ensure_enrollment_student(
        self,
        *,
        university_id: int,
        student_id: int,
    ) -> User:
        student = await self._session.scalar(
            select(User)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.id == student_id,
                User.university_id == university_id,
                User.is_active.is_(True),
                User.status == UserStatus.ACTIVE.value,
                Role.name == RoleName.STUDENT.value,
            )
        )
        if student is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='ENROLLMENT_STUDENT_INVALID',
                message='Select a valid active student.',
            )
        return student

    async def _ensure_enrollment_subject_offering(
        self,
        *,
        university_id: int,
        subject_offering_id: int,
    ) -> SubjectOffering:
        offering = await self._load_subject_offering(
            university_id=university_id,
            offering_id=subject_offering_id,
        )
        if offering.archived_at is not None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='ENROLLMENT_SUBJECT_OFFERING_INVALID',
                message='Select an active subject offering.',
            )
        subject = await self._load_subject(
            university_id=university_id, subject_id=offering.subject_id
        )
        if subject.archived_at is not None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='ENROLLMENT_SUBJECT_OFFERING_INVALID',
                message='The selected subject offering is linked to an archived subject.',
            )
        return offering

    async def _load_enrollment_by_pair(
        self,
        *,
        university_id: int,
        student_id: int,
        subject_offering_id: int,
        exclude_enrollment_id: int | None = None,
        active_only: bool = False,
    ) -> Enrollment | None:
        statement = select(Enrollment).where(
            Enrollment.university_id == university_id,
            Enrollment.student_id == student_id,
            Enrollment.subject_offering_id == subject_offering_id,
        )
        if exclude_enrollment_id is not None:
            statement = statement.where(Enrollment.id != exclude_enrollment_id)
        if active_only:
            statement = statement.where(Enrollment.archived_at.is_(None))
        return await self._session.scalar(statement.limit(1))

    async def _load_enrollment(
        self,
        *,
        university_id: int,
        enrollment_id: int,
        include_archived: bool = False,
    ) -> Enrollment:
        statement = select(Enrollment).where(
            Enrollment.id == enrollment_id,
            Enrollment.university_id == university_id,
        )
        if not include_archived:
            statement = statement.where(Enrollment.archived_at.is_(None))
        enrollment = await self._session.scalar(statement)
        if enrollment is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='ENROLLMENT_NOT_FOUND',
                message='Enrollment not found.',
            )
        return enrollment

    async def _serialize_enrollment_from_model(self, *, enrollment: Enrollment) -> EnrollmentRead:
        listing = await self._session.scalar(
            select(EnrollmentListing).where(EnrollmentListing.enrollment_id == enrollment.id)
        )
        if listing is None:
            await EnrollmentListingSyncService(self._session).refresh_enrollment_ids(
                enrollment_ids=[int(enrollment.id)]
            )
            await self._session.flush()
            listing = await self._session.scalar(
                select(EnrollmentListing).where(EnrollmentListing.enrollment_id == enrollment.id)
            )
        if listing is None:
            raise UniversitySetupServiceError(
                status_code=500,
                code='ENROLLMENT_LISTING_SYNC_FAILED',
                message='Enrollment listing is unavailable. Try again.',
            )
        return self._serialize_enrollment_listing(listing=listing)

    async def create_enrollment(
        self,
        *,
        university_id: int,
        payload: EnrollmentCreateRequest,
    ) -> EnrollmentRead:
        student = await self._ensure_enrollment_student(
            university_id=university_id,
            student_id=payload.student_id,
        )
        offering = await self._ensure_enrollment_subject_offering(
            university_id=university_id,
            subject_offering_id=payload.subject_offering_id,
        )
        existing = await self._load_enrollment_by_pair(
            university_id=university_id,
            student_id=student.id,
            subject_offering_id=offering.id,
        )
        if existing is not None:
            if existing.archived_at is not None:
                existing.archived_at = None
                existing.archived_by_user_id = None
                await EnrollmentListingSyncService(self._session).refresh_enrollment_ids(
                    enrollment_ids=[int(existing.id)]
                )
                await self._session.commit()
                return await self.get_enrollment(
                    university_id=university_id, enrollment_id=existing.id
                )
            raise UniversitySetupServiceError(
                status_code=409,
                code='ENROLLMENT_CONFLICT',
                message='This student is already enrolled in the selected subject offering.',
            )

        enrollment = Enrollment(
            university_id=university_id,
            student_id=student.id,
            subject_offering_id=offering.id,
        )
        self._session.add(enrollment)
        await self._session.flush()
        await EnrollmentListingSyncService(self._session).refresh_enrollment_ids(
            enrollment_ids=[int(enrollment.id)]
        )
        await self._commit_with_conflict_handling(entity='enrollment')
        return await self.get_enrollment(university_id=university_id, enrollment_id=enrollment.id)

    async def get_enrollment(self, *, university_id: int, enrollment_id: int) -> EnrollmentRead:
        enrollment = await self._load_enrollment(
            university_id=university_id, enrollment_id=enrollment_id
        )
        return await self._serialize_enrollment_from_model(enrollment=enrollment)

    async def update_enrollment(
        self,
        *,
        university_id: int,
        enrollment_id: int,
        payload: EnrollmentUpdateRequest,
    ) -> EnrollmentRead:
        enrollment = await self._load_enrollment(
            university_id=university_id, enrollment_id=enrollment_id
        )
        student = await self._ensure_enrollment_student(
            university_id=university_id,
            student_id=payload.student_id,
        )
        offering = await self._ensure_enrollment_subject_offering(
            university_id=university_id,
            subject_offering_id=payload.subject_offering_id,
        )
        existing = await self._load_enrollment_by_pair(
            university_id=university_id,
            student_id=student.id,
            subject_offering_id=offering.id,
            exclude_enrollment_id=enrollment.id,
        )
        if existing is not None:
            raise UniversitySetupServiceError(
                status_code=409,
                code='ENROLLMENT_CONFLICT',
                message='This student is already enrolled in the selected subject offering.',
            )

        enrollment.student_id = student.id
        enrollment.subject_offering_id = offering.id
        await EnrollmentListingSyncService(self._session).refresh_enrollment_ids(
            enrollment_ids=[int(enrollment.id)]
        )
        await self._commit_with_conflict_handling(entity='enrollment')
        return await self.get_enrollment(university_id=university_id, enrollment_id=enrollment.id)

    async def archive_enrollment(
        self,
        *,
        university_id: int,
        enrollment_id: int,
        actor_user_id: int | None,
    ) -> None:
        enrollment = await self._load_enrollment(
            university_id=university_id, enrollment_id=enrollment_id
        )
        if enrollment.archived_at is None:
            enrollment.archived_at = ensure_timezone(now())
            enrollment.archived_by_user_id = actor_user_id
            await EnrollmentListingSyncService(self._session).refresh_enrollment_ids(
                enrollment_ids=[int(enrollment.id)]
            )
            await self._session.commit()

    async def archive_closed_term_enrollments(
        self,
        *,
        university_id: int,
        school_term_id: int,
        actor_user_id: int | None,
    ) -> EnrollmentClosedTermArchiveResponse:
        current_year = now().year
        term_row = (
            await self._session.execute(
                select(
                    SchoolTerm.id,
                    SchoolYear.year_start,
                    SchoolYear.year_end,
                    SchoolTerm.semester,
                )
                .join(SchoolYear, SchoolYear.id == SchoolTerm.school_year_id)
                .where(
                    SchoolTerm.id == school_term_id,
                    SchoolTerm.university_id == university_id,
                )
                .limit(1)
            )
        ).one_or_none()
        if term_row is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='ENROLLMENT_ARCHIVE_TERM_NOT_FOUND',
                message='Academic term not found.',
            )

        year_start = int(term_row[1])
        year_end = int(term_row[2])
        semester = term_row[3]
        semester_label = semester.value if hasattr(semester, 'value') else str(semester)
        academic_term_label = f'{year_start}-{year_end} · {semester_label}'
        if year_end >= current_year:
            raise UniversitySetupServiceError(
                status_code=400,
                code='ENROLLMENT_ARCHIVE_TERM_NOT_CLOSED',
                message='Only closed academic terms can be archived.',
            )

        enrollment_ids = [
            int(enrollment_id)
            for enrollment_id in (
                await self._session.scalars(
                    select(EnrollmentListing.enrollment_id).where(
                        EnrollmentListing.university_id == university_id,
                        EnrollmentListing.school_term_id == school_term_id,
                        EnrollmentListing.archived_at.is_(None),
                        EnrollmentListing.school_year_end < current_year,
                    )
                )
            ).all()
        ]
        if enrollment_ids:
            archived_at = ensure_timezone(now())
            await self._session.execute(
                update(Enrollment)
                .where(
                    Enrollment.university_id == university_id,
                    Enrollment.id.in_(enrollment_ids),
                    Enrollment.archived_at.is_(None),
                )
                .values(
                    archived_at=archived_at,
                    archived_by_user_id=actor_user_id,
                )
            )
            await EnrollmentListingSyncService(self._session).refresh_enrollment_ids(
                enrollment_ids=enrollment_ids
            )
        await self._session.commit()
        return EnrollmentClosedTermArchiveResponse(
            school_term_id=school_term_id,
            academic_term_label=academic_term_label,
            archived_enrollment_count=len(enrollment_ids),
        )

    async def restore_enrollment(self, *, university_id: int, enrollment_id: int) -> EnrollmentRead:
        enrollment = await self._load_enrollment(
            university_id=university_id,
            enrollment_id=enrollment_id,
            include_archived=True,
        )
        duplicate = await self._load_enrollment_by_pair(
            university_id=university_id,
            student_id=enrollment.student_id,
            subject_offering_id=enrollment.subject_offering_id,
            exclude_enrollment_id=enrollment.id,
            active_only=True,
        )
        if duplicate is not None:
            raise UniversitySetupServiceError(
                status_code=409,
                code='ENROLLMENT_RESTORE_CONFLICT',
                message='Another active enrollment already uses this student and subject offering.',
            )
        enrollment.archived_at = None
        enrollment.archived_by_user_id = None
        await EnrollmentListingSyncService(self._session).refresh_enrollment_ids(
            enrollment_ids=[int(enrollment.id)]
        )
        await self._session.commit()
        return await self.get_enrollment(university_id=university_id, enrollment_id=enrollment.id)

    async def list_historical_evaluation_archives(
        self,
        *,
        university_id: int | None,
        search_query: str = '',
        academic_year_filter: str = 'all',
        semester_filter: str = 'all',
        page: int = 1,
        page_size: int = 25,
    ) -> HistoricalEvaluationArchiveGroupsResponse:
        if university_id is None:
            return HistoricalEvaluationArchiveGroupsResponse(
                groups=[],
                academic_year_options=[],
                semester_options=[],
                pagination=_build_pagination(page=1, page_size=page_size, total_items=0),
            )

        filters = [HistoricalEvaluationArchive.university_id == university_id]
        if academic_year_filter != 'all':
            filters.append(HistoricalEvaluationArchive.academic_year_label == academic_year_filter)
        if semester_filter != 'all':
            filters.append(HistoricalEvaluationArchive.semester_label == semester_filter)
        normalized_query = search_query.strip()
        if normalized_query:
            pattern = f'%{normalized_query}%'
            filters.append(
                or_(
                    HistoricalEvaluationArchive.academic_year_label.ilike(pattern),
                    HistoricalEvaluationArchive.semester_label.ilike(pattern),
                    HistoricalEvaluationArchive.source_label.ilike(pattern),
                    HistoricalEvaluationArchive.template_name_snapshot.ilike(pattern),
                    HistoricalEvaluationArchive.major_department_label.ilike(pattern),
                )
            )
        result = await self._session.execute(
            select(HistoricalEvaluationArchive)
            .where(*filters)
            .order_by(
                HistoricalEvaluationArchive.created_at.desc(),
                HistoricalEvaluationArchive.id.desc(),
            )
        )
        archives = result.scalars().all()
        grouped_archives: dict[tuple[str, str], list[HistoricalEvaluationArchive]] = {}
        for archive in archives:
            grouped_archives.setdefault(
                (archive.academic_year_label, archive.semester_label),
                [],
            ).append(archive)
        groups = [
            self._serialize_historical_archive_group(group_archives)
            for group_archives in grouped_archives.values()
        ]
        groups.sort(
            key=lambda item: (
                item.latest_created_at,
                item.academic_year_label,
                item.semester_label,
            ),
            reverse=True,
        )
        pagination = _build_pagination(page=page, page_size=page_size, total_items=len(groups))
        academic_year_rows = (
            (
                await self._session.execute(
                    select(distinct(HistoricalEvaluationArchive.academic_year_label))
                    .where(HistoricalEvaluationArchive.university_id == university_id)
                    .order_by(HistoricalEvaluationArchive.academic_year_label.desc())
                )
            )
            .scalars()
            .all()
        )
        semester_rows = (
            (
                await self._session.execute(
                    select(distinct(HistoricalEvaluationArchive.semester_label)).where(
                        HistoricalEvaluationArchive.university_id == university_id
                    )
                )
            )
            .scalars()
            .all()
        )
        start = (pagination.page - 1) * pagination.page_size
        end = start + pagination.page_size
        return HistoricalEvaluationArchiveGroupsResponse(
            groups=groups[start:end],
            academic_year_options=[str(value) for value in academic_year_rows if value],
            semester_options=sorted(
                [str(value) for value in semester_rows if value],
                key=_historical_semester_sort_key,
            ),
            pagination=pagination,
        )

    def _serialize_historical_archive_group(
        self,
        archives: list[HistoricalEvaluationArchive],
    ) -> HistoricalEvaluationArchiveGroupRead:
        latest_created_at = max(archive.created_at for archive in archives)
        import_mode_order = {'students_only': 0, 'separate': 1, 'shared': 2}
        evaluator_source_order = {'student': 0, 'department_head': 1}
        import_modes = sorted(
            {archive.import_mode.value for archive in archives if archive.import_mode is not None},
            key=lambda value: (import_mode_order.get(value, 99), value),
        )
        evaluator_sources = sorted(
            {
                archive.evaluator_source.value
                for archive in archives
                if archive.evaluator_source is not None
            },
            key=lambda value: (evaluator_source_order.get(value, 99), value),
        )
        return HistoricalEvaluationArchiveGroupRead(
            academic_year_label=archives[0].academic_year_label,
            semester_label=archives[0].semester_label,
            archive_count=len(archives),
            row_count=sum(int(archive.row_count or 0) for archive in archives),
            warning_count=sum(int(archive.warning_count or 0) for archive in archives),
            error_count=sum(int(archive.error_count or 0) for archive in archives),
            latest_created_at=latest_created_at.isoformat(),
            major_department_labels=_sorted_distinct_strings(
                archive.major_department_label for archive in archives
            ),
            import_modes=import_modes,
            evaluator_sources=evaluator_sources,
            template_names=_sorted_distinct_strings(
                archive.template_name_snapshot for archive in archives
            ),
            download_available=any(bool(archive.row_count) for archive in archives),
        )

    async def download_historical_evaluations_import_template(
        self,
        *,
        university_id: int | None,
        template_id: int,
        template_version_number: int,
    ) -> tuple[bytes, str]:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )

        template, _, template_context = await self._load_historical_template_context(
            university_id=university_id,
            template_id=template_id,
            template_version_number=template_version_number,
        )

        output = StringIO()
        writer = csv.writer(output, lineterminator='\n')
        writer.writerow(_historical_import_template_headers(template_context))

        slug = re.sub(r'[^a-z0-9]+', '-', template.name.lower()).strip('-') or 'template'
        filename = f'historical-evaluations-import-template-{slug}-v{template_version_number}.csv'
        return output.getvalue().encode('utf-8'), filename

    async def analyze_historical_evaluations_import(
        self,
        *,
        university_id: int | None,
        created_by_user_id: int | None,
        metadata: HistoricalEvaluationsImportMetadata,
        file: UploadFile,
        request_id: str | None = None,
    ) -> HistoricalEvaluationsImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )

        try:
            staged_upload = await stage_import_upload(
                file=file,
                import_kind='historical-evaluations',
            )
        except UniversitySetupImportFileError as exc:
            raise UniversitySetupServiceError(
                status_code=exc.status_code,
                code=exc.code,
                message=exc.message,
            ) from exc

        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.create_session(
            university_id=university_id,
            created_by_user_id=created_by_user_id,
            import_type=UniversitySetupImportType.HISTORICAL_EVALUATIONS,
            staged_upload=staged_upload,
            metadata=metadata.model_dump(mode='json'),
        )

        from app.jobs.university_setup_imports import (
            queue_import_analysis_job,
            queue_import_cleanup_job,
        )

        import_session.cleanup_job_id = queue_import_cleanup_job(
            session_id=import_session.id,
            when=import_session.expires_at,
            request_id=request_id,
        )
        import_session.analyze_job_id = queue_import_analysis_job(
            session_id=import_session.id,
            request_id=request_id,
        )
        await self._session.commit()
        await self._session.refresh(import_session)
        return await self._serialize_historical_import_session(import_session)

    async def apply_historical_evaluations_import(
        self,
        *,
        university_id: int | None,
        payload: HistoricalEvaluationsImportApplyRequest,
        request_id: str | None = None,
    ) -> HistoricalEvaluationsImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )

        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.HISTORICAL_EVALUATIONS,
            session_id=payload.session_id,
        )
        if import_session is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            raise UniversitySetupServiceError(
                status_code=410,
                code='IMPORT_SESSION_EXPIRED',
                message='Import session has expired. Upload the file again.',
            )
        if import_session.status not in RETRYABLE_APPLY_STATUSES:
            raise UniversitySetupServiceError(
                status_code=409,
                code='IMPORT_SESSION_NOT_READY',
                message='This import session is not ready to apply.',
            )
        metadata_json = dict(import_session.metadata_json or {})
        potential_duplicate_mode = payload.potential_duplicate_mode
        if import_session.duplicate_summary_json:
            if potential_duplicate_mode is None and payload.duplicate_warnings_acknowledged:
                potential_duplicate_mode = 'keep'
            if potential_duplicate_mode is None:
                raise UniversitySetupServiceError(
                    status_code=400,
                    code='HISTORICAL_DUPLICATE_ACKNOWLEDGMENT_REQUIRED',
                    message=(
                        'Choose how to handle potential duplicate rows before importing this file.'
                    ),
                )
            metadata_json['potential_duplicate_mode'] = potential_duplicate_mode
        else:
            metadata_json.pop('potential_duplicate_mode', None)
        metadata_json['taxonomy_mappings'] = [
            item.model_dump(mode='json') for item in payload.taxonomy_mappings
        ]
        metadata_json['taxonomy_mapping_summaries'] = (
            _apply_historical_taxonomy_mapping_selection_summaries(
                summaries=metadata_json.get('taxonomy_mapping_summaries') or [],
                mappings=payload.taxonomy_mappings,
            )
        )
        metadata_json['row_resolutions'] = [
            item.model_dump(mode='json') for item in payload.row_resolutions
        ]
        import_session.metadata_json = metadata_json

        from app.jobs.university_setup_imports import queue_import_apply_job

        import_session.status = UniversitySetupImportStatus.APPLY_QUEUED
        import_session.last_error_code = None
        import_session.last_error_message = None
        import_session.apply_job_id = queue_import_apply_job(
            session_id=import_session.id,
            request_id=request_id,
        )
        await self._session.commit()
        await self._session.refresh(import_session)
        return await self._serialize_historical_import_session(import_session)

    async def revalidate_historical_evaluations_import(
        self,
        *,
        university_id: int | None,
        payload: HistoricalEvaluationsImportRevalidateRequest,
    ) -> HistoricalEvaluationsImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )

        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.HISTORICAL_EVALUATIONS,
            session_id=payload.session_id,
        )
        if import_session is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            raise UniversitySetupServiceError(
                status_code=410,
                code='IMPORT_SESSION_EXPIRED',
                message='Import session has expired. Upload the file again.',
            )
        if import_session.status in {
            UniversitySetupImportStatus.ANALYSIS_QUEUED,
            UniversitySetupImportStatus.ANALYZING,
            UniversitySetupImportStatus.APPLY_QUEUED,
            UniversitySetupImportStatus.APPLYING,
            UniversitySetupImportStatus.COMPLETED,
        }:
            raise UniversitySetupServiceError(
                status_code=409,
                code='IMPORT_SESSION_NOT_REVALIDATABLE',
                message='This import session cannot be revalidated right now.',
            )

        rows = await self._load_historical_import_rows(session_id=import_session.id)
        if not rows:
            raise UniversitySetupServiceError(
                status_code=409,
                code='IMPORT_SESSION_ROWS_UNAVAILABLE',
                message='This historical import no longer has staged rows to review.',
            )

        metadata_payload = HistoricalEvaluationsImportMetadata.model_validate(
            import_session.metadata_json or {}
        )
        metadata, _, _ = await self._resolve_historical_import_context(
            university_id=import_session.university_id,
            metadata=metadata_payload,
        )
        taxonomy_context = await self._load_historical_taxonomy_option_context(
            university_id=import_session.university_id
        )
        validation = await self._validate_historical_evaluation_import_rows(
            university_id=import_session.university_id,
            metadata=metadata,
            rows=rows,
            global_errors=[],
            taxonomy_context=taxonomy_context,
            taxonomy_mappings=payload.taxonomy_mappings,
            row_resolutions=payload.row_resolutions,
        )
        duplicate_archive_id = await self._mark_historical_duplicate_archive_validation_error(
            university_id=import_session.university_id,
            metadata=metadata,
            rows=rows,
            validation=validation,
        )

        await session_service.replace_rows(
            session_id=import_session.id,
            rows=[_historical_preview_to_import_row_record(row) for row in validation.rows],
        )
        import_session.rows_detected = validation.rows_detected
        import_session.valid_rows = validation.valid_rows
        import_session.warning_count = validation.warning_count
        import_session.error_count = validation.error_count
        import_session.global_errors_json = list(validation.global_errors)
        import_session.duplicate_summary_json = [
            item.model_dump(mode='json') for item in validation.duplicate_candidates
        ]

        metadata_json = dict(import_session.metadata_json or {})
        metadata_json['taxonomy_mappings'] = [
            item.model_dump(mode='json') for item in payload.taxonomy_mappings
        ]
        metadata_json['taxonomy_mapping_summaries'] = (
            _apply_historical_taxonomy_mapping_selection_summaries(
                summaries=metadata_json.get('taxonomy_mapping_summaries') or [],
                mappings=payload.taxonomy_mappings,
            )
        )
        metadata_json['row_resolutions'] = [
            item.model_dump(mode='json') for item in payload.row_resolutions
        ]
        if validation.duplicate_candidates:
            if payload.potential_duplicate_mode in {'keep', 'skip_later'}:
                metadata_json['potential_duplicate_mode'] = payload.potential_duplicate_mode
            else:
                metadata_json.pop('potential_duplicate_mode', None)
        else:
            metadata_json.pop('potential_duplicate_mode', None)
        import_session.metadata_json = metadata_json

        if validation.error_count > 0 or validation.global_errors:
            import_session.status = UniversitySetupImportStatus.ANALYSIS_FAILED
            import_session.last_error_code = (
                'HISTORICAL_ARCHIVE_DUPLICATE'
                if duplicate_archive_id is not None
                else 'IMPORT_VALIDATION_FAILED'
            )
            import_session.last_error_message = (
                'This historical evaluation file has already been imported.'
                if duplicate_archive_id is not None
                else 'Resolve all import errors before applying.'
            )
            import_session.completed_at = ensure_timezone(now())
        else:
            import_session.status = UniversitySetupImportStatus.READY_FOR_APPLY
            import_session.last_error_code = None
            import_session.last_error_message = None
            import_session.completed_at = None

        await self._session.commit()
        await self._session.refresh(import_session)
        return await self._serialize_historical_import_session(import_session)

    async def get_active_historical_import_session(
        self,
        *,
        university_id: int | None,
    ) -> HistoricalEvaluationsImportSessionLookupResponse:
        if university_id is None:
            return HistoricalEvaluationsImportSessionLookupResponse(session=None)
        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.get_active_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.HISTORICAL_EVALUATIONS,
        )
        return HistoricalEvaluationsImportSessionLookupResponse(
            session=(
                await self._serialize_historical_import_session(import_session)
                if import_session is not None
                else None
            )
        )

    async def get_historical_import_session(
        self,
        *,
        university_id: int | None,
        session_id: int,
    ) -> HistoricalEvaluationsImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.HISTORICAL_EVALUATIONS,
            session_id=session_id,
        )
        if import_session is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        return await self._serialize_historical_import_session(import_session)

    async def discard_historical_import_session(
        self,
        *,
        university_id: int | None,
        session_id: int,
    ) -> int:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        return await self._discard_import_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.HISTORICAL_EVALUATIONS,
            session_id=session_id,
        )

    async def list_import_sessions_overview(
        self,
        *,
        university_id: int | None,
        import_type: str,
        status: str,
        search_query: str,
        page: int,
        page_size: int,
    ) -> UniversitySetupImportOverviewResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        if import_type not in {
            'all',
            'departments_programs',
            'subjects',
            'subject_offerings',
            'enrollments',
            'users',
            'historical_evaluations',
        }:
            raise UniversitySetupServiceError(
                status_code=400,
                code='IMPORT_TYPE_INVALID',
                message='Invalid import type filter.',
            )
        if status not in {
            'all',
            'in_progress',
            'ready_for_review',
            'failed',
            'completed',
        }:
            raise UniversitySetupServiceError(
                status_code=400,
                code='IMPORT_STATUS_INVALID',
                message='Invalid import status filter.',
            )
        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        items, pagination, summary = await session_service.list_overview_page(
            university_id=university_id,
            page=page,
            page_size=page_size,
            import_type_filter=import_type,  # type: ignore[arg-type]
            status_filter=status,  # type: ignore[arg-type]
            search_query=search_query,
        )
        return UniversitySetupImportOverviewResponse(
            items=items,
            pagination=pagination,
            summary=summary,
        )

    async def get_setup_readiness(
        self,
        *,
        university_id: int | None,
    ) -> UniversitySetupReadinessResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        cached = await self._get_setup_readiness_cache(university_id=university_id)
        if cached is not None:
            return cached

        department_count = int(
            await self._session.scalar(
                select(func.count(Department.id)).where(Department.university_id == university_id)
            )
            or 0
        )
        program_count = int(
            await self._session.scalar(
                select(func.count(Program.id)).where(Program.university_id == university_id)
            )
            or 0
        )
        subject_count = int(
            await self._session.scalar(
                select(func.count(Subject.id)).where(Subject.university_id == university_id)
            )
            or 0
        )
        faculty_count = int(
            await self._session.scalar(
                select(func.count(distinct(User.id)))
                .select_from(User)
                .join(UserRole, UserRole.user_id == User.id)
                .join(Role, Role.id == UserRole.role_id)
                .where(
                    User.university_id == university_id,
                    User.is_active.is_(True),
                    Role.name == RoleName.FACULTY.value,
                )
            )
            or 0
        )
        setup_user_count = int(
            await self._session.scalar(
                select(func.count(distinct(User.id)))
                .select_from(User)
                .join(UserRole, UserRole.user_id == User.id)
                .join(Role, Role.id == UserRole.role_id)
                .where(
                    User.university_id == university_id,
                    User.is_active.is_(True),
                    Role.name.in_(
                        [
                            RoleName.STUDENT.value,
                            RoleName.FACULTY.value,
                            RoleName.DEPARTMENT_HEAD.value,
                        ]
                    ),
                )
            )
            or 0
        )
        student_count = int(
            await self._session.scalar(
                select(func.count(distinct(User.id)))
                .select_from(User)
                .join(UserRole, UserRole.user_id == User.id)
                .join(Role, Role.id == UserRole.role_id)
                .where(
                    User.university_id == university_id,
                    User.is_active.is_(True),
                    Role.name == RoleName.STUDENT.value,
                )
            )
            or 0
        )
        offering_count = int(
            await self._session.scalar(
                select(func.count(SubjectOffering.id)).where(
                    SubjectOffering.university_id == university_id
                )
            )
            or 0
        )
        student_template_count = int(
            await self._session.scalar(
                select(func.count(EvaluationTemplate.id)).where(
                    EvaluationTemplate.university_id == university_id,
                    EvaluationTemplate.intended_evaluator == IntendedEvaluator.STUDENT,
                )
            )
            or 0
        )
        department_head_template_count = int(
            await self._session.scalar(
                select(func.count(EvaluationTemplate.id)).where(
                    EvaluationTemplate.university_id == university_id,
                    EvaluationTemplate.intended_evaluator == IntendedEvaluator.DEPARTMENT_HEAD,
                )
            )
            or 0
        )
        shared_template_count = int(
            await self._session.scalar(
                select(func.count(EvaluationTemplate.id)).where(
                    EvaluationTemplate.university_id == university_id,
                    EvaluationTemplate.intended_evaluator == IntendedEvaluator.SHARED,
                )
            )
            or 0
        )
        historical_mode_count = (
            int(student_template_count > 0)
            + int(student_template_count > 0 and department_head_template_count > 0)
            + int(shared_template_count > 0)
        )
        items = [
            UniversitySetupReadinessStatus(
                view='university_setup_departments_programs',
                title='Departments & Programs',
                status='ready',
                action_label='Manage structure',
                action_view='university_setup_departments_programs',
                message=(
                    'Programs stay attached to departments, while departments can exist '
                    'without programs.'
                ),
                count=department_count,
            ),
            UniversitySetupReadinessStatus(
                view='university_setup_subjects',
                title='Subjects',
                status='recommended' if subject_count == 0 else 'ready',
                action_label='Manage subjects',
                action_view='university_setup_subjects',
                message='Create subjects before loading offerings that reference course codes.',
                count=subject_count,
            ),
            UniversitySetupReadinessStatus(
                view='university_setup_users',
                title='Users',
                status='recommended' if setup_user_count == 0 else 'ready',
                action_label='Manage users',
                action_view='university_setup_users',
                message=(
                    'Load active faculty, department heads, and students before dependent '
                    'offering or enrollment imports.'
                ),
                count=setup_user_count,
            ),
            UniversitySetupReadinessStatus(
                view='university_setup_subject_offerings',
                title='Subject Offerings',
                status='blocked' if subject_count == 0 or faculty_count == 0 else 'ready',
                action_label='Open prerequisites',
                action_view=(
                    'university_setup_subjects' if subject_count == 0 else 'university_setup_users'
                ),
                message=(
                    'Subject offerings need at least one subject and one active faculty user.'
                ),
                count=offering_count,
            ),
            UniversitySetupReadinessStatus(
                view='university_setup_enrollments',
                title='Enrollments',
                status='blocked' if student_count == 0 or offering_count == 0 else 'ready',
                action_label='Open prerequisites',
                action_view=(
                    'university_setup_users'
                    if student_count == 0
                    else 'university_setup_subject_offerings'
                ),
                message='Enrollment imports need active student users and subject offerings.',
                count=student_count,
            ),
            UniversitySetupReadinessStatus(
                view='university_setup_historical_data',
                title='Historical Evaluations',
                status='blocked' if historical_mode_count == 0 else 'ready',
                action_label='Open prerequisites',
                action_view='evaluation_form',
                message=(
                    'Historical imports require one shared template or one matching student '
                    'and department head template pair.'
                ),
                count=historical_mode_count,
            ),
        ]
        if department_count == 0 and program_count == 0:
            items[0] = items[0].model_copy(
                update={
                    'status': 'recommended',
                    'message': (
                        'Start with departments. Programs can be added later under a department.'
                    ),
                }
            )
        response = UniversitySetupReadinessResponse(items=items)
        await self._set_setup_readiness_cache(university_id=university_id, payload=response)
        return response

    async def _create_import_session(
        self,
        *,
        university_id: int,
        created_by_user_id: int | None,
        import_type: UniversitySetupImportType,
        import_kind: str,
        file: UploadFile,
        request_id: str | None = None,
        metadata: dict[str, object] | None = None,
    ) -> UniversitySetupImportSession:
        try:
            staged_upload = await stage_import_upload(file=file, import_kind=import_kind)
        except UniversitySetupImportFileError as exc:
            raise UniversitySetupServiceError(
                status_code=exc.status_code,
                code=exc.code,
                message=exc.message,
            ) from exc

        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.create_session(
            university_id=university_id,
            created_by_user_id=created_by_user_id,
            import_type=import_type,
            staged_upload=staged_upload,
            metadata=metadata,
        )

        from app.jobs.university_setup_imports import (
            queue_import_analysis_job,
            queue_import_cleanup_job,
        )

        import_session.cleanup_job_id = queue_import_cleanup_job(
            session_id=import_session.id,
            when=import_session.expires_at,
            request_id=request_id,
        )
        import_session.analyze_job_id = queue_import_analysis_job(
            session_id=import_session.id,
            request_id=request_id,
        )
        await self._session.commit()
        await self._session.refresh(import_session)
        return import_session

    async def _queue_import_apply(
        self,
        *,
        university_id: int,
        import_type: UniversitySetupImportType,
        session_id: int,
        request_id: str | None = None,
        metadata_updates: dict[str, object] | None = None,
    ) -> UniversitySetupImportSession:
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=import_type,
            session_id=session_id,
        )
        if import_session is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            raise UniversitySetupServiceError(
                status_code=410,
                code='IMPORT_SESSION_EXPIRED',
                message='Import session has expired. Upload the file again.',
            )
        if import_session.status not in RETRYABLE_APPLY_STATUSES:
            raise UniversitySetupServiceError(
                status_code=409,
                code='IMPORT_SESSION_NOT_READY',
                message='This import session is not ready to apply.',
            )

        from app.jobs.university_setup_imports import queue_import_apply_job

        metadata = dict(import_session.metadata_json or {})
        if metadata_updates:
            metadata.update(metadata_updates)
        import_session.metadata_json = metadata
        import_session.status = UniversitySetupImportStatus.APPLY_QUEUED
        import_session.last_error_code = None
        import_session.last_error_message = None
        import_session.apply_job_id = queue_import_apply_job(
            session_id=import_session.id,
            request_id=request_id,
        )
        await self._session.commit()
        await self._session.refresh(import_session)
        return import_session

    async def _get_import_session_checked(
        self,
        *,
        university_id: int,
        import_type: UniversitySetupImportType,
        session_id: int,
    ) -> UniversitySetupImportSession:
        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=import_type,
            session_id=session_id,
        )
        if import_session is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        return import_session

    async def _discard_import_session(
        self,
        *,
        university_id: int,
        import_type: UniversitySetupImportType,
        session_id: int,
    ) -> int:
        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=import_type,
            session_id=session_id,
        )
        if import_session is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        if import_session.status not in DISCARDABLE_IMPORT_STATUSES:
            raise UniversitySetupServiceError(
                status_code=409,
                code='IMPORT_SESSION_NOT_DISCARDABLE',
                message='Only ready-to-review or failed import sessions can be discarded.',
            )
        discarded_session_id = import_session.id
        await session_service.discard_session(session=import_session)
        await self._session.commit()
        return discarded_session_id

    async def analyze_departments_programs_import_async(
        self,
        *,
        university_id: int | None,
        created_by_user_id: int | None,
        file: UploadFile,
        request_id: str | None = None,
    ) -> DepartmentsProgramsImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        import_session = await self._create_import_session(
            university_id=university_id,
            created_by_user_id=created_by_user_id,
            import_type=UniversitySetupImportType.DEPARTMENTS_PROGRAMS,
            import_kind='departments-programs',
            file=file,
            request_id=request_id,
        )
        return await self._serialize_departments_programs_import_session(import_session)

    async def apply_departments_programs_import_async(
        self,
        *,
        university_id: int | None,
        payload: DepartmentsProgramsImportApplyRequest,
        request_id: str | None = None,
    ) -> DepartmentsProgramsImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        import_session = await self._queue_import_apply(
            university_id=university_id,
            import_type=UniversitySetupImportType.DEPARTMENTS_PROGRAMS,
            session_id=payload.session_id,
            request_id=request_id,
            metadata_updates={'duplicate_mode': payload.duplicate_mode},
        )
        return await self._serialize_departments_programs_import_session(import_session)

    async def get_active_departments_programs_import_session(
        self,
        *,
        university_id: int | None,
    ) -> DepartmentsProgramsImportSessionLookupResponse:
        if university_id is None:
            return DepartmentsProgramsImportSessionLookupResponse(session=None)
        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.get_active_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.DEPARTMENTS_PROGRAMS,
        )
        return DepartmentsProgramsImportSessionLookupResponse(
            session=(
                await self._serialize_departments_programs_import_session(import_session)
                if import_session is not None
                else None
            )
        )

    async def get_departments_programs_import_session(
        self,
        *,
        university_id: int | None,
        session_id: int,
    ) -> DepartmentsProgramsImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        import_session = await self._get_import_session_checked(
            university_id=university_id,
            import_type=UniversitySetupImportType.DEPARTMENTS_PROGRAMS,
            session_id=session_id,
        )
        return await self._serialize_departments_programs_import_session(import_session)

    async def discard_departments_programs_import_session(
        self,
        *,
        university_id: int | None,
        session_id: int,
    ) -> int:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        return await self._discard_import_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.DEPARTMENTS_PROGRAMS,
            session_id=session_id,
        )

    async def list_departments_programs_import_session_rows(
        self,
        *,
        university_id: int | None,
        session_id: int,
        page: int,
        page_size: int,
        status_filter: ImportReviewFilter,
        row_type_filter: str = 'all',
    ) -> DepartmentsProgramsImportSessionRowsResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        import_session = await self._get_import_session_checked(
            university_id=university_id,
            import_type=UniversitySetupImportType.DEPARTMENTS_PROGRAMS,
            session_id=session_id,
        )
        del import_session
        rows, pagination = await self._list_departments_programs_rows_page(
            session_id=session_id,
            page=page,
            page_size=page_size,
            status_filter=status_filter,
            row_type_filter=row_type_filter,
        )
        return DepartmentsProgramsImportSessionRowsResponse(rows=rows, pagination=pagination)

    async def analyze_subjects_import_async(
        self,
        *,
        university_id: int | None,
        created_by_user_id: int | None,
        file: UploadFile,
        request_id: str | None = None,
    ) -> SubjectsImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        import_session = await self._create_import_session(
            university_id=university_id,
            created_by_user_id=created_by_user_id,
            import_type=UniversitySetupImportType.SUBJECTS,
            import_kind='subjects',
            file=file,
            request_id=request_id,
        )
        return await self._serialize_subjects_import_session(import_session)

    async def apply_subjects_import_async(
        self,
        *,
        university_id: int | None,
        payload: SubjectsImportApplyRequest,
        request_id: str | None = None,
    ) -> SubjectsImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        import_session = await self._queue_import_apply(
            university_id=university_id,
            import_type=UniversitySetupImportType.SUBJECTS,
            session_id=payload.session_id,
            request_id=request_id,
            metadata_updates={'duplicate_mode': payload.duplicate_mode},
        )
        return await self._serialize_subjects_import_session(import_session)

    async def get_active_subjects_import_session(
        self,
        *,
        university_id: int | None,
    ) -> SubjectsImportSessionLookupResponse:
        if university_id is None:
            return SubjectsImportSessionLookupResponse(session=None)
        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.get_active_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.SUBJECTS,
        )
        return SubjectsImportSessionLookupResponse(
            session=(
                await self._serialize_subjects_import_session(import_session)
                if import_session is not None
                else None
            )
        )

    async def get_subjects_import_session(
        self,
        *,
        university_id: int | None,
        session_id: int,
    ) -> SubjectsImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        import_session = await self._get_import_session_checked(
            university_id=university_id,
            import_type=UniversitySetupImportType.SUBJECTS,
            session_id=session_id,
        )
        return await self._serialize_subjects_import_session(import_session)

    async def discard_subjects_import_session(
        self,
        *,
        university_id: int | None,
        session_id: int,
    ) -> int:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        return await self._discard_import_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.SUBJECTS,
            session_id=session_id,
        )

    async def list_subjects_import_session_rows(
        self,
        *,
        university_id: int | None,
        session_id: int,
        page: int,
        page_size: int,
        status_filter: ImportReviewFilter,
    ) -> SubjectsImportSessionRowsResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.SUBJECTS,
            session_id=session_id,
        )
        if import_session is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        rows, pagination = await session_service.list_rows_page(
            session_id=session_id,
            page=page,
            page_size=page_size,
            status_filter=status_filter,
        )
        return SubjectsImportSessionRowsResponse(
            rows=[SubjectsImportRowPreview.model_validate(row.payload_json) for row in rows],
            pagination=pagination,
        )

    async def analyze_subject_offerings_import_async(
        self,
        *,
        university_id: int | None,
        created_by_user_id: int | None,
        file: UploadFile,
        request_id: str | None = None,
    ) -> SubjectOfferingsImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        import_session = await self._create_import_session(
            university_id=university_id,
            created_by_user_id=created_by_user_id,
            import_type=UniversitySetupImportType.SUBJECT_OFFERINGS,
            import_kind='subject-offerings',
            file=file,
            request_id=request_id,
        )
        return await self._serialize_subject_offerings_import_session(import_session)

    async def apply_subject_offerings_import_async(
        self,
        *,
        university_id: int | None,
        payload: SubjectOfferingsImportApplyRequest,
        request_id: str | None = None,
    ) -> SubjectOfferingsImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        import_session = await self._queue_import_apply(
            university_id=university_id,
            import_type=UniversitySetupImportType.SUBJECT_OFFERINGS,
            session_id=payload.session_id,
            request_id=request_id,
            metadata_updates={
                'duplicate_mode': payload.duplicate_mode,
                'instructor_conflict_mode': payload.instructor_conflict_mode,
            },
        )
        return await self._serialize_subject_offerings_import_session(import_session)

    async def get_active_subject_offerings_import_session(
        self,
        *,
        university_id: int | None,
    ) -> SubjectOfferingsImportSessionLookupResponse:
        if university_id is None:
            return SubjectOfferingsImportSessionLookupResponse(session=None)
        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.get_active_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.SUBJECT_OFFERINGS,
        )
        return SubjectOfferingsImportSessionLookupResponse(
            session=(
                await self._serialize_subject_offerings_import_session(import_session)
                if import_session is not None
                else None
            )
        )

    async def get_subject_offerings_import_session(
        self,
        *,
        university_id: int | None,
        session_id: int,
    ) -> SubjectOfferingsImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        import_session = await self._get_import_session_checked(
            university_id=university_id,
            import_type=UniversitySetupImportType.SUBJECT_OFFERINGS,
            session_id=session_id,
        )
        return await self._serialize_subject_offerings_import_session(import_session)

    async def discard_subject_offerings_import_session(
        self,
        *,
        university_id: int | None,
        session_id: int,
    ) -> int:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        return await self._discard_import_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.SUBJECT_OFFERINGS,
            session_id=session_id,
        )

    async def list_subject_offerings_import_session_rows(
        self,
        *,
        university_id: int | None,
        session_id: int,
        page: int,
        page_size: int,
        status_filter: ImportReviewFilter,
    ) -> SubjectOfferingsImportSessionRowsResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.SUBJECT_OFFERINGS,
            session_id=session_id,
        )
        if import_session is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        rows, pagination = await session_service.list_rows_page(
            session_id=session_id,
            page=page,
            page_size=page_size,
            status_filter=status_filter,
        )
        return SubjectOfferingsImportSessionRowsResponse(
            rows=[
                SubjectOfferingsImportRowPreview.model_validate(row.payload_json) for row in rows
            ],
            pagination=pagination,
        )

    async def analyze_enrollment_import_async(
        self,
        *,
        university_id: int | None,
        created_by_user_id: int | None,
        file: UploadFile,
        request_id: str | None = None,
    ) -> EnrollmentImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        import_session = await self._create_import_session(
            university_id=university_id,
            created_by_user_id=created_by_user_id,
            import_type=UniversitySetupImportType.ENROLLMENTS,
            import_kind='enrollments',
            file=file,
            request_id=request_id,
        )
        return await self._serialize_enrollment_import_session(import_session)

    async def apply_enrollment_import_async(
        self,
        *,
        university_id: int | None,
        payload: EnrollmentImportApplyRequest,
        request_id: str | None = None,
    ) -> EnrollmentImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        import_session = await self._queue_import_apply(
            university_id=university_id,
            import_type=UniversitySetupImportType.ENROLLMENTS,
            session_id=payload.session_id,
            request_id=request_id,
        )
        return await self._serialize_enrollment_import_session(import_session)

    async def get_active_enrollment_import_session(
        self,
        *,
        university_id: int | None,
    ) -> EnrollmentImportSessionLookupResponse:
        if university_id is None:
            return EnrollmentImportSessionLookupResponse(session=None)
        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.get_active_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.ENROLLMENTS,
        )
        return EnrollmentImportSessionLookupResponse(
            session=(
                await self._serialize_enrollment_import_session(import_session)
                if import_session is not None
                else None
            )
        )

    async def get_enrollment_import_session(
        self,
        *,
        university_id: int | None,
        session_id: int,
    ) -> EnrollmentImportSessionResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        import_session = await self._get_import_session_checked(
            university_id=university_id,
            import_type=UniversitySetupImportType.ENROLLMENTS,
            session_id=session_id,
        )
        return await self._serialize_enrollment_import_session(import_session)

    async def discard_enrollment_import_session(
        self,
        *,
        university_id: int | None,
        session_id: int,
    ) -> int:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        return await self._discard_import_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.ENROLLMENTS,
            session_id=session_id,
        )

    async def list_enrollment_import_session_rows(
        self,
        *,
        university_id: int | None,
        session_id: int,
        page: int,
        page_size: int,
        status_filter: ImportReviewFilter,
    ) -> EnrollmentImportSessionRowsResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.ENROLLMENTS,
            session_id=session_id,
        )
        if import_session is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        rows, pagination = await session_service.list_rows_page(
            session_id=session_id,
            page=page,
            page_size=page_size,
            status_filter=status_filter,
        )
        return EnrollmentImportSessionRowsResponse(
            rows=[EnrollmentImportRowPreview.model_validate(row.payload_json) for row in rows],
            pagination=pagination,
        )

    async def list_historical_import_session_rows(
        self,
        *,
        university_id: int | None,
        session_id: int,
        page: int,
        page_size: int,
        status_filter: ImportReviewFilter,
    ) -> HistoricalEvaluationsImportSessionRowsResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.HISTORICAL_EVALUATIONS,
            session_id=session_id,
        )
        if import_session is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        rows, pagination = await session_service.list_rows_page(
            session_id=session_id,
            page=page,
            page_size=page_size,
            status_filter=status_filter,
        )
        return HistoricalEvaluationsImportSessionRowsResponse(
            rows=[
                HistoricalEvaluationsImportRowPreview.model_validate(row.payload_json)
                for row in rows
            ],
            pagination=pagination,
        )

    async def run_historical_import_analysis_session(
        self,
        *,
        session_id: int,
        request_id: str | None = None,
    ) -> dict[str, object]:
        del request_id
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type != UniversitySetupImportType.HISTORICAL_EVALUATIONS:
            return {'session_id': session_id, 'action': 'skipped_wrong_type'}
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            return {'session_id': session_id, 'action': 'expired'}

        try:
            import_session.status = UniversitySetupImportStatus.ANALYZING
            await self._session.commit()

            metadata_json = dict(import_session.metadata_json or {})
            metadata_payload = HistoricalEvaluationsImportMetadata.model_validate(metadata_json)
            rows, global_errors = _parse_historical_evaluations_import_staged_file(
                file_path=Path(import_session.source_file_path or ''),
                filename=import_session.source_filename,
            )
            taxonomy_context = await self._load_historical_taxonomy_option_context(
                university_id=import_session.university_id
            )
            metadata_json['taxonomy_mapping_summaries'] = [
                item.model_dump(mode='json')
                for item in await self._load_historical_taxonomy_mapping_summaries(
                    university_id=import_session.university_id,
                    rows=rows,
                )
            ]
            metadata_json['department_resolution_options'] = [
                HistoricalTaxonomyMappingOption(
                    id=candidate_id,
                    label=(
                        f'{candidate_label} ({candidate_code})'
                        if candidate_code is not None and candidate_code.strip()
                        else candidate_label
                    ),
                ).model_dump(mode='json')
                for (
                    candidate_id,
                    candidate_label,
                    candidate_code,
                    _major_department_id,
                ) in taxonomy_context.departments
            ]
            metadata_json['major_department_resolution_options'] = [
                HistoricalTaxonomyMappingOption(
                    id=candidate_id,
                    label=(
                        f'{candidate_label} ({candidate_code})'
                        if candidate_code is not None and candidate_code.strip()
                        else candidate_label
                    ),
                ).model_dump(mode='json')
                for (
                    candidate_id,
                    candidate_label,
                    candidate_code,
                ) in taxonomy_context.major_departments
            ]
            import_session.metadata_json = metadata_json
            metadata_payload = HistoricalEvaluationsImportMetadata.model_validate(metadata_json)
            try:
                internal_metadata, _, _ = await self._resolve_historical_import_context(
                    university_id=import_session.university_id,
                    metadata=metadata_payload,
                )
            except UniversitySetupServiceError as exc:
                global_errors = [*global_errors, exc.message]
                internal_metadata = None

            duplicate_archive_id: int | None = None
            if internal_metadata is None:
                validation = _HistoricalEvaluationImportValidationResult(
                    rows=[],
                    duplicate_candidates=[],
                    global_errors=global_errors,
                    rows_detected=len(rows),
                    valid_rows=0,
                    warning_count=0,
                    error_count=len(global_errors),
                )
            else:
                validation = await self._validate_historical_evaluation_import_rows(
                    university_id=import_session.university_id,
                    metadata=internal_metadata,
                    rows=rows,
                    global_errors=global_errors,
                    taxonomy_context=taxonomy_context,
                )
                duplicate_archive_id = (
                    await self._mark_historical_duplicate_archive_validation_error(
                        university_id=import_session.university_id,
                        metadata=internal_metadata,
                        rows=rows,
                        validation=validation,
                    )
                )

            await session_service.replace_rows(
                session_id=import_session.id,
                rows=[_historical_preview_to_import_row_record(row) for row in validation.rows],
            )
            import_session.rows_detected = validation.rows_detected
            import_session.valid_rows = validation.valid_rows
            import_session.warning_count = validation.warning_count
            import_session.error_count = validation.error_count
            import_session.global_errors_json = list(validation.global_errors)
            import_session.duplicate_summary_json = [
                item.model_dump(mode='json') for item in validation.duplicate_candidates
            ]
            if validation.duplicate_candidates:
                metadata_json = dict(import_session.metadata_json or {})
                existing_duplicate_mode = metadata_json.get('potential_duplicate_mode')
                if existing_duplicate_mode in {'keep', 'skip_later'}:
                    metadata_json['potential_duplicate_mode'] = existing_duplicate_mode
                import_session.metadata_json = metadata_json
            else:
                metadata_json = dict(import_session.metadata_json or {})
                metadata_json.pop('potential_duplicate_mode', None)
                import_session.metadata_json = metadata_json
            if validation.error_count > 0 or validation.global_errors:
                import_session.status = UniversitySetupImportStatus.ANALYSIS_FAILED
                import_session.last_error_code = (
                    'HISTORICAL_ARCHIVE_DUPLICATE'
                    if duplicate_archive_id is not None
                    else 'IMPORT_VALIDATION_FAILED'
                )
                import_session.last_error_message = (
                    'This historical evaluation file has already been imported.'
                    if duplicate_archive_id is not None
                    else 'Resolve all import errors before applying.'
                )
                import_session.completed_at = ensure_timezone(now())
                await create_import_outcome_notification(
                    self._session,
                    import_session=import_session,
                )
            else:
                import_session.status = UniversitySetupImportStatus.READY_FOR_APPLY
                import_session.last_error_code = None
                import_session.last_error_message = None
            await session_service.delete_staged_file(session=import_session)
            await self._session.commit()
            return {
                'session_id': session_id,
                'action': 'analyzed',
                'status': import_session.status.value,
            }
        except UniversitySetupServiceError as exc:
            await self._session.rollback()
            await self._fail_historical_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.ANALYSIS_FAILED,
                code=exc.code,
                message=exc.message,
                clear_rows=True,
            )
            return {
                'session_id': session_id,
                'action': 'failed',
                'status': UniversitySetupImportStatus.ANALYSIS_FAILED.value,
            }
        except Exception as exc:
            await self._session.rollback()
            await self._fail_historical_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.ANALYSIS_FAILED,
                code='IMPORT_ANALYSIS_FAILED',
                message='Unable to analyze the historical import file.',
                clear_rows=True,
            )
            raise exc

    async def run_historical_import_apply_session(
        self,
        *,
        session_id: int,
        request_id: str | None = None,
    ) -> dict[str, object]:
        del request_id
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type != UniversitySetupImportType.HISTORICAL_EVALUATIONS:
            return {'session_id': session_id, 'action': 'skipped_wrong_type'}
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            return {'session_id': session_id, 'action': 'expired'}

        try:
            import_session.status = UniversitySetupImportStatus.APPLYING
            await self._session.commit()

            metadata_payload = HistoricalEvaluationsImportMetadata.model_validate(
                import_session.metadata_json or {}
            )
            rows = await self._load_historical_import_rows(session_id=import_session.id)
            taxonomy_context = await self._load_historical_taxonomy_option_context(
                university_id=import_session.university_id
            )
            (
                metadata,
                template,
                template_version,
            ) = await self._resolve_historical_import_context(
                university_id=import_session.university_id,
                metadata=metadata_payload,
            )
            validation = await self._validate_historical_evaluation_import_rows(
                university_id=import_session.university_id,
                metadata=metadata,
                rows=rows,
                global_errors=[],
                taxonomy_context=taxonomy_context,
                taxonomy_mappings=[
                    HistoricalTaxonomyMappingInput.model_validate(item)
                    for item in (
                        (import_session.metadata_json or {}).get('taxonomy_mappings') or []
                    )
                ],
                row_resolutions=[
                    HistoricalImportRowResolutionInput.model_validate(item)
                    for item in ((import_session.metadata_json or {}).get('row_resolutions') or [])
                ],
            )
            duplicate_archive_id = await self._mark_historical_duplicate_archive_validation_error(
                university_id=import_session.university_id,
                metadata=metadata,
                rows=rows,
                validation=validation,
            )
            await session_service.replace_rows(
                session_id=import_session.id,
                rows=[_historical_preview_to_import_row_record(row) for row in validation.rows],
            )
            import_session.rows_detected = validation.rows_detected
            import_session.valid_rows = validation.valid_rows
            import_session.warning_count = validation.warning_count
            import_session.error_count = validation.error_count
            import_session.global_errors_json = list(validation.global_errors)
            import_session.duplicate_summary_json = [
                item.model_dump(mode='json') for item in validation.duplicate_candidates
            ]
            metadata_json = dict(import_session.metadata_json or {})
            if validation.duplicate_candidates:
                selected_duplicate_mode = metadata_json.get('potential_duplicate_mode')
                if selected_duplicate_mode not in {'keep', 'skip_later'}:
                    import_session.status = UniversitySetupImportStatus.APPLY_FAILED
                    import_session.last_error_code = 'HISTORICAL_DUPLICATE_ACKNOWLEDGMENT_REQUIRED'
                    import_session.last_error_message = (
                        'Choose how to handle potential duplicate rows before importing the file.'
                    )
                    import_session.completed_at = ensure_timezone(now())
                    await create_import_outcome_notification(
                        self._session,
                        import_session=import_session,
                    )
                    await self._session.commit()
                    return {
                        'session_id': session_id,
                        'action': 'validation_failed',
                        'status': import_session.status.value,
                    }
            else:
                metadata_json.pop('potential_duplicate_mode', None)
                import_session.metadata_json = metadata_json
            if validation.error_count > 0 or validation.global_errors:
                import_session.status = UniversitySetupImportStatus.APPLY_FAILED
                import_session.last_error_code = (
                    'HISTORICAL_ARCHIVE_DUPLICATE'
                    if duplicate_archive_id is not None
                    else 'IMPORT_VALIDATION_FAILED'
                )
                import_session.last_error_message = (
                    'This historical evaluation file has already been imported.'
                    if duplicate_archive_id is not None
                    else 'Resolve all import errors before applying the file.'
                )
                import_session.completed_at = ensure_timezone(now())
                await create_import_outcome_notification(
                    self._session,
                    import_session=import_session,
                )
                await self._session.commit()
                return {
                    'session_id': session_id,
                    'action': 'validation_failed',
                    'status': import_session.status.value,
                }

            summary = await self._apply_historical_import_rows(
                university_id=import_session.university_id,
                created_by_user_id=import_session.created_by_user_id,
                metadata=metadata,
                template=template,
                template_version=template_version,
                rows=rows,
                validation=validation,
                potential_duplicate_mode=(
                    metadata_json.get('potential_duplicate_mode')
                    if metadata_json.get('potential_duplicate_mode') in {'keep', 'skip_later'}
                    else 'keep'
                ),
                taxonomy_mappings=[
                    HistoricalTaxonomyMappingInput.model_validate(item)
                    for item in (
                        (import_session.metadata_json or {}).get('taxonomy_mappings') or []
                    )
                ],
                row_resolutions=[
                    HistoricalImportRowResolutionInput.model_validate(item)
                    for item in ((import_session.metadata_json or {}).get('row_resolutions') or [])
                ],
            )
            import_session.result_summary_json = summary.model_dump(mode='json')
            import_session.status = UniversitySetupImportStatus.COMPLETED
            import_session.last_error_code = None
            import_session.last_error_message = None
            import_session.global_errors_json = []
            import_session.completed_at = ensure_timezone(now())
            await session_service.clear_rows(session_id=import_session.id)
            await create_import_outcome_notification(self._session, import_session=import_session)
            await self._session.commit()
            return {
                'session_id': session_id,
                'action': 'applied',
                'status': import_session.status.value,
            }
        except UniversitySetupServiceError as exc:
            await self._session.rollback()
            await self._fail_historical_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.APPLY_FAILED,
                code=exc.code,
                message=exc.message,
                clear_rows=False,
            )
            return {
                'session_id': session_id,
                'action': 'failed',
                'status': UniversitySetupImportStatus.APPLY_FAILED.value,
            }
        except Exception as exc:
            await self._session.rollback()
            await self._fail_historical_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.APPLY_FAILED,
                code='IMPORT_APPLY_FAILED',
                message='Unable to apply the historical import.',
                clear_rows=False,
            )
            raise exc

    async def _fail_historical_import_session(
        self,
        *,
        session_id: int,
        status: UniversitySetupImportStatus,
        code: str,
        message: str,
        clear_rows: bool,
    ) -> None:
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return
        import_session.status = status
        import_session.last_error_code = code
        import_session.last_error_message = message
        import_session.global_errors_json = [message]
        import_session.error_count = max(1, import_session.error_count)
        import_session.completed_at = ensure_timezone(now())
        await session_service.delete_staged_file(session=import_session)
        if clear_rows:
            await session_service.clear_rows(session_id=session_id)
        await create_import_outcome_notification(self._session, import_session=import_session)
        await self._session.commit()

    async def _load_historical_import_rows(
        self,
        *,
        session_id: int,
    ) -> list[_HistoricalEvaluationImportRow]:
        result = await self._session.execute(
            select(UniversitySetupImportRow)
            .where(UniversitySetupImportRow.session_id == session_id)
            .order_by(UniversitySetupImportRow.row_number.asc())
        )
        return [
            _historical_import_row_from_payload(row.payload_json) for row in result.scalars().all()
        ]

    async def _find_duplicate_historical_archive_id(
        self,
        *,
        university_id: int,
        metadata: _HistoricalEvaluationImportMetadata,
        rows: list[_HistoricalEvaluationImportRow],
    ) -> int | None:
        archive_fingerprint = _historical_archive_fingerprint(metadata=metadata, rows=rows)
        return await self._session.scalar(
            select(HistoricalEvaluationArchive.id).where(
                HistoricalEvaluationArchive.university_id == university_id,
                HistoricalEvaluationArchive.archive_fingerprint == archive_fingerprint,
            )
        )

    async def _mark_historical_duplicate_archive_validation_error(
        self,
        *,
        university_id: int,
        metadata: _HistoricalEvaluationImportMetadata,
        rows: list[_HistoricalEvaluationImportRow],
        validation: _HistoricalEvaluationImportValidationResult,
    ) -> int | None:
        duplicate_archive_id = await self._find_duplicate_historical_archive_id(
            university_id=university_id,
            metadata=metadata,
            rows=rows,
        )
        if duplicate_archive_id is None:
            return None

        message = 'This historical evaluation file has already been imported.'
        if message not in validation.global_errors:
            validation.global_errors.append(message)
            validation.error_count += 1
        return duplicate_archive_id

    async def _apply_historical_import_rows(
        self,
        *,
        university_id: int,
        created_by_user_id: int | None,
        metadata: _HistoricalEvaluationImportMetadata,
        template: EvaluationTemplate,
        template_version: EvaluationTemplateVersion | None,
        rows: list[_HistoricalEvaluationImportRow],
        validation: _HistoricalEvaluationImportValidationResult,
        potential_duplicate_mode: Literal['keep', 'skip_later'],
        taxonomy_mappings: list[HistoricalTaxonomyMappingInput],
        row_resolutions: list[HistoricalImportRowResolutionInput],
    ) -> HistoricalEvaluationsImportApplyResponse:
        skipped_duplicate_rows = (
            {item.row_number for item in validation.duplicate_candidates}
            if potential_duplicate_mode == 'skip_later'
            else set()
        )
        rows_to_import = [row for row in rows if row.row_number not in skipped_duplicate_rows]
        taxonomy_context = await self._load_historical_taxonomy_option_context(
            university_id=university_id
        )
        taxonomy_mapping_lookup = _build_effective_historical_taxonomy_mapping_lookup(
            rows=rows,
            taxonomy_context=taxonomy_context,
            mappings=taxonomy_mappings,
        )
        row_resolution_lookup = _build_historical_row_resolution_lookup(row_resolutions)
        archive_fingerprint = _historical_archive_fingerprint(
            metadata=metadata,
            rows=rows,
        )
        duplicate_archive_id = await self._session.scalar(
            select(HistoricalEvaluationArchive.id).where(
                HistoricalEvaluationArchive.university_id == university_id,
                HistoricalEvaluationArchive.archive_fingerprint == archive_fingerprint,
            )
        )
        if duplicate_archive_id is not None:
            raise UniversitySetupServiceError(
                status_code=409,
                code='HISTORICAL_ARCHIVE_DUPLICATE',
                message='This historical evaluation file has already been imported.',
            )

        archive = HistoricalEvaluationArchive(
            university_id=university_id,
            source_kind=HistoricalEvaluationSourceKind.IMPORTED_FILE,
            source_label=metadata.source_label,
            major_department_id=metadata.major_department_id,
            major_department_label=metadata.major_department_label,
            academic_year_label=metadata.academic_year_label,
            semester_label=metadata.semester_label,
            group_id=metadata.group_id,
            import_mode=metadata.import_mode,
            evaluator_source=metadata.evaluator_source,
            archive_fingerprint=archive_fingerprint,
            template_id=template.id,
            template_version_id=template_version.id if template_version is not None else None,
            template_version_number=metadata.template_version_number,
            template_name_snapshot=template.name,
            source_period_id=None,
            created_by_user_id=created_by_user_id,
            row_count=validation.rows_detected,
            warning_count=validation.warning_count,
            error_count=0,
        )
        self._session.add(archive)
        await self._session.flush()

        preview_by_row = {preview.row_number: preview for preview in validation.rows}
        offering_summaries = await self._load_subject_offerings_by_edp_code(
            university_id=university_id
        )
        offering_summaries_by_historical_edp = (
            await self._load_subject_offerings_by_term_historical_edp_code(
                university_id=university_id
            )
        )
        open_questions_by_order = {
            question.response_order: question
            for question in metadata.template_context.open_questions
        }
        records_created = 0
        sections_created = 0
        batch_size = settings.university_setup_import_batch_size

        for start in range(0, len(rows_to_import), batch_size):
            batch = rows_to_import[start : start + batch_size]
            record_models: list[HistoricalEvaluationRecord] = []
            for row in batch:
                preview = preview_by_row[row.row_number]
                offering_summary = (
                    offering_summaries.get(_normalized_key(row.subject_offering_edp_code))
                    if row.subject_offering_edp_code is not None
                    else None
                )
                if offering_summary is None and row.subject_offering_edp_code is not None:
                    offering_summary = offering_summaries_by_historical_edp.get(
                        (
                            _normalized_key(metadata.academic_year_label) or '',
                            _normalized_key(metadata.semester_label) or '',
                            _normalized_key(row.subject_offering_edp_code) or '',
                        )
                    )
                resolved_taxonomy = _resolve_historical_row_taxonomy(
                    row=row,
                    row_resolution_lookup=row_resolution_lookup,
                    taxonomy_mapping_lookup=taxonomy_mapping_lookup,
                    taxonomy_context=taxonomy_context,
                )
                resolved_taxonomy.resolved_major_department_id = metadata.major_department_id
                resolved_taxonomy.resolved_major_department_label = metadata.major_department_label
                resolved_taxonomy.major_department_resolution_status = (
                    HistoricalTaxonomyResolutionStatus.CONFIRMED
                )
                record_models.append(
                    HistoricalEvaluationRecord(
                        archive_id=archive.id,
                        source_row_number=row.row_number,
                        student_school_id=row.student_school_id,
                        student_first_name=row.student_first_name,
                        student_last_name=row.student_last_name,
                        faculty_school_id=row.faculty_school_id,
                        faculty_first_name=row.faculty_first_name,
                        faculty_last_name=row.faculty_last_name,
                        subject_offering_edp_code=row.subject_offering_edp_code,
                        subject_title=row.subject_title,
                        subject_sub_type=row.subject_sub_type,
                        major_department_label=row.major_department_label,
                        department_label=row.department_label,
                        program_label=row.program_label,
                        resolved_major_department_label=(
                            resolved_taxonomy.resolved_major_department_label
                        ),
                        resolved_department_label=resolved_taxonomy.resolved_department_label,
                        major_department_resolution_status=(
                            resolved_taxonomy.major_department_resolution_status
                        ),
                        department_resolution_status=(
                            resolved_taxonomy.department_resolution_status
                        ),
                        major_department_id=resolved_taxonomy.resolved_major_department_id,
                        department_id=resolved_taxonomy.resolved_department_id,
                        program_id=taxonomy_mapping_lookup.get(
                            ('program', _normalized_key(row.program_label) or '')
                        ),
                        class_section_label=row.class_section_label,
                        active_term_label=row.active_term_label,
                        registered_on=row.registered_on,
                        raw_row_json=_historical_row_to_raw_json(row),
                        student_user_id=preview.matched_student_id,
                        faculty_user_id=preview.matched_faculty_id,
                        subject_id=(
                            offering_summary.offering.subject_id if offering_summary else None
                        ),
                        subject_offering_id=preview.matched_subject_offering_id,
                        source_submission_id=None,
                    )
                )
            self._session.add_all(record_models)
            await self._session.flush()
            records_created += len(record_models)

            section_models: list[HistoricalEvaluationSection] = []
            open_response_models: list[HistoricalEvaluationOpenResponse] = []
            for row, record in zip(batch, record_models, strict=True):
                for section in row.sections:
                    section_models.append(
                        HistoricalEvaluationSection(
                            record_id=record.id,
                            section_number=section.section_number,
                            rating_values_csv=section.rating_values_csv,
                            section_score=section.section_score,
                        )
                    )
                for response in row.open_responses:
                    normalized_response = _normalize_historical_optional(response.response_text)
                    if normalized_response is None:
                        continue
                    question = open_questions_by_order.get(response.response_order)
                    open_response_models.append(
                        HistoricalEvaluationOpenResponse(
                            record_id=record.id,
                            response_order=response.response_order,
                            response_text=normalized_response,
                            question_prompt_snapshot=(
                                question.prompt if question is not None else None
                            ),
                            template_question_id=(
                                question.template_question_id if question is not None else None
                            ),
                        )
                    )
            sections_created += len(section_models)
            self._session.add_all(section_models)
            self._session.add_all(open_response_models)

        timeframe_service = EvaluationAnalysisTimeframeService(
            session=self._session,
            settings=get_settings(),
        )
        run_service = EvaluationAnalysisRunService(
            session=self._session,
            settings=get_settings(),
        )
        await timeframe_service.get_or_create_for_archive(archive=archive)
        run_creation = await run_service.ensure_pending_run_for_archive(archive=archive)
        await self._session.commit()

        try:
            queue_analysis_run_job(run_id=run_creation.run.id, request_id=None)
        except Exception:
            await mark_analysis_run_enqueue_failure(
                run_id=run_creation.run.id,
                error=RuntimeError('Failed to queue historical analysis run.'),
                session=self._session,
            )
            raise

        return HistoricalEvaluationsImportApplyResponse(
            archive_id=int(archive.id),
            rows_detected=validation.rows_detected,
            valid_rows=validation.valid_rows,
            warning_count=validation.warning_count,
            error_count=0,
            records_created=records_created,
            sections_created=sections_created,
        )

    async def _serialize_historical_import_session(
        self,
        import_session: UniversitySetupImportSession,
    ) -> HistoricalEvaluationsImportSessionResponse:
        metadata_payload = import_session.metadata_json or {}
        metadata = HistoricalEvaluationsImportMetadata.model_validate(metadata_payload)
        duplicate_candidates = [
            HistoricalEvaluationsImportDuplicateCandidate.model_validate(item)
            for item in (import_session.duplicate_summary_json or [])
        ]
        taxonomy_mapping_summaries = [
            HistoricalTaxonomyMappingSummary.model_validate(item)
            for item in (metadata_payload.get('taxonomy_mapping_summaries') or [])
            if isinstance(item, dict)
        ]
        row_resolutions = [
            HistoricalImportRowResolutionInput.model_validate(item)
            for item in (metadata_payload.get('row_resolutions') or [])
            if isinstance(item, dict)
        ]
        department_resolution_options = [
            HistoricalTaxonomyMappingOption.model_validate(item)
            for item in (metadata_payload.get('department_resolution_options') or [])
            if isinstance(item, dict)
        ]
        major_department_resolution_options = [
            HistoricalTaxonomyMappingOption.model_validate(item)
            for item in (metadata_payload.get('major_department_resolution_options') or [])
            if isinstance(item, dict)
        ]
        result = (
            HistoricalEvaluationsImportApplyResponse.model_validate(
                import_session.result_summary_json
            )
            if import_session.result_summary_json
            else None
        )
        major_department_label = getattr(metadata, 'major_department_label', None)
        if (
            major_department_label is None
            and getattr(metadata, 'major_department_id', None) is not None
        ):
            major_department = await self._session.get(
                MajorDepartment, metadata.major_department_id
            )
            if major_department is not None:
                major_department_label = major_department.name

        return HistoricalEvaluationsImportSessionResponse(
            session_id=import_session.id,
            status=import_session.status.value,
            source_filename=import_session.source_filename,
            rows_detected=import_session.rows_detected,
            valid_rows=import_session.valid_rows,
            warning_count=import_session.warning_count,
            error_count=import_session.error_count,
            global_errors=list(import_session.global_errors_json or []),
            last_error_code=import_session.last_error_code,
            last_error_message=import_session.last_error_message,
            has_staged_rows=_import_session_has_staged_rows(import_session),
            created_at=import_session.created_at.isoformat(),
            updated_at=import_session.updated_at.isoformat(),
            completed_at=(
                import_session.completed_at.isoformat()
                if import_session.completed_at is not None
                else None
            ),
            expires_at=import_session.expires_at.isoformat(),
            source_label=metadata.source_label,
            academic_year_label=metadata.academic_year_label,
            semester_label=metadata.semester_label,
            major_department_id=metadata.major_department_id,
            major_department_label=major_department_label or '',
            group_id=metadata.group_id,
            import_mode=metadata.import_mode,
            evaluator_source=metadata.evaluator_source,
            template_id=metadata.template_id,
            template_version_number=metadata.template_version_number,
            taxonomy_mappings=taxonomy_mapping_summaries,
            row_resolutions=row_resolutions,
            department_resolution_options=department_resolution_options,
            major_department_resolution_options=major_department_resolution_options,
            duplicate_candidates=duplicate_candidates,
            potential_duplicate_mode=(
                metadata_payload.get('potential_duplicate_mode')
                if metadata_payload.get('potential_duplicate_mode') in {'keep', 'skip_later'}
                else None
            ),
            result=result,
        )

    async def run_departments_programs_import_analysis_session(
        self,
        *,
        session_id: int,
        request_id: str | None = None,
    ) -> dict[str, object]:
        del request_id
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type != UniversitySetupImportType.DEPARTMENTS_PROGRAMS:
            return {'session_id': session_id, 'action': 'skipped_wrong_type'}
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            return {'session_id': session_id, 'action': 'expired'}
        try:
            import_session.status = UniversitySetupImportStatus.ANALYZING
            await self._session.commit()
            rows, global_errors = _parse_departments_programs_import_staged_file(
                file_path=Path(import_session.source_file_path or ''),
                filename=import_session.source_filename,
            )
            validation = await self._validate_departments_programs_import_rows(
                university_id=import_session.university_id,
                rows=rows,
                global_errors=global_errors,
            )
            await session_service.replace_rows(
                session_id=import_session.id,
                rows=[
                    _departments_programs_preview_to_import_row_record(row)
                    for row in validation.rows
                ],
            )
            import_session.rows_detected = validation.rows_detected
            import_session.valid_rows = validation.valid_rows
            import_session.warning_count = validation.warning_count
            import_session.error_count = validation.error_count
            import_session.global_errors_json = list(validation.global_errors)
            import_session.duplicate_summary_json = [
                item.model_dump(mode='json') for item in validation.duplicate_matches
            ]
            if validation.error_count > 0 or validation.global_errors:
                import_session.status = UniversitySetupImportStatus.ANALYSIS_FAILED
                import_session.last_error_code = 'IMPORT_VALIDATION_FAILED'
                import_session.last_error_message = 'Resolve all import errors before applying.'
                import_session.completed_at = ensure_timezone(now())
                await create_import_outcome_notification(
                    self._session, import_session=import_session
                )
            else:
                import_session.status = UniversitySetupImportStatus.READY_FOR_APPLY
                import_session.last_error_code = None
                import_session.last_error_message = None
            await session_service.delete_staged_file(session=import_session)
            await self._session.commit()
            return {
                'session_id': session_id,
                'action': 'analyzed',
                'status': import_session.status.value,
            }
        except Exception:
            await self._session.rollback()
            await self._fail_standard_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.ANALYSIS_FAILED,
                code='IMPORT_ANALYSIS_FAILED',
                message='Unable to analyze the departments and programs import.',
                clear_rows=True,
            )
            raise

    async def run_departments_programs_import_apply_session(
        self,
        *,
        session_id: int,
        request_id: str | None = None,
    ) -> dict[str, object]:
        del request_id
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type != UniversitySetupImportType.DEPARTMENTS_PROGRAMS:
            return {'session_id': session_id, 'action': 'skipped_wrong_type'}
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            return {'session_id': session_id, 'action': 'expired'}
        try:
            import_session.status = UniversitySetupImportStatus.APPLYING
            await self._session.commit()
            rows = await self._load_departments_programs_import_rows(session_id=import_session.id)
            duplicate_mode = str(
                (import_session.metadata_json or {}).get('duplicate_mode') or 'replace'
            )
            summary = await self.apply_departments_programs_import(
                university_id=import_session.university_id,
                payload=SimpleNamespace(rows=rows, duplicate_mode=duplicate_mode),
            )
            import_session.result_summary_json = summary.model_dump(mode='json')
            import_session.status = UniversitySetupImportStatus.COMPLETED
            import_session.last_error_code = None
            import_session.last_error_message = None
            import_session.global_errors_json = []
            import_session.error_count = 0
            import_session.completed_at = ensure_timezone(now())
            await session_service.clear_rows(session_id=import_session.id)
            await create_import_outcome_notification(self._session, import_session=import_session)
            await self._session.commit()
            return {
                'session_id': session_id,
                'action': 'applied',
                'status': import_session.status.value,
            }
        except UniversitySetupServiceError as exc:
            await self._session.rollback()
            await self._fail_standard_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.APPLY_FAILED,
                code=exc.code,
                message=exc.message,
                clear_rows=False,
            )
            return {
                'session_id': session_id,
                'action': 'failed',
                'status': UniversitySetupImportStatus.APPLY_FAILED.value,
            }
        except Exception:
            await self._session.rollback()
            await self._fail_standard_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.APPLY_FAILED,
                code='IMPORT_APPLY_FAILED',
                message='Unable to apply the departments and programs import.',
                clear_rows=False,
            )
            raise

    async def run_subjects_import_analysis_session(
        self,
        *,
        session_id: int,
        request_id: str | None = None,
    ) -> dict[str, object]:
        del request_id
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type != UniversitySetupImportType.SUBJECTS:
            return {'session_id': session_id, 'action': 'skipped_wrong_type'}
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            return {'session_id': session_id, 'action': 'expired'}
        try:
            import_session.status = UniversitySetupImportStatus.ANALYZING
            await self._session.commit()
            rows, global_errors = _parse_subjects_import_staged_file(
                file_path=Path(import_session.source_file_path or ''),
                filename=import_session.source_filename,
            )
            validation = await self._validate_subjects_import_rows(
                university_id=import_session.university_id,
                rows=rows,
                global_errors=global_errors,
            )
            await session_service.replace_rows(
                session_id=import_session.id,
                rows=[_subjects_preview_to_import_row_record(row) for row in validation.rows],
            )
            import_session.rows_detected = validation.rows_detected
            import_session.valid_rows = validation.valid_rows
            import_session.warning_count = validation.warning_count
            import_session.error_count = validation.error_count
            import_session.global_errors_json = list(validation.global_errors)
            import_session.duplicate_summary_json = [
                item.model_dump(mode='json') for item in validation.duplicate_matches
            ]
            if validation.error_count > 0 or validation.global_errors:
                import_session.status = UniversitySetupImportStatus.ANALYSIS_FAILED
                import_session.last_error_code = 'IMPORT_VALIDATION_FAILED'
                import_session.last_error_message = 'Resolve all import errors before applying.'
                import_session.completed_at = ensure_timezone(now())
                await create_import_outcome_notification(
                    self._session, import_session=import_session
                )
            else:
                import_session.status = UniversitySetupImportStatus.READY_FOR_APPLY
                import_session.last_error_code = None
                import_session.last_error_message = None
            await session_service.delete_staged_file(session=import_session)
            await self._session.commit()
            return {
                'session_id': session_id,
                'action': 'analyzed',
                'status': import_session.status.value,
            }
        except Exception:
            await self._session.rollback()
            await self._fail_standard_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.ANALYSIS_FAILED,
                code='IMPORT_ANALYSIS_FAILED',
                message='Unable to analyze the subjects import.',
                clear_rows=True,
            )
            raise

    async def run_subjects_import_apply_session(
        self,
        *,
        session_id: int,
        request_id: str | None = None,
    ) -> dict[str, object]:
        del request_id
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type != UniversitySetupImportType.SUBJECTS:
            return {'session_id': session_id, 'action': 'skipped_wrong_type'}
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            return {'session_id': session_id, 'action': 'expired'}
        try:
            import_session.status = UniversitySetupImportStatus.APPLYING
            await self._session.commit()
            rows = await self._load_subjects_import_rows(session_id=import_session.id)
            duplicate_mode = str(
                (import_session.metadata_json or {}).get('duplicate_mode') or 'replace'
            )
            summary = await self.apply_subjects_import(
                university_id=import_session.university_id,
                payload=SimpleNamespace(rows=rows, duplicate_mode=duplicate_mode),
            )
            import_session.result_summary_json = summary.model_dump(mode='json')
            import_session.status = UniversitySetupImportStatus.COMPLETED
            import_session.last_error_code = None
            import_session.last_error_message = None
            import_session.global_errors_json = []
            import_session.error_count = 0
            import_session.completed_at = ensure_timezone(now())
            await session_service.clear_rows(session_id=import_session.id)
            await create_import_outcome_notification(self._session, import_session=import_session)
            await self._session.commit()
            return {
                'session_id': session_id,
                'action': 'applied',
                'status': import_session.status.value,
            }
        except UniversitySetupServiceError as exc:
            await self._session.rollback()
            await self._fail_standard_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.APPLY_FAILED,
                code=exc.code,
                message=exc.message,
                clear_rows=False,
            )
            return {
                'session_id': session_id,
                'action': 'failed',
                'status': UniversitySetupImportStatus.APPLY_FAILED.value,
            }
        except Exception:
            await self._session.rollback()
            await self._fail_standard_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.APPLY_FAILED,
                code='IMPORT_APPLY_FAILED',
                message='Unable to apply the subjects import.',
                clear_rows=False,
            )
            raise

    async def run_subject_offerings_import_analysis_session(
        self,
        *,
        session_id: int,
        request_id: str | None = None,
    ) -> dict[str, object]:
        del request_id
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type != UniversitySetupImportType.SUBJECT_OFFERINGS:
            return {'session_id': session_id, 'action': 'skipped_wrong_type'}
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            return {'session_id': session_id, 'action': 'expired'}
        try:
            import_session.status = UniversitySetupImportStatus.ANALYZING
            await self._session.commit()
            rows, global_errors = _parse_subject_offerings_import_staged_file(
                file_path=Path(import_session.source_file_path or ''),
                filename=import_session.source_filename,
            )
            validation = await self._validate_subject_offerings_import_rows(
                university_id=import_session.university_id,
                rows=rows,
                global_errors=global_errors,
            )
            await session_service.replace_rows(
                session_id=import_session.id,
                rows=[
                    _subject_offerings_preview_to_import_row_record(row) for row in validation.rows
                ],
            )
            import_session.rows_detected = validation.rows_detected
            import_session.valid_rows = validation.valid_rows
            import_session.warning_count = validation.warning_count
            import_session.error_count = validation.error_count
            import_session.global_errors_json = list(validation.global_errors)
            import_session.duplicate_summary_json = [
                item.model_dump(mode='json') for item in validation.duplicate_matches
            ]
            metadata_json = dict(import_session.metadata_json or {})
            metadata_json['instructor_conflicts'] = [
                item.model_dump(mode='json') for item in validation.instructor_conflicts
            ]
            import_session.metadata_json = metadata_json
            if validation.error_count > 0 or validation.global_errors:
                import_session.status = UniversitySetupImportStatus.ANALYSIS_FAILED
                import_session.last_error_code = 'IMPORT_VALIDATION_FAILED'
                import_session.last_error_message = 'Resolve all import errors before applying.'
                import_session.completed_at = ensure_timezone(now())
                await create_import_outcome_notification(
                    self._session, import_session=import_session
                )
            else:
                import_session.status = UniversitySetupImportStatus.READY_FOR_APPLY
                import_session.last_error_code = None
                import_session.last_error_message = None
            await session_service.delete_staged_file(session=import_session)
            await self._session.commit()
            return {
                'session_id': session_id,
                'action': 'analyzed',
                'status': import_session.status.value,
            }
        except Exception:
            await self._session.rollback()
            await self._fail_standard_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.ANALYSIS_FAILED,
                code='IMPORT_ANALYSIS_FAILED',
                message='Unable to analyze the subject offerings import.',
                clear_rows=True,
            )
            raise

    async def run_subject_offerings_import_apply_session(
        self,
        *,
        session_id: int,
        request_id: str | None = None,
    ) -> dict[str, object]:
        del request_id
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type != UniversitySetupImportType.SUBJECT_OFFERINGS:
            return {'session_id': session_id, 'action': 'skipped_wrong_type'}
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            return {'session_id': session_id, 'action': 'expired'}
        try:
            import_session.status = UniversitySetupImportStatus.APPLYING
            await self._session.commit()
            rows = await self._load_subject_offerings_import_rows(session_id=import_session.id)
            duplicate_mode = str(
                (import_session.metadata_json or {}).get('duplicate_mode') or 'replace'
            )
            if duplicate_mode not in {'replace', 'skip'}:
                duplicate_mode = 'replace'
            instructor_conflict_mode = str(
                (import_session.metadata_json or {}).get('instructor_conflict_mode')
                or 'use_existing'
            )
            if instructor_conflict_mode not in {'use_existing', 'skip_affected'}:
                instructor_conflict_mode = 'use_existing'
            summary = await self.apply_subject_offerings_import(
                university_id=import_session.university_id,
                payload=SimpleNamespace(
                    rows=rows,
                    duplicate_mode=duplicate_mode,
                    instructor_conflict_mode=instructor_conflict_mode,
                ),
            )
            import_session.result_summary_json = summary.model_dump(mode='json')
            import_session.status = UniversitySetupImportStatus.COMPLETED
            import_session.last_error_code = None
            import_session.last_error_message = None
            import_session.global_errors_json = []
            import_session.error_count = 0
            import_session.completed_at = ensure_timezone(now())
            await session_service.clear_rows(session_id=import_session.id)
            await create_import_outcome_notification(self._session, import_session=import_session)
            await self._session.commit()
            return {
                'session_id': session_id,
                'action': 'applied',
                'status': import_session.status.value,
            }
        except UniversitySetupServiceError as exc:
            await self._session.rollback()
            await self._fail_standard_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.APPLY_FAILED,
                code=exc.code,
                message=exc.message,
                clear_rows=False,
            )
            return {
                'session_id': session_id,
                'action': 'failed',
                'status': UniversitySetupImportStatus.APPLY_FAILED.value,
            }
        except Exception:
            await self._session.rollback()
            await self._fail_standard_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.APPLY_FAILED,
                code='IMPORT_APPLY_FAILED',
                message='Unable to apply the subject offerings import.',
                clear_rows=False,
            )
            raise

    async def run_enrollment_import_analysis_session(
        self,
        *,
        session_id: int,
        request_id: str | None = None,
    ) -> dict[str, object]:
        del request_id
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type != UniversitySetupImportType.ENROLLMENTS:
            return {'session_id': session_id, 'action': 'skipped_wrong_type'}
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            return {'session_id': session_id, 'action': 'expired'}
        try:
            import_session.status = UniversitySetupImportStatus.ANALYZING
            await self._session.commit()
            rows, global_errors = _parse_enrollment_import_staged_file(
                file_path=Path(import_session.source_file_path or ''),
                filename=import_session.source_filename,
            )
            validation = await self._validate_enrollment_import_rows(
                university_id=import_session.university_id,
                rows=rows,
                global_errors=global_errors,
            )
            await session_service.replace_rows(
                session_id=import_session.id,
                rows=[_enrollment_preview_to_import_row_record(row) for row in validation.rows],
            )
            import_session.rows_detected = validation.rows_detected
            import_session.valid_rows = validation.valid_rows
            import_session.warning_count = validation.warning_count
            import_session.error_count = validation.error_count
            import_session.global_errors_json = list(validation.global_errors)
            import_session.duplicate_summary_json = [
                item.model_dump(mode='json') for item in validation.duplicate_matches
            ]
            if validation.error_count > 0 or validation.global_errors:
                import_session.status = UniversitySetupImportStatus.ANALYSIS_FAILED
                import_session.last_error_code = 'IMPORT_VALIDATION_FAILED'
                import_session.last_error_message = 'Resolve all import errors before applying.'
                import_session.completed_at = ensure_timezone(now())
                await create_import_outcome_notification(
                    self._session, import_session=import_session
                )
            else:
                import_session.status = UniversitySetupImportStatus.READY_FOR_APPLY
                import_session.last_error_code = None
                import_session.last_error_message = None
            await session_service.delete_staged_file(session=import_session)
            await self._session.commit()
            return {
                'session_id': session_id,
                'action': 'analyzed',
                'status': import_session.status.value,
            }
        except Exception:
            await self._session.rollback()
            await self._fail_standard_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.ANALYSIS_FAILED,
                code='IMPORT_ANALYSIS_FAILED',
                message='Unable to analyze the enrollments import.',
                clear_rows=True,
            )
            raise

    async def run_enrollment_import_apply_session(
        self,
        *,
        session_id: int,
        request_id: str | None = None,
    ) -> dict[str, object]:
        del request_id
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type != UniversitySetupImportType.ENROLLMENTS:
            return {'session_id': session_id, 'action': 'skipped_wrong_type'}
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            return {'session_id': session_id, 'action': 'expired'}
        try:
            import_session.status = UniversitySetupImportStatus.APPLYING
            await self._session.commit()
            rows = await self._load_enrollment_import_rows(session_id=import_session.id)
            summary = await self.apply_enrollment_import(
                university_id=import_session.university_id,
                payload=SimpleNamespace(rows=rows),
            )
            import_session.result_summary_json = summary.model_dump(mode='json')
            import_session.status = UniversitySetupImportStatus.COMPLETED
            import_session.last_error_code = None
            import_session.last_error_message = None
            import_session.global_errors_json = []
            import_session.error_count = 0
            import_session.completed_at = ensure_timezone(now())
            await session_service.clear_rows(session_id=import_session.id)
            await create_import_outcome_notification(self._session, import_session=import_session)
            await self._session.commit()
            return {
                'session_id': session_id,
                'action': 'applied',
                'status': import_session.status.value,
            }
        except UniversitySetupServiceError as exc:
            await self._session.rollback()
            await self._fail_standard_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.APPLY_FAILED,
                code=exc.code,
                message=exc.message,
                clear_rows=False,
            )
            return {
                'session_id': session_id,
                'action': 'failed',
                'status': UniversitySetupImportStatus.APPLY_FAILED.value,
            }
        except Exception:
            await self._session.rollback()
            await self._fail_standard_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.APPLY_FAILED,
                code='IMPORT_APPLY_FAILED',
                message='Unable to apply the enrollments import.',
                clear_rows=False,
            )
            raise

    async def _fail_standard_import_session(
        self,
        *,
        session_id: int,
        status: UniversitySetupImportStatus,
        code: str,
        message: str,
        clear_rows: bool,
    ) -> None:
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return
        import_session.status = status
        import_session.last_error_code = code
        import_session.last_error_message = message
        import_session.global_errors_json = [message]
        import_session.error_count = max(1, import_session.error_count)
        import_session.completed_at = ensure_timezone(now())
        await session_service.delete_staged_file(session=import_session)
        if clear_rows:
            await session_service.clear_rows(session_id=session_id)
        await create_import_outcome_notification(self._session, import_session=import_session)
        await self._session.commit()

    async def _serialize_departments_programs_import_session(
        self,
        import_session: UniversitySetupImportSession,
    ) -> DepartmentsProgramsImportSessionResponse:
        duplicate_matches = [
            DepartmentsProgramsImportDuplicateMatch.model_validate(item)
            for item in (import_session.duplicate_summary_json or [])
        ]
        result = (
            DepartmentsProgramsImportApplyResponse.model_validate(
                import_session.result_summary_json
            )
            if import_session.result_summary_json
            else None
        )
        return DepartmentsProgramsImportSessionResponse(
            session_id=import_session.id,
            status=import_session.status.value,
            source_filename=import_session.source_filename,
            rows_detected=import_session.rows_detected,
            valid_rows=import_session.valid_rows,
            warning_count=import_session.warning_count,
            error_count=import_session.error_count,
            global_errors=list(import_session.global_errors_json or []),
            last_error_code=import_session.last_error_code,
            last_error_message=import_session.last_error_message,
            has_staged_rows=_import_session_has_staged_rows(import_session),
            created_at=import_session.created_at.isoformat(),
            updated_at=import_session.updated_at.isoformat(),
            completed_at=import_session.completed_at.isoformat()
            if import_session.completed_at
            else None,
            expires_at=import_session.expires_at.isoformat(),
            duplicate_matches=duplicate_matches,
            result=result,
        )

    async def _serialize_subjects_import_session(
        self,
        import_session: UniversitySetupImportSession,
    ) -> SubjectsImportSessionResponse:
        duplicate_matches = [
            SubjectsImportDuplicateMatch.model_validate(item)
            for item in (import_session.duplicate_summary_json or [])
        ]
        result = (
            SubjectsImportApplyResponse.model_validate(import_session.result_summary_json)
            if import_session.result_summary_json
            else None
        )
        return SubjectsImportSessionResponse(
            session_id=import_session.id,
            status=import_session.status.value,
            source_filename=import_session.source_filename,
            rows_detected=import_session.rows_detected,
            valid_rows=import_session.valid_rows,
            warning_count=import_session.warning_count,
            error_count=import_session.error_count,
            global_errors=list(import_session.global_errors_json or []),
            last_error_code=import_session.last_error_code,
            last_error_message=import_session.last_error_message,
            has_staged_rows=_import_session_has_staged_rows(import_session),
            created_at=import_session.created_at.isoformat(),
            updated_at=import_session.updated_at.isoformat(),
            completed_at=import_session.completed_at.isoformat()
            if import_session.completed_at
            else None,
            expires_at=import_session.expires_at.isoformat(),
            duplicate_matches=duplicate_matches,
            result=result,
        )

    async def _serialize_subject_offerings_import_session(
        self,
        import_session: UniversitySetupImportSession,
    ) -> SubjectOfferingsImportSessionResponse:
        metadata_json = dict(import_session.metadata_json or {})
        duplicate_matches = [
            SubjectOfferingsImportDuplicateMatch.model_validate(item)
            for item in (import_session.duplicate_summary_json or [])
        ]
        instructor_conflicts = [
            SubjectOfferingsImportInstructorConflict.model_validate(item)
            for item in metadata_json.get('instructor_conflicts', [])
        ]
        result = (
            SubjectOfferingsImportApplyResponse.model_validate(import_session.result_summary_json)
            if import_session.result_summary_json
            else None
        )
        return SubjectOfferingsImportSessionResponse(
            session_id=import_session.id,
            status=import_session.status.value,
            source_filename=import_session.source_filename,
            rows_detected=import_session.rows_detected,
            valid_rows=import_session.valid_rows,
            warning_count=import_session.warning_count,
            error_count=import_session.error_count,
            global_errors=list(import_session.global_errors_json or []),
            last_error_code=import_session.last_error_code,
            last_error_message=import_session.last_error_message,
            has_staged_rows=_import_session_has_staged_rows(import_session),
            created_at=import_session.created_at.isoformat(),
            updated_at=import_session.updated_at.isoformat(),
            completed_at=import_session.completed_at.isoformat()
            if import_session.completed_at
            else None,
            expires_at=import_session.expires_at.isoformat(),
            duplicate_matches=duplicate_matches,
            instructor_conflicts=instructor_conflicts,
            result=result,
        )

    async def _serialize_enrollment_import_session(
        self,
        import_session: UniversitySetupImportSession,
    ) -> EnrollmentImportSessionResponse:
        duplicate_matches = [
            EnrollmentImportDuplicateMatch.model_validate(item)
            for item in (import_session.duplicate_summary_json or [])
        ]
        result = (
            EnrollmentImportApplyResponse.model_validate(import_session.result_summary_json)
            if import_session.result_summary_json
            else None
        )
        return EnrollmentImportSessionResponse(
            session_id=import_session.id,
            status=import_session.status.value,
            source_filename=import_session.source_filename,
            rows_detected=import_session.rows_detected,
            valid_rows=import_session.valid_rows,
            warning_count=import_session.warning_count,
            error_count=import_session.error_count,
            global_errors=list(import_session.global_errors_json or []),
            last_error_code=import_session.last_error_code,
            last_error_message=import_session.last_error_message,
            has_staged_rows=_import_session_has_staged_rows(import_session),
            created_at=import_session.created_at.isoformat(),
            updated_at=import_session.updated_at.isoformat(),
            completed_at=import_session.completed_at.isoformat()
            if import_session.completed_at
            else None,
            expires_at=import_session.expires_at.isoformat(),
            duplicate_matches=duplicate_matches,
            result=result,
        )

    async def _load_departments_programs_import_rows(
        self,
        *,
        session_id: int,
    ) -> list[_DepartmentsProgramsImportRow]:
        result = await self._session.execute(
            select(UniversitySetupImportRow)
            .where(UniversitySetupImportRow.session_id == session_id)
            .order_by(UniversitySetupImportRow.row_number.asc())
        )
        return [
            _departments_programs_import_row_from_payload(row.payload_json)
            for row in result.scalars().all()
        ]

    async def _load_subjects_import_rows(self, *, session_id: int) -> list[_SubjectsImportRow]:
        result = await self._session.execute(
            select(UniversitySetupImportRow)
            .where(UniversitySetupImportRow.session_id == session_id)
            .order_by(UniversitySetupImportRow.row_number.asc())
        )
        return [
            _subjects_import_row_from_payload(row.payload_json) for row in result.scalars().all()
        ]

    async def _load_subject_offerings_import_rows(
        self,
        *,
        session_id: int,
    ) -> list[_SubjectOfferingsImportRow]:
        result = await self._session.execute(
            select(UniversitySetupImportRow)
            .where(UniversitySetupImportRow.session_id == session_id)
            .order_by(UniversitySetupImportRow.row_number.asc())
        )
        return [
            _subject_offerings_import_row_from_payload(row.payload_json)
            for row in result.scalars().all()
        ]

    async def _load_enrollment_import_rows(
        self,
        *,
        session_id: int,
    ) -> list[_EnrollmentImportRow]:
        result = await self._session.execute(
            select(UniversitySetupImportRow)
            .where(UniversitySetupImportRow.session_id == session_id)
            .order_by(UniversitySetupImportRow.row_number.asc())
        )
        return [
            _enrollment_import_row_from_payload(row.payload_json) for row in result.scalars().all()
        ]

    async def _list_departments_programs_rows_page(
        self,
        *,
        session_id: int,
        page: int,
        page_size: int,
        status_filter: ImportReviewFilter,
        row_type_filter: str,
    ) -> tuple[list[DepartmentsProgramsImportRowPreview], UniversitySetupImportPagination]:
        result = await self._session.execute(
            select(UniversitySetupImportRow)
            .where(UniversitySetupImportRow.session_id == session_id)
            .order_by(UniversitySetupImportRow.row_number.asc())
        )
        rows = [
            DepartmentsProgramsImportRowPreview.model_validate(row.payload_json)
            for row in result.scalars().all()
        ]
        if status_filter != 'all':
            allowed_statuses = {'warning', 'error'} if status_filter == 'issue' else {status_filter}
            rows = [row for row in rows if row.status in allowed_statuses]
        if row_type_filter in {'major_department', 'department', 'program'}:
            rows = [row for row in rows if row.row_type == row_type_filter]
        pagination = _build_pagination(page=page, page_size=page_size, total_items=len(rows))
        start = (pagination.page - 1) * pagination.page_size
        end = start + pagination.page_size
        return rows[start:end], pagination

    async def export_historical_evaluation_archive_csv(
        self,
        *,
        university_id: int | None,
        archive_id: int,
    ) -> tuple[bytes, str]:
        archive = await self._load_historical_archive_for_export(
            university_id=university_id,
            archive_id=archive_id,
        )
        export = await self._build_historical_archive_csv_export(archive)
        semester_slug = _historical_filename_slug(
            archive.semester_label,
            fallback='semester',
        )
        filename = f'historical-evaluations-{archive.academic_year_label}-{semester_slug}.csv'
        return self._encode_historical_csv_export(export), filename

    async def export_historical_evaluation_archive_group_zip(
        self,
        *,
        university_id: int | None,
        academic_year_label: str,
        semester_label: str,
    ) -> tuple[bytes, str]:
        archives = await self._load_historical_archives_for_group_export(
            university_id=university_id,
            academic_year_label=academic_year_label,
            semester_label=semester_label,
        )
        if not archives:
            raise UniversitySetupServiceError(
                status_code=404,
                code='HISTORICAL_EVALUATION_ARCHIVE_GROUP_NOT_FOUND',
                message='Historical evaluation archive group not found.',
            )

        major_department_groups: dict[str, list[HistoricalEvaluationArchive]] = defaultdict(list)
        for archive in archives:
            major_label = (archive.major_department_label or '').strip() or 'Unassigned'
            major_department_groups[major_label].append(archive)

        buffer = BytesIO()
        notices: list[str] = []
        semester_slug = _historical_filename_slug(semester_label, fallback='semester')
        year_slug = _historical_filename_slug(academic_year_label, fallback='academic-year')
        with ZipFile(buffer, mode='w', compression=ZIP_DEFLATED) as archive_zip:
            for major_label in sorted(major_department_groups):
                compatible_exports: dict[
                    tuple[str, ...],
                    list[tuple[HistoricalEvaluationArchive, _HistoricalArchiveCsvExport]],
                ] = defaultdict(list)
                group_archives = sorted(
                    major_department_groups[major_label],
                    key=lambda item: (item.created_at, int(item.id)),
                )
                for group_archive in group_archives:
                    csv_export = await self._build_historical_archive_csv_export(group_archive)
                    compatible_exports[csv_export.headers].append((group_archive, csv_export))

                major_slug = _historical_filename_slug(major_label, fallback='major-department')
                sorted_export_sets = sorted(
                    compatible_exports.values(),
                    key=lambda items: (
                        items[0][0].created_at,
                        int(items[0][0].id),
                    ),
                )
                if len(sorted_export_sets) > 1:
                    notices.append(
                        f'{major_label}: multiple form layouts were found for this term, '
                        f'so the export was split into {len(sorted_export_sets)} CSV files.'
                    )

                for index, export_set in enumerate(sorted_export_sets, start=1):
                    headers = export_set[0][1].headers
                    rows: list[list[str]] = []
                    for _, csv_export in export_set:
                        rows.extend(csv_export.rows)
                    export_name = (
                        f'historical-evaluations-{year_slug}-{semester_slug}-{major_slug}.csv'
                        if len(sorted_export_sets) == 1
                        else (
                            f'historical-evaluations-{year_slug}-{semester_slug}-'
                            f'{major_slug}-part-{index}.csv'
                        )
                    )
                    archive_zip.writestr(
                        export_name,
                        self._encode_historical_csv_export(
                            _HistoricalArchiveCsvExport(headers=headers, rows=rows)
                        ),
                    )

            if notices:
                archive_zip.writestr(
                    'README.txt',
                    (
                        'Historical Evaluations Export\n\n'
                        + '\n'.join(f'- {notice}' for notice in notices)
                    ).encode('utf-8'),
                )

        filename = f'historical-evaluations-{year_slug}-{semester_slug}.zip'
        return buffer.getvalue(), filename

    async def _load_historical_archive_for_export(
        self,
        *,
        university_id: int | None,
        archive_id: int,
    ) -> HistoricalEvaluationArchive:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )

        archive = await self._session.scalar(
            select(HistoricalEvaluationArchive)
            .options(
                selectinload(HistoricalEvaluationArchive.records).selectinload(
                    HistoricalEvaluationRecord.sections
                ),
                selectinload(HistoricalEvaluationArchive.records).selectinload(
                    HistoricalEvaluationRecord.open_responses
                ),
                selectinload(HistoricalEvaluationArchive.template).selectinload(
                    EvaluationTemplate.criteria
                ),
                selectinload(HistoricalEvaluationArchive.template).selectinload(
                    EvaluationTemplate.questions
                ),
                selectinload(HistoricalEvaluationArchive.template_version),
            )
            .where(
                HistoricalEvaluationArchive.id == archive_id,
                HistoricalEvaluationArchive.university_id == university_id,
            )
        )
        if archive is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='HISTORICAL_EVALUATION_ARCHIVE_NOT_FOUND',
                message='Historical evaluation archive not found.',
            )
        return archive

    async def _load_historical_archives_for_group_export(
        self,
        *,
        university_id: int | None,
        academic_year_label: str,
        semester_label: str,
    ) -> list[HistoricalEvaluationArchive]:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )

        result = await self._session.execute(
            select(HistoricalEvaluationArchive)
            .options(
                selectinload(HistoricalEvaluationArchive.records).selectinload(
                    HistoricalEvaluationRecord.sections
                ),
                selectinload(HistoricalEvaluationArchive.records).selectinload(
                    HistoricalEvaluationRecord.open_responses
                ),
                selectinload(HistoricalEvaluationArchive.template).selectinload(
                    EvaluationTemplate.criteria
                ),
                selectinload(HistoricalEvaluationArchive.template).selectinload(
                    EvaluationTemplate.questions
                ),
                selectinload(HistoricalEvaluationArchive.template_version),
            )
            .where(
                HistoricalEvaluationArchive.university_id == university_id,
                HistoricalEvaluationArchive.academic_year_label == academic_year_label,
                HistoricalEvaluationArchive.semester_label == semester_label,
            )
            .order_by(
                HistoricalEvaluationArchive.created_at.asc(),
                HistoricalEvaluationArchive.id.asc(),
            )
        )
        return result.scalars().all()

    async def _build_historical_archive_csv_export(
        self,
        archive: HistoricalEvaluationArchive,
    ) -> _HistoricalArchiveCsvExport:
        template_context = await self._load_historical_archive_template_context(archive)
        headers = tuple(_historical_export_headers(template_context))
        rows: list[list[str]] = []
        for record in sorted(
            archive.records,
            key=lambda item: ((item.source_row_number or 0), int(item.id)),
        ):
            sections_by_number = {section.section_number: section for section in record.sections}
            open_responses_by_order = {
                response.response_order: response for response in record.open_responses
            }
            rows.append(
                [
                    archive.academic_year_label,
                    archive.semester_label,
                    archive.import_mode.value if archive.import_mode is not None else '',
                    archive.evaluator_source.value if archive.evaluator_source is not None else '',
                    record.major_department_label or '',
                    record.department_label or '',
                    record.program_label or '',
                    record.class_section_label or '',
                    archive.template_name_snapshot,
                    archive.template_version_number,
                    record.student_school_id or '',
                    record.student_last_name or '',
                    record.student_first_name or '',
                    record.subject_offering_edp_code or '',
                    record.subject_title or '',
                    record.subject_sub_type or '',
                    record.faculty_school_id or '',
                    record.faculty_last_name or '',
                    record.faculty_first_name or '',
                    record.active_term_label or '',
                    _format_historical_registered_on(record.registered_on),
                    *[
                        value
                        for section_number in [
                            section.section_number for section in template_context.criteria
                        ]
                        for value in (
                            sections_by_number.get(section_number).rating_values_csv
                            if section_number in sections_by_number
                            else '',
                            _format_optional_score(
                                sections_by_number.get(section_number).section_score
                                if section_number in sections_by_number
                                else None
                            ),
                        )
                    ],
                    *[
                        open_responses_by_order.get(question.response_order).response_text
                        if question.response_order in open_responses_by_order
                        else ''
                        for question in template_context.open_questions
                    ],
                ]
            )
        return _HistoricalArchiveCsvExport(headers=headers, rows=rows)

    def _encode_historical_csv_export(self, export: _HistoricalArchiveCsvExport) -> bytes:
        output = StringIO()
        writer = csv.writer(output, lineterminator='\n')
        writer.writerow(export.headers)
        writer.writerows(export.rows)
        return output.getvalue().encode('utf-8')

    async def analyze_enrollment_import(
        self,
        *,
        university_id: int | None,
        file: UploadFile,
    ) -> EnrollmentImportAnalyzeResponse:
        if university_id is None:
            return EnrollmentImportAnalyzeResponse(
                rows_detected=0,
                valid_rows=0,
                warning_count=0,
                error_count=1,
                global_errors=['Your account is not linked to a university.'],
            )

        rows, global_errors = await _parse_enrollment_import_file(file)
        validation = await self._validate_enrollment_import_rows(
            university_id=university_id,
            rows=rows,
            global_errors=global_errors,
        )
        return EnrollmentImportAnalyzeResponse(
            rows_detected=validation.rows_detected,
            valid_rows=validation.valid_rows,
            warning_count=validation.warning_count,
            error_count=validation.error_count,
            global_errors=validation.global_errors,
            rows=validation.rows,
            duplicate_matches=validation.duplicate_matches,
        )

    async def apply_enrollment_import(
        self,
        *,
        university_id: int | None,
        payload: EnrollmentImportApplyRequest,
    ) -> EnrollmentImportApplyResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )

        rows = [
            _EnrollmentImportRow(
                row_number=item.row_number,
                student_school_id=item.student_school_id,
                edp_code=item.edp_code,
            )
            for item in payload.rows
        ]
        validation = await self._validate_enrollment_import_rows(
            university_id=university_id,
            rows=rows,
            global_errors=[],
        )
        if validation.error_count > 0 or validation.global_errors:
            raise UniversitySetupServiceError(
                status_code=400,
                code='IMPORT_VALIDATION_FAILED',
                message='Resolve all import errors before applying the file.',
            )

        students_by_school_id = await self._load_students_by_school_id(university_id=university_id)
        offerings_by_edp_code = await self._load_subject_offerings_by_edp_code(
            university_id=university_id
        )
        existing_enrollments = await self._load_existing_enrollments(university_id=university_id)

        enrollments_created = 0
        enrollments_skipped = 0
        touched_enrollment_ids: set[int] = set()
        batch_size = settings.university_setup_import_batch_size
        for start in range(0, len(rows), batch_size):
            batch = rows[start : start + batch_size]
            new_enrollments: list[tuple[tuple[int, int], Enrollment]] = []
            for row in batch:
                student = students_by_school_id[_normalized_key(row.student_school_id)]
                offering_summary = offerings_by_edp_code[_normalized_key(row.edp_code)]
                enrollment_key = (int(student.id), int(offering_summary.offering.id))

                existing_enrollment = existing_enrollments.get(enrollment_key)
                if existing_enrollment is not None:
                    if existing_enrollment.archived_at is not None:
                        existing_enrollment.archived_at = None
                        existing_enrollment.archived_by_user_id = None
                        touched_enrollment_ids.add(int(existing_enrollment.id))
                        enrollments_created += 1
                        continue
                    enrollments_skipped += 1
                    continue

                enrollment = Enrollment(
                    university_id=university_id,
                    student_id=student.id,
                    subject_offering_id=offering_summary.offering.id,
                )
                new_enrollments.append((enrollment_key, enrollment))

            if not new_enrollments:
                continue

            self._session.add_all([enrollment for _, enrollment in new_enrollments])
            await self._session.flush()
            for enrollment_key, enrollment in new_enrollments:
                existing_enrollments[enrollment_key] = enrollment
                touched_enrollment_ids.add(int(enrollment.id))
            enrollments_created += len(new_enrollments)

        await EnrollmentListingSyncService(self._session).refresh_enrollment_ids(
            enrollment_ids=touched_enrollment_ids
        )
        await self._commit_with_conflict_handling(entity='enrollment')

        return EnrollmentImportApplyResponse(
            rows_detected=validation.rows_detected,
            valid_rows=validation.valid_rows,
            warning_count=validation.warning_count,
            error_count=0,
            enrollments_created=enrollments_created,
            enrollments_skipped=enrollments_skipped,
        )

    async def analyze_subject_offerings_import(
        self,
        *,
        university_id: int | None,
        file: UploadFile,
    ) -> SubjectOfferingsImportAnalyzeResponse:
        if university_id is None:
            return SubjectOfferingsImportAnalyzeResponse(
                rows_detected=0,
                valid_rows=0,
                warning_count=0,
                error_count=1,
                global_errors=['Your account is not linked to a university.'],
            )

        rows, global_errors = await _parse_subject_offerings_import_file(file)
        validation = await self._validate_subject_offerings_import_rows(
            university_id=university_id,
            rows=rows,
            global_errors=global_errors,
        )
        return SubjectOfferingsImportAnalyzeResponse(
            rows_detected=validation.rows_detected,
            valid_rows=validation.valid_rows,
            warning_count=validation.warning_count,
            error_count=validation.error_count,
            global_errors=validation.global_errors,
            rows=validation.rows,
            duplicate_matches=validation.duplicate_matches,
            instructor_conflicts=validation.instructor_conflicts,
        )

    async def apply_subject_offerings_import(
        self,
        *,
        university_id: int | None,
        payload: SubjectOfferingsImportApplyRequest,
    ) -> SubjectOfferingsImportApplyResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )

        rows = [
            _SubjectOfferingsImportRow(
                row_number=item.row_number,
                academic_year_label=item.academic_year_label,
                semester=item.semester,
                modality=item.modality,
                edp_code=item.edp_code,
                historical_edp_code=item.historical_edp_code,
                subject_code=item.subject_code,
                faculty_school_id=item.faculty_school_id,
                subject_type=item.subject_type,
                days=item.days,
                start_time=item.start_time,
                end_time=item.end_time,
                room=item.room,
            )
            for item in payload.rows
        ]
        validation = await self._validate_subject_offerings_import_rows(
            university_id=university_id,
            rows=rows,
            global_errors=[],
        )
        if validation.error_count > 0 or validation.global_errors:
            raise UniversitySetupServiceError(
                status_code=400,
                code='IMPORT_VALIDATION_FAILED',
                message='Resolve all import errors before applying the file.',
            )

        subjects_by_code = await self._load_subjects_by_course_code(university_id=university_id)
        faculty_by_school_id = await self._load_faculty_by_school_id(university_id=university_id)
        faculty_by_id = {user.id: user for user in faculty_by_school_id.values()}
        term_by_label = await self._load_school_terms_by_label(university_id=university_id)
        modality_by_name = await self._load_modalities_by_name()
        existing_offerings = await self._load_subject_offerings_by_edp_code(
            university_id=university_id
        )
        instructor_conflicts_by_row_number = {
            conflict.row_number: conflict for conflict in validation.instructor_conflicts
        }

        offerings_created = 0
        offerings_updated = 0
        offerings_skipped = 0
        updated_offering_ids: set[int] = set()

        for row in rows:
            edp_key = _normalized_key(row.edp_code)
            if edp_key is None:
                continue
            subject = subjects_by_code[_normalized_key(row.subject_code)]
            faculty = faculty_by_school_id.get(_normalized_key(row.faculty_school_id))
            if faculty is None:
                instructor_conflict = instructor_conflicts_by_row_number.get(row.row_number)
                if instructor_conflict is None:
                    continue
                if payload.instructor_conflict_mode == 'skip_affected':
                    offerings_skipped += 1
                    continue
                faculty = faculty_by_id[instructor_conflict.existing_id]
            school_term = term_by_label[
                (
                    _normalized_key(row.academic_year_label),
                    _normalized_key(row.semester),
                )
            ]
            modality = modality_by_name[_normalized_key(row.modality)]
            subject_type = _parse_subject_type(row.subject_type)
            start_time, end_time = _validate_time_range(row.start_time, row.end_time)
            existing_offering = existing_offerings.get(edp_key)

            if existing_offering is None:
                offering = SubjectOffering(
                    university_id=university_id,
                    subject_id=subject.id,
                    faculty_id=faculty.id,
                    school_term_id=school_term.id,
                    modality_id=modality.id,
                    edp_code=row.edp_code,
                    historical_edp_code=_normalize_optional(row.historical_edp_code),
                    subject_type=subject_type,
                    days=row.days,
                    start_time=start_time,
                    end_time=end_time,
                    room=_normalize_optional(row.room),
                )
                self._session.add(offering)
                await self._session.flush()
                existing_offerings[edp_key] = _ExistingSubjectOfferingImportSummary(
                    offering=offering,
                    course_code=subject.subject_name_abbreviated,
                    descriptive_title=subject.subject_full_name,
                    academic_term_label=f'{row.academic_year_label} · {row.semester}',
                    academic_year_label=row.academic_year_label,
                    semester_label=row.semester,
                    historical_edp_code=_normalize_optional(row.historical_edp_code),
                )
                offerings_created += 1
                continue

            if payload.duplicate_mode == 'replace':
                offering = existing_offering.offering
                offering.subject_id = subject.id
                offering.faculty_id = faculty.id
                offering.school_term_id = school_term.id
                offering.modality_id = modality.id
                offering.edp_code = row.edp_code
                offering.historical_edp_code = _normalize_optional(row.historical_edp_code)
                offering.subject_type = subject_type
                offering.days = row.days
                offering.start_time = start_time
                offering.end_time = end_time
                offering.room = _normalize_optional(row.room)
                updated_offering_ids.add(int(offering.id))
                offerings_updated += 1
            else:
                offerings_skipped += 1

        await EnrollmentListingSyncService(self._session).refresh_for_subject_offering_ids(
            university_id=university_id,
            subject_offering_ids=updated_offering_ids,
        )
        await self._commit_with_conflict_handling(entity='subject_offering')
        return SubjectOfferingsImportApplyResponse(
            rows_detected=validation.rows_detected,
            valid_rows=validation.valid_rows,
            warning_count=validation.warning_count,
            error_count=0,
            offerings_created=offerings_created,
            offerings_updated=offerings_updated,
            offerings_skipped=offerings_skipped,
        )

    async def create_subject_offering(
        self,
        *,
        university_id: int,
        payload: SubjectOfferingCreateRequest,
    ) -> SubjectOfferingRead:
        subject = await self._load_subject(
            university_id=university_id, subject_id=payload.subject_id
        )
        faculty = await self._ensure_faculty_user(
            university_id=university_id,
            faculty_user_id=payload.faculty_id,
        )
        school_term = await self._ensure_school_term(
            university_id=university_id,
            school_term_id=payload.school_term_id,
        )
        modality = await self._ensure_modality(modality_id=payload.modality_id)
        subject_type = _parse_subject_type(payload.subject_type)
        start_time, end_time = _validate_time_range(payload.start_time, payload.end_time)
        await self._ensure_unique_subject_offering_details(
            university_id=university_id,
            subject_id=subject.id,
            faculty_id=faculty.id,
            school_term_id=school_term.id,
            modality_id=modality.id,
            subject_type=subject_type,
            days=payload.days,
            start_time=start_time,
            end_time=end_time,
            room=_normalize_optional(payload.room),
        )

        offering = SubjectOffering(
            university_id=university_id,
            subject_id=subject.id,
            faculty_id=faculty.id,
            school_term_id=school_term.id,
            modality_id=modality.id,
            edp_code=payload.edp_code,
            subject_type=subject_type,
            days=payload.days,
            start_time=start_time,
            end_time=end_time,
            room=_normalize_optional(payload.room),
        )
        self._session.add(offering)
        await self._commit_with_conflict_handling(entity='subject_offering')
        return await self._serialize_subject_offering(offering=offering, school_term=school_term)

    async def update_subject_offering(
        self,
        *,
        university_id: int,
        offering_id: int,
        payload: SubjectOfferingUpdateRequest,
    ) -> SubjectOfferingRead:
        offering = await self._load_subject_offering(
            university_id=university_id,
            offering_id=offering_id,
        )
        await self._load_subject(university_id=university_id, subject_id=payload.subject_id)
        faculty = await self._ensure_faculty_user(
            university_id=university_id,
            faculty_user_id=payload.faculty_id,
        )
        school_term = await self._ensure_school_term(
            university_id=university_id,
            school_term_id=payload.school_term_id,
        )
        modality = await self._ensure_modality(modality_id=payload.modality_id)
        subject_type = _parse_subject_type(payload.subject_type)
        start_time, end_time = _validate_time_range(payload.start_time, payload.end_time)
        await self._ensure_unique_subject_offering_details(
            university_id=university_id,
            subject_id=payload.subject_id,
            faculty_id=faculty.id,
            school_term_id=school_term.id,
            modality_id=modality.id,
            subject_type=subject_type,
            days=payload.days,
            start_time=start_time,
            end_time=end_time,
            room=_normalize_optional(payload.room),
            exclude_offering_id=offering.id,
        )

        offering.edp_code = payload.edp_code
        offering.subject_id = payload.subject_id
        offering.faculty_id = faculty.id
        offering.school_term_id = school_term.id
        offering.modality_id = modality.id
        offering.subject_type = subject_type
        offering.days = payload.days
        offering.start_time = start_time
        offering.end_time = end_time
        offering.room = _normalize_optional(payload.room)
        await EnrollmentListingSyncService(self._session).refresh_for_subject_offering_ids(
            university_id=university_id,
            subject_offering_ids=[int(offering.id)],
        )
        await self._commit_with_conflict_handling(entity='subject_offering')
        return await self._serialize_subject_offering(offering=offering, school_term=school_term)

    async def delete_subject_offering(
        self,
        *,
        university_id: int,
        offering_id: int,
        actor_user_id: int | None = None,
    ) -> None:
        offering = await self._load_subject_offering(
            university_id=university_id,
            offering_id=offering_id,
        )
        linked_enrollment = await self._session.scalar(
            select(Enrollment.id).where(Enrollment.subject_offering_id == offering.id).limit(1)
        )
        if linked_enrollment is not None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='SUBJECT_OFFERING_IN_USE',
                message='This subject offering is already linked to active records.',
            )
        linked_eval_task = await self._session.scalar(
            select(EvaluationTask.id)
            .where(EvaluationTask.subject_offering_id == offering.id)
            .limit(1)
        )
        linked_eval_submission = await self._session.scalar(
            select(EvaluationSubmission.id)
            .where(EvaluationSubmission.subject_offering_id == offering.id)
            .limit(1)
        )
        linked_eval_draft = await self._session.scalar(
            select(EvaluationTaskDraft.id)
            .where(EvaluationTaskDraft.subject_offering_id == offering.id)
            .limit(1)
        )
        if any(
            linked_id is not None
            for linked_id in (
                linked_eval_task,
                linked_eval_submission,
                linked_eval_draft,
            )
        ):
            raise UniversitySetupServiceError(
                status_code=400,
                code='SUBJECT_OFFERING_IN_USE',
                message='This subject offering is already linked to active records.',
            )
        if offering.archived_at is None:
            offering.archived_at = ensure_timezone(now())
            offering.archived_by_user_id = actor_user_id
            await self._session.commit()

    async def _ensure_unique_subject_offering_details(
        self,
        *,
        university_id: int,
        subject_id: int,
        faculty_id: int,
        school_term_id: int,
        modality_id: int,
        subject_type: SubjectType,
        days: str,
        start_time: time,
        end_time: time,
        room: str | None,
        exclude_offering_id: int | None = None,
    ) -> None:
        statement = select(SubjectOffering.id).where(
            SubjectOffering.university_id == university_id,
            SubjectOffering.subject_id == subject_id,
            SubjectOffering.faculty_id == faculty_id,
            SubjectOffering.school_term_id == school_term_id,
            SubjectOffering.modality_id == modality_id,
            SubjectOffering.subject_type == subject_type,
            SubjectOffering.days == days,
            SubjectOffering.start_time == start_time,
            SubjectOffering.end_time == end_time,
            SubjectOffering.room == room,
        )
        if exclude_offering_id is not None:
            statement = statement.where(SubjectOffering.id != exclude_offering_id)

        existing_offering_id = await self._session.scalar(statement.limit(1))
        if existing_offering_id is not None:
            raise UniversitySetupServiceError(
                status_code=409,
                code='SUBJECT_OFFERING_DUPLICATE_DETAILS',
                message=(
                    'Another subject offering already uses the same course, instructor, '
                    'academic term, delivery mode, schedule, room, and subject type. '
                    'Change at least one value other than the offering code.'
                ),
            )

    async def create_subject(
        self,
        *,
        university_id: int,
        payload: SubjectCreateRequest,
    ) -> SubjectRead:
        await self._ensure_subject_course_code_available(
            university_id=university_id,
            course_code=payload.course_code,
        )
        subject = Subject(
            university_id=university_id,
            subject_name_abbreviated=payload.course_code,
            subject_full_name=_normalize_optional(payload.descriptive_title),
        )
        self._session.add(subject)
        await self._commit_with_conflict_handling(entity='subject')
        return SubjectRead(
            id=int(subject.id),
            course_code=subject.subject_name_abbreviated,
            descriptive_title=subject.subject_full_name,
            archived_at=subject.archived_at.isoformat()
            if subject.archived_at is not None
            else None,
        )

    async def update_subject(
        self,
        *,
        university_id: int,
        subject_id: int,
        payload: SubjectUpdateRequest,
    ) -> SubjectRead:
        subject = await self._load_subject(university_id=university_id, subject_id=subject_id)
        await self._ensure_subject_course_code_available(
            university_id=university_id,
            course_code=payload.course_code,
            exclude_subject_id=subject.id,
        )
        subject.subject_name_abbreviated = payload.course_code
        subject.subject_full_name = _normalize_optional(payload.descriptive_title)
        await EnrollmentListingSyncService(self._session).refresh_for_subject_ids(
            university_id=university_id,
            subject_ids=[int(subject.id)],
        )
        await self._commit_with_conflict_handling(entity='subject')
        return SubjectRead(
            id=int(subject.id),
            course_code=subject.subject_name_abbreviated,
            descriptive_title=subject.subject_full_name,
            archived_at=subject.archived_at.isoformat()
            if subject.archived_at is not None
            else None,
        )

    async def delete_subject(
        self,
        *,
        university_id: int,
        subject_id: int,
        actor_user_id: int | None = None,
    ) -> None:
        subject = await self._load_subject(university_id=university_id, subject_id=subject_id)
        linked_offering_id = await self._session.scalar(
            select(SubjectOffering.id)
            .where(
                SubjectOffering.university_id == university_id,
                SubjectOffering.subject_id == subject.id,
                SubjectOffering.archived_at.is_(None),
            )
            .limit(1)
        )
        if linked_offering_id is not None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='SUBJECT_IN_USE',
                message='This subject is still referenced by one or more subject offerings.',
            )
        if subject.archived_at is None:
            subject.archived_at = ensure_timezone(now())
            subject.archived_by_user_id = actor_user_id
            await self._session.commit()

    async def analyze_subjects_import(
        self,
        *,
        university_id: int | None,
        file: UploadFile,
    ) -> SubjectsImportAnalyzeResponse:
        if university_id is None:
            return SubjectsImportAnalyzeResponse(
                rows_detected=0,
                valid_rows=0,
                warning_count=0,
                error_count=1,
                global_errors=['Your account is not linked to a university.'],
            )

        rows, global_errors = await _parse_subjects_import_file(file)
        validation = await self._validate_subjects_import_rows(
            university_id=university_id,
            rows=rows,
            global_errors=global_errors,
        )
        return SubjectsImportAnalyzeResponse(
            rows_detected=validation.rows_detected,
            valid_rows=validation.valid_rows,
            warning_count=validation.warning_count,
            error_count=validation.error_count,
            global_errors=validation.global_errors,
            rows=validation.rows,
            duplicate_matches=validation.duplicate_matches,
        )

    async def apply_subjects_import(
        self,
        *,
        university_id: int | None,
        payload: SubjectsImportApplyRequest,
    ) -> SubjectsImportApplyResponse:
        if university_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )

        rows = [
            _SubjectsImportRow(
                row_number=item.row_number,
                subject_code=item.subject_code,
                subject_title=_normalize_optional(item.subject_title),
            )
            for item in payload.rows
        ]
        validation = await self._validate_subjects_import_rows(
            university_id=university_id,
            rows=rows,
            global_errors=[],
        )
        if validation.error_count > 0 or validation.global_errors:
            raise UniversitySetupServiceError(
                status_code=400,
                code='IMPORT_VALIDATION_FAILED',
                message='Resolve all import errors before applying the file.',
            )

        existing_subjects = await self._load_subjects_by_course_code(university_id=university_id)
        subjects_created = 0
        subjects_updated = 0
        subjects_skipped = 0
        updated_subject_ids: set[int] = set()

        for row in rows:
            key = _normalized_key(row.subject_code)
            if key is None:
                continue
            existing_subject = existing_subjects.get(key)
            if existing_subject is None:
                subject = Subject(
                    university_id=university_id,
                    subject_name_abbreviated=row.subject_code,
                    subject_full_name=_normalize_optional(row.subject_title),
                )
                self._session.add(subject)
                await self._session.flush()
                existing_subjects[key] = subject
                subjects_created += 1
                continue

            if payload.duplicate_mode == 'replace':
                existing_subject.subject_name_abbreviated = row.subject_code
                existing_subject.subject_full_name = _normalize_optional(row.subject_title)
                updated_subject_ids.add(int(existing_subject.id))
                subjects_updated += 1
            else:
                subjects_skipped += 1

        await EnrollmentListingSyncService(self._session).refresh_for_subject_ids(
            university_id=university_id,
            subject_ids=updated_subject_ids,
        )
        await self._commit_with_conflict_handling(entity='subject')
        return SubjectsImportApplyResponse(
            rows_detected=validation.rows_detected,
            valid_rows=validation.valid_rows,
            warning_count=validation.warning_count,
            error_count=0,
            subjects_created=subjects_created,
            subjects_updated=subjects_updated,
            subjects_skipped=subjects_skipped,
        )

    async def get_department(self, *, university_id: int, department_id: int) -> DepartmentRead:
        department = await self._load_department(
            university_id=university_id,
            department_id=department_id,
        )
        return await self._serialize_department(university_id=university_id, department=department)

    async def create_major_department(
        self,
        *,
        university_id: int,
        payload: MajorDepartmentCreateRequest,
    ) -> MajorDepartmentOption:
        major_department = MajorDepartment(
            university_id=university_id,
            name=payload.name,
            code=payload.short_name,
        )
        self._session.add(major_department)
        await self._commit_with_conflict_handling(entity='major_department')
        return MajorDepartmentOption(
            id=major_department.id,
            name=major_department.name,
            short_name=major_department.code,
            archived_at=(
                major_department.archived_at.isoformat()
                if major_department.archived_at is not None
                else None
            ),
        )

    async def update_major_department(
        self,
        *,
        university_id: int,
        major_department_id: int,
        payload: MajorDepartmentUpdateRequest,
    ) -> MajorDepartmentOption:
        major_department = await self._ensure_major_department(
            university_id=university_id,
            major_department_id=major_department_id,
        )
        major_department.name = payload.name
        major_department.code = payload.short_name
        await self._commit_with_conflict_handling(entity='major_department')
        return MajorDepartmentOption(
            id=major_department.id,
            name=major_department.name,
            short_name=major_department.code,
            archived_at=(
                major_department.archived_at.isoformat()
                if major_department.archived_at is not None
                else None
            ),
        )

    async def delete_major_department(
        self,
        *,
        university_id: int,
        major_department_id: int,
        actor_user_id: int | None = None,
    ) -> None:
        major_department = await self._ensure_major_department(
            university_id=university_id,
            major_department_id=major_department_id,
        )
        linked_department = await self._session.scalar(
            select(Department.id)
            .where(
                Department.university_id == university_id,
                Department.major_department_id == major_department.id,
                Department.archived_at.is_(None),
            )
            .limit(1)
        )
        if linked_department is not None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='MAJOR_DEPARTMENT_IN_USE',
                message='This major department is still linked to one or more departments.',
            )
        if major_department.archived_at is None:
            major_department.archived_at = ensure_timezone(now())
            major_department.archived_by_user_id = actor_user_id
            await self._session.commit()

    async def create_department(
        self,
        *,
        university_id: int,
        payload: DepartmentCreateRequest,
    ) -> DepartmentRead:
        await self._ensure_unique_department(
            university_id=university_id,
            name=payload.name,
            short_name=payload.short_name,
        )
        major_department = await self._ensure_major_department(
            university_id=university_id,
            major_department_id=payload.major_department_id,
        )
        head_user = await self._ensure_head_user(
            university_id=university_id,
            head_user_id=payload.head_user_id,
        )

        department = Department(
            university_id=university_id,
            major_department_id=major_department.id,
            name=payload.name,
            short_name=_normalize_optional(payload.short_name),
            head_user_id=payload.head_user_id,
        )
        self._session.add(department)
        await self._session.flush()
        self._sync_head_user_assignment(department=department, head_user=head_user)
        await self._commit_with_conflict_handling(entity='department')
        return await self.get_department(university_id=university_id, department_id=department.id)

    async def update_department(
        self,
        *,
        university_id: int,
        department_id: int,
        payload: DepartmentUpdateRequest,
    ) -> DepartmentRead:
        await self._ensure_unique_department(
            university_id=university_id,
            name=payload.name,
            short_name=payload.short_name,
            exclude_department_id=department_id,
        )
        department = await self._load_department(
            university_id=university_id,
            department_id=department_id,
        )
        major_department = await self._ensure_major_department(
            university_id=university_id,
            major_department_id=payload.major_department_id,
        )
        previous_head_user = (
            await self._session.get(User, department.head_user_id)
            if department.head_user_id is not None
            else None
        )
        head_user = await self._ensure_head_user(
            university_id=university_id,
            head_user_id=payload.head_user_id,
        )

        department.name = payload.name
        department.short_name = _normalize_optional(payload.short_name)
        department.major_department_id = major_department.id
        department.head_user_id = payload.head_user_id
        self._clear_previous_head_user_assignment(
            department=department,
            previous_head_user=previous_head_user,
            next_head_user=head_user,
        )
        self._sync_head_user_assignment(department=department, head_user=head_user)
        await EnrollmentListingSyncService(self._session).refresh_for_department_ids(
            university_id=university_id,
            department_ids=[int(department.id)],
        )
        await self._commit_with_conflict_handling(entity='department')
        return await self.get_department(university_id=university_id, department_id=department.id)

    async def delete_department(
        self,
        *,
        university_id: int,
        department_id: int,
        actor_user_id: int | None = None,
    ) -> None:
        department = await self._load_department(
            university_id=university_id,
            department_id=department_id,
        )
        if department.archived_at is None:
            department.archived_at = ensure_timezone(now())
            department.archived_by_user_id = actor_user_id
            for program in department.programs:
                if program.archived_at is None:
                    program.archived_at = ensure_timezone(now())
                    program.archived_by_user_id = actor_user_id
            await self._session.commit()

    async def create_program(
        self,
        *,
        university_id: int,
        department_id: int,
        payload: ProgramCreateRequest,
    ) -> ProgramRead:
        await self._ensure_unique_program(
            university_id=university_id,
            name=payload.name,
            program_code=payload.program_code,
        )
        department = await self._load_department(
            university_id=university_id,
            department_id=department_id,
        )
        program = Program(
            university_id=university_id,
            department_id=department.id,
            name=payload.name,
            program_code=payload.program_code,
        )
        self._session.add(program)
        await self._commit_with_conflict_handling(entity='program')
        return ProgramRead(
            id=program.id,
            department_id=program.department_id,
            name=program.name,
            program_code=program.program_code,
            archived_at=program.archived_at.isoformat()
            if program.archived_at is not None
            else None,
        )

    async def update_program(
        self,
        *,
        university_id: int,
        program_id: int,
        payload: ProgramUpdateRequest,
    ) -> ProgramRead:
        await self._ensure_unique_program(
            university_id=university_id,
            name=payload.name,
            program_code=payload.program_code,
            exclude_program_id=program_id,
        )
        program = await self._load_program(university_id=university_id, program_id=program_id)
        program.name = payload.name
        program.program_code = payload.program_code
        await EnrollmentListingSyncService(self._session).refresh_for_program_ids(
            university_id=university_id,
            program_ids=[int(program.id)],
        )
        await self._commit_with_conflict_handling(entity='program')
        return ProgramRead(
            id=program.id,
            department_id=program.department_id,
            name=program.name,
            program_code=program.program_code,
            archived_at=program.archived_at.isoformat()
            if program.archived_at is not None
            else None,
        )

    async def delete_program(
        self,
        *,
        university_id: int,
        program_id: int,
        actor_user_id: int | None = None,
    ) -> None:
        program = await self._load_program(university_id=university_id, program_id=program_id)
        if program.archived_at is None:
            program.archived_at = ensure_timezone(now())
            program.archived_by_user_id = actor_user_id
            await self._session.commit()

    async def _validate_departments_programs_import_rows(
        self,
        *,
        university_id: int,
        rows: list[_DepartmentsProgramsImportRow],
        global_errors: list[str],
    ) -> _DepartmentsProgramsValidationResult:
        major_departments_by_code = await self._load_major_departments_by_code(
            university_id=university_id
        )
        (
            existing_departments_by_short_name,
            ambiguous_department_aliases,
        ) = await self._load_departments_by_short_name(university_id=university_id)
        existing_programs_by_code = await self._load_programs_by_code(university_id=university_id)
        existing_users_by_school_id = await self._load_users_by_school_id(
            university_id=university_id
        )
        existing_users_by_username = await self._load_users_by_username(university_id=university_id)
        departments_by_head_user_id = await self._load_departments_by_head_user_id(
            university_id=university_id
        )
        university_acronym = await self._load_university_acronym(university_id=university_id)

        preview_rows: list[DepartmentsProgramsImportRowPreview] = []
        duplicate_matches: list[DepartmentsProgramsImportDuplicateMatch] = []
        seen_major_department_codes: set[str] = set()
        seen_department_codes: set[str] = set()
        seen_program_codes: set[str] = set()
        seen_head_school_ids: set[str] = set()
        file_major_department_aliases = {
            normalized_code
            for row in rows
            if row.row_type == 'major_department'
            if (normalized_code := _normalized_key(row.entity_code)) is not None
        }
        file_department_aliases: set[str] = set()
        warning_count = 0
        error_count = len(global_errors)
        valid_rows = 0

        for row in rows:
            messages: list[str] = []
            status: Literal['valid', 'warning', 'error'] = 'valid'
            normalized_code = _normalized_key(row.entity_code)

            if row.row_type == 'major_department':
                if normalized_code is None:
                    messages.append('Major department rows require a code.')
                elif normalized_code in seen_major_department_codes:
                    messages.append('Duplicate major department code found in this file.')
                else:
                    seen_major_department_codes.add(normalized_code)

                if not row.entity_name.strip():
                    messages.append('Major department rows require a name.')
                if _normalized_key(row.major_department_alias) is not None:
                    messages.append('Major department rows must leave major_department_code blank.')
                if _normalized_key(row.department_alias) is not None:
                    messages.append('Major department rows must leave department_code blank.')
                if any(
                    _normalized_key(value) is not None
                    for value in (
                        row.head_school_id,
                        row.head_first_name,
                        row.head_last_name,
                    )
                ):
                    messages.append('Major department rows must leave head columns blank.')

                if messages:
                    status = 'error'
                elif normalized_code is not None:
                    existing_major_department = major_departments_by_code.get(normalized_code)
                    if existing_major_department is not None:
                        status = 'warning'
                        messages.append(
                            f'Major department code "{row.entity_code}" already exists as '
                            f'"{existing_major_department.name}".'
                        )
                        duplicate_matches.append(
                            DepartmentsProgramsImportDuplicateMatch(
                                row_number=row.row_number,
                                row_type='major_department',
                                duplicate_kind='major_department',
                                entity_code=row.entity_code,
                                entity_name=row.entity_name,
                                existing_id=existing_major_department.id,
                                existing_name=existing_major_department.name,
                            )
                        )
            elif row.row_type == 'department':
                if normalized_code is None:
                    messages.append('Department rows require a code.')
                    status = 'error'
                elif normalized_code in seen_department_codes:
                    messages.append('Duplicate department code found in this file.')
                    status = 'error'
                else:
                    seen_department_codes.add(normalized_code)

                if not row.entity_name.strip():
                    messages.append('Department rows require a name.')
                    status = 'error'

                major_alias = _normalized_key(row.major_department_alias)
                if major_alias is None:
                    messages.append('Department rows require a major_department_code.')
                    status = 'error'
                elif (
                    major_alias not in major_departments_by_code
                    and major_alias not in file_major_department_aliases
                ):
                    messages.append(
                        f'Unknown major department code "{row.major_department_alias}".'
                    )
                    status = 'error'
                if normalized_code is not None and normalized_code in ambiguous_department_aliases:
                    messages.append(
                        f'Multiple existing departments already use the code "{row.entity_code}".'
                    )
                    status = 'error'
                if _normalized_key(row.department_alias) is not None:
                    messages.append('Department rows must leave department_code blank.')
                    status = 'error'

                warn_missing_head_columns = row.missing_optional_headers and not any(
                    _normalized_key(value) is not None
                    for value in (
                        row.head_school_id,
                        row.head_first_name,
                        row.head_last_name,
                    )
                )

                head_values_present = {
                    'school_id': _normalized_key(row.head_school_id) is not None,
                    'first_name': _normalized_key(row.head_first_name) is not None,
                    'last_name': _normalized_key(row.head_last_name) is not None,
                }
                if any(head_values_present.values()) and not all(head_values_present.values()):
                    messages.append(
                        'Department rows defining a head must include head_school_id, '
                        'head_first_name, and head_last_name.'
                    )
                    status = 'error'
                elif all(head_values_present.values()):
                    try:
                        normalized_head_school_id = self._normalize_import_head_school_id(
                            row.head_school_id or ''
                        )
                    except UniversitySetupServiceError as exc:
                        normalized_head_school_id = row.head_school_id or ''
                        messages.append(exc.message)
                        status = 'error'

                    try:
                        normalized_head_first_name = self._normalize_import_head_name(
                            row.head_first_name or '',
                            label='Head first name',
                        )
                    except UniversitySetupServiceError as exc:
                        normalized_head_first_name = row.head_first_name or ''
                        messages.append(exc.message)
                        status = 'error'

                    try:
                        normalized_head_last_name = self._normalize_import_head_name(
                            row.head_last_name or '',
                            label='Head last name',
                        )
                    except UniversitySetupServiceError as exc:
                        normalized_head_last_name = row.head_last_name or ''
                        messages.append(exc.message)
                        status = 'error'

                    normalized_head_school_key = _normalized_key(normalized_head_school_id)
                    if normalized_head_school_key is not None:
                        if normalized_head_school_key in seen_head_school_ids:
                            messages.append(
                                'Duplicate department head School ID found in this file.'
                            )
                            status = 'error'
                        else:
                            seen_head_school_ids.add(normalized_head_school_key)
                    if normalized_head_school_key is not None and not any(
                        message.endswith('is required.') for message in messages
                    ):
                        try:
                            derived_username = derive_username_from_acronym_school_id(
                                university_acronym,
                                normalized_head_school_id,
                            )
                        except ValueError as exc:
                            messages.append(str(exc))
                            derived_username = None
                            status = 'error'

                        existing_head_user = existing_users_by_school_id.get(
                            normalized_head_school_key
                        )
                        existing_username_user = (
                            existing_users_by_username.get(_normalized_key(derived_username))
                            if derived_username is not None
                            else None
                        )
                        if (
                            existing_head_user is None
                            and existing_username_user is not None
                            and existing_username_user.university_id == university_id
                        ):
                            messages.append(
                                'Head School ID derives a username that already exists.'
                            )
                            status = 'error'
                        elif existing_head_user is not None:
                            status = 'warning'
                            existing_head_department = departments_by_head_user_id.get(
                                existing_head_user.id
                            )
                            existing_head_name = (
                                _full_name(
                                    existing_head_user.first_name,
                                    existing_head_user.last_name,
                                )
                                or existing_head_user.username
                            )
                            messages.append(
                                f'Head School ID "{normalized_head_school_id}" already exists '
                                f'as "{existing_head_name}".'
                            )
                            if existing_head_department is not None:
                                messages.append(
                                    f'Replace mode will move this head from '
                                    f'"{existing_head_department.name}" to "{row.entity_name}".'
                                )
                            duplicate_matches.append(
                                DepartmentsProgramsImportDuplicateMatch(
                                    row_number=row.row_number,
                                    row_type='department',
                                    duplicate_kind='head_user',
                                    entity_code=normalized_head_school_id,
                                    entity_name=_full_name(
                                        normalized_head_first_name,
                                        normalized_head_last_name,
                                    )
                                    or row.entity_name,
                                    existing_id=existing_head_user.id,
                                    existing_name=_full_name(
                                        existing_head_user.first_name,
                                        existing_head_user.last_name,
                                    )
                                    or existing_head_user.username,
                                )
                            )

                if status != 'error' and normalized_code is not None:
                    file_department_aliases.add(normalized_code)
                    existing_department = existing_departments_by_short_name.get(normalized_code)
                    if existing_department is not None:
                        status = 'warning'
                        messages.append(
                            f'Department code "{row.entity_code}" already exists as '
                            f'"{existing_department.name}".'
                        )
                        duplicate_matches.append(
                            DepartmentsProgramsImportDuplicateMatch(
                                row_number=row.row_number,
                                row_type='department',
                                duplicate_kind='department',
                                entity_code=row.entity_code,
                                entity_name=row.entity_name,
                                existing_id=existing_department.id,
                                existing_name=existing_department.name,
                            )
                        )
                    if warn_missing_head_columns:
                        status = 'warning'
                        messages.append(
                            'Department head columns are optional. They were omitted from this '
                            'file, so head assignment will be skipped for this row.'
                        )
                elif status != 'error' and warn_missing_head_columns:
                    status = 'warning'
                    messages.append(
                        'Department head columns are optional. They were omitted from this file, '
                        'so head assignment will be skipped for this row.'
                    )
            else:
                if normalized_code is None:
                    messages.append('Program rows require a code.')
                elif normalized_code in seen_program_codes:
                    messages.append('Duplicate program code found in this file.')
                else:
                    seen_program_codes.add(normalized_code)

                if not row.entity_name.strip():
                    messages.append('Program rows require a name.')

                department_alias = _normalized_key(row.department_alias)
                if department_alias is None:
                    messages.append('Program rows require a department_code.')
                elif department_alias in ambiguous_department_aliases:
                    messages.append(
                        'Multiple existing departments already use the code '
                        f'"{row.department_alias}".'
                    )
                else:
                    existing_department = existing_departments_by_short_name.get(department_alias)
                    if (
                        department_alias not in file_department_aliases
                        and existing_department is None
                    ):
                        messages.append(f'Unknown department code "{row.department_alias}".')
                if _normalized_key(row.major_department_alias) is not None:
                    messages.append('Program rows must leave major_department_code blank.')
                if any(
                    _normalized_key(value) is not None
                    for value in (
                        row.head_school_id,
                        row.head_first_name,
                        row.head_last_name,
                    )
                ):
                    messages.append('Program rows must leave head columns blank.')

                if messages:
                    status = 'error'
                elif normalized_code is not None:
                    existing_program = existing_programs_by_code.get(normalized_code)
                    if existing_program is not None:
                        status = 'warning'
                        messages.append(
                            f'Program code "{row.entity_code}" already exists as '
                            f'"{existing_program.name}".'
                        )
                        duplicate_matches.append(
                            DepartmentsProgramsImportDuplicateMatch(
                                row_number=row.row_number,
                                row_type='program',
                                duplicate_kind='program',
                                entity_code=row.entity_code,
                                entity_name=row.entity_name,
                                existing_id=existing_program.id,
                                existing_name=existing_program.name,
                            )
                        )

            if status == 'warning':
                warning_count += 1
                valid_rows += 1
            elif status == 'error':
                error_count += 1
            else:
                valid_rows += 1

            preview_rows.append(
                DepartmentsProgramsImportRowPreview(
                    row_number=row.row_number,
                    row_type=row.row_type,
                    entity_code=row.entity_code,
                    entity_name=row.entity_name,
                    major_department_alias=row.major_department_alias,
                    department_alias=row.department_alias,
                    head_school_id=row.head_school_id,
                    head_first_name=row.head_first_name,
                    head_last_name=row.head_last_name,
                    status=status,
                    messages=messages,
                )
            )

        return _DepartmentsProgramsValidationResult(
            rows=preview_rows,
            duplicate_matches=duplicate_matches,
            global_errors=global_errors,
            rows_detected=len(rows),
            valid_rows=valid_rows,
            warning_count=warning_count,
            error_count=error_count,
        )

    async def _load_major_departments_by_code(
        self,
        *,
        university_id: int,
    ) -> dict[str, MajorDepartment]:
        result = await self._session.execute(
            select(MajorDepartment).where(
                MajorDepartment.university_id == university_id,
                MajorDepartment.archived_at.is_(None),
            )
        )
        return {
            key: major_department
            for major_department in result.scalars().all()
            if (key := _normalized_key(major_department.code)) is not None
        }

    async def _load_departments_by_short_name(
        self,
        *,
        university_id: int,
    ) -> tuple[dict[str, Department], set[str]]:
        result = await self._session.execute(
            select(Department).where(Department.university_id == university_id)
        )
        departments_by_short_name: dict[str, Department] = {}
        duplicates: set[str] = set()
        for department in result.scalars().all():
            key = _normalized_key(department.short_name)
            if key is None:
                continue
            if key in departments_by_short_name:
                duplicates.add(key)
                continue
            departments_by_short_name[key] = department
        for key in duplicates:
            departments_by_short_name.pop(key, None)
        return departments_by_short_name, duplicates

    async def _load_programs_by_code(
        self,
        *,
        university_id: int,
    ) -> dict[str, Program]:
        result = await self._session.execute(
            select(Program).where(Program.university_id == university_id)
        )
        return {
            key: program
            for program in result.scalars().all()
            if (key := _normalized_key(program.program_code)) is not None
        }

    async def _load_users_by_school_id(
        self,
        *,
        university_id: int,
    ) -> dict[str, User]:
        result = await self._session.execute(
            select(User)
            .options(selectinload(User.user_roles).selectinload(UserRole.role))
            .where(User.university_id == university_id)
        )
        users_by_school_id: dict[str, User] = {}
        for user in result.scalars().unique().all():
            key = _normalized_key(user.school_id)
            if key is not None and key not in users_by_school_id:
                users_by_school_id[key] = user
        return users_by_school_id

    async def _load_users_by_username(
        self,
        *,
        university_id: int,
    ) -> dict[str, User]:
        result = await self._session.execute(
            select(User).where(User.university_id == university_id)
        )
        users_by_username: dict[str, User] = {}
        for user in result.scalars().all():
            key = _normalized_key(user.username)
            if key is not None and key not in users_by_username:
                users_by_username[key] = user
        return users_by_username

    async def _load_departments_by_head_user_id(
        self,
        *,
        university_id: int,
    ) -> dict[int, Department]:
        result = await self._session.execute(
            select(Department).where(
                Department.university_id == university_id,
                Department.head_user_id.is_not(None),
            )
        )
        return {
            int(department.head_user_id): department
            for department in result.scalars().all()
            if department.head_user_id is not None
        }

    async def _load_department_head_role(self) -> Role:
        role = await self._session.scalar(
            select(Role).where(Role.name == RoleName.DEPARTMENT_HEAD.value).limit(1)
        )
        if role is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='ROLE_INVALID',
                message='Department head role is unavailable.',
            )
        return role

    async def _load_university_acronym(self, *, university_id: int) -> str:
        acronym = await self._session.scalar(
            select(University.acronym).where(University.id == university_id).limit(1)
        )
        if not acronym:
            raise UniversitySetupServiceError(
                status_code=400,
                code='UNIVERSITY_NOT_FOUND',
                message='University not found.',
            )
        return str(acronym)

    def _normalize_import_head_school_id(self, raw: str) -> str:
        try:
            return normalize_school_id(raw, max_length=100)
        except ValueError as exc:
            raise UniversitySetupServiceError(
                status_code=400,
                code='SCHOOL_ID_INVALID',
                message=str(exc),
            ) from exc

    def _normalize_import_head_name(self, raw: str, *, label: str) -> str:
        try:
            return normalize_person_name(raw, field_label=label, max_length=100)
        except ValueError as exc:
            raise UniversitySetupServiceError(
                status_code=400,
                code='NAME_INVALID',
                message=str(exc),
            ) from exc

    async def _ensure_import_head_user_role(self, *, user: User, role_id: int) -> None:
        existing_role_id = await self._session.scalar(
            select(UserRole.role_id).where(
                UserRole.user_id == user.id,
                UserRole.role_id == role_id,
            )
        )
        if existing_role_id is None:
            self._session.add(UserRole(user_id=user.id, role_id=role_id))

    async def _assign_import_head_user(
        self,
        *,
        university_id: int,
        department: Department,
        head_user: User,
    ) -> None:
        previous_head_user = (
            await self._session.get(User, department.head_user_id)
            if department.head_user_id is not None and department.head_user_id != head_user.id
            else None
        )
        result = await self._session.execute(
            select(Department).where(
                Department.university_id == university_id,
                Department.head_user_id == head_user.id,
                Department.id != department.id,
            )
        )
        for linked_department in result.scalars().all():
            linked_department.head_user_id = None
        if previous_head_user is not None and previous_head_user.department_id == department.id:
            previous_head_user.department_id = None
            previous_head_user.program_id = None
        department.head_user_id = head_user.id
        head_user.department_id = department.id
        head_user.program_id = None

    async def _load_department(
        self,
        *,
        university_id: int,
        department_id: int,
        include_archived: bool = False,
    ) -> Department:
        result = await self._session.execute(
            select(Department)
            .options(
                selectinload(Department.programs),
                selectinload(Department.major_department),
            )
            .where(
                Department.id == department_id,
                Department.university_id == university_id,
                *(() if include_archived else (Department.archived_at.is_(None),)),
            )
        )
        department = result.scalars().unique().one_or_none()
        if department is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='DEPARTMENT_NOT_FOUND',
                message='Department not found.',
            )
        return department

    async def _load_program(
        self,
        *,
        university_id: int,
        program_id: int,
        include_archived: bool = False,
    ) -> Program:
        result = await self._session.execute(
            select(Program).where(
                Program.id == program_id,
                Program.university_id == university_id,
                *(() if include_archived else (Program.archived_at.is_(None),)),
            )
        )
        program = result.scalars().one_or_none()
        if program is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='PROGRAM_NOT_FOUND',
                message='Program not found.',
            )
        await self._load_department(
            university_id=university_id,
            department_id=program.department_id,
        )
        return program

    async def _ensure_unique_department(
        self,
        *,
        university_id: int,
        name: str,
        short_name: str | None,
        exclude_department_id: int | None = None,
    ) -> None:
        normalized_name = _normalize_optional(name)
        if normalized_name is not None:
            duplicate_name_query = select(Department.id).where(
                Department.university_id == university_id,
                func.lower(Department.name) == normalized_name.lower(),
            )
            if exclude_department_id is not None:
                duplicate_name_query = duplicate_name_query.where(
                    Department.id != exclude_department_id
                )
            duplicate_name = await self._session.scalar(duplicate_name_query.limit(1))
            if duplicate_name is not None:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='DEPARTMENT_CONFLICT',
                    message=DEPARTMENT_NAME_DUPLICATE_MESSAGE,
                )

        normalized_short_name = _normalize_optional(short_name)
        if normalized_short_name is None:
            return

        duplicate_code_query = select(Department.id).where(
            Department.university_id == university_id,
            func.lower(Department.short_name) == normalized_short_name.lower(),
        )
        if exclude_department_id is not None:
            duplicate_code_query = duplicate_code_query.where(
                Department.id != exclude_department_id
            )
        duplicate_code = await self._session.scalar(duplicate_code_query.limit(1))
        if duplicate_code is not None:
            raise UniversitySetupServiceError(
                status_code=409,
                code='DEPARTMENT_CODE_CONFLICT',
                message=DEPARTMENT_CODE_DUPLICATE_MESSAGE,
            )

    async def _ensure_unique_program(
        self,
        *,
        university_id: int,
        name: str,
        program_code: str,
        exclude_program_id: int | None = None,
    ) -> None:
        normalized_name = _normalize_optional(name)
        if normalized_name is not None:
            duplicate_name_query = select(Program.id).where(
                Program.university_id == university_id,
                func.lower(Program.name) == normalized_name.lower(),
            )
            if exclude_program_id is not None:
                duplicate_name_query = duplicate_name_query.where(Program.id != exclude_program_id)
            duplicate_name = await self._session.scalar(duplicate_name_query.limit(1))
            if duplicate_name is not None:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='PROGRAM_NAME_CONFLICT',
                    message=PROGRAM_NAME_DUPLICATE_MESSAGE,
                )

        normalized_program_code = _normalize_optional(program_code)
        if normalized_program_code is None:
            return

        duplicate_code_query = select(Program.id).where(
            Program.university_id == university_id,
            func.lower(Program.program_code) == normalized_program_code.lower(),
        )
        if exclude_program_id is not None:
            duplicate_code_query = duplicate_code_query.where(Program.id != exclude_program_id)
        duplicate_code = await self._session.scalar(duplicate_code_query.limit(1))
        if duplicate_code is not None:
            raise UniversitySetupServiceError(
                status_code=409,
                code='PROGRAM_CONFLICT',
                message=PROGRAM_DUPLICATE_MESSAGE,
            )

    async def _load_subject(
        self,
        *,
        university_id: int,
        subject_id: int,
        include_archived: bool = False,
    ) -> Subject:
        result = await self._session.execute(
            select(Subject).where(
                Subject.id == subject_id,
                Subject.university_id == university_id,
                *(() if include_archived else (Subject.archived_at.is_(None),)),
            )
        )
        subject = result.scalars().one_or_none()
        if subject is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='SUBJECT_NOT_FOUND',
                message='Subject not found.',
            )
        return subject

    async def _load_subjects_by_course_code(self, *, university_id: int) -> dict[str, Subject]:
        result = await self._session.execute(
            select(Subject).where(Subject.university_id == university_id)
        )
        subjects: dict[str, Subject] = {}
        for subject in result.scalars().all():
            key = _normalized_key(subject.subject_name_abbreviated)
            if key is not None and key not in subjects:
                subjects[key] = subject
        return subjects

    async def _ensure_subject_course_code_available(
        self,
        *,
        university_id: int,
        course_code: str,
        exclude_subject_id: int | None = None,
    ) -> None:
        normalized_code = _normalized_key(course_code)
        if normalized_code is None:
            return

        existing_subjects = await self._load_subjects_by_course_code(university_id=university_id)
        existing_subject = existing_subjects.get(normalized_code)
        if existing_subject is None:
            return
        if exclude_subject_id is not None and int(existing_subject.id) == int(exclude_subject_id):
            return

        raise UniversitySetupServiceError(
            status_code=409,
            code='SUBJECT_CONFLICT',
            message=SUBJECT_DUPLICATE_MESSAGE,
        )

    async def _load_faculty_by_school_id(self, *, university_id: int) -> dict[str, User]:
        result = await self._session.execute(
            select(User)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.university_id == university_id,
                User.is_active.is_(True),
                Role.name.in_([RoleName.FACULTY.value, RoleName.DEPARTMENT_HEAD.value]),
            )
        )
        faculty_by_school_id: dict[str, User] = {}
        for user in result.scalars().all():
            key = _normalized_key(user.school_id)
            if key is not None and key not in faculty_by_school_id:
                faculty_by_school_id[key] = user
        return faculty_by_school_id

    async def _load_school_terms_by_label(
        self, *, university_id: int
    ) -> dict[tuple[str | None, str | None], SchoolTerm]:
        result = await self._session.execute(
            select(SchoolTerm, SchoolYear.year_start, SchoolYear.year_end)
            .join(SchoolYear, SchoolTerm.school_year_id == SchoolYear.id)
            .where(SchoolTerm.university_id == university_id)
        )
        terms_by_label: dict[tuple[str | None, str | None], SchoolTerm] = {}
        for school_term, year_start, year_end in result.all():
            academic_year_label = f'{year_start}-{year_end}'
            semester_label = (
                school_term.semester.value
                if hasattr(school_term.semester, 'value')
                else str(school_term.semester)
            )
            key = (
                _normalized_key(academic_year_label),
                _normalized_key(semester_label),
            )
            if key not in terms_by_label:
                terms_by_label[key] = school_term
        return terms_by_label

    async def _load_modalities_by_name(self) -> dict[str, Modality]:
        result = await self._session.execute(select(Modality))
        modalities_by_name: dict[str, Modality] = {}
        for modality in result.scalars().all():
            label = modality.name.value if hasattr(modality.name, 'value') else str(modality.name)
            key = _normalized_key(label)
            if key is not None and key not in modalities_by_name:
                modalities_by_name[key] = modality
        return modalities_by_name

    async def _load_subject_offerings_by_edp_code(
        self, *, university_id: int
    ) -> dict[str, _ExistingSubjectOfferingImportSummary]:
        subject_alias = aliased(Subject)
        school_term_alias = aliased(SchoolTerm)
        school_year_alias = aliased(SchoolYear)
        result = await self._session.execute(
            select(
                SubjectOffering,
                subject_alias.subject_name_abbreviated,
                subject_alias.subject_full_name,
                school_term_alias.semester,
                school_year_alias.year_start,
                school_year_alias.year_end,
            )
            .join(subject_alias, SubjectOffering.subject_id == subject_alias.id)
            .join(
                school_term_alias,
                SubjectOffering.school_term_id == school_term_alias.id,
            )
            .join(
                school_year_alias,
                school_term_alias.school_year_id == school_year_alias.id,
            )
            .where(
                SubjectOffering.university_id == university_id,
                SubjectOffering.archived_at.is_(None),
                subject_alias.archived_at.is_(None),
            )
        )
        offerings_by_edp_code: dict[str, _ExistingSubjectOfferingImportSummary] = {}
        for (
            offering,
            course_code,
            descriptive_title,
            semester,
            year_start,
            year_end,
        ) in result.all():
            key = _normalized_key(offering.edp_code)
            if key is not None and key not in offerings_by_edp_code:
                semester_label = semester.value if hasattr(semester, 'value') else str(semester)
                offerings_by_edp_code[key] = _ExistingSubjectOfferingImportSummary(
                    offering=offering,
                    course_code=course_code,
                    descriptive_title=descriptive_title,
                    academic_term_label=f'{year_start}-{year_end} · {semester_label}',
                    academic_year_label=f'{year_start}-{year_end}',
                    semester_label=semester_label,
                    historical_edp_code=offering.historical_edp_code,
                )
        return offerings_by_edp_code

    async def _load_subject_offerings_by_term_historical_edp_code(
        self, *, university_id: int
    ) -> dict[tuple[str, str, str], _ExistingSubjectOfferingImportSummary]:
        offerings_by_historical_edp: dict[
            tuple[str, str, str], _ExistingSubjectOfferingImportSummary
        ] = {}
        for summary in (
            await self._load_subject_offerings_by_edp_code(university_id=university_id)
        ).values():
            alias_key = _normalized_key(summary.historical_edp_code)
            academic_year_key = _normalized_key(summary.academic_year_label)
            semester_key = _normalized_key(summary.semester_label)
            if alias_key is None or academic_year_key is None or semester_key is None:
                continue
            composite_key = (academic_year_key, semester_key, alias_key)
            offerings_by_historical_edp.setdefault(composite_key, summary)
        return offerings_by_historical_edp

    async def _load_students_by_school_id(self, *, university_id: int) -> dict[str, User]:
        result = await self._session.execute(
            select(User)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.university_id == university_id,
                User.is_active.is_(True),
                User.status == UserStatus.ACTIVE.value,
                Role.name == RoleName.STUDENT.value,
            )
        )
        students_by_school_id: dict[str, User] = {}
        for user in result.scalars().all():
            key = _normalized_key(user.school_id)
            if key is not None and key not in students_by_school_id:
                students_by_school_id[key] = user
        return students_by_school_id

    async def _load_existing_enrollments(
        self, *, university_id: int
    ) -> dict[tuple[int, int], Enrollment]:
        result = await self._session.execute(
            select(Enrollment).where(Enrollment.university_id == university_id)
        )
        return {
            (
                int(enrollment.student_id),
                int(enrollment.subject_offering_id),
            ): enrollment
            for enrollment in result.scalars().all()
        }

    async def _load_faculty_by_full_name(self, *, university_id: int) -> dict[str, User | None]:
        result = await self._session.execute(
            select(User)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.university_id == university_id,
                User.is_active.is_(True),
                Role.name == RoleName.FACULTY.value,
            )
        )
        grouped: dict[str, list[User]] = defaultdict(list)
        for user in result.scalars().all():
            key = _normalized_key(_full_name(user.first_name, user.last_name))
            if key is not None:
                grouped[key].append(user)
        resolved: dict[str, User | None] = {}
        for key, users in grouped.items():
            resolved[key] = users[0] if len(users) == 1 else None
        return resolved

    async def _resolve_historical_import_context(
        self,
        *,
        university_id: int,
        metadata: HistoricalEvaluationsImportMetadata,
    ) -> tuple[
        _HistoricalEvaluationImportMetadata,
        EvaluationTemplate,
        EvaluationTemplateVersion | None,
    ]:
        import_mode = HistoricalEvaluationImportMode(metadata.import_mode)
        evaluator_source = HistoricalEvaluationEvaluatorSource(metadata.evaluator_source)
        major_department = await self._ensure_major_department(
            university_id=university_id,
            major_department_id=metadata.major_department_id,
        )
        (
            template,
            template_version,
            template_context,
        ) = await self._load_historical_template_context(
            university_id=university_id,
            template_id=metadata.template_id,
            template_version_number=metadata.template_version_number,
            evaluator_source=evaluator_source,
        )

        return (
            _HistoricalEvaluationImportMetadata(
                source_label=metadata.source_label,
                academic_year_label=metadata.academic_year_label,
                semester_label=metadata.semester_label,
                major_department_id=int(major_department.id),
                major_department_label=major_department.name,
                group_id=metadata.group_id,
                import_mode=import_mode,
                evaluator_source=evaluator_source,
                template_id=metadata.template_id,
                template_version_number=metadata.template_version_number,
                template_context=template_context,
            ),
            template,
            template_version,
        )

    async def _load_historical_template_context(
        self,
        *,
        university_id: int,
        template_id: int,
        template_version_number: int,
        evaluator_source: HistoricalEvaluationEvaluatorSource = (
            HistoricalEvaluationEvaluatorSource.STUDENT
        ),
    ) -> tuple[
        EvaluationTemplate,
        EvaluationTemplateVersion | None,
        _HistoricalEvaluationTemplateContext,
    ]:
        template = await self._session.scalar(
            select(EvaluationTemplate)
            .where(
                EvaluationTemplate.id == template_id,
                EvaluationTemplate.university_id == university_id,
            )
            .options(
                selectinload(EvaluationTemplate.criteria),
                selectinload(EvaluationTemplate.questions),
            )
        )
        if template is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='HISTORICAL_TEMPLATE_INVALID',
                message='Select a valid evaluation template for this university.',
            )
        expected_evaluator = (
            IntendedEvaluator.STUDENT
            if evaluator_source is HistoricalEvaluationEvaluatorSource.STUDENT
            else IntendedEvaluator.DEPARTMENT_HEAD
        )
        if template.intended_evaluator not in {
            expected_evaluator,
            IntendedEvaluator.SHARED,
        }:
            raise UniversitySetupServiceError(
                status_code=400,
                code='HISTORICAL_TEMPLATE_EVALUATOR_INVALID',
                message='Select a template that matches the historical evaluator source.',
            )

        template_version = await self._session.scalar(
            select(EvaluationTemplateVersion).where(
                EvaluationTemplateVersion.template_id == template.id,
                EvaluationTemplateVersion.version_number == template_version_number,
            )
        )
        if template_version is None and int(template.version) != int(template_version_number):
            raise UniversitySetupServiceError(
                status_code=400,
                code='HISTORICAL_TEMPLATE_VERSION_INVALID',
                message='Select a valid template version before importing historical evaluations.',
            )

        template_context = (
            _build_historical_template_context_from_payload(template_version.payload)
            if template_version is not None
            else None
        )
        if template_context is None:
            if template_version is not None and int(template.version) != int(
                template_version_number
            ):
                raise UniversitySetupServiceError(
                    status_code=400,
                    code='HISTORICAL_TEMPLATE_STRUCTURE_INVALID',
                    message=(
                        'The selected template version does not contain the structure required '
                        'for historical import validation.'
                    ),
                )
            template_context = _build_historical_template_context_from_template(template)

        return template, template_version, template_context

    async def _load_historical_archive_template_context(
        self,
        archive: HistoricalEvaluationArchive,
    ) -> _HistoricalEvaluationTemplateContext:
        if archive.template_version is not None:
            context = _build_historical_template_context_from_payload(
                archive.template_version.payload
            )
            if context is not None:
                return context
        if archive.template is not None:
            return _build_historical_template_context_from_template(archive.template)
        return _build_historical_template_context_from_records(archive.records)

    async def _load_historical_taxonomy_mapping_summaries(
        self,
        *,
        university_id: int,
        rows: list[_HistoricalEvaluationImportRow],
    ) -> list[HistoricalTaxonomyMappingSummary]:
        context = await self._load_historical_taxonomy_option_context(university_id=university_id)

        return [
            *_build_historical_taxonomy_mapping_summaries(
                label_type='major_department',
                source_labels={
                    row.major_department_label.strip()
                    for row in rows
                    if row.major_department_label.strip()
                },
                candidates=list(context.major_departments),
            ),
            *_build_historical_taxonomy_mapping_summaries(
                label_type='department',
                source_labels={
                    row.department_label.strip()
                    for row in rows
                    if row.department_label is not None and row.department_label.strip()
                },
                candidates=[
                    (candidate_id, candidate_label, candidate_code)
                    for (
                        candidate_id,
                        candidate_label,
                        candidate_code,
                        _major_department_id,
                    ) in context.departments
                ],
            ),
            *_build_historical_taxonomy_mapping_summaries(
                label_type='program',
                source_labels={
                    row.program_label.strip()
                    for row in rows
                    if row.program_label is not None and row.program_label.strip()
                },
                candidates=[
                    (candidate_id, candidate_label, candidate_code)
                    for (
                        candidate_id,
                        candidate_label,
                        candidate_code,
                        _department_id,
                    ) in context.programs
                ],
            ),
        ]

    async def _load_historical_taxonomy_option_context(
        self,
        *,
        university_id: int,
    ) -> _HistoricalTaxonomyOptionContext:
        major_department_result = await self._session.execute(
            select(MajorDepartment)
            .where(
                MajorDepartment.university_id == university_id,
                MajorDepartment.archived_at.is_(None),
            )
            .order_by(MajorDepartment.name.asc(), MajorDepartment.id.asc())
        )
        department_result = await self._session.execute(
            select(Department)
            .where(
                Department.university_id == university_id,
                Department.archived_at.is_(None),
            )
            .order_by(Department.name.asc(), Department.id.asc())
        )
        program_result = await self._session.execute(
            select(Program)
            .where(
                Program.university_id == university_id,
                Program.archived_at.is_(None),
            )
            .order_by(Program.name.asc(), Program.id.asc())
        )
        return _HistoricalTaxonomyOptionContext(
            major_departments=[
                (int(item.id), item.name, item.code)
                for item in major_department_result.scalars().all()
            ],
            departments=[
                (
                    int(item.id),
                    item.name,
                    item.short_name,
                    int(item.major_department_id),
                )
                for item in department_result.scalars().all()
            ],
            programs=[
                (int(item.id), item.name, item.program_code, int(item.department_id))
                for item in program_result.scalars().all()
            ],
        )

    async def _validate_historical_evaluation_import_rows(
        self,
        *,
        university_id: int,
        metadata: _HistoricalEvaluationImportMetadata,
        rows: list[_HistoricalEvaluationImportRow],
        global_errors: list[str],
        taxonomy_context: _HistoricalTaxonomyOptionContext | None = None,
        taxonomy_mappings: list[HistoricalTaxonomyMappingInput] | None = None,
        row_resolutions: list[HistoricalImportRowResolutionInput] | None = None,
    ) -> _HistoricalEvaluationImportValidationResult:
        if taxonomy_context is None:
            taxonomy_context = await self._load_historical_taxonomy_option_context(
                university_id=university_id
            )
        students_by_school_id = await self._load_students_by_school_id(university_id=university_id)
        faculty_by_school_id = await self._load_faculty_by_school_id(university_id=university_id)
        faculty_by_full_name = await self._load_faculty_by_full_name(university_id=university_id)
        offerings_by_edp_code = await self._load_subject_offerings_by_edp_code(
            university_id=university_id
        )
        offerings_by_historical_edp = (
            await self._load_subject_offerings_by_term_historical_edp_code(
                university_id=university_id
            )
        )
        template_context = metadata.template_context
        expected_section_numbers = [section.section_number for section in template_context.criteria]
        expected_sections_by_number = {
            section.section_number: section for section in template_context.criteria
        }
        expected_open_response_orders = [
            question.response_order for question in template_context.open_questions
        ]
        likert_min, likert_max = _historical_likert_bounds(template_context.likert_scale)
        expected_term_key = _canonicalize_historical_term_key(
            academic_year_label=metadata.academic_year_label,
            semester_label=metadata.semester_label,
        )
        taxonomy_mapping_lookup = _build_effective_historical_taxonomy_mapping_lookup(
            rows=rows,
            taxonomy_context=taxonomy_context,
            mappings=taxonomy_mappings or [],
        )
        row_resolution_lookup = _build_historical_row_resolution_lookup(row_resolutions or [])
        major_department_meta_by_id = {
            candidate_id: (candidate_label, candidate_code)
            for candidate_id, candidate_label, candidate_code in taxonomy_context.major_departments
        }
        department_major_by_id = {
            candidate_id: major_department_id
            for (
                candidate_id,
                _candidate_label,
                _candidate_code,
                major_department_id,
            ) in taxonomy_context.departments
        }
        selected_major_label, selected_major_code = major_department_meta_by_id.get(
            metadata.major_department_id,
            (metadata.major_department_label, None),
        )
        selected_major_family = _historical_major_department_family_from_candidate(
            label=selected_major_label,
            code=selected_major_code,
        )
        selected_major_keys = {
            key
            for key in (
                _normalized_key(selected_major_label),
                _normalized_key(selected_major_code),
            )
            if key is not None
        }

        seen_keys: dict[tuple[str, str, str], list[int]] = {}
        preview_rows: list[HistoricalEvaluationsImportRowPreview] = []
        duplicate_candidates: list[HistoricalEvaluationsImportDuplicateCandidate] = []
        valid_rows = 0
        warning_count = 0
        error_count = len(global_errors)

        for row in rows:
            messages: list[str] = []
            status: Literal['valid', 'warning', 'error'] = 'valid'
            resolved_taxonomy = _resolve_historical_row_taxonomy(
                row=row,
                row_resolution_lookup=row_resolution_lookup,
                taxonomy_mapping_lookup=taxonomy_mapping_lookup,
                taxonomy_context=taxonomy_context,
            )
            row_major_key = _normalized_key(row.major_department_label)
            row_major_matches_selected = False
            if row_major_key is None:
                row_major_matches_selected = True
            elif resolved_taxonomy.resolved_major_department_id is not None:
                resolved_major_label, resolved_major_code = major_department_meta_by_id.get(
                    int(resolved_taxonomy.resolved_major_department_id),
                    (resolved_taxonomy.resolved_major_department_label, None),
                )
                row_major_matches_selected = int(
                    resolved_taxonomy.resolved_major_department_id
                ) == metadata.major_department_id or (
                    selected_major_family is not None
                    and _historical_major_department_family_from_candidate(
                        label=resolved_major_label,
                        code=resolved_major_code,
                    )
                    == selected_major_family
                )
            else:
                row_major_matches_selected = row_major_key in selected_major_keys or (
                    selected_major_family is not None
                    and _historical_major_department_family_from_value(row.major_department_label)
                    == selected_major_family
                )
            if not row_major_matches_selected:
                messages.append(
                    'Row major department must match the selected major department '
                    f'"{metadata.major_department_label}".'
                )
                status = 'error'
            resolved_taxonomy.resolved_major_department_id = metadata.major_department_id
            resolved_taxonomy.resolved_major_department_label = metadata.major_department_label
            resolved_taxonomy.major_department_resolution_status = (
                HistoricalTaxonomyResolutionStatus.CONFIRMED
            )
            resolved_taxonomy.suggested_major_department_id = None
            resolved_taxonomy.suggested_major_department_label = None

            if _normalized_key(row.student_school_id) is None:
                messages.append('Student school ID is required.')
                status = 'error'
            if _normalized_key(row.student_last_name) is None:
                messages.append('Student last name is required.')
                status = 'error'
            if _normalized_key(row.student_first_name) is None:
                messages.append('Student first name is required.')
                status = 'error'
            if _normalized_key(row.subject_offering_edp_code) is None:
                messages.append('Offering code is required.')
                status = 'error'
            if _normalized_key(row.subject_title) is None:
                messages.append('Subject title is required.')
                status = 'error'
            if _normalized_key(row.faculty_last_name) is None:
                messages.append('Faculty last name is required.')
                status = 'error'
            if _normalized_key(row.faculty_first_name) is None:
                messages.append('Faculty first name is required.')
                status = 'error'
            if _normalize_historical_optional(row.active_term_label) is None:
                messages.append('Active term is required to verify the selected academic term.')
                status = 'error'
            if row.registered_on is None:
                messages.append('Registered on must be a valid date and time.')
                status = 'error'
            if not row.sections:
                messages.append('At least one section with answers or score is required.')
                status = 'error'

            row_term_key = _parse_historical_active_term_key(row.active_term_label)
            if row.active_term_label is not None and row_term_key is None:
                messages.append(
                    'Active term must include an academic year and semester, such as '
                    '"2024-2025 1st sem".'
                )
                status = 'error'
            elif (
                expected_term_key is not None
                and row_term_key is not None
                and row_term_key != expected_term_key
            ):
                messages.append(
                    'Active term does not match selected academic year and semester for this '
                    f'import. Expected "{metadata.academic_year_label} {metadata.semester_label}" '
                    f'but found "{row.active_term_label}".'
                )
                status = 'error'

            provided_section_numbers = [section.section_number for section in row.sections]
            if provided_section_numbers != expected_section_numbers:
                messages.append(
                    'The selected evaluation form template expects '
                    f'{len(expected_section_numbers)} scored sections '
                    f'({_format_historical_section_expectations(template_context.criteria)}), '
                    f'but this row provides {len(provided_section_numbers)} '
                    f'({_format_section_number_list(provided_section_numbers)}).'
                )
                status = 'error'

            for section in row.sections:
                has_answers = _normalized_key(section.rating_values_csv) is not None
                has_score = _normalize_historical_optional(section.section_score_raw) is not None
                template_section = expected_sections_by_number.get(section.section_number)
                if template_section is None:
                    messages.append(
                        f'Section {section.section_number} does not exist in the selected '
                        'evaluation form template.'
                    )
                    status = 'error'
                    continue
                if has_answers and section.section_score is None:
                    messages.append(
                        f'Section {section.section_number} score must be a valid number '
                        'when answers are provided.'
                    )
                    status = 'error'
                elif has_score and not has_answers:
                    messages.append(
                        f'Section {section.section_number} answers are required '
                        'when a section score is provided.'
                    )
                    status = 'error'
                    continue
                if not has_answers:
                    continue

                rating_values = _parse_historical_rating_values(section.rating_values_csv)
                if rating_values is None:
                    messages.append(
                        f'Section {section.section_number} rating values must be a comma-separated '
                        'list of whole numbers.'
                    )
                    status = 'error'
                    continue
                if len(rating_values) != template_section.question_count:
                    messages.append(
                        f'Section {section.section_number} ({template_section.criterion_title}) '
                        f'expects {template_section.question_count} rating values based on the '
                        f'selected evaluation form template, but received {len(rating_values)}.'
                    )
                    status = 'error'
                for index, rating_value in enumerate(rating_values, start=1):
                    if not (likert_min <= rating_value <= likert_max):
                        messages.append(
                            f'Section {section.section_number} rating #{index} must be between '
                            f'{likert_min} and {likert_max} for the selected evaluation form '
                            'template.'
                        )
                        status = 'error'

            provided_open_response_orders = [
                response.response_order for response in row.open_responses
            ]
            if provided_open_response_orders != expected_open_response_orders:
                if expected_open_response_orders:
                    messages.append(
                        'The selected evaluation form template expects '
                        f'{len(expected_open_response_orders)} open-ended response column(s), '
                        f'but this row provides {len(provided_open_response_orders)}.'
                    )
                elif provided_open_response_orders:
                    messages.append(
                        'The selected evaluation form template does not define open-ended '
                        'questions, but this row includes open-ended response columns.'
                    )
                status = 'error'

            student_key = _normalized_key(row.student_school_id)
            edp_key = _normalized_key(row.subject_offering_edp_code)
            duplicate_key = None
            if student_key is not None and edp_key is not None and row.registered_on is not None:
                duplicate_key = (student_key, edp_key, row.registered_on.isoformat())
                existing_rows = seen_keys.get(duplicate_key)
                if existing_rows:
                    duplicate_candidates.append(
                        HistoricalEvaluationsImportDuplicateCandidate(
                            row_number=row.row_number,
                            matching_row_numbers=list(existing_rows),
                            student_school_id=row.student_school_id,
                            subject_offering_edp_code=row.subject_offering_edp_code,
                            registered_on=row.registered_on_raw,
                        )
                    )
                    if status != 'error':
                        messages.append(HISTORICAL_DUPLICATE_WARNING_MESSAGE)
                        status = 'warning'
                    existing_rows.append(row.row_number)
                else:
                    seen_keys[duplicate_key] = [row.row_number]

            student = students_by_school_id.get(student_key) if student_key is not None else None
            if student is None and status != 'error':
                messages.append(
                    'The student could not be matched to a current active student record. '
                    'The source snapshot will still be kept.'
                )
                status = 'warning'

            offering_summary = offerings_by_edp_code.get(edp_key) if edp_key is not None else None
            if offering_summary is None and edp_key is not None:
                offering_summary = offerings_by_historical_edp.get(
                    (
                        _normalized_key(metadata.academic_year_label) or '',
                        _normalized_key(metadata.semester_label) or '',
                        edp_key,
                    )
                )
            if offering_summary is None and status != 'error':
                messages.append(
                    'The subject offering could not be matched to a current offering. '
                    'The source snapshot will still be kept.'
                )
                status = 'warning'

            matched_faculty: User | None = None
            faculty_key = _normalized_key(row.faculty_school_id)
            if faculty_key is not None:
                matched_faculty = faculty_by_school_id.get(faculty_key)

            faculty_name_key = _normalized_key(
                _full_name(row.faculty_first_name, row.faculty_last_name)
            )
            if matched_faculty is None and faculty_name_key is not None:
                matched_faculty = faculty_by_full_name.get(faculty_name_key)
                if (
                    matched_faculty is None
                    and faculty_name_key in faculty_by_full_name
                    and status != 'error'
                ):
                    messages.append(
                        'Multiple current faculty records share this name. '
                        'The source snapshot will still be kept without a direct match.'
                    )
                    status = 'warning'

            if (
                matched_faculty is None
                and faculty_name_key not in faculty_by_full_name
                and status != 'error'
            ):
                messages.append(
                    'The faculty member could not be matched to a current faculty record. '
                    'The source snapshot will still be kept.'
                )
                status = 'warning'

            if (
                resolved_taxonomy.department_resolution_status
                is HistoricalTaxonomyResolutionStatus.UNRESOLVED
            ):
                messages.append(
                    'Historical department is unresolved. Row will stay in archive but '
                    'be excluded from snapshot department rollups.'
                )
                if status == 'valid':
                    status = 'warning'
            elif (
                resolved_taxonomy.resolved_department_label is not None
                and resolved_taxonomy.resolved_department_id is None
            ):
                messages.append(
                    'Historical department snapshot is kept, but it is not linked to a '
                    'current department. Row will be excluded from department-scoped '
                    'rollups.'
                )
                if status == 'valid':
                    status = 'warning'
            if resolved_taxonomy.resolved_department_id is not None:
                resolved_department_major_id = department_major_by_id.get(
                    int(resolved_taxonomy.resolved_department_id)
                )
                if (
                    resolved_department_major_id is not None
                    and int(resolved_department_major_id) != metadata.major_department_id
                    and (
                        selected_major_family is None
                        or _historical_major_department_family_from_candidate(
                            label=major_department_meta_by_id.get(
                                int(resolved_department_major_id),
                                (None, None),
                            )[0],
                            code=major_department_meta_by_id.get(
                                int(resolved_department_major_id),
                                (None, None),
                            )[1],
                        )
                        != selected_major_family
                    )
                ):
                    messages.append(
                        'Resolved department belongs to a different major department. '
                        f'Select a department under "{metadata.major_department_label}".'
                    )
                    status = 'error'

            if status == 'valid':
                valid_rows += 1
            elif status == 'warning':
                valid_rows += 1
                warning_count += 1
            else:
                error_count += 1

            preview_rows.append(
                HistoricalEvaluationsImportRowPreview(
                    row_number=row.row_number,
                    student_school_id=row.student_school_id,
                    student_last_name=row.student_last_name,
                    student_first_name=row.student_first_name,
                    subject_offering_edp_code=row.subject_offering_edp_code,
                    subject_title=row.subject_title,
                    subject_sub_type=row.subject_sub_type,
                    faculty_school_id=row.faculty_school_id,
                    faculty_last_name=row.faculty_last_name,
                    faculty_first_name=row.faculty_first_name,
                    major_department_label=row.major_department_label,
                    department_label=row.department_label,
                    program_label=row.program_label,
                    resolved_major_department_label=resolved_taxonomy.resolved_major_department_label,
                    resolved_department_label=resolved_taxonomy.resolved_department_label,
                    major_department_resolution_status=(
                        resolved_taxonomy.major_department_resolution_status.value
                    ),
                    department_resolution_status=(
                        resolved_taxonomy.department_resolution_status.value
                    ),
                    suggested_major_department_id=resolved_taxonomy.suggested_major_department_id,
                    suggested_major_department_label=(
                        resolved_taxonomy.suggested_major_department_label
                    ),
                    suggested_department_id=resolved_taxonomy.suggested_department_id,
                    suggested_department_label=resolved_taxonomy.suggested_department_label,
                    class_section_label=row.class_section_label,
                    active_term_label=row.active_term_label,
                    registered_on=row.registered_on_raw,
                    sections=[
                        HistoricalEvaluationSectionInput(
                            section_number=section.section_number,
                            rating_values_csv=section.rating_values_csv,
                            section_score=section.section_score,
                        )
                        for section in row.sections
                    ],
                    open_responses=[
                        HistoricalEvaluationOpenResponseInput(
                            response_order=response.response_order,
                            response_text=response.response_text,
                        )
                        for response in row.open_responses
                    ],
                    status=status,
                    messages=messages,
                    matched_student_id=int(student.id) if student is not None else None,
                    matched_faculty_id=int(matched_faculty.id)
                    if matched_faculty is not None
                    else None,
                    matched_subject_offering_id=(
                        int(offering_summary.offering.id) if offering_summary is not None else None
                    ),
                )
            )

        valid_rows = sum(1 for preview in preview_rows if preview.status != 'error')
        warning_count = sum(1 for preview in preview_rows if preview.status == 'warning')
        error_count = len(global_errors) + sum(
            1 for preview in preview_rows if preview.status == 'error'
        )

        return _HistoricalEvaluationImportValidationResult(
            rows=preview_rows,
            duplicate_candidates=duplicate_candidates,
            global_errors=list(global_errors),
            rows_detected=len(rows),
            valid_rows=valid_rows,
            warning_count=warning_count,
            error_count=error_count,
        )

    async def _validate_enrollment_import_rows(
        self,
        *,
        university_id: int,
        rows: list[_EnrollmentImportRow],
        global_errors: list[str],
    ) -> _EnrollmentImportValidationResult:
        students_by_school_id = await self._load_students_by_school_id(university_id=university_id)
        offerings_by_edp_code = await self._load_subject_offerings_by_edp_code(
            university_id=university_id
        )
        existing_enrollments = await self._load_existing_enrollments(university_id=university_id)

        seen_pairs: dict[tuple[str, str], int] = {}
        preview_rows: list[EnrollmentImportRowPreview] = []
        duplicate_matches: list[EnrollmentImportDuplicateMatch] = []
        valid_rows = 0
        warning_count = 0
        error_count = len(global_errors)

        for row in rows:
            messages: list[str] = []
            status: Literal['valid', 'warning', 'error'] = 'valid'
            student_key = _normalized_key(row.student_school_id)
            edp_key = _normalized_key(row.edp_code)
            pair_key = (student_key or '', edp_key or '')

            if student_key is None:
                messages.append('Student school ID is required.')
                status = 'error'
            if edp_key is None:
                messages.append('Offering code is required.')
                status = 'error'
            if student_key is not None and edp_key is not None:
                if pair_key in seen_pairs:
                    messages.append(
                        'This student and offering code pair is duplicated in this file '
                        f'(first seen on row {seen_pairs[pair_key]}).'
                    )
                    status = 'error'
                else:
                    seen_pairs[pair_key] = row.row_number

            student = students_by_school_id.get(student_key) if student_key is not None else None
            if student is None:
                messages.append(f'Unknown active student school ID "{row.student_school_id}".')
                status = 'error'
            elif status != 'error':
                _append_enrollment_student_context_warnings(
                    messages=messages,
                    row=row,
                    student=student,
                )

            offering_summary = offerings_by_edp_code.get(edp_key) if edp_key is not None else None
            if offering_summary is None:
                messages.append(f'Unknown offering code "{row.edp_code}".')
                status = 'error'
            elif status != 'error':
                _append_enrollment_offering_context_warnings(
                    messages=messages,
                    row=row,
                    offering_summary=offering_summary,
                )

            if student is not None and offering_summary is not None:
                existing_enrollment = existing_enrollments.get(
                    (int(student.id), int(offering_summary.offering.id))
                )
                if existing_enrollment is not None:
                    duplicate_matches.append(
                        EnrollmentImportDuplicateMatch(
                            row_number=row.row_number,
                            student_school_id=row.student_school_id,
                            edp_code=row.edp_code,
                            existing_id=int(existing_enrollment.id),
                            existing_student_name=_full_name(student.first_name, student.last_name),
                            existing_course_code=offering_summary.course_code,
                            existing_academic_term_label=offering_summary.academic_term_label,
                        )
                    )
                    if status != 'error':
                        messages.append(
                            'An archived enrollment already exists and will be restored.'
                            if existing_enrollment.archived_at is not None
                            else (
                                'This student is already enrolled in the selected subject offering.'
                            )
                        )
                        status = 'warning'

            if status == 'valid':
                valid_rows += 1
            elif status == 'warning':
                valid_rows += 1
                warning_count += 1
            else:
                error_count += 1

            preview_rows.append(
                EnrollmentImportRowPreview(
                    row_number=row.row_number,
                    student_school_id=row.student_school_id,
                    edp_code=row.edp_code,
                    status=status,
                    messages=messages,
                    student_name=(
                        _full_name(student.first_name, student.last_name)
                        if student is not None
                        else None
                    ),
                    course_code=offering_summary.course_code
                    if offering_summary is not None
                    else None,
                    descriptive_title=offering_summary.descriptive_title
                    if offering_summary is not None
                    else None,
                    academic_term_label=(
                        offering_summary.academic_term_label
                        if offering_summary is not None
                        else None
                    ),
                )
            )

        return _EnrollmentImportValidationResult(
            rows=preview_rows,
            duplicate_matches=duplicate_matches,
            global_errors=list(global_errors),
            rows_detected=len(rows),
            valid_rows=valid_rows,
            warning_count=warning_count,
            error_count=error_count,
        )

    async def _validate_subjects_import_rows(
        self,
        *,
        university_id: int,
        rows: list[_SubjectsImportRow],
        global_errors: list[str],
    ) -> _SubjectsImportValidationResult:
        existing_subjects = await self._load_subjects_by_course_code(university_id=university_id)
        seen_codes: dict[str, int] = {}
        preview_rows: list[SubjectsImportRowPreview] = []
        duplicate_matches: list[SubjectsImportDuplicateMatch] = []
        valid_rows = 0
        warning_count = 0
        error_count = len(global_errors)

        for row in rows:
            messages: list[str] = []
            status: Literal['valid', 'warning', 'error'] = 'valid'
            key = _normalized_key(row.subject_code)

            if key is None:
                messages.append('Subject code is required.')
                status = 'error'
            elif key in seen_codes:
                messages.append(
                    f'Subject code "{row.subject_code}" is duplicated in this file '
                    f'(first seen on row {seen_codes[key]}).'
                )
                status = 'error'
            else:
                seen_codes[key] = row.row_number

            if key is not None:
                existing_subject = existing_subjects.get(key)
                if existing_subject is not None:
                    duplicate_matches.append(
                        SubjectsImportDuplicateMatch(
                            row_number=row.row_number,
                            subject_code=row.subject_code,
                            subject_title=row.subject_title,
                            existing_id=int(existing_subject.id),
                            existing_course_code=existing_subject.subject_name_abbreviated,
                            existing_descriptive_title=existing_subject.subject_full_name,
                        )
                    )
                    if status != 'error':
                        messages.append(
                            f'Subject code "{row.subject_code}" already exists in your university.'
                        )
                        status = 'warning'

            if status == 'valid':
                valid_rows += 1
            elif status == 'warning':
                valid_rows += 1
                warning_count += 1
            else:
                error_count += 1

            preview_rows.append(
                SubjectsImportRowPreview(
                    row_number=row.row_number,
                    subject_code=row.subject_code,
                    subject_title=row.subject_title,
                    status=status,
                    messages=messages,
                )
            )

        return _SubjectsImportValidationResult(
            rows=preview_rows,
            duplicate_matches=duplicate_matches,
            global_errors=list(global_errors),
            rows_detected=len(rows),
            valid_rows=valid_rows,
            warning_count=warning_count,
            error_count=error_count,
        )

    async def _validate_subject_offerings_import_rows(
        self,
        *,
        university_id: int,
        rows: list[_SubjectOfferingsImportRow],
        global_errors: list[str],
    ) -> _SubjectOfferingsImportValidationResult:
        subjects_by_code = await self._load_subjects_by_course_code(university_id=university_id)
        faculty_by_school_id = await self._load_faculty_by_school_id(university_id=university_id)
        faculty_by_loose_school_id = _group_users_by_leading_zero_school_id(
            faculty_by_school_id.values()
        )
        term_by_label = await self._load_school_terms_by_label(university_id=university_id)
        modality_by_name = await self._load_modalities_by_name()
        existing_offerings = await self._load_subject_offerings_by_edp_code(
            university_id=university_id
        )
        existing_offerings_by_historical_edp = (
            await self._load_subject_offerings_by_term_historical_edp_code(
                university_id=university_id
            )
        )

        seen_edp_codes: dict[str, int] = {}
        seen_historical_edp_codes: dict[tuple[str, str, str], int] = {}
        preview_rows: list[SubjectOfferingsImportRowPreview] = []
        duplicate_matches: list[SubjectOfferingsImportDuplicateMatch] = []
        instructor_conflicts: list[SubjectOfferingsImportInstructorConflict] = []
        valid_rows = 0
        warning_count = 0
        error_count = len(global_errors)

        for row in rows:
            messages: list[str] = []
            status: Literal['valid', 'warning', 'error'] = 'valid'
            edp_key = _normalized_key(row.edp_code)
            subject_key = _normalized_key(row.subject_code)
            faculty_key = _normalized_key(row.faculty_school_id)
            term_key = (
                _normalized_key(row.academic_year_label),
                _normalized_key(row.semester),
            )
            modality_key = _normalized_key(row.modality)
            historical_edp_key = _normalized_key(row.historical_edp_code)

            if edp_key is None:
                messages.append('Offering code is required.')
                status = 'error'
            elif edp_key in seen_edp_codes:
                messages.append(
                    f'Offering code "{row.edp_code}" is duplicated in this file '
                    f'(first seen on row {seen_edp_codes[edp_key]}).'
                )
                status = 'error'
            else:
                seen_edp_codes[edp_key] = row.row_number

            historical_alias_composite = None
            if (
                historical_edp_key is not None
                and term_key[0] is not None
                and term_key[1] is not None
            ):
                historical_alias_composite = (
                    term_key[0],
                    term_key[1],
                    historical_edp_key,
                )
                if historical_alias_composite in seen_historical_edp_codes:
                    messages.append(
                        'Previous offering code '
                        f'"{row.historical_edp_code}" is duplicated for '
                        f'{row.academic_year_label} · {row.semester} '
                        '(first seen on row '
                        f'{seen_historical_edp_codes[historical_alias_composite]}).'
                    )
                    status = 'error'
                else:
                    seen_historical_edp_codes[historical_alias_composite] = row.row_number

            if _normalized_key(row.academic_year_label) is None:
                messages.append('Academic year label is required.')
                status = 'error'
            if _normalized_key(row.semester) is None:
                messages.append('Semester is required.')
                status = 'error'
            if _normalized_key(row.modality) is None:
                messages.append('Delivery mode is required.')
                status = 'error'
            if subject_key is None:
                messages.append('Subject code is required.')
                status = 'error'
            if faculty_key is None:
                messages.append('Faculty school ID is required.')
                status = 'error'
            if _normalized_key(row.subject_type) is None:
                messages.append('Subject type is required.')
                status = 'error'
            if _normalized_key(row.days) is None:
                messages.append('Days is required.')
                status = 'error'
            if _normalized_key(row.start_time) is None:
                messages.append('Start time is required.')
                status = 'error'
            if _normalized_key(row.end_time) is None:
                messages.append('End time is required.')
                status = 'error'
            if _normalized_key(row.room) is None:
                messages.append('Room is required.')
                status = 'error'

            subject = subjects_by_code.get(subject_key) if subject_key is not None else None
            if subject is None:
                messages.append(f'Unknown subject code "{row.subject_code}".')
                status = 'error'

            faculty = faculty_by_school_id.get(faculty_key) if faculty_key is not None else None
            if faculty is None:
                leading_zero_match = _match_user_by_leading_zero_variant(
                    school_id=row.faculty_school_id,
                    users_by_loose_school_id=faculty_by_loose_school_id,
                )
                if leading_zero_match is None:
                    messages.append(f'Unknown faculty school ID "{row.faculty_school_id}".')
                    status = 'error'
                else:
                    faculty = leading_zero_match
                    messages.append(
                        f'Faculty school ID "{row.faculty_school_id}" only differs by leading '
                        f'zeros from existing instructor "{leading_zero_match.school_id}".'
                    )
                    if status != 'error':
                        status = 'warning'
                    instructor_conflicts.append(
                        SubjectOfferingsImportInstructorConflict(
                            row_number=row.row_number,
                            faculty_school_id=row.faculty_school_id,
                            existing_id=leading_zero_match.id,
                            existing_school_id=leading_zero_match.school_id,
                            existing_full_name=_full_name(
                                leading_zero_match.first_name,
                                leading_zero_match.last_name,
                            )
                            or f'User {leading_zero_match.id}',
                        )
                    )

            school_term = term_by_label.get(term_key)
            if school_term is None:
                messages.append(
                    f'Unknown academic term "{row.academic_year_label} · {row.semester}".'
                )
                status = 'error'

            modality = modality_by_name.get(modality_key) if modality_key is not None else None
            if modality is None:
                messages.append(f'Unknown delivery mode "{row.modality}".')
                status = 'error'

            try:
                _parse_subject_type(row.subject_type)
            except UniversitySetupServiceError as exc:
                messages.append(exc.message)
                status = 'error'

            try:
                _validate_time_range(row.start_time, row.end_time)
            except UniversitySetupServiceError as exc:
                messages.append(exc.message)
                status = 'error'

            existing_offering = existing_offerings.get(edp_key) if edp_key is not None else None
            if existing_offering is not None:
                duplicate_matches.append(
                    SubjectOfferingsImportDuplicateMatch(
                        row_number=row.row_number,
                        edp_code=row.edp_code,
                        existing_id=int(existing_offering.offering.id),
                        existing_course_code=existing_offering.course_code,
                        existing_academic_term_label=existing_offering.academic_term_label,
                    )
                )
                if status != 'error':
                    messages.append(
                        f'Offering code "{row.edp_code}" already exists in your university.'
                    )
                    status = 'warning'
            elif historical_alias_composite is not None:
                existing_historical_offering = existing_offerings_by_historical_edp.get(
                    historical_alias_composite
                )
                if existing_historical_offering is not None:
                    messages.append(
                        'Previous offering code '
                        f'"{row.historical_edp_code}" already exists for '
                        f'{row.academic_year_label} · {row.semester}.'
                    )
                    status = 'error'

            if status == 'valid':
                valid_rows += 1
            elif status == 'warning':
                valid_rows += 1
                warning_count += 1
            else:
                error_count += 1

            preview_rows.append(
                SubjectOfferingsImportRowPreview(
                    row_number=row.row_number,
                    academic_year_label=row.academic_year_label,
                    semester=row.semester,
                    modality=row.modality,
                    edp_code=row.edp_code,
                    historical_edp_code=row.historical_edp_code,
                    subject_code=row.subject_code,
                    faculty_school_id=row.faculty_school_id,
                    subject_type=row.subject_type,
                    days=row.days,
                    start_time=row.start_time,
                    end_time=row.end_time,
                    room=row.room,
                    status=status,
                    messages=messages,
                    course_code=subject.subject_name_abbreviated if subject is not None else None,
                    descriptive_title=subject.subject_full_name if subject is not None else None,
                    instructor_name=_full_name(faculty.first_name, faculty.last_name)
                    if faculty is not None
                    else None,
                    academic_term_label=(
                        f'{row.academic_year_label} · {row.semester}'
                        if school_term is not None
                        else None
                    ),
                )
            )

        return _SubjectOfferingsImportValidationResult(
            rows=preview_rows,
            duplicate_matches=duplicate_matches,
            instructor_conflicts=instructor_conflicts,
            global_errors=list(global_errors),
            rows_detected=len(rows),
            valid_rows=valid_rows,
            warning_count=warning_count,
            error_count=error_count,
        )

    async def _load_subject_offering(
        self,
        *,
        university_id: int,
        offering_id: int,
        include_archived: bool = False,
    ) -> SubjectOffering:
        result = await self._session.execute(
            select(SubjectOffering).where(
                SubjectOffering.id == offering_id,
                SubjectOffering.university_id == university_id,
                *(() if include_archived else (SubjectOffering.archived_at.is_(None),)),
            )
        )
        offering = result.scalars().one_or_none()
        if offering is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='SUBJECT_OFFERING_NOT_FOUND',
                message='Subject offering not found.',
            )
        return offering

    async def _ensure_major_department(
        self,
        *,
        university_id: int,
        major_department_id: int,
        include_archived: bool = False,
    ) -> MajorDepartment:
        major_department = await self._session.get(MajorDepartment, major_department_id)
        if (
            major_department is None
            or major_department.university_id != university_id
            or (not include_archived and major_department.archived_at is not None)
        ):
            raise UniversitySetupServiceError(
                status_code=400,
                code='MAJOR_DEPARTMENT_INVALID',
                message='Select a valid major department.',
            )
        return major_department

    async def _ensure_head_user(
        self, *, university_id: int, head_user_id: int | None
    ) -> User | None:
        if head_user_id is None:
            return None

        eligible_stmt: Select[tuple[int]] = (
            select(distinct(User.id))
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.id == head_user_id,
                User.university_id == university_id,
                User.is_active.is_(True),
                Role.name == RoleName.DEPARTMENT_HEAD.value,
            )
        )
        eligible_user_id = await self._session.scalar(eligible_stmt)
        if eligible_user_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='HEAD_USER_INVALID',
                message='Select a valid department head.',
            )
        return await self._session.get(User, eligible_user_id)

    async def _ensure_faculty_user(self, *, university_id: int, faculty_user_id: int) -> User:
        eligible_user_id = await self._session.scalar(
            select(distinct(User.id))
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.id == faculty_user_id,
                User.university_id == university_id,
                User.is_active.is_(True),
                Role.name.in_([RoleName.FACULTY.value, RoleName.DEPARTMENT_HEAD.value]),
            )
        )
        if eligible_user_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='FACULTY_USER_INVALID',
                message='Select a valid instructor.',
            )
        faculty_user = await self._session.get(User, eligible_user_id)
        assert faculty_user is not None
        return faculty_user

    async def _ensure_school_term(self, *, university_id: int, school_term_id: int) -> SchoolTerm:
        school_term = await self._session.get(SchoolTerm, school_term_id)
        if school_term is None or school_term.university_id != university_id:
            raise UniversitySetupServiceError(
                status_code=400,
                code='SCHOOL_TERM_INVALID',
                message='Select a valid academic term.',
            )
        return school_term

    async def _ensure_modality(self, *, modality_id: int) -> Modality:
        modality = await self._session.get(Modality, modality_id)
        if modality is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='MODALITY_INVALID',
                message='Select a valid modality.',
            )
        return modality

    def _sync_head_user_assignment(self, *, department: Department, head_user: User | None) -> None:
        if head_user is None:
            return
        head_user.department_id = department.id
        head_user.program_id = None

    def _clear_previous_head_user_assignment(
        self,
        *,
        department: Department,
        previous_head_user: User | None,
        next_head_user: User | None,
    ) -> None:
        if previous_head_user is None:
            return
        if next_head_user is not None and previous_head_user.id == next_head_user.id:
            return
        if previous_head_user.department_id != department.id:
            return
        previous_head_user.department_id = None
        previous_head_user.program_id = None

    async def _serialize_department(
        self, *, university_id: int, department: Department
    ) -> DepartmentRead:
        major_department = department.major_department
        if major_department is None:
            major_department = await self._session.get(
                MajorDepartment,
                department.major_department_id,
            )
        head_user = (
            await self._session.get(User, department.head_user_id)
            if department.head_user_id
            else None
        )
        if major_department is None or major_department.university_id != university_id:
            raise UniversitySetupServiceError(
                status_code=400,
                code='MAJOR_DEPARTMENT_INVALID',
                message='Department is linked to an invalid major department.',
            )
        programs = sorted(
            department.programs,
            key=lambda item: (item.program_code.lower(), item.name.lower()),
        )
        return DepartmentRead(
            id=department.id,
            name=department.name,
            short_name=department.short_name,
            major_department_id=major_department.id,
            major_department_name=major_department.name,
            head_user_id=head_user.id if head_user is not None else None,
            head_display_name=_full_name(
                head_user.first_name if head_user is not None else None,
                head_user.last_name if head_user is not None else None,
            ),
            programs=[
                ProgramRead(
                    id=program.id,
                    department_id=program.department_id,
                    name=program.name,
                    program_code=program.program_code,
                    archived_at=(
                        program.archived_at.isoformat() if program.archived_at is not None else None
                    ),
                )
                for program in programs
                if program.archived_at is None
            ],
            archived_at=department.archived_at.isoformat()
            if department.archived_at is not None
            else None,
        )

    async def _serialize_subject_offering(
        self,
        *,
        offering: SubjectOffering,
        school_term: SchoolTerm | None = None,
    ) -> SubjectOfferingRead:
        subject = await self._session.get(Subject, offering.subject_id)
        faculty = await self._session.get(User, offering.faculty_id)
        resolved_school_term = school_term or await self._session.get(
            SchoolTerm, offering.school_term_id
        )
        modality = (
            await self._session.get(Modality, offering.modality_id)
            if offering.modality_id is not None
            else None
        )
        if subject is None or faculty is None or resolved_school_term is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='SUBJECT_OFFERING_INVALID',
                message='Subject offering is linked to invalid references.',
            )
        school_year = await self._session.get(SchoolYear, resolved_school_term.school_year_id)
        if school_year is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='SUBJECT_OFFERING_INVALID',
                message='Subject offering is linked to an invalid academic term.',
            )
        resolved_semester_label = (
            resolved_school_term.semester.value
            if hasattr(resolved_school_term.semester, 'value')
            else resolved_school_term.semester
        )
        return SubjectOfferingRead(
            id=int(offering.id),
            edp_code=offering.edp_code,
            historical_edp_code=offering.historical_edp_code,
            subject_id=int(subject.id),
            course_code=subject.subject_name_abbreviated,
            descriptive_title=subject.subject_full_name,
            days=offering.days,
            start_time=_format_time_value(offering.start_time),
            end_time=_format_time_value(offering.end_time),
            room=offering.room,
            subject_type=offering.subject_type.value
            if hasattr(offering.subject_type, 'value')
            else str(offering.subject_type),
            faculty_id=int(faculty.id),
            instructor_name=_full_name(faculty.first_name, faculty.last_name)
            or f'User {faculty.id}',
            school_term_id=int(resolved_school_term.id),
            academic_term_label=(
                f'{school_year.year_start}-{school_year.year_end} · {resolved_semester_label}'
            ),
            modality_id=int(modality.id) if modality is not None else None,
            modality_label=modality.name.value
            if modality is not None and hasattr(modality.name, 'value')
            else str(modality.name)
            if modality is not None
            else None,
            archived_at=offering.archived_at.isoformat()
            if offering.archived_at is not None
            else None,
        )

    async def _commit_with_conflict_handling(self, *, entity: str) -> None:
        try:
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            message = str(getattr(exc, 'orig', exc)).lower()
            if entity == 'program' and 'uq_programs_university_code' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='PROGRAM_CONFLICT',
                    message=PROGRAM_DUPLICATE_MESSAGE,
                ) from exc
            if entity == 'program' and 'programs.university_id, programs.program_code' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='PROGRAM_CONFLICT',
                    message=PROGRAM_DUPLICATE_MESSAGE,
                ) from exc
            if entity == 'major_department' and 'uq_major_departments_university_name' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='MAJOR_DEPARTMENT_CONFLICT',
                    message=MAJOR_DEPARTMENT_NAME_DUPLICATE_MESSAGE,
                ) from exc
            if entity == 'major_department' and 'uq_major_departments_university_code' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='MAJOR_DEPARTMENT_CODE_CONFLICT',
                    message=MAJOR_DEPARTMENT_CODE_DUPLICATE_MESSAGE,
                ) from exc
            if (
                entity == 'major_department'
                and 'major_departments.university_id, major_departments.name' in message
            ):
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='MAJOR_DEPARTMENT_CONFLICT',
                    message=MAJOR_DEPARTMENT_NAME_DUPLICATE_MESSAGE,
                ) from exc
            if (
                entity == 'major_department'
                and 'major_departments.university_id, major_departments.code' in message
            ):
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='MAJOR_DEPARTMENT_CODE_CONFLICT',
                    message=MAJOR_DEPARTMENT_CODE_DUPLICATE_MESSAGE,
                ) from exc
            if entity == 'subject' and 'uq_subjects_university_edp_code' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='SUBJECT_CONFLICT',
                    message=SUBJECT_DUPLICATE_MESSAGE,
                ) from exc
            if (
                entity == 'subject'
                and 'subjects.university_id, subjects.subject_name_abbreviated' in message
            ):
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='SUBJECT_CONFLICT',
                    message=SUBJECT_DUPLICATE_MESSAGE,
                ) from exc
            if (
                entity == 'subject_offering'
                and 'uq_subject_offerings_university_edp_code' in message
            ):
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='SUBJECT_OFFERING_CONFLICT',
                    message=SUBJECT_OFFERING_DUPLICATE_MESSAGE,
                ) from exc
            if (
                entity == 'subject_offering'
                and 'subject_offerings.university_id, subject_offerings.edp_code' in message
            ):
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='SUBJECT_OFFERING_CONFLICT',
                    message=SUBJECT_OFFERING_DUPLICATE_MESSAGE,
                ) from exc
            if (
                entity == 'subject_offering'
                and 'uq_subject_offerings_university_term_hist_edp' in message
            ):
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='SUBJECT_OFFERING_CONFLICT',
                    message='This previous offering code already exists for the selected term.',
                ) from exc
            if entity == 'enrollment' and 'uq_enrollments_student_offering' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='ENROLLMENT_CONFLICT',
                    message='One or more students are already enrolled in the selected offering.',
                ) from exc
            raise


def _normalize_optional(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


def _normalized_key(value: str | None) -> str | None:
    normalized = _normalize_optional(value)
    return normalized.casefold() if normalized is not None else None


def _leading_zero_school_id_key(value: str | None) -> str | None:
    normalized = _normalize_optional(value)
    if normalized is None or not normalized.isdigit():
        return None
    return normalized.lstrip('0') or '0'


def _group_users_by_leading_zero_school_id(
    users: Iterable[User],
) -> dict[str, list[User]]:
    grouped: dict[str, list[User]] = {}
    for user in users:
        key = _leading_zero_school_id_key(user.school_id)
        if key is None:
            continue
        grouped.setdefault(key, []).append(user)
    return grouped


def _match_user_by_leading_zero_variant(
    *,
    school_id: str,
    users_by_loose_school_id: dict[str, list[User]],
) -> User | None:
    loose_key = _leading_zero_school_id_key(school_id)
    if loose_key is None:
        return None
    candidates = [
        user
        for user in users_by_loose_school_id.get(loose_key, [])
        if _normalized_key(user.school_id) != _normalized_key(school_id)
    ]
    if len(candidates) != 1:
        return None
    return candidates[0]


def _normalize_historical_optional(value: str | None) -> str | None:
    normalized = _normalize_optional(value)
    if normalized is None:
        return None
    if normalized.casefold() == 'null':
        return None
    return normalized


def _discover_historical_section_numbers(headers: set[str]) -> tuple[int, ...]:
    discovered: set[int] = set()
    for header in headers:
        match = re.fullmatch(r'section_(\d+)_(values|score)', header)
        if match is None:
            continue
        discovered.add(int(match.group(1)))
    return tuple(sorted(discovered))


def _discover_historical_open_response_orders(headers: set[str]) -> tuple[int, ...]:
    discovered: set[int] = set()
    for header in headers:
        match = re.fullmatch(r'open_response_(\d+)', header)
        if match is None:
            continue
        discovered.add(int(match.group(1)))
    return tuple(sorted(discovered))


def _parse_historical_rating_values(value: str) -> list[int] | None:
    normalized = _normalize_historical_optional(value)
    if normalized is None:
        return []

    parsed: list[int] = []
    for part in normalized.split(','):
        token = part.strip()
        if not token:
            return None
        try:
            parsed.append(int(token))
        except ValueError:
            return None
    return parsed


def _historical_likert_bounds(likert_scale: str) -> tuple[int, int]:
    bounds = HISTORICAL_LIKERT_SCALE_LIMITS.get(likert_scale)
    if bounds is None:
        raise UniversitySetupServiceError(
            status_code=400,
            code='HISTORICAL_TEMPLATE_STRUCTURE_INVALID',
            message='The selected evaluation template uses an unsupported Likert scale.',
        )
    return bounds


def _format_section_number_list(numbers: list[int]) -> str:
    if not numbers:
        return 'none'
    return ', '.join(f'Section {number}' for number in numbers)


def _format_historical_section_expectations(
    criteria: list[_HistoricalEvaluationTemplateCriterionContext],
) -> str:
    return _format_section_number_list([criterion.section_number for criterion in criteria])


def _historical_import_template_headers(
    template_context: _HistoricalEvaluationTemplateContext,
) -> list[str]:
    return [
        *HISTORICAL_IMPORT_BASE_TEMPLATE_HEADERS,
        *[
            header
            for criterion in template_context.criteria
            for header in (
                f'section_{criterion.section_number}_values',
                f'section_{criterion.section_number}_score',
            )
        ],
        *[
            f'open_response_{question.response_order}'
            for question in template_context.open_questions
        ],
    ]


def _historical_export_headers(
    template_context: _HistoricalEvaluationTemplateContext,
) -> list[str]:
    return [
        *HISTORICAL_EXPORT_BASE_HEADERS,
        *[
            header
            for criterion in template_context.criteria
            for header in (
                f'section_{criterion.section_number}_values',
                f'section_{criterion.section_number}_score',
            )
        ],
        *[
            f'open_response_{question.response_order}'
            for question in template_context.open_questions
        ],
    ]


def _build_historical_template_context_from_payload(
    payload: Any,
) -> _HistoricalEvaluationTemplateContext | None:
    if not isinstance(payload, dict):
        return None

    likert_scale = payload.get('likert_scale')
    criteria_payload = payload.get('criteria')
    questions_payload = payload.get('questions')
    if (
        not isinstance(likert_scale, str)
        or not isinstance(criteria_payload, list)
        or not isinstance(questions_payload, list)
    ):
        return None

    criteria_rows: list[tuple[int, int, str]] = []
    for item in criteria_payload:
        if not isinstance(item, dict):
            return None
        criterion_id = item.get('id')
        order_index = item.get('order_index')
        title = item.get('title')
        if not isinstance(criterion_id, int) or not isinstance(order_index, int):
            return None
        if not isinstance(title, str) or not title.strip():
            return None
        criteria_rows.append((criterion_id, order_index, title.strip()))

    if not criteria_rows:
        return None

    likert_counts: dict[int, int] = defaultdict(int)
    open_question_rows: list[tuple[int, int, str, bool]] = []
    for item in questions_payload:
        if not isinstance(item, dict):
            return None
        question_id = item.get('id')
        order_index = item.get('order_index')
        question_type = item.get('type')
        criterion_id = item.get('criterion_id')
        if not isinstance(question_id, int) or not isinstance(order_index, int):
            return None
        if question_type == QuestionType.LIKERT.value:
            if not isinstance(criterion_id, int):
                return None
            likert_counts[criterion_id] += 1
            continue
        if question_type == QuestionType.OPEN_ENDED.value:
            if criterion_id is not None:
                return None
            prompt = item.get('prompt')
            open_question_rows.append(
                (
                    order_index,
                    question_id,
                    prompt.strip() if isinstance(prompt, str) else '',
                    bool(item.get('is_required')),
                )
            )

    criteria = sorted(criteria_rows, key=lambda item: item[1])
    if any(likert_counts.get(criterion_id, 0) <= 0 for criterion_id, _, _ in criteria):
        return None

    return _build_historical_template_context(
        likert_scale=likert_scale,
        criteria=[
            (criterion_id, title, likert_counts[criterion_id])
            for criterion_id, _, title in criteria
        ],
        open_questions=sorted(open_question_rows, key=lambda item: item[0]),
    )


def _build_historical_template_context_from_template(
    template: EvaluationTemplate,
) -> _HistoricalEvaluationTemplateContext:
    criteria = sorted(template.criteria, key=lambda item: item.order_index)
    questions = sorted(template.questions, key=lambda item: item.order_index)
    likert_counts: dict[int, int] = defaultdict(int)
    open_question_rows: list[tuple[int, int, str, bool]] = []
    for question in questions:
        if question.type is QuestionType.LIKERT:
            if question.criterion_id is None:
                raise UniversitySetupServiceError(
                    status_code=400,
                    code='HISTORICAL_TEMPLATE_STRUCTURE_INVALID',
                    message=(
                        'The selected evaluation template has Likert questions without a criterion '
                        'group and cannot be used for historical imports.'
                    ),
                )
            likert_counts[int(question.criterion_id)] += 1
            continue
        if question.criterion_id is not None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='HISTORICAL_TEMPLATE_STRUCTURE_INVALID',
                message=(
                    'The selected evaluation template has open-ended questions attached to a '
                    'criterion and cannot be used for historical imports.'
                ),
            )
        open_question_rows.append(
            (
                int(question.order_index),
                int(question.id),
                question.prompt,
                bool(question.is_required),
            )
        )

    if not criteria or any(likert_counts.get(int(criterion.id), 0) <= 0 for criterion in criteria):
        raise UniversitySetupServiceError(
            status_code=400,
            code='HISTORICAL_TEMPLATE_STRUCTURE_INVALID',
            message=(
                'The selected evaluation template must have scored criterion groups before it can '
                'be used for historical imports.'
            ),
        )

    return _build_historical_template_context(
        likert_scale=template.likert_scale.value,
        criteria=[
            (int(criterion.id), criterion.title, likert_counts[int(criterion.id)])
            for criterion in criteria
        ],
        open_questions=sorted(open_question_rows, key=lambda item: item[0]),
    )


def _build_historical_template_context(
    *,
    likert_scale: str,
    criteria: list[tuple[int, str, int]],
    open_questions: list[tuple[int, int, str, bool]],
) -> _HistoricalEvaluationTemplateContext:
    _historical_likert_bounds(likert_scale)
    return _HistoricalEvaluationTemplateContext(
        likert_scale=likert_scale,
        criteria=[
            _HistoricalEvaluationTemplateCriterionContext(
                section_number=index,
                criterion_id=criterion_id,
                criterion_title=criterion_title,
                question_count=question_count,
            )
            for index, (criterion_id, criterion_title, question_count) in enumerate(
                criteria, start=1
            )
        ],
        open_questions=[
            _HistoricalEvaluationTemplateOpenQuestionContext(
                response_order=index,
                template_question_id=question_id,
                prompt=prompt,
                is_required=is_required,
            )
            for index, (_, question_id, prompt, is_required) in enumerate(open_questions, start=1)
        ],
    )


def _build_historical_template_context_from_records(
    records: list[HistoricalEvaluationRecord],
) -> _HistoricalEvaluationTemplateContext:
    section_numbers = sorted(
        {int(section.section_number) for record in records for section in record.sections}
    )
    open_response_orders = sorted(
        {int(response.response_order) for record in records for response in record.open_responses}
    )
    prompt_by_order: dict[int, str] = {}
    for record in records:
        for response in record.open_responses:
            if response.question_prompt_snapshot and response.response_order not in prompt_by_order:
                prompt_by_order[int(response.response_order)] = response.question_prompt_snapshot

    return _HistoricalEvaluationTemplateContext(
        likert_scale='5_point',
        criteria=[
            _HistoricalEvaluationTemplateCriterionContext(
                section_number=section_number,
                criterion_id=section_number,
                criterion_title=f'Section {section_number}',
                question_count=0,
            )
            for section_number in section_numbers
        ],
        open_questions=[
            _HistoricalEvaluationTemplateOpenQuestionContext(
                response_order=response_order,
                template_question_id=0,
                prompt=prompt_by_order.get(response_order, ''),
                is_required=False,
            )
            for response_order in open_response_orders
        ],
    )


async def _parse_departments_programs_import_file(
    file: UploadFile,
) -> tuple[list[_DepartmentsProgramsImportRow], list[str]]:
    filename = (file.filename or '').strip()
    if not filename.lower().endswith('.csv'):
        return [], ['Upload a CSV file that matches the departments and programs template.']

    raw = await _read_import_file_bytes(file=file, import_kind='departments-programs')
    if not raw:
        return [], ['The selected CSV file is empty.']

    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        return [], ['The CSV file must be UTF-8 encoded.']

    reader = csv.DictReader(StringIO(text))
    fieldnames = [field.strip() for field in reader.fieldnames or []]
    raw_to_canonical, missing_optional_headers, header_errors = _resolve_import_headers(
        fieldnames=fieldnames,
        required_headers=DEPARTMENT_IMPORT_REQUIRED_HEADERS,
        optional_headers=DEPARTMENT_IMPORT_OPTIONAL_HEADERS,
        header_aliases=DEPARTMENT_IMPORT_HEADER_ALIASES,
    )
    if header_errors:
        return [], header_errors

    rows: list[_DepartmentsProgramsImportRow] = []
    global_errors: list[str] = []
    for row_number, raw_row in enumerate(reader, start=2):
        normalized_row = _canonicalize_import_row(raw_row, raw_to_canonical=raw_to_canonical)
        if not any(normalized_row.values()):
            continue

        row_type = normalized_row.get('row_type', '').strip().lower()
        if row_type not in {'major_department', 'department', 'program'}:
            global_errors.append(
                'Row '
                f'{row_number}: row_type must be one of "major_department", "department", '
                'or "program".'
            )
            continue

        rows.append(
            _DepartmentsProgramsImportRow(
                row_number=row_number,
                row_type=row_type,
                entity_code=normalized_row.get('code', '').strip(),
                entity_name=normalized_row.get('name', '').strip(),
                major_department_alias=_normalize_optional(
                    normalized_row.get('major_department_code', '')
                ),
                department_alias=_normalize_optional(normalized_row.get('department_code', '')),
                head_school_id=_normalize_optional(normalized_row.get('head_school_id', '')),
                head_first_name=_normalize_optional(normalized_row.get('head_first_name', '')),
                head_last_name=_normalize_optional(normalized_row.get('head_last_name', '')),
                missing_optional_headers=missing_optional_headers,
            )
        )
    return rows, global_errors


async def _parse_subjects_import_file(
    file: UploadFile,
) -> tuple[list[_SubjectsImportRow], list[str]]:
    filename = (file.filename or '').strip()
    if not filename.lower().endswith('.csv'):
        return [], ['Upload a CSV file that matches the subjects import template.']

    raw = await _read_import_file_bytes(file=file, import_kind='subjects')
    if not raw:
        return [], ['The selected CSV file is empty.']

    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        return [], ['The CSV file must be UTF-8 encoded.']

    reader = csv.DictReader(StringIO(text))
    fieldnames = [field.strip() for field in reader.fieldnames or []]
    raw_to_canonical, _missing_optional_headers, header_errors = _resolve_import_headers(
        fieldnames=fieldnames,
        required_headers=SUBJECT_IMPORT_HEADERS,
        header_aliases=SUBJECT_IMPORT_HEADER_ALIASES,
    )
    if header_errors:
        return [], header_errors

    rows: list[_SubjectsImportRow] = []
    global_errors: list[str] = []
    for row_number, raw_row in enumerate(reader, start=2):
        normalized_row = _canonicalize_import_row(raw_row, raw_to_canonical=raw_to_canonical)
        if not any(normalized_row.values()):
            continue

        rows.append(
            _SubjectsImportRow(
                row_number=row_number,
                subject_code=normalized_row.get('subject_code', '').strip(),
                subject_title=_normalize_optional(normalized_row.get('subject_title', '')),
            )
        )

    return rows, global_errors


def _parse_departments_programs_import_staged_file(
    *,
    file_path: Path,
    filename: str,
) -> tuple[list[_DepartmentsProgramsImportRow], list[str]]:
    if not filename.lower().endswith('.csv'):
        return [], ['Upload a CSV file that matches the departments and programs template.']
    if not file_path.is_file():
        return [], ['The staged departments and programs file is no longer available.']

    try:
        text = file_path.read_text(encoding='utf-8-sig')
    except UnicodeDecodeError:
        return [], ['The CSV file must be UTF-8 encoded.']
    if not text.strip():
        return [], ['The selected CSV file is empty.']

    reader = csv.DictReader(StringIO(text))
    fieldnames = [field.strip() for field in reader.fieldnames or []]
    raw_to_canonical, missing_optional_headers, header_errors = _resolve_import_headers(
        fieldnames=fieldnames,
        required_headers=DEPARTMENT_IMPORT_REQUIRED_HEADERS,
        optional_headers=DEPARTMENT_IMPORT_OPTIONAL_HEADERS,
        header_aliases=DEPARTMENT_IMPORT_HEADER_ALIASES,
    )
    if header_errors:
        return [], header_errors

    rows: list[_DepartmentsProgramsImportRow] = []
    global_errors: list[str] = []
    for row_number, raw_row in enumerate(reader, start=2):
        normalized_row = _canonicalize_import_row(raw_row, raw_to_canonical=raw_to_canonical)
        if not any(normalized_row.values()):
            continue

        row_type = normalized_row.get('row_type', '').strip().lower()
        if row_type not in {'major_department', 'department', 'program'}:
            global_errors.append(
                'Row '
                f'{row_number}: row_type must be one of "major_department", "department", '
                'or "program".'
            )
            continue

        rows.append(
            _DepartmentsProgramsImportRow(
                row_number=row_number,
                row_type=row_type,
                entity_code=normalized_row.get('code', '').strip(),
                entity_name=normalized_row.get('name', '').strip(),
                major_department_alias=_normalize_optional(
                    normalized_row.get('major_department_code', '')
                ),
                department_alias=_normalize_optional(normalized_row.get('department_code', '')),
                head_school_id=_normalize_optional(normalized_row.get('head_school_id', '')),
                head_first_name=_normalize_optional(normalized_row.get('head_first_name', '')),
                head_last_name=_normalize_optional(normalized_row.get('head_last_name', '')),
                missing_optional_headers=missing_optional_headers,
            )
        )
    return rows, global_errors


def _parse_subjects_import_staged_file(
    *,
    file_path: Path,
    filename: str,
) -> tuple[list[_SubjectsImportRow], list[str]]:
    if not filename.lower().endswith('.csv'):
        return [], ['Upload a CSV file that matches the subjects import template.']
    if not file_path.is_file():
        return [], ['The staged subjects import file is no longer available.']

    try:
        text = file_path.read_text(encoding='utf-8-sig')
    except UnicodeDecodeError:
        return [], ['The CSV file must be UTF-8 encoded.']
    if not text.strip():
        return [], ['The selected CSV file is empty.']

    reader = csv.DictReader(StringIO(text))
    fieldnames = [field.strip() for field in reader.fieldnames or []]
    raw_to_canonical, _missing_optional_headers, header_errors = _resolve_import_headers(
        fieldnames=fieldnames,
        required_headers=SUBJECT_IMPORT_HEADERS,
        header_aliases=SUBJECT_IMPORT_HEADER_ALIASES,
    )
    if header_errors:
        return [], header_errors

    rows: list[_SubjectsImportRow] = []
    global_errors: list[str] = []
    for row_number, raw_row in enumerate(reader, start=2):
        normalized_row = _canonicalize_import_row(raw_row, raw_to_canonical=raw_to_canonical)
        if not any(normalized_row.values()):
            continue

        rows.append(
            _SubjectsImportRow(
                row_number=row_number,
                subject_code=normalized_row.get('subject_code', '').strip(),
                subject_title=_normalize_optional(normalized_row.get('subject_title', '')),
            )
        )

    return rows, global_errors


def _parse_subject_offerings_import_staged_file(
    *,
    file_path: Path,
    filename: str,
) -> tuple[list[_SubjectOfferingsImportRow], list[str]]:
    if not filename.lower().endswith('.csv'):
        return [], ['Upload a CSV file that matches the subject offerings import template.']
    if not file_path.is_file():
        return [], ['The staged subject offerings import file is no longer available.']

    try:
        text = file_path.read_text(encoding='utf-8-sig')
    except UnicodeDecodeError:
        return [], ['The CSV file must be UTF-8 encoded.']
    if not text.strip():
        return [], ['The selected CSV file is empty.']

    reader = csv.DictReader(StringIO(text))
    fieldnames = [field.strip() for field in reader.fieldnames or []]
    raw_to_canonical, _missing_optional_headers, header_errors = _resolve_import_headers(
        fieldnames=fieldnames,
        required_headers=SUBJECT_OFFERING_IMPORT_REQUIRED_HEADERS,
        optional_headers=SUBJECT_OFFERING_IMPORT_OPTIONAL_HEADERS,
        header_aliases=SUBJECT_OFFERING_IMPORT_HEADER_ALIASES,
    )
    if header_errors:
        return [], header_errors

    rows: list[_SubjectOfferingsImportRow] = []
    global_errors: list[str] = []
    for row_number, raw_row in enumerate(reader, start=2):
        normalized_row = _canonicalize_import_row(raw_row, raw_to_canonical=raw_to_canonical)
        if not any(normalized_row.values()):
            continue

        rows.append(
            _SubjectOfferingsImportRow(
                row_number=row_number,
                academic_year_label=normalized_row.get('academic_year', '').strip(),
                semester=normalized_row.get('term', '').strip(),
                modality=normalized_row.get('delivery_mode', '').strip(),
                edp_code=normalized_row.get('offering_code', '').strip(),
                historical_edp_code=_normalize_optional(
                    normalized_row.get('previous_offering_code', '').strip()
                ),
                subject_code=normalized_row.get('subject_code', '').strip(),
                faculty_school_id=normalized_row.get('faculty_school_id', '').strip(),
                subject_type=normalized_row.get('subject_type', '').strip(),
                days=normalized_row.get('days', '').strip(),
                start_time=normalized_row.get('start_time', '').strip(),
                end_time=normalized_row.get('end_time', '').strip(),
                room=normalized_row.get('room', '').strip(),
            )
        )

    return rows, global_errors


def _parse_enrollment_import_staged_file(
    *,
    file_path: Path,
    filename: str,
) -> tuple[list[_EnrollmentImportRow], list[str]]:
    if not filename.lower().endswith('.csv'):
        return [], ['Upload a CSV file that matches the enrollments import template.']
    if not file_path.is_file():
        return [], ['The staged enrollments import file is no longer available.']

    try:
        text = file_path.read_text(encoding='utf-8-sig')
    except UnicodeDecodeError:
        return [], ['The CSV file must be UTF-8 encoded.']
    if not text.strip():
        return [], ['The selected CSV file is empty.']

    reader = csv.DictReader(StringIO(text))
    return _parse_enrollment_import_reader(reader=reader)


async def _parse_subject_offerings_import_file(
    file: UploadFile,
) -> tuple[list[_SubjectOfferingsImportRow], list[str]]:
    filename = (file.filename or '').strip()
    if not filename.lower().endswith('.csv'):
        return [], ['Upload a CSV file that matches the subject offerings import template.']

    raw = await _read_import_file_bytes(file=file, import_kind='subject-offerings')
    if not raw:
        return [], ['The selected CSV file is empty.']

    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        return [], ['The CSV file must be UTF-8 encoded.']

    reader = csv.DictReader(StringIO(text))
    fieldnames = [field.strip() for field in reader.fieldnames or []]
    raw_to_canonical, _missing_optional_headers, header_errors = _resolve_import_headers(
        fieldnames=fieldnames,
        required_headers=SUBJECT_OFFERING_IMPORT_REQUIRED_HEADERS,
        optional_headers=SUBJECT_OFFERING_IMPORT_OPTIONAL_HEADERS,
        header_aliases=SUBJECT_OFFERING_IMPORT_HEADER_ALIASES,
    )
    if header_errors:
        return [], header_errors

    rows: list[_SubjectOfferingsImportRow] = []
    global_errors: list[str] = []
    for row_number, raw_row in enumerate(reader, start=2):
        normalized_row = _canonicalize_import_row(raw_row, raw_to_canonical=raw_to_canonical)
        if not any(normalized_row.values()):
            continue

        rows.append(
            _SubjectOfferingsImportRow(
                row_number=row_number,
                academic_year_label=normalized_row.get('academic_year', '').strip(),
                semester=normalized_row.get('term', '').strip(),
                modality=normalized_row.get('delivery_mode', '').strip(),
                edp_code=normalized_row.get('offering_code', '').strip(),
                historical_edp_code=_normalize_optional(
                    normalized_row.get('previous_offering_code', '').strip()
                ),
                subject_code=normalized_row.get('subject_code', '').strip(),
                faculty_school_id=normalized_row.get('faculty_school_id', '').strip(),
                subject_type=normalized_row.get('subject_type', '').strip(),
                days=normalized_row.get('days', '').strip(),
                start_time=normalized_row.get('start_time', '').strip(),
                end_time=normalized_row.get('end_time', '').strip(),
                room=normalized_row.get('room', '').strip(),
            )
        )

    return rows, global_errors


async def _parse_enrollment_import_file(
    file: UploadFile,
) -> tuple[list[_EnrollmentImportRow], list[str]]:
    filename = (file.filename or '').strip()
    if not filename.lower().endswith('.csv'):
        return [], ['Upload a CSV file that matches the enrollments import template.']

    raw = await _read_import_file_bytes(file=file, import_kind='enrollments')
    if not raw:
        return [], ['The selected CSV file is empty.']

    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        return [], ['The CSV file must be UTF-8 encoded.']

    reader = csv.DictReader(StringIO(text))
    return _parse_enrollment_import_reader(reader=reader)


async def _parse_historical_evaluations_import_file(
    file: UploadFile,
) -> tuple[list[_HistoricalEvaluationImportRow], list[str]]:
    filename = (file.filename or '').strip()
    lowered = filename.lower()
    raw = await _read_import_file_bytes(file=file, import_kind='historical-evaluations')
    if not raw:
        return [], ['The selected historical evaluations file is empty.']
    if lowered.endswith('.csv'):
        try:
            text = raw.decode('utf-8-sig')
        except UnicodeDecodeError:
            return [], ['The CSV file must be UTF-8 encoded.']
        reader = csv.reader(StringIO(text))
        rows = list(reader)
        if not rows:
            return [], ['The selected historical evaluations file is empty.']
        return _parse_historical_evaluation_tabular_rows(headers=rows[0], raw_rows=rows[1:])
    if lowered.endswith('.xlsx'):
        workbook = load_workbook(BytesIO(raw), data_only=True, read_only=True)
        sheet = workbook[workbook.sheetnames[0]]
        rows = list(sheet.iter_rows(values_only=True))
        if not rows:
            return [], ['The selected historical evaluations file is empty.']
        headers = [str(value).strip() if value is not None else '' for value in rows[0]]
        return _parse_historical_evaluation_tabular_rows(headers=headers, raw_rows=rows[1:])
    if lowered.endswith('.xls'):
        return [], ['Legacy .xls files are not supported. Save the file as .xlsx or .csv first.']
    return [], ['Upload a CSV or XLSX file for historical evaluations.']


def _parse_historical_evaluations_import_staged_file(
    *,
    file_path: Path,
    filename: str,
) -> tuple[list[_HistoricalEvaluationImportRow], list[str]]:
    lowered = filename.lower()
    if not file_path.is_file():
        return [], ['The staged historical evaluations file is no longer available.']
    if lowered.endswith('.csv'):
        try:
            text = file_path.read_text(encoding='utf-8-sig')
        except UnicodeDecodeError:
            return [], ['The CSV file must be UTF-8 encoded.']
        if not text.strip():
            return [], ['The selected historical evaluations file is empty.']
        reader = csv.reader(StringIO(text))
        rows = list(reader)
        if not rows:
            return [], ['The selected historical evaluations file is empty.']
        return _parse_historical_evaluation_tabular_rows(headers=rows[0], raw_rows=rows[1:])
    if lowered.endswith('.xlsx'):
        workbook = load_workbook(file_path, data_only=True, read_only=True)
        sheet = workbook[workbook.sheetnames[0]]
        row_iterator = sheet.iter_rows(values_only=True)
        try:
            header_row = next(row_iterator)
        except StopIteration:
            return [], ['The selected historical evaluations file is empty.']
        headers = [str(value).strip() if value is not None else '' for value in header_row]
        return _parse_historical_evaluation_tabular_rows(
            headers=headers,
            raw_rows=row_iterator,
        )
    if lowered.endswith('.xls'):
        return [], ['Legacy .xls files are not supported. Save the file as .xlsx or .csv first.']
    return [], ['Upload a CSV or XLSX file for historical evaluations.']


def _parse_historical_evaluation_tabular_rows(
    *,
    headers: list[object],
    raw_rows: Any,
) -> tuple[list[_HistoricalEvaluationImportRow], list[str]]:
    canonical_headers: dict[int, str] = {}
    seen_headers: set[str] = set()
    for index, header in enumerate(headers):
        normalized = _normalize_historical_import_header(str(header) if header is not None else '')
        if normalized is None:
            continue
        if normalized in seen_headers:
            continue
        canonical_headers[index] = normalized
        seen_headers.add(normalized)

    missing_headers = [
        header for header in HISTORICAL_IMPORT_REQUIRED_HEADERS if header not in seen_headers
    ]
    if missing_headers:
        return [], [
            'The file is missing required historical evaluation columns: '
            + ', '.join(missing_headers)
            + '.'
        ]

    section_numbers = _discover_historical_section_numbers(seen_headers)
    has_section_pair = bool(section_numbers)
    if not has_section_pair:
        return [], ['The file must include at least one section answers/score pair.']

    open_response_orders = _discover_historical_open_response_orders(seen_headers)
    rows: list[_HistoricalEvaluationImportRow] = []
    for row_number, raw_row in enumerate(raw_rows, start=2):
        values = list(raw_row)
        canonical_row = {
            canonical: _coerce_historical_cell(values[index] if index < len(values) else None)
            for index, canonical in canonical_headers.items()
        }
        if not any(_normalize_historical_optional(value) for value in canonical_row.values()):
            continue
        rows.append(
            _build_historical_import_row(
                row_number=row_number,
                raw_row=canonical_row,
                section_numbers=section_numbers,
                open_response_orders=open_response_orders,
            )
        )

    return rows, []


def _build_historical_import_row(
    *,
    row_number: int,
    raw_row: dict[str, str],
    section_numbers: tuple[int, ...],
    open_response_orders: tuple[int, ...],
) -> _HistoricalEvaluationImportRow:
    sections: list[_HistoricalEvaluationSectionRow] = []
    for section_number in section_numbers:
        rating_values_csv = raw_row.get(f'section_{section_number}_values', '')
        score_raw = _normalize_historical_optional(raw_row.get(f'section_{section_number}_score'))
        if _normalized_key(rating_values_csv) is None and score_raw is None:
            continue
        sections.append(
            _HistoricalEvaluationSectionRow(
                section_number=section_number,
                rating_values_csv=rating_values_csv.strip(),
                section_score_raw=score_raw,
                section_score=_parse_optional_score(score_raw),
            )
        )

    open_responses = [
        _HistoricalEvaluationOpenResponseRow(
            response_order=response_order,
            response_text=_normalize_historical_optional(
                raw_row.get(f'open_response_{response_order}')
            ),
        )
        for response_order in open_response_orders
    ]

    registered_on_raw = _normalize_historical_optional(raw_row.get('registered_on')) or ''
    return _HistoricalEvaluationImportRow(
        row_number=row_number,
        student_school_id=_normalize_historical_optional(raw_row.get('student_school_id')),
        student_last_name=raw_row.get('student_last_name', '').strip(),
        student_first_name=raw_row.get('student_first_name', '').strip(),
        subject_offering_edp_code=_normalize_historical_optional(
            raw_row.get('subject_offering_edp_code')
        ),
        subject_title=raw_row.get('subject_title', '').strip(),
        subject_sub_type=_normalize_historical_optional(raw_row.get('subject_sub_type')),
        faculty_school_id=_normalize_historical_optional(raw_row.get('faculty_school_id')),
        faculty_last_name=raw_row.get('faculty_last_name', '').strip(),
        faculty_first_name=raw_row.get('faculty_first_name', '').strip(),
        major_department_label=raw_row.get('major_department_label', '').strip(),
        department_label=_normalize_historical_optional(raw_row.get('department_label')),
        program_label=_normalize_historical_optional(raw_row.get('program_label')),
        class_section_label=_normalize_historical_optional(raw_row.get('class_section_label')),
        active_term_label=_normalize_historical_optional(raw_row.get('active_term_label')),
        registered_on_raw=registered_on_raw,
        registered_on=_parse_historical_registered_on(registered_on_raw),
        sections=sections,
        open_responses=open_responses,
    )


def _full_name(first_name: str | None, last_name: str | None) -> str | None:
    parts = [
        part.strip() for part in (first_name, last_name) if isinstance(part, str) and part.strip()
    ]
    return ' '.join(parts) if parts else None


def _format_time_value(value: time | None) -> str | None:
    if value is None:
        return None
    return value.strftime('%H:%M')


def _format_schedule_label(
    *,
    days: str | None,
    start_time: time | None,
    end_time: time | None,
    room: str | None,
) -> str | None:
    time_range = (
        f'{_format_time_value(start_time)}-{_format_time_value(end_time)}'
        if start_time is not None and end_time is not None
        else None
    )
    base_parts = [part for part in [days, time_range, room] if part]
    return ' • '.join(base_parts) if base_parts else None


def _resolve_import_headers(
    *,
    fieldnames: list[str],
    required_headers: list[str] | tuple[str, ...],
    optional_headers: list[str] | tuple[str, ...] = (),
    header_aliases: dict[str, str],
) -> tuple[dict[str, str], tuple[str, ...], list[str]]:
    raw_to_canonical: dict[str, str] = {}
    seen_canonical: set[str] = set()
    unknown_headers: list[str] = []
    duplicate_headers: list[str] = []

    for raw_header in fieldnames:
        normalized_header = _normalized_key(raw_header)
        canonical_header = (
            header_aliases.get(normalized_header) if normalized_header is not None else None
        )
        if canonical_header is None:
            unknown_headers.append(raw_header)
            continue
        if canonical_header in seen_canonical:
            duplicate_headers.append(raw_header)
            continue
        seen_canonical.add(canonical_header)
        raw_to_canonical[raw_header] = canonical_header

    missing_required = [header for header in required_headers if header not in seen_canonical]
    missing_optional = tuple(header for header in optional_headers if header not in seen_canonical)

    errors: list[str] = []
    if missing_required:
        errors.append('The CSV must include required columns: ' + ', '.join(missing_required) + '.')
    if unknown_headers:
        errors.append('Unknown import columns: ' + ', '.join(sorted(unknown_headers)) + '.')
    if duplicate_headers:
        errors.append(
            'Duplicate columns resolve to the same field: '
            + ', '.join(sorted(duplicate_headers))
            + '.'
        )
    return raw_to_canonical, missing_optional, errors


def _canonicalize_import_row(
    raw_row: dict[str, object],
    *,
    raw_to_canonical: dict[str, str],
) -> dict[str, str]:
    return {
        canonical_key: (value.strip() if isinstance(value, str) else '')
        for key, value in raw_row.items()
        if key is not None
        if (canonical_key := raw_to_canonical.get(key.strip())) is not None
    }


def _parse_enrollment_import_reader(
    *,
    reader: csv.DictReader[str],
) -> tuple[list[_EnrollmentImportRow], list[str]]:
    fieldnames = [field.strip() for field in reader.fieldnames or []]
    required_header_aliases = {
        'student_school_id': 'student_school_id',
        'offering_code': 'offering_code',
        'edp_code': 'offering_code',
    }
    raw_to_canonical, _missing_optional_headers, header_errors = _resolve_import_headers(
        fieldnames=fieldnames,
        required_headers=ENROLLMENT_IMPORT_HEADERS,
        header_aliases={
            **required_header_aliases,
            **{
                normalized: normalized_optional
                for normalized, normalized_optional in (
                    ENROLLMENT_IMPORT_OPTIONAL_HEADER_ALIASES.items()
                )
            },
        },
    )
    if header_errors:
        return [], header_errors

    rows: list[_EnrollmentImportRow] = []
    for row_number, raw_row in enumerate(reader, start=2):
        normalized_row = _canonicalize_import_row(raw_row, raw_to_canonical=raw_to_canonical)
        if not any(normalized_row.values()):
            continue

        rows.append(
            _EnrollmentImportRow(
                row_number=row_number,
                student_school_id=normalized_row.get('student_school_id', '').strip(),
                edp_code=normalized_row.get('offering_code', '').strip(),
                student_name=_normalize_optional(normalized_row.get('student_name')),
                student_first_name=_normalize_optional(normalized_row.get('student_first_name')),
                student_last_name=_normalize_optional(normalized_row.get('student_last_name')),
                major_department_label=_normalize_optional(
                    normalized_row.get('major_department_label')
                ),
                department_label=_normalize_optional(normalized_row.get('department_label')),
                program_label=_normalize_optional(normalized_row.get('program_label')),
                subject_code=_normalize_optional(normalized_row.get('subject_code')),
                subject_title=_normalize_optional(normalized_row.get('subject_title')),
                days=_normalize_optional(normalized_row.get('days')),
                start_time=_normalize_optional(normalized_row.get('start_time')),
                end_time=_normalize_optional(normalized_row.get('end_time')),
                room=_normalize_optional(normalized_row.get('room')),
                academic_year_label=_normalize_optional(normalized_row.get('academic_year_label')),
                semester_label=_normalize_optional(normalized_row.get('semester_label')),
            )
        )

    return rows, []


def _normalize_enrollment_optional_header(value: str) -> str | None:
    normalized = re.sub(r'[^a-z0-9]+', '_', value.strip().lower()).strip('_')
    if not normalized:
        return None
    return ENROLLMENT_IMPORT_OPTIONAL_HEADER_ALIASES.get(normalized)


def _append_enrollment_student_context_warnings(
    *,
    messages: list[str],
    row: _EnrollmentImportRow,
    student: User,
) -> None:
    expected_name = _normalized_key(
        row.student_name or _full_name(row.student_first_name, row.student_last_name)
    )
    actual_name = _normalized_key(_full_name(student.first_name, student.last_name))
    if expected_name is not None and actual_name is not None and expected_name != actual_name:
        messages.append('Student name does not match the current student record.')


def _append_enrollment_offering_context_warnings(
    *,
    messages: list[str],
    row: _EnrollmentImportRow,
    offering_summary: _ExistingSubjectOfferingImportSummary,
) -> None:
    if _normalized_key(row.subject_code) is not None and _normalized_key(
        row.subject_code
    ) != _normalized_key(offering_summary.course_code):
        messages.append('Subject code does not match the selected offering code.')
    if _normalized_key(row.subject_title) is not None and _normalized_key(
        row.subject_title
    ) != _normalized_key(offering_summary.descriptive_title):
        messages.append('Subject title does not match the selected offering code.')
    if _normalized_key(row.academic_year_label) is not None and _normalized_key(
        row.academic_year_label
    ) != _normalized_key(offering_summary.academic_year_label):
        messages.append('Academic year does not match the selected offering code.')
    if _normalized_key(row.semester_label) is not None and _normalized_key(
        row.semester_label
    ) != _normalized_key(offering_summary.semester_label):
        messages.append('Term does not match the selected offering code.')


def _normalize_historical_import_header(value: str) -> str | None:
    normalized = re.sub(r'[^a-z0-9]+', '_', value.strip().lower()).strip('_')
    if not normalized:
        return None
    aliased = HISTORICAL_IMPORT_HEADER_ALIASES.get(normalized)
    if aliased is not None:
        return aliased

    section_match = re.fullmatch(r'section_(\d+)', normalized)
    if section_match:
        return f'section_{section_match.group(1)}_values'

    section_values_match = re.fullmatch(r'section_(\d+)_(answers|values)', normalized)
    if section_values_match:
        return f'section_{section_values_match.group(1)}_values'

    section_score_match = re.fullmatch(r'(?:sec|section)_(\d+)_score', normalized)
    if section_score_match:
        return f'section_{section_score_match.group(1)}_score'

    open_response_match = re.fullmatch(r'open_response_(\d+)', normalized)
    if open_response_match:
        return f'open_response_{open_response_match.group(1)}'

    return None


def _coerce_historical_cell(value: object) -> str:
    if value is None:
        return ''
    if isinstance(value, datetime):
        return _format_historical_registered_on(
            value.replace(tzinfo=PREFERRED_TIMEZONE)
            if value.tzinfo is None
            else value.astimezone(PREFERRED_TIMEZONE)
        )
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _parse_optional_score(value: str | None) -> float | None:
    normalized = _normalize_historical_optional(value)
    if normalized is None:
        return None
    try:
        return float(normalized)
    except ValueError:
        return None


def _parse_historical_registered_on(value: str | None) -> datetime | None:
    normalized = _normalize_historical_optional(value)
    if normalized is None:
        return None
    candidates = (
        '%m/%d/%Y %H:%M',
        '%m/%d/%Y %H:%M:%S',
        '%m/%d/%Y %H:%M:%S.%f',
        '%Y-%m-%d %H:%M:%S',
        '%Y-%m-%d %H:%M:%S.%f',
        '%Y-%m-%dT%H:%M:%S',
        '%Y-%m-%dT%H:%M:%S.%f',
        '%Y-%m-%dT%H:%M:%S%z',
        '%Y-%m-%dT%H:%M:%S.%f%z',
    )
    for fmt in candidates:
        try:
            parsed = datetime.strptime(normalized, fmt)
        except ValueError:
            continue
        if parsed.tzinfo is None:
            return parsed.replace(tzinfo=PREFERRED_TIMEZONE)
        return parsed.astimezone(PREFERRED_TIMEZONE)
    return None


def _format_historical_registered_on(value: datetime) -> str:
    localized = value.astimezone(PREFERRED_TIMEZONE)
    return (
        f'{localized.month}/{localized.day}/{localized.year} '
        f'{localized.hour}:{localized.minute:02d}'
    )


def _format_optional_score(value: object) -> str:
    if value is None:
        return ''
    if isinstance(value, float):
        return str(value)
    return str(value)


def _object_to_string(value: object) -> str | None:
    if value is None:
        return None
    return str(value)


def _historical_row_to_raw_json(
    row: _HistoricalEvaluationImportRow,
) -> dict[str, object]:
    return {
        'row_number': row.row_number,
        'student_school_id': row.student_school_id,
        'student_last_name': row.student_last_name,
        'student_first_name': row.student_first_name,
        'subject_offering_edp_code': row.subject_offering_edp_code,
        'subject_title': row.subject_title,
        'subject_sub_type': row.subject_sub_type,
        'faculty_school_id': row.faculty_school_id,
        'faculty_last_name': row.faculty_last_name,
        'faculty_first_name': row.faculty_first_name,
        'major_department_label': row.major_department_label,
        'department_label': row.department_label,
        'program_label': row.program_label,
        'class_section_label': row.class_section_label,
        'active_term_label': row.active_term_label,
        'registered_on': row.registered_on_raw,
        'sections': [
            {
                'section_number': section.section_number,
                'rating_values_csv': section.rating_values_csv,
                'section_score': section.section_score,
            }
            for section in row.sections
        ],
        'open_responses': [
            {
                'response_order': response.response_order,
                'response_text': response.response_text,
            }
            for response in row.open_responses
        ],
    }


def _historical_preview_to_import_row_record(
    preview: HistoricalEvaluationsImportRowPreview,
) -> UniversitySetupImportRowRecord:
    return UniversitySetupImportRowRecord(
        row_number=preview.row_number,
        row_status=UniversitySetupImportRowStatus(preview.status),
        messages=list(preview.messages),
        payload=preview.model_dump(mode='json'),
    )


def _departments_programs_preview_to_import_row_record(
    preview: DepartmentsProgramsImportRowPreview,
) -> UniversitySetupImportRowRecord:
    return UniversitySetupImportRowRecord(
        row_number=preview.row_number,
        row_status=UniversitySetupImportRowStatus(preview.status),
        messages=list(preview.messages),
        payload=preview.model_dump(mode='json'),
    )


def _departments_programs_import_row_from_payload(
    payload: dict[str, object],
) -> _DepartmentsProgramsImportRow:
    return _DepartmentsProgramsImportRow(
        row_number=int(payload.get('row_number', 0)),
        row_type=str(payload.get('row_type', '') or ''),  # type: ignore[arg-type]
        entity_code=str(payload.get('entity_code', '') or ''),
        entity_name=str(payload.get('entity_name', '') or ''),
        major_department_alias=_normalize_optional(
            _object_to_string(payload.get('major_department_alias'))
        ),
        department_alias=_normalize_optional(_object_to_string(payload.get('department_alias'))),
        head_school_id=_normalize_optional(_object_to_string(payload.get('head_school_id'))),
        head_first_name=_normalize_optional(_object_to_string(payload.get('head_first_name'))),
        head_last_name=_normalize_optional(_object_to_string(payload.get('head_last_name'))),
        missing_optional_headers=(),
    )


def _subjects_preview_to_import_row_record(
    preview: SubjectsImportRowPreview,
) -> UniversitySetupImportRowRecord:
    return UniversitySetupImportRowRecord(
        row_number=preview.row_number,
        row_status=UniversitySetupImportRowStatus(preview.status),
        messages=list(preview.messages),
        payload=preview.model_dump(mode='json'),
    )


def _subjects_import_row_from_payload(
    payload: dict[str, object],
) -> _SubjectsImportRow:
    return _SubjectsImportRow(
        row_number=int(payload.get('row_number', 0)),
        subject_code=str(payload.get('subject_code', '') or ''),
        subject_title=_normalize_optional(_object_to_string(payload.get('subject_title'))),
    )


def _subject_offerings_preview_to_import_row_record(
    preview: SubjectOfferingsImportRowPreview,
) -> UniversitySetupImportRowRecord:
    return UniversitySetupImportRowRecord(
        row_number=preview.row_number,
        row_status=UniversitySetupImportRowStatus(preview.status),
        messages=list(preview.messages),
        payload=preview.model_dump(mode='json'),
    )


def _subject_offerings_import_row_from_payload(
    payload: dict[str, object],
) -> _SubjectOfferingsImportRow:
    return _SubjectOfferingsImportRow(
        row_number=int(payload.get('row_number', 0)),
        academic_year_label=str(payload.get('academic_year_label', '') or ''),
        semester=str(payload.get('semester', '') or ''),
        modality=str(payload.get('modality', '') or ''),
        edp_code=str(payload.get('edp_code', '') or ''),
        historical_edp_code=_normalize_optional(
            _object_to_string(payload.get('historical_edp_code'))
        ),
        subject_code=str(payload.get('subject_code', '') or ''),
        faculty_school_id=str(payload.get('faculty_school_id', '') or ''),
        subject_type=str(payload.get('subject_type', '') or ''),
        days=str(payload.get('days', '') or ''),
        start_time=str(payload.get('start_time', '') or ''),
        end_time=str(payload.get('end_time', '') or ''),
        room=str(payload.get('room', '') or ''),
    )


def _enrollment_preview_to_import_row_record(
    preview: EnrollmentImportRowPreview,
) -> UniversitySetupImportRowRecord:
    return UniversitySetupImportRowRecord(
        row_number=preview.row_number,
        row_status=UniversitySetupImportRowStatus(preview.status),
        messages=list(preview.messages),
        payload=preview.model_dump(mode='json'),
    )


def _enrollment_import_row_from_payload(
    payload: dict[str, object],
) -> _EnrollmentImportRow:
    return _EnrollmentImportRow(
        row_number=int(payload.get('row_number', 0)),
        student_school_id=str(payload.get('student_school_id', '') or ''),
        edp_code=str(payload.get('edp_code', '') or ''),
    )


def _historical_import_row_from_payload(
    payload: dict[str, object],
) -> _HistoricalEvaluationImportRow:
    return _HistoricalEvaluationImportRow(
        row_number=int(payload.get('row_number', 0)),
        student_school_id=_normalize_historical_optional(
            _object_to_string(payload.get('student_school_id'))
        ),
        student_last_name=str(payload.get('student_last_name', '') or ''),
        student_first_name=str(payload.get('student_first_name', '') or ''),
        subject_offering_edp_code=_normalize_historical_optional(
            _object_to_string(payload.get('subject_offering_edp_code'))
        ),
        subject_title=str(payload.get('subject_title', '') or ''),
        subject_sub_type=_normalize_historical_optional(
            _object_to_string(payload.get('subject_sub_type'))
        ),
        faculty_school_id=_normalize_historical_optional(
            _object_to_string(payload.get('faculty_school_id'))
        ),
        faculty_last_name=str(payload.get('faculty_last_name', '') or ''),
        faculty_first_name=str(payload.get('faculty_first_name', '') or ''),
        major_department_label=str(payload.get('major_department_label', '') or ''),
        department_label=_normalize_historical_optional(
            _object_to_string(payload.get('department_label'))
        ),
        program_label=_normalize_historical_optional(
            _object_to_string(payload.get('program_label'))
        ),
        class_section_label=_normalize_historical_optional(
            _object_to_string(payload.get('class_section_label'))
        ),
        active_term_label=_normalize_historical_optional(
            _object_to_string(payload.get('active_term_label'))
        ),
        registered_on_raw=str(payload.get('registered_on', '') or ''),
        registered_on=_parse_historical_registered_on(str(payload.get('registered_on', '') or '')),
        sections=[
            _HistoricalEvaluationSectionRow(
                section_number=int(section_payload.get('section_number', 0)),
                rating_values_csv=str(section_payload.get('rating_values_csv', '') or ''),
                section_score_raw=_object_to_string(section_payload.get('section_score')),
                section_score=_parse_optional_score(
                    _object_to_string(section_payload.get('section_score'))
                ),
            )
            for section_payload in (payload.get('sections') or [])
            if isinstance(section_payload, dict)
        ],
        open_responses=[
            _HistoricalEvaluationOpenResponseRow(
                response_order=int(response_payload.get('response_order', 0)),
                response_text=_normalize_historical_optional(
                    _object_to_string(response_payload.get('response_text'))
                ),
            )
            for response_payload in (payload.get('open_responses') or [])
            if isinstance(response_payload, dict)
        ],
    )


def _historical_archive_fingerprint(
    *,
    metadata: _HistoricalEvaluationImportMetadata,
    rows: list[_HistoricalEvaluationImportRow],
) -> str:
    payload = {
        'source_label': metadata.source_label,
        'major_department_id': metadata.major_department_id,
        'major_department_label': metadata.major_department_label,
        'academic_year_label': metadata.academic_year_label,
        'semester_label': metadata.semester_label,
        'group_id': metadata.group_id,
        'import_mode': metadata.import_mode.value,
        'evaluator_source': metadata.evaluator_source.value,
        'template_id': metadata.template_id,
        'template_version_number': metadata.template_version_number,
        'rows': [_historical_row_to_raw_json(row) for row in rows],
    }
    normalized_payload = json.dumps(
        payload,
        sort_keys=True,
        separators=(',', ':'),
        ensure_ascii=True,
    )
    return hashlib.sha256(normalized_payload.encode('utf-8')).hexdigest()


def _normalize_historical_term_semester_label(value: str | None) -> str | None:
    normalized = _normalized_key(value)
    if normalized is None:
        return None
    compact = normalized.replace(' ', '')
    if 'summer' in normalized:
        return 'summer'
    if any(token in compact for token in ('1st', 'first')) or '1' in {
        token for token in re.split(r'[^a-z0-9]+', normalized) if token
    }:
        return '1st semester'
    if any(token in compact for token in ('2nd', 'second')) or '2' in {
        token for token in re.split(r'[^a-z0-9]+', normalized) if token
    }:
        return '2nd semester'
    return None


def _canonicalize_historical_term_key(
    *,
    academic_year_label: str | None,
    semester_label: str | None,
) -> tuple[str, str] | None:
    year_key = _normalized_key(academic_year_label)
    semester_key = _normalize_historical_term_semester_label(semester_label)
    if year_key is None or semester_key is None:
        return None
    return year_key, semester_key


def _parse_historical_active_term_key(value: str | None) -> tuple[str, str] | None:
    normalized = _normalized_key(value)
    if normalized is None:
        return None
    year_match = re.search(r'(\d{4}\s*-\s*\d{4})', normalized)
    if year_match is None:
        return None
    year_key = year_match.group(1).replace(' ', '')
    semester_key = _normalize_historical_term_semester_label(normalized)
    if semester_key is None:
        return None
    return year_key, semester_key


_HISTORICAL_MAJOR_DEPARTMENT_FAMILY_NAMES: dict[str, set[str]] = {
    'basic_ed': {
        'basic education',
        'basic education department',
        'junior high school',
        'junior high school department',
        'junior high',
        'elementary',
        'kindergarten',
        'kinder',
        'preschool',
    },
    'senior_high': {
        'senior high',
        'senior high school',
        'senior high school department',
    },
    'college': {
        'college',
    },
}

_HISTORICAL_MAJOR_DEPARTMENT_FAMILY_CODES: dict[str, set[str]] = {
    'basic_ed': {'be', 'bed', 'bas', 'jh', 'jhs'},
    'senior_high': {'sh', 'shs'},
    'college': {'cl', 'col'},
}

_HISTORICAL_MAJOR_DEPARTMENT_CANONICAL_NAMES: dict[str, str] = {
    'basic_ed': 'basic education',
    'senior_high': 'senior high school',
    'college': 'college',
}

_HISTORICAL_MAJOR_DEPARTMENT_CANONICAL_CODES: dict[str, tuple[str, ...]] = {
    'basic_ed': ('be', 'bed', 'bas'),
    'senior_high': ('sh', 'shs'),
    'college': ('cl', 'col'),
}


def _historical_major_department_family_from_value(
    value: str | None,
) -> Literal['basic_ed', 'senior_high', 'college'] | None:
    normalized = _normalized_key(value)
    if normalized is None:
        return None
    compact = normalized.replace(' ', '')
    for family, codes in _HISTORICAL_MAJOR_DEPARTMENT_FAMILY_CODES.items():
        if compact in codes:
            return family  # type: ignore[return-value]
    for family, names in _HISTORICAL_MAJOR_DEPARTMENT_FAMILY_NAMES.items():
        if normalized in names:
            return family  # type: ignore[return-value]
    return None


def _historical_major_department_family_from_candidate(
    *,
    label: str | None,
    code: str | None,
) -> Literal['basic_ed', 'senior_high', 'college'] | None:
    return _historical_major_department_family_from_value(code) or (
        _historical_major_department_family_from_value(label)
    )


def _select_historical_canonical_major_department_candidate(
    candidates: list[tuple[int, str, str | None] | tuple[int, str, str | None, object]],
    family: Literal['basic_ed', 'senior_high', 'college'] | None,
) -> tuple[int, str] | None:
    if family is None:
        return None

    family_candidates = [
        (candidate_id, candidate_label, candidate_code)
        for candidate_id, candidate_label, candidate_code, *_rest in candidates
        if _historical_major_department_family_from_candidate(
            label=candidate_label,
            code=candidate_code,
        )
        == family
    ]
    if not family_candidates:
        return None

    canonical_name = _HISTORICAL_MAJOR_DEPARTMENT_CANONICAL_NAMES[family]
    for candidate_id, candidate_label, _candidate_code in family_candidates:
        if _normalized_key(candidate_label) == canonical_name:
            return candidate_id, candidate_label

    preferred_codes = _HISTORICAL_MAJOR_DEPARTMENT_CANONICAL_CODES[family]
    for preferred_code in preferred_codes:
        for candidate_id, candidate_label, candidate_code in family_candidates:
            if _normalized_key(candidate_code) == preferred_code:
                return candidate_id, candidate_label

    candidate_id, candidate_label, _candidate_code = sorted(
        family_candidates,
        key=lambda item: (item[1].lower(), item[0]),
    )[0]
    return candidate_id, candidate_label


def _build_historical_taxonomy_mapping_summaries(
    *,
    label_type: Literal['major_department', 'department', 'program'],
    source_labels: set[str],
    candidates: list[tuple[int, str, str | None] | tuple[int, str, str | None, object]],
) -> list[HistoricalTaxonomyMappingSummary]:
    if not source_labels:
        return []

    option_payloads = sorted(
        [
            HistoricalTaxonomyMappingOption(
                id=candidate_id,
                label=(
                    f'{candidate_label} ({candidate_code})'
                    if candidate_code is not None and candidate_code.strip()
                    else candidate_label
                ),
            )
            for candidate_id, candidate_label, candidate_code, *_rest in candidates
        ],
        key=lambda item: item.label.lower(),
    )

    summaries: list[HistoricalTaxonomyMappingSummary] = []
    for source_label in sorted(source_labels, key=str.lower):
        source_key = _normalized_key(source_label)
        matched_options: list[tuple[int, str]] = []
        if source_key is not None:
            for candidate_id, candidate_label, candidate_code, *_rest in candidates:
                candidate_keys = {
                    key
                    for key in (
                        _normalized_key(candidate_label),
                        _normalized_key(candidate_code),
                    )
                    if key is not None
                }
                if source_key in candidate_keys:
                    matched_options.append((candidate_id, candidate_label))

        matched_id: int | None = None
        matched_label: str | None = None
        matched_automatically = len(matched_options) == 1
        if matched_automatically:
            matched_id, matched_label = matched_options[0]
        elif label_type == 'major_department':
            canonical_match = _select_historical_canonical_major_department_candidate(
                candidates=candidates,
                family=_historical_major_department_family_from_value(source_label),
            )
            if canonical_match is not None:
                matched_id, matched_label = canonical_match
                matched_automatically = True

        summaries.append(
            HistoricalTaxonomyMappingSummary(
                label_type=label_type,
                source_label=source_label,
                matched_id=matched_id,
                matched_label=matched_label,
                options=[item.model_copy() for item in option_payloads],
                matched_automatically=matched_automatically,
            )
        )

    return summaries


def _build_historical_taxonomy_mapping_lookup(
    mappings: list[HistoricalTaxonomyMappingInput],
) -> dict[tuple[str, str], int | None]:
    lookup: dict[tuple[str, str], int | None] = {}
    for item in mappings:
        source_key = _normalized_key(item.source_label)
        if source_key is None:
            continue
        lookup[(item.label_type, source_key)] = item.target_id
    return lookup


def _build_effective_historical_taxonomy_mapping_lookup(
    *,
    rows: list[_HistoricalEvaluationImportRow],
    taxonomy_context: _HistoricalTaxonomyOptionContext,
    mappings: list[HistoricalTaxonomyMappingInput],
) -> dict[tuple[str, str], int | None]:
    auto_lookup = _build_historical_taxonomy_mapping_lookup(
        [
            HistoricalTaxonomyMappingInput(
                label_type=summary.label_type,
                source_label=summary.source_label,
                target_id=summary.matched_id,
            )
            for summary in [
                *_build_historical_taxonomy_mapping_summaries(
                    label_type='major_department',
                    source_labels={
                        row.major_department_label.strip()
                        for row in rows
                        if row.major_department_label.strip()
                    },
                    candidates=list(taxonomy_context.major_departments),
                ),
                *_build_historical_taxonomy_mapping_summaries(
                    label_type='department',
                    source_labels={
                        row.department_label.strip()
                        for row in rows
                        if row.department_label is not None and row.department_label.strip()
                    },
                    candidates=[
                        (candidate_id, candidate_label, candidate_code)
                        for (
                            candidate_id,
                            candidate_label,
                            candidate_code,
                            _major_department_id,
                        ) in taxonomy_context.departments
                    ],
                ),
                *_build_historical_taxonomy_mapping_summaries(
                    label_type='program',
                    source_labels={
                        row.program_label.strip()
                        for row in rows
                        if row.program_label is not None and row.program_label.strip()
                    },
                    candidates=[
                        (candidate_id, candidate_label, candidate_code)
                        for (
                            candidate_id,
                            candidate_label,
                            candidate_code,
                            _department_id,
                        ) in taxonomy_context.programs
                    ],
                ),
            ]
            if summary.matched_automatically and summary.matched_id is not None
        ]
    )
    auto_lookup.update(_build_historical_taxonomy_mapping_lookup(mappings))
    return auto_lookup


def _apply_historical_taxonomy_mapping_selection_summaries(
    *,
    summaries: list[dict[str, object]] | list[HistoricalTaxonomyMappingSummary],
    mappings: list[HistoricalTaxonomyMappingInput],
) -> list[dict[str, object]]:
    override_lookup = {
        (item.label_type, _normalized_key(item.source_label) or ''): item.target_id
        for item in mappings
    }
    next_summaries: list[dict[str, object]] = []
    for raw_summary in summaries:
        summary = (
            raw_summary
            if isinstance(raw_summary, HistoricalTaxonomyMappingSummary)
            else HistoricalTaxonomyMappingSummary.model_validate(raw_summary)
        )
        source_key = _normalized_key(summary.source_label) or ''
        override_id = override_lookup.get((summary.label_type, source_key), ...)
        matched_id = summary.matched_id
        matched_label = summary.matched_label
        matched_automatically = summary.matched_automatically
        if override_id is not ...:
            matched_id = override_id
            matched_label = next(
                (option.label for option in summary.options if option.id == override_id),
                None,
            )
            matched_automatically = False
        next_summaries.append(
            summary.model_copy(
                update={
                    'matched_id': matched_id,
                    'matched_label': matched_label,
                    'matched_automatically': matched_automatically,
                }
            ).model_dump(mode='json')
        )
    return next_summaries


def _build_historical_row_resolution_lookup(
    resolutions: list[HistoricalImportRowResolutionInput],
) -> dict[int, _HistoricalRowResolution]:
    return {
        int(item.row_number): _HistoricalRowResolution(
            row_number=int(item.row_number),
            department_target_id=item.department_target_id,
            major_department_target_id=item.major_department_target_id,
        )
        for item in resolutions
    }


def _resolve_historical_row_taxonomy(
    *,
    row: _HistoricalEvaluationImportRow,
    row_resolution_lookup: dict[int, _HistoricalRowResolution],
    taxonomy_mapping_lookup: dict[tuple[str, str], int | None],
    taxonomy_context: _HistoricalTaxonomyOptionContext,
) -> _HistoricalRowResolvedTaxonomy:
    major_label_by_id = {
        candidate_id: candidate_label
        for (
            candidate_id,
            candidate_label,
            _candidate_code,
        ) in taxonomy_context.major_departments
    }
    department_meta_by_id = {
        candidate_id: (candidate_label, major_department_id)
        for (
            candidate_id,
            candidate_label,
            _candidate_code,
            major_department_id,
        ) in taxonomy_context.departments
    }
    program_department_by_id = {
        candidate_id: department_id
        for (
            candidate_id,
            _candidate_label,
            _candidate_code,
            department_id,
        ) in taxonomy_context.programs
    }

    resolution = row_resolution_lookup.get(int(row.row_number))
    department_source_key = _normalized_key(row.department_label)
    major_source_key = _normalized_key(row.major_department_label)
    program_source_key = _normalized_key(row.program_label)

    mapped_department_id = (
        taxonomy_mapping_lookup.get(('department', department_source_key))
        if department_source_key is not None
        else None
    )
    mapped_major_department_id = (
        taxonomy_mapping_lookup.get(('major_department', major_source_key))
        if major_source_key is not None
        else None
    )
    mapped_program_id = (
        taxonomy_mapping_lookup.get(('program', program_source_key))
        if program_source_key is not None
        else None
    )

    if department_source_key is not None:
        resolved_department_label = row.department_label
        resolved_department_id = mapped_department_id
        department_resolution_status = HistoricalTaxonomyResolutionStatus.PROVIDED
    elif (
        resolution is not None
        and resolution.department_target_id is not None
        and resolution.department_target_id in department_meta_by_id
    ):
        resolved_department_label = department_meta_by_id[resolution.department_target_id][0]
        resolved_department_id = resolution.department_target_id
        department_resolution_status = HistoricalTaxonomyResolutionStatus.CONFIRMED
    else:
        resolved_department_label = None
        resolved_department_id = None
        department_resolution_status = HistoricalTaxonomyResolutionStatus.UNRESOLVED

    suggested_department_id = None
    suggested_department_label = None
    if department_resolution_status is HistoricalTaxonomyResolutionStatus.UNRESOLVED:
        candidate_department_id = (
            program_department_by_id.get(mapped_program_id)
            if mapped_program_id is not None
            else None
        )
        if candidate_department_id is not None and candidate_department_id in department_meta_by_id:
            suggested_department_id = candidate_department_id
            suggested_department_label = department_meta_by_id[candidate_department_id][0]

    if major_source_key is not None:
        resolved_major_department_label = row.major_department_label
        resolved_major_department_id = mapped_major_department_id
        major_department_resolution_status = HistoricalTaxonomyResolutionStatus.PROVIDED
    elif (
        resolution is not None
        and resolution.major_department_target_id is not None
        and resolution.major_department_target_id in major_label_by_id
    ):
        resolved_major_department_label = major_label_by_id[resolution.major_department_target_id]
        resolved_major_department_id = resolution.major_department_target_id
        major_department_resolution_status = HistoricalTaxonomyResolutionStatus.CONFIRMED
    else:
        resolved_major_department_label = None
        resolved_major_department_id = None
        major_department_resolution_status = HistoricalTaxonomyResolutionStatus.UNRESOLVED

    suggested_major_department_id = None
    suggested_major_department_label = None
    if major_department_resolution_status is HistoricalTaxonomyResolutionStatus.UNRESOLVED:
        major_from_department_id = None
        if resolved_department_id is not None and resolved_department_id in department_meta_by_id:
            major_from_department_id = department_meta_by_id[resolved_department_id][1]
        elif (
            suggested_department_id is not None and suggested_department_id in department_meta_by_id
        ):
            major_from_department_id = department_meta_by_id[suggested_department_id][1]
        if major_from_department_id is not None and major_from_department_id in major_label_by_id:
            suggested_major_department_id = major_from_department_id
            suggested_major_department_label = major_label_by_id[major_from_department_id]

    return _HistoricalRowResolvedTaxonomy(
        resolved_department_label=resolved_department_label,
        resolved_department_id=resolved_department_id,
        department_resolution_status=department_resolution_status,
        resolved_major_department_label=resolved_major_department_label,
        resolved_major_department_id=resolved_major_department_id,
        major_department_resolution_status=major_department_resolution_status,
        suggested_department_id=suggested_department_id,
        suggested_department_label=suggested_department_label,
        suggested_major_department_id=suggested_major_department_id,
        suggested_major_department_label=suggested_major_department_label,
    )


def _parse_time_value(value: str, *, field_name: str) -> time:
    try:
        return datetime.strptime(value.strip(), '%H:%M').time()
    except ValueError as exc:
        raise UniversitySetupServiceError(
            status_code=400,
            code='SUBJECT_OFFERING_TIME_INVALID',
            message=f'Enter a valid {field_name}.',
        ) from exc


def _validate_time_range(start_value: str, end_value: str) -> tuple[time, time]:
    start_time = _parse_time_value(start_value, field_name='start time')
    end_time = _parse_time_value(end_value, field_name='end time')
    if start_time >= end_time:
        raise UniversitySetupServiceError(
            status_code=400,
            code='SUBJECT_OFFERING_TIME_RANGE_INVALID',
            message='Start time must be earlier than end time.',
        )
    return start_time, end_time


def _parse_subject_type(value: str) -> SubjectType:
    normalized = value.strip().lower()
    for member in SubjectType:
        if member.value.lower() == normalized:
            return member
    raise UniversitySetupServiceError(
        status_code=400,
        code='SUBJECT_TYPE_INVALID',
        message='Select a valid subject type.',
    )


def _build_pagination(
    *,
    page: int,
    page_size: int,
    total_items: int,
) -> UniversitySetupImportPagination:
    total_pages = max(1, (total_items + page_size - 1) // page_size) if total_items else 1
    safe_page = min(max(page, 1), total_pages)
    return UniversitySetupImportPagination(
        page=safe_page,
        pageSize=page_size,
        totalItems=total_items,
        totalPages=total_pages,
    )
