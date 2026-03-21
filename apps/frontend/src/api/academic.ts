import { apiClient } from '@/api/client'

export type SchoolTermOption = {
  id: number
  semester: string
  label: string
}

export type SchoolYearOption = {
  id: number
  year_start: number
  year_end: number
  label: string
  is_active: boolean
  version: number
  owned_by_tenant: boolean | null
  source: 'system' | 'tenant' | null
  terms: SchoolTermOption[]
}

type AcademicTermsResponse = {
  data: SchoolYearOption[]
}

export async function fetchAcademicTerms(): Promise<SchoolYearOption[]> {
  const response = await apiClient.get<AcademicTermsResponse>('/api/v1/academic/terms')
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

type AcademicSchoolYearsResponse = {
  data: SchoolYearRecord[]
  pagination: {
    page: number
    pageSize: number
    totalItems: number
    totalPages: number
  }
}

export async function listSchoolYears(params?: {
  status?: 'active' | 'inactive' | 'all'
  q?: string
  page?: number
  pageSize?: number
}): Promise<AcademicSchoolYearsResponse> {
  const query: Record<string, string> = {}
  if (params?.status) {
    query.status = params.status
  }
  if (params?.q) {
    query.q = params.q
  }
  if (typeof params?.page === 'number') {
    query.page = String(params.page)
  }
  if (typeof params?.pageSize === 'number') {
    query.pageSize = String(params.pageSize)
  }
  const response = await apiClient.get<AcademicSchoolYearsResponse>(
    '/api/v1/academic/school-years',
    { params: query },
  )
  return response.data
}

export async function createSchoolYear(payload: { year_start: number; is_active?: boolean }) {
  const response = await apiClient.post<SchoolYearRecord>('/api/v1/academic/school-years', payload)
  return response.data
}

type SchoolYearStatusUpdate = {
  id: number
  version: number
}

export async function retireSchoolYear({ id, version }: SchoolYearStatusUpdate) {
  const response = await apiClient.patch<SchoolYearRecord>(`/api/v1/academic/school-years/${id}`, {
    version,
    is_active: false,
  })
  return response.data
}

export async function activateSchoolYear({ id, version }: SchoolYearStatusUpdate) {
  const response = await apiClient.patch<SchoolYearRecord>(`/api/v1/academic/school-years/${id}`, {
    version,
    is_active: true,
  })
  return response.data
}
