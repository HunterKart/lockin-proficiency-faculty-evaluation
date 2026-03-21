from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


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

    @property
    def is_active(self) -> bool:
        return True


class SchoolYearUpdateRequest(BaseModel):
    version: int
    is_active: bool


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
    'SchoolYearPage',
    'SchoolYearPagination',
    'SchoolYearRead',
    'SchoolYearRecord',
    'SchoolYearUpdateRequest',
]
