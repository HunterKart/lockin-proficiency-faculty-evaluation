from __future__ import annotations

from typing import Literal

from pydantic import ConfigDict, Field

from app.schemas.common import CamelCaseModel
from app.schemas.university_setup_imports import (
    UniversitySetupImportPagination,
    UniversitySetupImportSessionBase,
)


class ProgramRead(CamelCaseModel):
    id: int
    department_id: int
    name: str
    program_code: str
    archived_at: str | None = None


class SubjectRead(CamelCaseModel):
    id: int
    course_code: str
    descriptive_title: str | None = None
    archived_at: str | None = None


class SubjectsResponse(CamelCaseModel):
    subjects: list[SubjectRead]
    pagination: UniversitySetupImportPagination


class SubjectsImportRowInput(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    subject_code: str = Field(..., min_length=1, max_length=50)
    subject_title: str | None = Field(default=None, max_length=255)

    model_config = ConfigDict(str_strip_whitespace=True)


class SubjectsImportRowPreview(SubjectsImportRowInput):
    status: Literal['valid', 'warning', 'error']
    messages: list[str] = Field(default_factory=list)


class SubjectsImportDuplicateMatch(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    subject_code: str
    subject_title: str | None = None
    existing_id: int = Field(..., ge=1)
    existing_course_code: str
    existing_descriptive_title: str | None = None


class SubjectsImportAnalyzeResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    global_errors: list[str] = Field(default_factory=list)
    rows: list[SubjectsImportRowPreview] = Field(default_factory=list)
    duplicate_matches: list[SubjectsImportDuplicateMatch] = Field(default_factory=list)


class SubjectsImportApplyRequest(CamelCaseModel):
    session_id: int = Field(..., ge=1)
    duplicate_mode: Literal['replace', 'skip']


class SubjectsImportApplyResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    subjects_created: int = Field(..., ge=0)
    subjects_updated: int = Field(..., ge=0)
    subjects_skipped: int = Field(..., ge=0)


class SubjectsImportSessionResponse(UniversitySetupImportSessionBase):
    duplicate_matches: list[SubjectsImportDuplicateMatch] = Field(default_factory=list)
    result: SubjectsImportApplyResponse | None = None


class SubjectsImportSessionRowsResponse(CamelCaseModel):
    rows: list[SubjectsImportRowPreview] = Field(default_factory=list)
    pagination: UniversitySetupImportPagination


class SubjectsImportSessionLookupResponse(CamelCaseModel):
    session: SubjectsImportSessionResponse | None = None


class SubjectOfferingSubjectOption(CamelCaseModel):
    id: int
    course_code: str
    descriptive_title: str | None = None


class SubjectOfferingFacultyOption(CamelCaseModel):
    id: int
    full_name: str


class SubjectOfferingRead(CamelCaseModel):
    id: int
    edp_code: str
    historical_edp_code: str | None = None
    subject_id: int
    course_code: str
    descriptive_title: str | None = None
    days: str | None = None
    start_time: str | None = None
    end_time: str | None = None
    room: str | None = None
    subject_type: str
    faculty_id: int
    instructor_name: str
    school_term_id: int
    academic_term_label: str
    modality_id: int | None = None
    modality_label: str | None = None
    archived_at: str | None = None


class SubjectOfferingsImportRowInput(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    academic_year_label: str = Field(..., min_length=1, max_length=32)
    semester: str = Field(..., min_length=1, max_length=32)
    modality: str = Field(..., min_length=1, max_length=64)
    edp_code: str = Field(..., min_length=1, max_length=50)
    historical_edp_code: str | None = Field(default=None, max_length=50)
    subject_code: str = Field(..., min_length=1, max_length=50)
    faculty_school_id: str = Field(..., min_length=1, max_length=100)
    subject_type: str = Field(..., min_length=1, max_length=32)
    days: str = Field(..., min_length=1, max_length=32)
    start_time: str = Field(..., min_length=1, max_length=10)
    end_time: str = Field(..., min_length=1, max_length=10)
    room: str = Field(..., min_length=1, max_length=120)

    model_config = ConfigDict(str_strip_whitespace=True)


class SubjectOfferingsImportRowPreview(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    academic_year_label: str | None = Field(default=None, max_length=32)
    semester: str | None = Field(default=None, max_length=32)
    modality: str | None = Field(default=None, max_length=64)
    edp_code: str | None = Field(default=None, max_length=50)
    historical_edp_code: str | None = Field(default=None, max_length=50)
    subject_code: str | None = Field(default=None, max_length=50)
    faculty_school_id: str | None = Field(default=None, max_length=100)
    subject_type: str | None = Field(default=None, max_length=32)
    days: str | None = Field(default=None, max_length=32)
    start_time: str | None = Field(default=None, max_length=10)
    end_time: str | None = Field(default=None, max_length=10)
    room: str | None = Field(default=None, max_length=120)
    status: Literal['valid', 'warning', 'error']
    messages: list[str] = Field(default_factory=list)
    course_code: str | None = None
    descriptive_title: str | None = None
    instructor_name: str | None = None
    academic_term_label: str | None = None

    model_config = ConfigDict(str_strip_whitespace=True)


class SubjectOfferingsImportDuplicateMatch(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    edp_code: str
    existing_id: int = Field(..., ge=1)
    existing_course_code: str
    existing_academic_term_label: str


class SubjectOfferingsImportInstructorConflict(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    faculty_school_id: str
    existing_id: int = Field(..., ge=1)
    existing_school_id: str
    existing_full_name: str


class SubjectOfferingsImportAnalyzeResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    global_errors: list[str] = Field(default_factory=list)
    rows: list[SubjectOfferingsImportRowPreview] = Field(default_factory=list)
    duplicate_matches: list[SubjectOfferingsImportDuplicateMatch] = Field(default_factory=list)
    instructor_conflicts: list[SubjectOfferingsImportInstructorConflict] = Field(
        default_factory=list
    )


class SubjectOfferingsImportApplyRequest(CamelCaseModel):
    session_id: int = Field(..., ge=1)
    duplicate_mode: Literal['replace', 'skip']
    instructor_conflict_mode: Literal['use_existing', 'skip_affected'] = 'use_existing'


class SubjectOfferingsImportApplyResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    offerings_created: int = Field(..., ge=0)
    offerings_updated: int = Field(..., ge=0)
    offerings_skipped: int = Field(..., ge=0)


class SubjectOfferingsImportSessionResponse(UniversitySetupImportSessionBase):
    duplicate_matches: list[SubjectOfferingsImportDuplicateMatch] = Field(default_factory=list)
    instructor_conflicts: list[SubjectOfferingsImportInstructorConflict] = Field(
        default_factory=list
    )
    result: SubjectOfferingsImportApplyResponse | None = None


class SubjectOfferingsImportSessionRowsResponse(CamelCaseModel):
    rows: list[SubjectOfferingsImportRowPreview] = Field(default_factory=list)
    pagination: UniversitySetupImportPagination


class SubjectOfferingsImportSessionLookupResponse(CamelCaseModel):
    session: SubjectOfferingsImportSessionResponse | None = None


class UniversitySetupScopeTermOption(CamelCaseModel):
    school_term_id: int = Field(..., ge=1)
    academic_term_label: str


class UniversitySetupTermScopeMeta(CamelCaseModel):
    has_any_records: bool = False
    current_scope_has_records: bool = False
    latest_term_with_data: UniversitySetupScopeTermOption | None = None
    recommended_default_term_filter: str = 'current'


class SubjectOfferingsResponse(CamelCaseModel):
    offerings: list[SubjectOfferingRead]
    subjects: list[SubjectOfferingSubjectOption]
    faculty: list[SubjectOfferingFacultyOption]
    pagination: UniversitySetupImportPagination
    scope_meta: UniversitySetupTermScopeMeta = Field(default_factory=UniversitySetupTermScopeMeta)


class SubjectOfferingSubjectOptionsResponse(CamelCaseModel):
    subjects: list[SubjectOfferingSubjectOption] = Field(default_factory=list)


class SubjectOfferingFacultyOptionsResponse(CamelCaseModel):
    faculty: list[SubjectOfferingFacultyOption] = Field(default_factory=list)


class EnrollmentImportRowInput(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    student_school_id: str = Field(..., min_length=1, max_length=100)
    edp_code: str = Field(..., min_length=1, max_length=50)

    model_config = ConfigDict(str_strip_whitespace=True)


class EnrollmentImportRowPreview(EnrollmentImportRowInput):
    status: Literal['valid', 'warning', 'error']
    messages: list[str] = Field(default_factory=list)
    student_name: str | None = None
    course_code: str | None = None
    descriptive_title: str | None = None
    academic_term_label: str | None = None


class EnrollmentImportDuplicateMatch(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    student_school_id: str
    edp_code: str
    existing_id: int = Field(..., ge=1)
    existing_student_name: str | None = None
    existing_course_code: str | None = None
    existing_academic_term_label: str | None = None


class EnrollmentImportAnalyzeResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    global_errors: list[str] = Field(default_factory=list)
    rows: list[EnrollmentImportRowPreview] = Field(default_factory=list)
    duplicate_matches: list[EnrollmentImportDuplicateMatch] = Field(default_factory=list)


class EnrollmentImportApplyRequest(CamelCaseModel):
    session_id: int = Field(..., ge=1)


class EnrollmentImportApplyResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    enrollments_created: int = Field(..., ge=0)
    enrollments_skipped: int = Field(..., ge=0)


class EnrollmentImportSessionResponse(UniversitySetupImportSessionBase):
    duplicate_matches: list[EnrollmentImportDuplicateMatch] = Field(default_factory=list)
    result: EnrollmentImportApplyResponse | None = None


class EnrollmentImportSessionRowsResponse(CamelCaseModel):
    rows: list[EnrollmentImportRowPreview] = Field(default_factory=list)
    pagination: UniversitySetupImportPagination


class EnrollmentImportSessionLookupResponse(CamelCaseModel):
    session: EnrollmentImportSessionResponse | None = None


class EnrollmentStudentOption(CamelCaseModel):
    id: int
    school_id: str
    full_name: str
    department_name: str | None = None
    program_name: str | None = None


class EnrollmentSubjectOfferingOption(CamelCaseModel):
    id: int
    edp_code: str
    course_code: str
    descriptive_title: str | None = None
    instructor_name: str
    academic_term_label: str
    schedule_label: str | None = None


class EnrollmentRead(CamelCaseModel):
    id: int
    student_id: int
    student_school_id: str
    student_name: str
    department_name: str | None = None
    program_name: str | None = None
    subject_offering_id: int
    edp_code: str
    course_code: str
    descriptive_title: str | None = None
    instructor_name: str
    academic_term_label: str
    schedule_label: str | None = None
    archived_at: str | None = None


class EnrollmentTermSummary(CamelCaseModel):
    school_term_id: int
    academic_term_label: str
    term_state: Literal['current', 'historical']
    record_count: int = Field(..., ge=0)
    student_count: int = Field(..., ge=0)
    subject_offering_count: int = Field(..., ge=0)
    active_record_count: int = Field(..., ge=0)
    archived_record_count: int = Field(..., ge=0)
    last_record_added_at: str | None = None
    last_record_updated_at: str | None = None


class EnrollmentTermsResponse(CamelCaseModel):
    terms: list[EnrollmentTermSummary] = Field(default_factory=list)
    pagination: UniversitySetupImportPagination


class EnrollmentTermDetailResponse(CamelCaseModel):
    term: EnrollmentTermSummary


class EnrollmentTermRecordsResponse(CamelCaseModel):
    records: list[EnrollmentRead] = Field(default_factory=list)
    pagination: UniversitySetupImportPagination


class EnrollmentClosedTermArchiveOption(CamelCaseModel):
    school_term_id: int
    academic_term_label: str
    active_enrollment_count: int


class EnrollmentClosedTermArchivePreviewResponse(CamelCaseModel):
    terms: list[EnrollmentClosedTermArchiveOption] = Field(default_factory=list)
    total_eligible_enrollments: int = Field(default=0, ge=0)


class EnrollmentClosedTermArchiveRequest(CamelCaseModel):
    school_term_id: int = Field(..., ge=1)


class EnrollmentClosedTermArchiveResponse(CamelCaseModel):
    school_term_id: int
    academic_term_label: str
    archived_enrollment_count: int = Field(..., ge=0)


class EnrollmentsResponse(CamelCaseModel):
    enrollments: list[EnrollmentRead]
    students: list[EnrollmentStudentOption] = Field(default_factory=list)
    subject_offerings: list[EnrollmentSubjectOfferingOption] = Field(default_factory=list)
    pagination: UniversitySetupImportPagination
    scope_meta: UniversitySetupTermScopeMeta = Field(default_factory=UniversitySetupTermScopeMeta)


class EnrollmentStudentOptionsResponse(CamelCaseModel):
    students: list[EnrollmentStudentOption] = Field(default_factory=list)


class EnrollmentSubjectOfferingOptionsResponse(CamelCaseModel):
    subject_offerings: list[EnrollmentSubjectOfferingOption] = Field(default_factory=list)


class EnrollmentCreateRequest(CamelCaseModel):
    student_id: int = Field(..., ge=1)
    subject_offering_id: int = Field(..., ge=1)


class EnrollmentUpdateRequest(CamelCaseModel):
    student_id: int = Field(..., ge=1)
    subject_offering_id: int = Field(..., ge=1)


class HistoricalEvaluationSectionInput(CamelCaseModel):
    section_number: int = Field(..., ge=1)
    rating_values_csv: str = Field(..., min_length=1)
    section_score: float | None = None

    model_config = ConfigDict(str_strip_whitespace=True)


class HistoricalEvaluationOpenResponseInput(CamelCaseModel):
    response_order: int = Field(..., ge=1)
    response_text: str | None = None

    model_config = ConfigDict(str_strip_whitespace=True)


class HistoricalEvaluationsImportMetadata(CamelCaseModel):
    source_label: str = Field(..., min_length=1, max_length=255)
    academic_year_label: str = Field(..., min_length=1, max_length=32)
    semester_label: str = Field(..., min_length=1, max_length=32)
    major_department_id: int = Field(..., ge=1)
    group_id: str | None = Field(default=None, min_length=1, max_length=36)
    import_mode: Literal['students_only', 'separate', 'shared']
    evaluator_source: Literal['student', 'department_head']
    template_id: int = Field(..., ge=1)
    template_version_number: int = Field(..., ge=1)

    model_config = ConfigDict(str_strip_whitespace=True)


class HistoricalEvaluationsImportRowInput(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    student_school_id: str | None = Field(default=None, max_length=100)
    student_last_name: str = Field(..., min_length=1, max_length=255)
    student_first_name: str = Field(..., min_length=1, max_length=255)
    subject_offering_edp_code: str | None = Field(default=None, max_length=50)
    subject_title: str = Field(..., min_length=1, max_length=255)
    subject_sub_type: str | None = Field(default=None, max_length=64)
    faculty_school_id: str | None = Field(default=None, max_length=100)
    faculty_last_name: str = Field(..., min_length=1, max_length=255)
    faculty_first_name: str = Field(..., min_length=1, max_length=255)
    major_department_label: str = Field(default='', max_length=255)
    department_label: str | None = Field(default=None, max_length=255)
    program_label: str | None = Field(default=None, max_length=255)
    class_section_label: str | None = Field(default=None, max_length=120)
    active_term_label: str | None = Field(default=None, max_length=64)
    registered_on: str = Field(..., min_length=1, max_length=64)
    sections: list[HistoricalEvaluationSectionInput] = Field(default_factory=list, min_length=1)
    open_responses: list[HistoricalEvaluationOpenResponseInput] = Field(default_factory=list)

    model_config = ConfigDict(str_strip_whitespace=True)


class HistoricalEvaluationsImportRowPreview(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    student_school_id: str | None = Field(default=None, max_length=100)
    student_last_name: str = Field(..., max_length=255)
    student_first_name: str = Field(..., max_length=255)
    subject_offering_edp_code: str | None = Field(default=None, max_length=50)
    subject_title: str = Field(..., max_length=255)
    subject_sub_type: str | None = Field(default=None, max_length=64)
    faculty_school_id: str | None = Field(default=None, max_length=100)
    faculty_last_name: str = Field(..., max_length=255)
    faculty_first_name: str = Field(..., max_length=255)
    major_department_label: str = Field(default='', max_length=255)
    department_label: str | None = Field(default=None, max_length=255)
    program_label: str | None = Field(default=None, max_length=255)
    resolved_major_department_label: str | None = Field(default=None, max_length=255)
    resolved_department_label: str | None = Field(default=None, max_length=255)
    major_department_resolution_status: Literal['provided', 'confirmed', 'unresolved']
    department_resolution_status: Literal['provided', 'confirmed', 'unresolved']
    suggested_major_department_id: int | None = Field(default=None, ge=1)
    suggested_major_department_label: str | None = None
    suggested_department_id: int | None = Field(default=None, ge=1)
    suggested_department_label: str | None = None
    class_section_label: str | None = Field(default=None, max_length=120)
    active_term_label: str | None = Field(default=None, max_length=64)
    registered_on: str = Field(..., max_length=64)
    sections: list[HistoricalEvaluationSectionInput] = Field(default_factory=list)
    open_responses: list[HistoricalEvaluationOpenResponseInput] = Field(default_factory=list)
    status: Literal['valid', 'warning', 'error']
    messages: list[str] = Field(default_factory=list)
    matched_student_id: int | None = Field(default=None, ge=1)
    matched_faculty_id: int | None = Field(default=None, ge=1)
    matched_subject_offering_id: int | None = Field(default=None, ge=1)

    model_config = ConfigDict(str_strip_whitespace=True)


class HistoricalEvaluationsImportDuplicateCandidate(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    matching_row_numbers: list[int] = Field(default_factory=list)
    student_school_id: str | None = None
    subject_offering_edp_code: str | None = None
    registered_on: str


class HistoricalEvaluationsImportAnalyzeResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    global_errors: list[str] = Field(default_factory=list)
    rows: list[HistoricalEvaluationsImportRowPreview] = Field(default_factory=list)
    duplicate_candidates: list[HistoricalEvaluationsImportDuplicateCandidate] = Field(
        default_factory=list
    )


class HistoricalEvaluationsImportApplyRequest(CamelCaseModel):
    session_id: int = Field(..., ge=1)
    duplicate_warnings_acknowledged: bool = False
    potential_duplicate_mode: Literal['keep', 'skip_later'] | None = None
    taxonomy_mappings: list[HistoricalTaxonomyMappingInput] = Field(default_factory=list)
    row_resolutions: list[HistoricalImportRowResolutionInput] = Field(default_factory=list)


class HistoricalEvaluationsImportRevalidateRequest(CamelCaseModel):
    session_id: int = Field(..., ge=1)
    potential_duplicate_mode: Literal['keep', 'skip_later'] | None = None
    taxonomy_mappings: list[HistoricalTaxonomyMappingInput] = Field(default_factory=list)
    row_resolutions: list[HistoricalImportRowResolutionInput] = Field(default_factory=list)


class HistoricalTaxonomyMappingInput(CamelCaseModel):
    label_type: Literal['major_department', 'department', 'program']
    source_label: str = Field(..., min_length=1, max_length=255)
    target_id: int | None = Field(default=None, ge=1)


class HistoricalTaxonomyMappingOption(CamelCaseModel):
    id: int
    label: str


class HistoricalTaxonomyMappingSummary(CamelCaseModel):
    label_type: Literal['major_department', 'department', 'program']
    source_label: str
    matched_id: int | None = None
    matched_label: str | None = None
    options: list[HistoricalTaxonomyMappingOption] = Field(default_factory=list)
    matched_automatically: bool = False


class HistoricalImportRowResolutionInput(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    department_target_id: int | None = Field(default=None, ge=1)
    major_department_target_id: int | None = Field(default=None, ge=1)


class HistoricalEvaluationsImportApplyResponse(CamelCaseModel):
    archive_id: int = Field(..., ge=1)
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    records_created: int = Field(..., ge=0)
    sections_created: int = Field(..., ge=0)


class HistoricalEvaluationsImportSessionResponse(UniversitySetupImportSessionBase):
    source_label: str
    academic_year_label: str
    semester_label: str
    major_department_id: int = Field(..., ge=1)
    major_department_label: str
    group_id: str | None = None
    import_mode: Literal['students_only', 'separate', 'shared']
    evaluator_source: Literal['student', 'department_head']
    template_id: int = Field(..., ge=1)
    template_version_number: int = Field(..., ge=1)
    taxonomy_mappings: list[HistoricalTaxonomyMappingSummary] = Field(default_factory=list)
    row_resolutions: list[HistoricalImportRowResolutionInput] = Field(default_factory=list)
    department_resolution_options: list[HistoricalTaxonomyMappingOption] = Field(
        default_factory=list
    )
    major_department_resolution_options: list[HistoricalTaxonomyMappingOption] = Field(
        default_factory=list
    )
    duplicate_candidates: list[HistoricalEvaluationsImportDuplicateCandidate] = Field(
        default_factory=list
    )
    potential_duplicate_mode: Literal['keep', 'skip_later'] | None = None
    result: HistoricalEvaluationsImportApplyResponse | None = None


class HistoricalEvaluationsImportSessionRowsResponse(CamelCaseModel):
    rows: list[HistoricalEvaluationsImportRowPreview] = Field(default_factory=list)
    pagination: UniversitySetupImportPagination


class HistoricalEvaluationsImportSessionLookupResponse(CamelCaseModel):
    session: HistoricalEvaluationsImportSessionResponse | None = None


class HistoricalEvaluationArchiveRead(CamelCaseModel):
    id: int
    source_kind: Literal['imported_file', 'auto_archived_submission']
    source_label: str
    major_department_id: int | None = None
    major_department_label: str | None = None
    academic_year_label: str
    semester_label: str
    group_id: str | None = None
    import_mode: Literal['students_only', 'separate', 'shared'] | None = None
    evaluator_source: Literal['student', 'department_head'] | None = None
    template_id: int
    template_version_id: int | None = None
    template_version_number: int
    template_name_snapshot: str
    source_period_id: int | None = None
    created_by_user_id: int | None = None
    row_count: int
    warning_count: int
    error_count: int
    created_at: str
    download_available: bool = True


class HistoricalEvaluationArchivesResponse(CamelCaseModel):
    archives: list[HistoricalEvaluationArchiveRead] = Field(default_factory=list)
    academic_year_options: list[str] = Field(default_factory=list)
    pagination: UniversitySetupImportPagination


class DepartmentRead(CamelCaseModel):
    id: int
    name: str
    short_name: str | None = None
    major_department_id: int
    major_department_name: str
    head_user_id: int | None = None
    head_display_name: str | None = None
    programs: list[ProgramRead]
    archived_at: str | None = None


class MajorDepartmentOption(CamelCaseModel):
    id: int
    name: str
    short_name: str | None = None
    archived_at: str | None = None


class MajorDepartmentCreateRequest(CamelCaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    short_name: str = Field(..., min_length=1, max_length=50)

    model_config = ConfigDict(str_strip_whitespace=True)


class MajorDepartmentUpdateRequest(CamelCaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    short_name: str = Field(..., min_length=1, max_length=50)

    model_config = ConfigDict(str_strip_whitespace=True)


class HeadUserOption(CamelCaseModel):
    id: int
    full_name: str
    role_names: list[str]
    assigned_department_name: str | None = None


class DepartmentsProgramsResponse(CamelCaseModel):
    departments: list[DepartmentRead]
    major_departments: list[MajorDepartmentOption]
    head_users: list[HeadUserOption]
    pagination: UniversitySetupImportPagination


class DepartmentsProgramsImportRowInput(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    row_type: Literal['major_department', 'department', 'program']
    entity_code: str = Field(..., min_length=1, max_length=50)
    entity_name: str = Field(..., min_length=1, max_length=255)
    major_department_alias: str | None = Field(default=None, max_length=50)
    department_alias: str | None = Field(default=None, max_length=50)
    head_school_id: str | None = Field(default=None, max_length=100)
    head_first_name: str | None = Field(default=None, max_length=100)
    head_last_name: str | None = Field(default=None, max_length=100)

    model_config = ConfigDict(str_strip_whitespace=True)


class DepartmentsProgramsImportRowPreview(DepartmentsProgramsImportRowInput):
    status: Literal['valid', 'warning', 'error']
    messages: list[str] = Field(default_factory=list)


class DepartmentsProgramsImportDuplicateMatch(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    row_type: Literal['major_department', 'department', 'program']
    duplicate_kind: Literal['major_department', 'department', 'program', 'head_user']
    entity_code: str
    entity_name: str
    existing_id: int = Field(..., ge=1)
    existing_name: str


class DepartmentsProgramsImportAnalyzeResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    global_errors: list[str] = Field(default_factory=list)
    rows: list[DepartmentsProgramsImportRowPreview] = Field(default_factory=list)
    duplicate_matches: list[DepartmentsProgramsImportDuplicateMatch] = Field(default_factory=list)


class DepartmentsProgramsImportApplyRequest(CamelCaseModel):
    session_id: int = Field(..., ge=1)
    duplicate_mode: Literal['replace', 'skip']


class DepartmentsProgramsImportApplyResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    major_departments_created: int = Field(..., ge=0)
    major_departments_updated: int = Field(..., ge=0)
    major_departments_skipped: int = Field(..., ge=0)
    departments_created: int = Field(..., ge=0)
    departments_updated: int = Field(..., ge=0)
    departments_skipped: int = Field(..., ge=0)
    programs_created: int = Field(..., ge=0)
    programs_updated: int = Field(..., ge=0)
    programs_skipped: int = Field(..., ge=0)
    head_users_created: int = Field(..., ge=0)
    head_users_updated: int = Field(..., ge=0)
    head_users_skipped: int = Field(..., ge=0)


class DepartmentsProgramsImportSessionResponse(UniversitySetupImportSessionBase):
    duplicate_matches: list[DepartmentsProgramsImportDuplicateMatch] = Field(default_factory=list)
    result: DepartmentsProgramsImportApplyResponse | None = None


class DepartmentsProgramsImportSessionRowsResponse(CamelCaseModel):
    rows: list[DepartmentsProgramsImportRowPreview] = Field(default_factory=list)
    pagination: UniversitySetupImportPagination


class DepartmentsProgramsImportSessionLookupResponse(CamelCaseModel):
    session: DepartmentsProgramsImportSessionResponse | None = None


class DepartmentCreateRequest(CamelCaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    short_name: str | None = Field(default=None, max_length=50)
    major_department_id: int = Field(..., ge=1)
    head_user_id: int | None = Field(default=None, ge=1)

    model_config = ConfigDict(str_strip_whitespace=True)


class DepartmentUpdateRequest(CamelCaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    short_name: str | None = Field(default=None, max_length=50)
    major_department_id: int = Field(..., ge=1)
    head_user_id: int | None = Field(default=None, ge=1)

    model_config = ConfigDict(str_strip_whitespace=True)


class ProgramCreateRequest(CamelCaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    program_code: str = Field(..., min_length=1, max_length=50)

    model_config = ConfigDict(str_strip_whitespace=True)


class ProgramUpdateRequest(CamelCaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    program_code: str = Field(..., min_length=1, max_length=50)

    model_config = ConfigDict(str_strip_whitespace=True)


class SubjectCreateRequest(CamelCaseModel):
    course_code: str = Field(..., min_length=1, max_length=50)
    descriptive_title: str | None = Field(default=None, max_length=255)

    model_config = ConfigDict(str_strip_whitespace=True)


class SubjectUpdateRequest(CamelCaseModel):
    course_code: str = Field(..., min_length=1, max_length=50)
    descriptive_title: str | None = Field(default=None, max_length=255)

    model_config = ConfigDict(str_strip_whitespace=True)


class SubjectOfferingCreateRequest(CamelCaseModel):
    edp_code: str = Field(..., min_length=1, max_length=50)
    subject_id: int = Field(..., ge=1)
    faculty_id: int = Field(..., ge=1)
    school_term_id: int = Field(..., ge=1)
    modality_id: int = Field(..., ge=1)
    subject_type: str = Field(..., min_length=1, max_length=32)
    days: str = Field(..., min_length=1, max_length=32)
    start_time: str = Field(..., min_length=1, max_length=10)
    end_time: str = Field(..., min_length=1, max_length=10)
    room: str = Field(..., min_length=1, max_length=120)

    model_config = ConfigDict(str_strip_whitespace=True)


class SubjectOfferingUpdateRequest(CamelCaseModel):
    edp_code: str = Field(..., min_length=1, max_length=50)
    subject_id: int = Field(..., ge=1)
    faculty_id: int = Field(..., ge=1)
    school_term_id: int = Field(..., ge=1)
    modality_id: int = Field(..., ge=1)
    subject_type: str = Field(..., min_length=1, max_length=32)
    days: str = Field(..., min_length=1, max_length=32)
    start_time: str = Field(..., min_length=1, max_length=10)
    end_time: str = Field(..., min_length=1, max_length=10)
    room: str = Field(..., min_length=1, max_length=120)

    model_config = ConfigDict(str_strip_whitespace=True)
