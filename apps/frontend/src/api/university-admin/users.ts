import { apiClient } from '@/api/client'
import type { UniversitySetupImportDiscardResponse } from '@/api/university-admin/university-setup-imports'
import type { UniversitySetupPagination } from '@/api/university-admin/university-setup-imports'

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
  pagination: UniversitySetupPagination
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
  matchType: 'exact_school_id'
  existingId: number
  existingSchoolId: string
  existingUsername: string
  existingFullName: string
}

export type UniversitySetupUsersImportLeadingZeroConflict = {
  rowNumber: number
  schoolId: string
  existingId: number
  existingSchoolId: string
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
  leadingZeroConflicts: UniversitySetupUsersImportLeadingZeroConflict[]
}

export type UniversitySetupUsersImportApplyPayload = {
  sessionId: number
  duplicateMode: 'replace' | 'skip'
  leadingZeroConflictMode: 'replace' | 'use_existing' | 'skip'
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
  leadingZeroConflictsReplaced: number
  leadingZeroConflictsUsedExisting: number
  leadingZeroConflictsSkipped: number
}

export type UniversitySetupUsersImportSessionStatus =
  | 'analysis_queued'
  | 'analyzing'
  | 'ready_for_apply'
  | 'analysis_failed'
  | 'apply_queued'
  | 'applying'
  | 'apply_failed'
  | 'completed'
  | 'expired'

export type UniversitySetupUsersImportSession = {
  sessionId: number
  status: UniversitySetupUsersImportSessionStatus
  sourceFilename: string
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  globalErrors: string[]
  lastErrorCode: string | null
  lastErrorMessage: string | null
  hasStagedRows: boolean
  createdAt: string
  updatedAt: string
  completedAt: string | null
  expiresAt: string
  duplicateMatches: UniversitySetupUsersImportDuplicateMatch[]
  leadingZeroConflicts: UniversitySetupUsersImportLeadingZeroConflict[]
  result: UniversitySetupUsersImportApplyResponse | null
}

export type UniversitySetupUsersImportSessionLookupResponse = {
  session: UniversitySetupUsersImportSession | null
}

export type UniversitySetupUsersImportRowsResponse = {
  rows: UniversitySetupUsersImportRowPreview[]
  pagination: {
    page: number
    pageSize: number
    totalItems: number
    totalPages: number
  }
}

export async function listUniversitySetupUsers(params?: {
  q?: string
  role?: string
  departmentId?: number | null
  page?: number
  pageSize?: number
}): Promise<UniversitySetupUsersResponse> {
  const response = await apiClient.get<UniversitySetupUsersResponse>(
    '/api/v1/university-admin/university-setup/users',
    {
      params: {
        q: params?.q ?? '',
        role: params?.role ?? 'all',
        departmentId: params?.departmentId ?? undefined,
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 25,
      },
    },
  )
  return response.data
}

export async function analyzeUniversitySetupUsersImport(
  file: File,
): Promise<UniversitySetupUsersImportSession> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await apiClient.post<UniversitySetupUsersImportSession>(
    '/api/v1/university-admin/university-setup/users/import/analyze',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data
}

export async function applyUniversitySetupUsersImport(
  payload: UniversitySetupUsersImportApplyPayload,
): Promise<UniversitySetupUsersImportSession> {
  const response = await apiClient.post<UniversitySetupUsersImportSession>(
    '/api/v1/university-admin/university-setup/users/import/apply',
    payload,
  )
  return response.data
}

export async function getActiveUniversitySetupUsersImportSession(): Promise<UniversitySetupUsersImportSession | null> {
  const response = await apiClient.get<UniversitySetupUsersImportSessionLookupResponse>(
    '/api/v1/university-admin/university-setup/users/import/sessions/active',
  )
  return response.data.session
}

export async function getUniversitySetupUsersImportSession(
  sessionId: number,
): Promise<UniversitySetupUsersImportSession> {
  const response = await apiClient.get<UniversitySetupUsersImportSession>(
    `/api/v1/university-admin/university-setup/users/import/sessions/${sessionId}`,
  )
  return response.data
}

export async function discardUniversitySetupUsersImportSession(
  sessionId: number,
): Promise<UniversitySetupImportDiscardResponse> {
  const response = await apiClient.delete<UniversitySetupImportDiscardResponse>(
    `/api/v1/university-admin/university-setup/users/import/sessions/${sessionId}`,
  )
  return response.data
}

export async function listUniversitySetupUsersImportRows(params: {
  sessionId: number
  page: number
  pageSize: number
  status: 'all' | 'valid' | 'warning' | 'error' | 'issue'
}): Promise<UniversitySetupUsersImportRowsResponse> {
  const response = await apiClient.get<UniversitySetupUsersImportRowsResponse>(
    `/api/v1/university-admin/university-setup/users/import/sessions/${params.sessionId}/rows`,
    {
      params: {
        page: params.page,
        pageSize: params.pageSize,
        status: params.status,
      },
    },
  )
  return response.data
}

export function downloadUniversityUsersTemplate(): void {
  const link = document.createElement('a')
  link.href = '/university-setup/import-templates/university_users_template.csv'
  link.download = 'university_users_template.csv'
  document.body.append(link)
  link.click()
  link.remove()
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
