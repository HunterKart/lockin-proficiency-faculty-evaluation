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
  owned_by_tenant: boolean
  source: 'system' | 'tenant'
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
  page?: number
  pageSize?: number
}): Promise<AcademicSchoolYearsResponse> {
  const query: Record<string, string> = {}
  if (params?.status) {
    query.status = params.status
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

export async function retireSchoolYear(id: number) {
  const response = await apiClient.patch<SchoolYearRecord>(`/api/v1/academic/school-years/${id}`, {
    is_active: false,
  })
  return response.data
}

export async function activateSchoolYear(id: number) {
  const response = await apiClient.patch<SchoolYearRecord>(`/api/v1/academic/school-years/${id}`, {
    is_active: true,
  })
  return response.data
}
