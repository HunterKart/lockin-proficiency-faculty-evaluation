import { apiClient } from '@/api/client'

export type UniversitySetupProgram = {
  id: number
  departmentId: number
  name: string
  programCode: string
}

export type UniversitySetupDepartment = {
  id: number
  name: string
  shortName: string | null
  majorDepartmentId: number
  majorDepartmentName: string
  headUserId: number | null
  headDisplayName: string | null
  programs: UniversitySetupProgram[]
}

export type MajorDepartmentOption = {
  id: number
  name: string
  shortName: string | null
}

export type HeadUserOption = {
  id: number
  fullName: string
  roleNames: string[]
}

export type DepartmentsProgramsResponse = {
  departments: UniversitySetupDepartment[]
  majorDepartments: MajorDepartmentOption[]
  headUsers: HeadUserOption[]
}

export type DepartmentPayload = {
  name: string
  shortName?: string | null
  majorDepartmentId: number
  headUserId?: number | null
}

export type MajorDepartmentPayload = {
  name: string
  shortName: string
}

export type ProgramPayload = {
  name: string
  programCode: string
}

export async function listDepartmentsPrograms(): Promise<DepartmentsProgramsResponse> {
  const response = await apiClient.get<DepartmentsProgramsResponse>(
    '/api/v1/university-admin/university-setup/departments-programs',
  )
  return response.data
}

export async function createDepartment(
  payload: DepartmentPayload,
): Promise<UniversitySetupDepartment> {
  const response = await apiClient.post<UniversitySetupDepartment>(
    '/api/v1/university-admin/university-setup/departments',
    payload,
  )
  return response.data
}

export async function createMajorDepartment(
  payload: MajorDepartmentPayload,
): Promise<MajorDepartmentOption> {
  const response = await apiClient.post<MajorDepartmentOption>(
    '/api/v1/university-admin/university-setup/major-departments',
    payload,
  )
  return response.data
}

export async function updateMajorDepartment(
  majorDepartmentId: number,
  payload: MajorDepartmentPayload,
): Promise<MajorDepartmentOption> {
  const response = await apiClient.patch<MajorDepartmentOption>(
    `/api/v1/university-admin/university-setup/major-departments/${majorDepartmentId}`,
    payload,
  )
  return response.data
}

export async function deleteMajorDepartment(majorDepartmentId: number): Promise<void> {
  await apiClient.delete(
    `/api/v1/university-admin/university-setup/major-departments/${majorDepartmentId}`,
  )
}

export async function updateDepartment(
  departmentId: number,
  payload: DepartmentPayload,
): Promise<UniversitySetupDepartment> {
  const response = await apiClient.patch<UniversitySetupDepartment>(
    `/api/v1/university-admin/university-setup/departments/${departmentId}`,
    payload,
  )
  return response.data
}

export async function deleteDepartment(departmentId: number): Promise<void> {
  await apiClient.delete(`/api/v1/university-admin/university-setup/departments/${departmentId}`)
}

export async function createProgram(
  departmentId: number,
  payload: ProgramPayload,
): Promise<UniversitySetupProgram> {
  const response = await apiClient.post<UniversitySetupProgram>(
    `/api/v1/university-admin/university-setup/departments/${departmentId}/programs`,
    payload,
  )
  return response.data
}

export async function updateProgram(
  programId: number,
  payload: ProgramPayload,
): Promise<UniversitySetupProgram> {
  const response = await apiClient.patch<UniversitySetupProgram>(
    `/api/v1/university-admin/university-setup/programs/${programId}`,
    payload,
  )
  return response.data
}

export async function deleteProgram(programId: number): Promise<void> {
  await apiClient.delete(`/api/v1/university-admin/university-setup/programs/${programId}`)
}
