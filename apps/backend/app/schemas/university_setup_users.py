from __future__ import annotations

from typing import Literal

from pydantic import ConfigDict, Field

from app.schemas.common import CamelCaseModel
from app.schemas.university_setup_imports import (
    UniversitySetupImportPagination,
    UniversitySetupImportSessionBase,
)


class UniversitySetupUserRead(CamelCaseModel):
    id: int
    school_id: str
    username: str
    first_name: str
    last_name: str
    middle_name: str | None = None
    role: str
    department_id: int | None = None
    department_name: str | None = None
    program_id: int | None = None
    program_name: str | None = None
    status: str


class UniversitySetupRoleOption(CamelCaseModel):
    id: int
    name: str
    label: str


class UniversitySetupDepartmentOption(CamelCaseModel):
    id: int
    name: str
    short_name: str | None = None


class UniversitySetupProgramOption(CamelCaseModel):
    id: int
    department_id: int
    name: str
    program_code: str


class UniversitySetupUserMetaResponse(CamelCaseModel):
    roles: list[UniversitySetupRoleOption]
    departments: list[UniversitySetupDepartmentOption]
    programs: list[UniversitySetupProgramOption]


class UniversitySetupUsersResponse(CamelCaseModel):
    users: list[UniversitySetupUserRead]
    meta: UniversitySetupUserMetaResponse
    pagination: UniversitySetupImportPagination


class UniversitySetupUserCreateRequest(CamelCaseModel):
    school_id: str = Field(..., min_length=1, max_length=100)
    role: str = Field(..., min_length=1, max_length=50)
    department_id: int | None = Field(default=None, ge=1)
    program_id: int | None = Field(default=None, ge=1)
    first_name: str = Field(..., min_length=1, max_length=100)
    last_name: str = Field(..., min_length=1, max_length=100)
    middle_name: str | None = Field(default=None, max_length=100)

    model_config = ConfigDict(str_strip_whitespace=True)


class UniversitySetupUserUpdateRequest(CamelCaseModel):
    school_id: str = Field(..., min_length=1, max_length=100)
    role: str = Field(..., min_length=1, max_length=50)
    department_id: int | None = Field(default=None, ge=1)
    program_id: int | None = Field(default=None, ge=1)
    first_name: str = Field(..., min_length=1, max_length=100)
    last_name: str = Field(..., min_length=1, max_length=100)
    middle_name: str | None = Field(default=None, max_length=100)

    model_config = ConfigDict(str_strip_whitespace=True)


class UniversitySetupUsersImportRowInput(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    role: Literal['student', 'faculty', 'department_head']
    school_id: str = Field(..., min_length=1, max_length=100)
    last_name: str = Field(..., min_length=1, max_length=100)
    first_name: str = Field(..., min_length=1, max_length=100)
    middle_name: str | None = Field(default=None, max_length=100)
    department_alias: str = Field(..., min_length=1, max_length=50)
    program_code: str | None = Field(default=None, max_length=50)
    assign_as_department_head: bool = False

    model_config = ConfigDict(str_strip_whitespace=True)


class UniversitySetupUsersImportRowPreview(UniversitySetupUsersImportRowInput):
    status: Literal['valid', 'warning', 'error']
    messages: list[str] = Field(default_factory=list)
    department_name: str | None = None
    program_name: str | None = None


class UniversitySetupUsersImportDuplicateMatch(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    school_id: str
    match_type: Literal['exact_school_id']
    existing_id: int = Field(..., ge=1)
    existing_school_id: str
    existing_username: str
    existing_full_name: str


class UniversitySetupUsersImportLeadingZeroConflict(CamelCaseModel):
    row_number: int = Field(..., ge=2)
    school_id: str
    existing_id: int = Field(..., ge=1)
    existing_school_id: str
    existing_username: str
    existing_full_name: str


class UniversitySetupUsersImportAnalyzeResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    global_errors: list[str] = Field(default_factory=list)
    rows: list[UniversitySetupUsersImportRowPreview] = Field(default_factory=list)
    duplicate_matches: list[UniversitySetupUsersImportDuplicateMatch] = Field(default_factory=list)
    leading_zero_conflicts: list[UniversitySetupUsersImportLeadingZeroConflict] = Field(
        default_factory=list
    )


class UniversitySetupUsersImportApplyRequest(CamelCaseModel):
    session_id: int = Field(..., ge=1)
    duplicate_mode: Literal['replace', 'skip']
    leading_zero_conflict_mode: Literal['replace', 'use_existing', 'skip']


class UniversitySetupUsersImportApplyResponse(CamelCaseModel):
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    users_created: int = Field(..., ge=0)
    users_updated: int = Field(..., ge=0)
    users_skipped: int = Field(..., ge=0)
    department_head_assignments_applied: int = Field(..., ge=0)
    leading_zero_conflicts_replaced: int = Field(0, ge=0)
    leading_zero_conflicts_used_existing: int = Field(0, ge=0)
    leading_zero_conflicts_skipped: int = Field(0, ge=0)


class UniversitySetupUsersImportSessionResponse(UniversitySetupImportSessionBase):
    duplicate_matches: list[UniversitySetupUsersImportDuplicateMatch] = Field(default_factory=list)
    leading_zero_conflicts: list[UniversitySetupUsersImportLeadingZeroConflict] = Field(
        default_factory=list
    )
    result: UniversitySetupUsersImportApplyResponse | None = None


class UniversitySetupUsersImportSessionRowsResponse(CamelCaseModel):
    rows: list[UniversitySetupUsersImportRowPreview] = Field(default_factory=list)
    pagination: UniversitySetupImportPagination


class UniversitySetupUsersImportSessionLookupResponse(CamelCaseModel):
    session: UniversitySetupUsersImportSessionResponse | None = None
