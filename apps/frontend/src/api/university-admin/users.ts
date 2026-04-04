import { apiClient } from '@/api/client'

export type UniversitySetupUser = {
  id: number
  schoolId: string
  username: string
  firstName: string
  lastName: string
  middleName: string | null
  role: string
  departmentId: number | null
  departmentName: string | null
  programId: number | null
  programName: string | null
  status: string
}

export type UniversitySetupUserRoleOption = {
  id: number
  name: string
  label: string
}

export type UniversitySetupUserDepartmentOption = {
  id: number
  name: string
  shortName: string | null
}

export type UniversitySetupUserProgramOption = {
  id: number
  departmentId: number
  name: string
  programCode: string
}

export type UniversitySetupUsersResponse = {
  users: UniversitySetupUser[]
  meta: {
    roles: UniversitySetupUserRoleOption[]
    departments: UniversitySetupUserDepartmentOption[]
    programs: UniversitySetupUserProgramOption[]
  }
}

export type UniversitySetupUserPayload = {
  schoolId: string
  role: string
  departmentId: number | null
  programId?: number | null
  firstName: string
  lastName: string
  middleName?: string | null
}

export type UniversitySetupUsersImportRow = {
  rowNumber: number
  role: 'student' | 'faculty' | 'department_head'
  schoolId: string
  lastName: string
  firstName: string
  middleName: string | null
  departmentAlias: string
  programCode: string | null
  assignAsDepartmentHead: boolean
}

export type UniversitySetupUsersImportRowPreview = UniversitySetupUsersImportRow & {
  status: 'valid' | 'warning' | 'error'
  messages: string[]
  departmentName: string | null
  programName: string | null
}

export type UniversitySetupUsersImportDuplicateMatch = {
  rowNumber: number
  schoolId: string
  existingId: number
  existingUsername: string
  existingFullName: string
}

export type UniversitySetupUsersImportAnalyzeResponse = {
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  globalErrors: string[]
  rows: UniversitySetupUsersImportRowPreview[]
  duplicateMatches: UniversitySetupUsersImportDuplicateMatch[]
}

export type UniversitySetupUsersImportApplyPayload = {
  duplicateMode: 'replace' | 'skip'
  rows: UniversitySetupUsersImportRow[]
}

export type UniversitySetupUsersImportApplyResponse = {
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  usersCreated: number
  usersUpdated: number
  usersSkipped: number
  departmentHeadAssignmentsApplied: number
}

export async function listUniversitySetupUsers(): Promise<UniversitySetupUsersResponse> {
  const response = await apiClient.get<UniversitySetupUsersResponse>(
    '/api/v1/university-admin/university-setup/users',
  )
  return response.data
}

export async function analyzeUniversitySetupUsersImport(
  file: File,
): Promise<UniversitySetupUsersImportAnalyzeResponse> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await apiClient.post<UniversitySetupUsersImportAnalyzeResponse>(
    '/api/v1/university-admin/university-setup/users/import/analyze',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data
}

export async function applyUniversitySetupUsersImport(
  payload: UniversitySetupUsersImportApplyPayload,
): Promise<UniversitySetupUsersImportApplyResponse> {
  const response = await apiClient.post<UniversitySetupUsersImportApplyResponse>(
    '/api/v1/university-admin/university-setup/users/import/apply',
    payload,
  )
  return response.data
}

export function downloadUniversityUsersTemplate(): void {
  const content = [
    'role,school_id,last_name,first_name,middle_name,department_alias,program_code,assign_as_department_head',
    'student,23210792,Delos Santos,Maria,Reyes,COE,BSCE,false',
    'student,23210814,Ramos,Lia,Mae,CHTM,BSHM,false',
    'faculty,20240021,Cruz,Antonio,Perez,COE,,false',
    'faculty,20240031,Garcia,Nina,Santos,CHTM,,false',
    'department_head,20240001,Navarro,Elena,Lopez,CHTM,,true',
  ].join('\n')
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'university_users_template.csv'
  document.body.append(link)
  link.click()
  link.remove()
  window.URL.revokeObjectURL(url)
}

export async function createUniversitySetupUser(
  payload: UniversitySetupUserPayload,
): Promise<UniversitySetupUser> {
  const response = await apiClient.post<UniversitySetupUser>(
    '/api/v1/university-admin/university-setup/users',
    payload,
  )
  return response.data
}

export async function updateUniversitySetupUser(
  userId: number,
  payload: UniversitySetupUserPayload,
): Promise<UniversitySetupUser> {
  const response = await apiClient.patch<UniversitySetupUser>(
    `/api/v1/university-admin/university-setup/users/${userId}`,
    payload,
  )
  return response.data
}

export async function softDeleteUniversitySetupUser(userId: number): Promise<void> {
  await apiClient.delete(`/api/v1/university-admin/university-setup/users/${userId}`)
}
