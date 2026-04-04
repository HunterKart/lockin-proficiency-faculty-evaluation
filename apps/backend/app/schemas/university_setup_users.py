from __future__ import annotations

from pydantic import ConfigDict, Field

from app.schemas.common import CamelCaseModel


class UniversitySetupUserRead(CamelCaseModel):
    id: int
    school_id: str
    username: str
    first_name: str
    last_name: str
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


class UniversitySetupUserCreateRequest(CamelCaseModel):
    school_id: str = Field(..., min_length=1, max_length=100)
    role: str = Field(..., min_length=1, max_length=50)
    department_id: int = Field(..., ge=1)
    program_id: int | None = Field(default=None, ge=1)
    first_name: str = Field(..., min_length=1, max_length=100)
    last_name: str = Field(..., min_length=1, max_length=100)

    model_config = ConfigDict(str_strip_whitespace=True)


class UniversitySetupUserUpdateRequest(CamelCaseModel):
    school_id: str = Field(..., min_length=1, max_length=100)
    role: str = Field(..., min_length=1, max_length=50)
    department_id: int = Field(..., ge=1)
    program_id: int | None = Field(default=None, ge=1)
    first_name: str = Field(..., min_length=1, max_length=100)
    last_name: str = Field(..., min_length=1, max_length=100)

    model_config = ConfigDict(str_strip_whitespace=True)
