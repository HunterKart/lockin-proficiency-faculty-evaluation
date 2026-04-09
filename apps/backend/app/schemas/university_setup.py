from __future__ import annotations

from typing import Literal

from pydantic import ConfigDict, Field, model_validator

from app.schemas.common import CamelCaseModel


class ProgramRead(CamelCaseModel):
    id: int
    department_id: int
    name: str
    program_code: str


class SubjectRead(CamelCaseModel):
    id: int
    course_code: str
    descriptive_title: str | None = None


class SubjectsResponse(CamelCaseModel):
    subjects: list[SubjectRead]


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
    duplicate_mode: Literal['replace', 'skip']
    rows: list[SubjectsImportRowInput] = Field(default_factory=list)


class SubjectsImportApplyResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    subjects_created: int = Field(..., ge=0)
    subjects_updated: int = Field(..., ge=0)
    subjects_skipped: int = Field(..., ge=0)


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


class SubjectOfferingsImportRowInput(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    academic_year_label: str = Field(..., min_length=1, max_length=32)
    semester: str = Field(..., min_length=1, max_length=32)
    modality: str = Field(..., min_length=1, max_length=64)
    edp_code: str = Field(..., min_length=1, max_length=50)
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


class SubjectOfferingsImportAnalyzeResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    global_errors: list[str] = Field(default_factory=list)
    rows: list[SubjectOfferingsImportRowPreview] = Field(default_factory=list)
    duplicate_matches: list[SubjectOfferingsImportDuplicateMatch] = Field(default_factory=list)


class SubjectOfferingsImportApplyRequest(CamelCaseModel):
    duplicate_mode: Literal['replace', 'skip']
    rows: list[SubjectOfferingsImportRowInput] = Field(default_factory=list)


class SubjectOfferingsImportApplyResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    offerings_created: int = Field(..., ge=0)
    offerings_updated: int = Field(..., ge=0)
    offerings_skipped: int = Field(..., ge=0)


class SubjectOfferingsResponse(CamelCaseModel):
    offerings: list[SubjectOfferingRead]
    subjects: list[SubjectOfferingSubjectOption]
    faculty: list[SubjectOfferingFacultyOption]


class EnrollmentImportBatchRead(CamelCaseModel):
    id: int
    academic_year: str
    semester: str
    uploaded_at: str
    file_name: str
    file_size_bytes: int
    rows_detected: int
    archived: bool = False
    download_available: bool = False


class EnrollmentImportBatchesResponse(CamelCaseModel):
    batches: list[EnrollmentImportBatchRead]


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
    duplicate_mode: Literal['replace', 'skip']
    file_name: str = Field(..., min_length=1, max_length=255)
    file_size_bytes: int = Field(..., ge=0)
    rows: list[EnrollmentImportRowInput] = Field(default_factory=list)


class EnrollmentImportApplyResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    enrollments_created: int = Field(..., ge=0)
    enrollments_skipped: int = Field(..., ge=0)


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
    education_level: Literal['basic_ed', 'senior_high', 'college']
    scope_level: Literal['period', 'semester', 'academic_year'] = 'semester'
    academic_year_label: str = Field(..., min_length=1, max_length=32)
    semester_label: str | None = Field(default=None, min_length=1, max_length=32)
    assessment_period_label: str | None = Field(default=None, min_length=1, max_length=32)
    template_id: int = Field(..., ge=1)
    template_version_number: int = Field(..., ge=1)

    model_config = ConfigDict(str_strip_whitespace=True)

    @model_validator(mode='after')
    def validate_scope_fields(self) -> HistoricalEvaluationsImportMetadata:
        if self.scope_level == 'period':
            if not self.semester_label:
                raise ValueError('Semester is required for period-scoped historical imports.')
            if not self.assessment_period_label:
                raise ValueError(
                    'Assessment period is required for period-scoped historical imports.'
                )
        elif self.scope_level == 'semester':
            if not self.semester_label:
                raise ValueError('Semester is required for semester-scoped historical imports.')
            self.assessment_period_label = None
        else:
            self.semester_label = None
            self.assessment_period_label = None
        return self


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
    major_department_label: str = Field(..., min_length=1, max_length=255)
    department_label: str | None = Field(default=None, max_length=255)
    program_label: str | None = Field(default=None, max_length=255)
    class_section_label: str | None = Field(default=None, max_length=120)
    active_term_label: str | None = Field(default=None, max_length=64)
    registered_on: str = Field(..., min_length=1, max_length=64)
    sections: list[HistoricalEvaluationSectionInput] = Field(default_factory=list, min_length=1)
    open_responses: list[HistoricalEvaluationOpenResponseInput] = Field(default_factory=list)

    model_config = ConfigDict(str_strip_whitespace=True)


class HistoricalEvaluationsImportRowPreview(HistoricalEvaluationsImportRowInput):
    status: Literal['valid', 'warning', 'error']
    messages: list[str] = Field(default_factory=list)
    matched_student_id: int | None = Field(default=None, ge=1)
    matched_faculty_id: int | None = Field(default=None, ge=1)
    matched_subject_offering_id: int | None = Field(default=None, ge=1)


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


class HistoricalEvaluationsImportApplyRequest(HistoricalEvaluationsImportMetadata):
    rows: list[HistoricalEvaluationsImportRowInput] = Field(default_factory=list)


class HistoricalEvaluationsImportApplyResponse(CamelCaseModel):
    archive_id: int = Field(..., ge=1)
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    records_created: int = Field(..., ge=0)
    sections_created: int = Field(..., ge=0)
    analysis_status: Literal['stored', 'analyzing', 'analyzed', 'failed'] = 'stored'


class HistoricalEvaluationAvailableResultScopeRead(CamelCaseModel):
    scope_id: int
    scope_level: Literal['period', 'semester', 'academic_year']
    scope_label: str


class HistoricalEvaluationArchiveRead(CamelCaseModel):
    id: int
    source_kind: Literal['imported_file', 'auto_archived_submission']
    source_label: str
    education_level: Literal['basic_ed', 'senior_high', 'college']
    scope_level: Literal['period', 'semester', 'academic_year']
    academic_year_label: str
    semester_label: str | None = None
    assessment_period_label: str | None = None
    template_id: int
    template_version_id: int | None = None
    template_version_number: int
    template_name_snapshot: str
    source_period_id: int | None = None
    created_by_user_id: int | None = None
    row_count: int
    warning_count: int
    error_count: int
    analysis_status: Literal['stored', 'analyzing', 'analyzed', 'failed']
    linkage_status: Literal['unlinked', 'partially_linked', 'fully_linked']
    unmatched_student_count: int
    unmatched_faculty_count: int
    unmatched_subject_offering_count: int
    available_result_scopes: list[HistoricalEvaluationAvailableResultScopeRead] = Field(
        default_factory=list
    )
    created_at: str
    download_available: bool = True


class HistoricalEvaluationArchivesResponse(CamelCaseModel):
    archives: list[HistoricalEvaluationArchiveRead] = Field(default_factory=list)


class DepartmentRead(CamelCaseModel):
    id: int
    name: str
    short_name: str | None = None
    major_department_id: int
    major_department_name: str
    head_user_id: int | None = None
    head_display_name: str | None = None
    programs: list[ProgramRead]


class MajorDepartmentOption(CamelCaseModel):
    id: int
    name: str
    short_name: str | None = None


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


class DepartmentsProgramsImportRowInput(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    row_type: Literal['department', 'program']
    entity_code: str = Field(..., min_length=1, max_length=50)
    entity_name: str = Field(..., min_length=1, max_length=255)
    major_department_alias: str | None = Field(default=None, max_length=50)
    department_alias: str | None = Field(default=None, max_length=50)

    model_config = ConfigDict(str_strip_whitespace=True)


class DepartmentsProgramsImportRowPreview(DepartmentsProgramsImportRowInput):
    status: Literal['valid', 'warning', 'error']
    messages: list[str] = Field(default_factory=list)


class DepartmentsProgramsImportDuplicateMatch(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    row_type: Literal['department', 'program']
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
    duplicate_mode: Literal['replace', 'skip']
    rows: list[DepartmentsProgramsImportRowInput] = Field(default_factory=list)


class DepartmentsProgramsImportApplyResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    departments_created: int = Field(..., ge=0)
    departments_updated: int = Field(..., ge=0)
    departments_skipped: int = Field(..., ge=0)
    programs_created: int = Field(..., ge=0)
    programs_updated: int = Field(..., ge=0)
    programs_skipped: int = Field(..., ge=0)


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
