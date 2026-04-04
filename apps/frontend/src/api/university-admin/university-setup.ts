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
  assignedDepartmentName: string | null
}

export type DepartmentsProgramsResponse = {
  departments: UniversitySetupDepartment[]
  majorDepartments: MajorDepartmentOption[]
  headUsers: HeadUserOption[]
}

export type DepartmentsProgramsImportRow = {
  rowNumber: number
  rowType: 'department' | 'program'
  entityCode: string
  entityName: string
  majorDepartmentAlias: string | null
  departmentAlias: string | null
}

export type DepartmentsProgramsImportRowPreview = DepartmentsProgramsImportRow & {
  status: 'valid' | 'warning' | 'error'
  messages: string[]
}

export type DepartmentsProgramsImportDuplicateMatch = {
  rowNumber: number
  rowType: 'department' | 'program'
  entityCode: string
  entityName: string
  existingId: number
  existingName: string
}

export type DepartmentsProgramsImportAnalyzeResponse = {
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  globalErrors: string[]
  rows: DepartmentsProgramsImportRowPreview[]
  duplicateMatches: DepartmentsProgramsImportDuplicateMatch[]
}

export type DepartmentsProgramsImportApplyPayload = {
  duplicateMode: 'replace' | 'skip'
  rows: DepartmentsProgramsImportRow[]
}

export type DepartmentsProgramsImportApplyResponse = {
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  departmentsCreated: number
  departmentsUpdated: number
  departmentsSkipped: number
  programsCreated: number
  programsUpdated: number
  programsSkipped: number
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

export async function analyzeDepartmentsProgramsImport(
  file: File,
): Promise<DepartmentsProgramsImportAnalyzeResponse> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await apiClient.post<DepartmentsProgramsImportAnalyzeResponse>(
    '/api/v1/university-admin/university-setup/departments-programs/import/analyze',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data
}

export async function applyDepartmentsProgramsImport(
  payload: DepartmentsProgramsImportApplyPayload,
): Promise<DepartmentsProgramsImportApplyResponse> {
  const response = await apiClient.post<DepartmentsProgramsImportApplyResponse>(
    '/api/v1/university-admin/university-setup/departments-programs/import/apply',
    payload,
  )
  return response.data
}

export function downloadDepartmentsProgramsTemplate(): void {
  const content = [
    'row_type,entity_code,entity_name,major_department_alias,department_alias',
    'department,COE,College of Engineering,COL,',
    'program,BSCE,BS Civil Engineering,,COE',
    'program,BSEE,BS Electrical Engineering,,COE',
    'department,CHTM,College of Hospitality and Tourism Management,COL,',
    'program,BSHM,BS Hospitality Management,,CHTM',
    'program,BSTM,BS Tourism Management,,CHTM',
  ].join('\n')
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'departments_programs_template.csv'
  document.body.append(link)
  link.click()
  link.remove()
  window.URL.revokeObjectURL(url)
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
