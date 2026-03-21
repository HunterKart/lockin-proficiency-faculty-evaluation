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
