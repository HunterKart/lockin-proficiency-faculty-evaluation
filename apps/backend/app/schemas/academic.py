from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.academic import TermSemester


class SchoolTerm(BaseModel):
    id: int
    semester: str
    label: str

    model_config = ConfigDict(use_enum_values=True, from_attributes=True)


class SchoolYearRecord(BaseModel):
    id: int
    year_start: int
    year_end: int
    label: str
    is_active: bool
    can_retire: bool = Field(..., alias='can_retire')
    retire_lock_message: str | None = Field(default=None, alias='retire_lock_message')
    version: int
    owned_by_tenant: bool | None = None
    source: str | None = None
    terms: list[SchoolTerm]

    model_config = ConfigDict(populate_by_name=True, from_attributes=True)


class AcademicTermsResponse(BaseModel):
    data: list[SchoolYearRecord]


class AcademicModality(BaseModel):
    id: int
    name: str
    label: str

    model_config = ConfigDict(use_enum_values=True, from_attributes=True)


class AcademicModalitiesResponse(BaseModel):
    data: list[AcademicModality]


class SchoolYearPagination(BaseModel):
    page: int
    page_size: int = Field(..., alias='pageSize')
    total_items: int = Field(..., alias='totalItems')
    total_pages: int = Field(..., alias='totalPages')

    model_config = ConfigDict(populate_by_name=True)


class SchoolYearPage(BaseModel):
    data: list[SchoolYearRecord]
    pagination: SchoolYearPagination


class SchoolYearCreateRequest(BaseModel):
    year_start: int = Field(..., ge=1990)
    terms: list[TermSemester] = Field(..., min_length=1)

    @field_validator('terms')
    @classmethod
    def validate_unique_terms(cls, value: list[TermSemester]) -> list[TermSemester]:
        if len(set(value)) != len(value):
            raise ValueError('Select each term only once.')
        return value


class SchoolYearUpdateRequest(BaseModel):
    version: int
    is_active: bool


class SchoolYearTermsUpdateRequest(BaseModel):
    version: int
    terms: list[TermSemester] = Field(..., min_length=1)

    @field_validator('terms')
    @classmethod
    def validate_unique_terms(cls, value: list[TermSemester]) -> list[TermSemester]:
        if len(set(value)) != len(value):
            raise ValueError('Select each term only once.')
        return value


class SchoolYearTermEditOption(BaseModel):
    semester: str
    label: str
    selected: bool
    locked: bool
    locked_reason: str | None = Field(default=None, alias='lockedReason')

    model_config = ConfigDict(use_enum_values=True, populate_by_name=True)


class SchoolYearTermsEditState(BaseModel):
    school_year_id: int = Field(..., alias='schoolYearId')
    label: str
    version: int
    term_options: list[SchoolYearTermEditOption] = Field(..., alias='termOptions')

    model_config = ConfigDict(populate_by_name=True)


class SchoolYearCreateValidationResponse(BaseModel):
    year_start: int
    year_end: int
    can_create: bool
    message: str | None = None


SchoolTermRead = SchoolTerm
SchoolYearRead = SchoolYearRecord
ModalityRead = AcademicModality
AcademicPaginationMeta = SchoolYearPagination
AcademicSchoolYearsResponse = SchoolYearPage


__all__ = [
    'AcademicModalitiesResponse',
    'AcademicModality',
    'AcademicPaginationMeta',
    'AcademicSchoolYearsResponse',
    'AcademicTermsResponse',
    'ModalityRead',
    'SchoolTerm',
    'SchoolTermRead',
    'SchoolYearCreateRequest',
    'SchoolYearCreateValidationResponse',
    'SchoolYearPage',
    'SchoolYearPagination',
    'SchoolYearRead',
    'SchoolYearRecord',
    'SchoolYearTermEditOption',
    'SchoolYearTermsEditState',
    'SchoolYearTermsUpdateRequest',
    'SchoolYearUpdateRequest',
]
