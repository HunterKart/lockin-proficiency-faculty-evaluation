import { apiClient } from '@/api/client'

export type SchoolTermOption = {
  id: number
  semester: SchoolYearTermSemester
  label: string
}

export type SchoolYearTermSemester = '1st Semester' | '2nd Semester' | 'Summer'

export type SchoolYearOption = {
  id: number
  year_start: number
  year_end: number
  label: string
  is_active: boolean
  can_retire: boolean
  retire_lock_message: string | null
  version: number
  owned_by_tenant: boolean | null
  source: 'system' | 'tenant' | null
  terms: SchoolTermOption[]
}

type AcademicTermsResponse = {
  data: SchoolYearOption[]
}

export async function fetchAcademicTerms(
  params: {
    includeInactive?: boolean
  } = {},
): Promise<SchoolYearOption[]> {
  const response = await apiClient.get<AcademicTermsResponse>('/api/v1/academic/terms', {
    params: params.includeInactive ? { include_inactive: 'true' } : undefined,
  })
  return response.data.data
}

export type AcademicModality = {
  id: number
  name: string
  label: string
}

type AcademicModalitiesResponse = {
  data: AcademicModality[]
}

export async function fetchAcademicModalities(): Promise<AcademicModality[]> {
  const response = await apiClient.get<AcademicModalitiesResponse>('/api/v1/academic/modalities')
  return response.data.data
}

export type SchoolYearRecord = SchoolYearOption

export type SchoolYearCreateValidation = {
  year_start: number
  year_end: number
  can_create: boolean
  message: string | null
}

export type SchoolYearManagerStatus = 'active' | 'inactive' | 'all'

export type SchoolYearManagerResponse = {
  data: SchoolYearRecord[]
  pagination: {
    page: number
    pageSize: number
    totalItems: number
    totalPages: number
  }
}

export type ListSchoolYearsParams = {
  status?: SchoolYearManagerStatus
  q?: string
  page?: number
  pageSize?: number
}

export type CreateSchoolYearPayload = {
  year_start: number
  terms: SchoolYearTermSemester[]
}

export type SchoolYearTermEditOption = {
  semester: SchoolYearTermSemester
  label: string
  selected: boolean
  locked: boolean
  lockedReason: string | null
}

export type SchoolYearTermsEditState = {
  schoolYearId: number
  label: string
  version: number
  termOptions: SchoolYearTermEditOption[]
}

export type UpdateSchoolYearPayload = {
  version: number
  is_active: boolean
}

export type UpdateSchoolYearTermsPayload = {
  version: number
  terms: SchoolYearTermSemester[]
}

export async function listSchoolYears(
  params: ListSchoolYearsParams = {},
): Promise<SchoolYearManagerResponse> {
  const query: Record<string, string> = {}
  if (params.status && params.status !== 'all') {
    query.status = params.status
  }
  if (params.q) {
    query.q = params.q
  }
  if (typeof params.page === 'number') {
    query.page = String(params.page)
  }
  if (typeof params.pageSize === 'number') {
    query.pageSize = String(params.pageSize)
  }

  const response = await apiClient.get<SchoolYearManagerResponse>('/api/v1/academic/school-years', {
    params: query,
  })
  return response.data
}

export async function createSchoolYear(
  payload: CreateSchoolYearPayload,
): Promise<SchoolYearRecord> {
  const response = await apiClient.post<SchoolYearRecord>('/api/v1/academic/school-years', payload)
  return response.data
}

export async function validateSchoolYearCreate(
  yearStart: number,
): Promise<SchoolYearCreateValidation> {
  const response = await apiClient.get<SchoolYearCreateValidation>(
    '/api/v1/academic/school-years/validate-create',
    {
      params: {
        yearStart: String(yearStart),
      },
    },
  )
  return response.data
}

export async function getSchoolYearTermsEditState(
  schoolYearId: number,
): Promise<SchoolYearTermsEditState> {
  const response = await apiClient.get<SchoolYearTermsEditState>(
    `/api/v1/academic/school-years/${schoolYearId}/terms`,
  )
  return response.data
}

export async function updateSchoolYear(
  schoolYearId: number,
  payload: UpdateSchoolYearPayload,
): Promise<SchoolYearRecord> {
  const response = await apiClient.patch<SchoolYearRecord>(
    `/api/v1/academic/school-years/${schoolYearId}`,
    payload,
  )
  return response.data
}

export async function updateSchoolYearTerms(
  schoolYearId: number,
  payload: UpdateSchoolYearTermsPayload,
): Promise<SchoolYearRecord> {
  const response = await apiClient.patch<SchoolYearRecord>(
    `/api/v1/academic/school-years/${schoolYearId}/terms`,
    payload,
  )
  return response.data
}
