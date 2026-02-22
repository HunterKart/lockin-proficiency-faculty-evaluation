from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class SchoolTermRead(BaseModel):
    id: int
    semester: str
    label: str

    model_config = ConfigDict(use_enum_values=True)


class SchoolYearRead(BaseModel):
    id: int
    year_start: int
    year_end: int
    label: str
    is_active: bool
    owned_by_tenant: bool
    source: str
    terms: list[SchoolTermRead]


class AcademicTermsResponse(BaseModel):
    data: list[SchoolYearRead]


class ModalityRead(BaseModel):
    id: int
    name: str
    label: str

    model_config = ConfigDict(use_enum_values=True)


class AcademicModalitiesResponse(BaseModel):
    data: list[ModalityRead]


class SchoolYearCreateRequest(BaseModel):
    year_start: int
    is_active: bool = True


class SchoolYearUpdateRequest(BaseModel):
    is_active: bool


class AcademicPaginationMeta(BaseModel):
    page: int
    page_size: int = Field(..., alias='pageSize')
    total_items: int = Field(..., alias='totalItems')
    total_pages: int = Field(..., alias='totalPages')

    model_config = ConfigDict(populate_by_name=True)


class AcademicSchoolYearsResponse(BaseModel):
    data: list[SchoolYearRead]
    pagination: AcademicPaginationMeta
