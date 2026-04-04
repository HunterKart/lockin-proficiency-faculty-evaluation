from __future__ import annotations

from pydantic import ConfigDict, Field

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


class SubjectOfferingsResponse(CamelCaseModel):
    offerings: list[SubjectOfferingRead]
    subjects: list[SubjectOfferingSubjectOption]
    faculty: list[SubjectOfferingFacultyOption]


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


class DepartmentsProgramsResponse(CamelCaseModel):
    departments: list[DepartmentRead]
    major_departments: list[MajorDepartmentOption]
    head_users: list[HeadUserOption]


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
