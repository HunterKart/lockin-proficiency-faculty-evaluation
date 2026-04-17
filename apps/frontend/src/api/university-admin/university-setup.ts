import { apiClient } from '@/api/client'
import type {
  UniversitySetupImportDiscardResponse,
  UniversitySetupImportStatus,
  UniversitySetupPagination,
} from '@/api/university-admin/university-setup-imports'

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
  educationLevel: 'basic_ed' | 'senior_high' | 'college' | null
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
  pagination: UniversitySetupPagination
}

export type DepartmentsProgramsImportRow = {
  rowNumber: number
  rowType: 'major_department' | 'department' | 'program'
  entityCode: string
  entityName: string
  educationLevel: 'basic_ed' | 'senior_high' | 'college' | null
  majorDepartmentAlias: string | null
  departmentAlias: string | null
  headSchoolId: string | null
  headFirstName: string | null
  headLastName: string | null
}

export type DepartmentsProgramsImportRowPreview = DepartmentsProgramsImportRow & {
  status: 'valid' | 'warning' | 'error'
  messages: string[]
}

export type DepartmentsProgramsImportDuplicateMatch = {
  rowNumber: number
  rowType: 'major_department' | 'department' | 'program'
  duplicateKind: 'major_department' | 'department' | 'program' | 'head_user'
  entityCode: string
  entityName: string
  existingId: number
  existingName: string
}

export type DepartmentsProgramsImportApplyPayload = {
  sessionId: number
  duplicateMode: 'replace' | 'skip'
}

export type DepartmentsProgramsImportApplyResponse = {
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  majorDepartmentsCreated: number
  majorDepartmentsUpdated: number
  majorDepartmentsSkipped: number
  departmentsCreated: number
  departmentsUpdated: number
  departmentsSkipped: number
  programsCreated: number
  programsUpdated: number
  programsSkipped: number
  headUsersCreated: number
  headUsersUpdated: number
  headUsersSkipped: number
}

export type DepartmentsProgramsImportSession = {
  sessionId: number
  status: UniversitySetupImportStatus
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
  duplicateMatches: DepartmentsProgramsImportDuplicateMatch[]
  result: DepartmentsProgramsImportApplyResponse | null
}

export type DepartmentsProgramsImportSessionLookupResponse = {
  session: DepartmentsProgramsImportSession | null
}

export type DepartmentsProgramsImportRowsResponse = {
  rows: DepartmentsProgramsImportRowPreview[]
  pagination: UniversitySetupPagination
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
  educationLevel: 'basic_ed' | 'senior_high' | 'college'
}

export type ProgramPayload = {
  name: string
  programCode: string
}

export async function listDepartmentsPrograms(params?: {
  q?: string
  majorDepartmentId?: number | null
  page?: number
  pageSize?: number
}): Promise<DepartmentsProgramsResponse> {
  const response = await apiClient.get<DepartmentsProgramsResponse>(
    '/api/v1/university-admin/university-setup/departments-programs',
    {
      params: {
        q: params?.q ?? '',
        majorDepartmentId: params?.majorDepartmentId ?? undefined,
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 25,
      },
    },
  )
  return response.data
}

export async function analyzeDepartmentsProgramsImport(
  file: File,
): Promise<DepartmentsProgramsImportSession> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await apiClient.post<DepartmentsProgramsImportSession>(
    '/api/v1/university-admin/university-setup/departments-programs/import/analyze',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data
}

export async function applyDepartmentsProgramsImport(
  payload: DepartmentsProgramsImportApplyPayload,
): Promise<DepartmentsProgramsImportSession> {
  const response = await apiClient.post<DepartmentsProgramsImportSession>(
    '/api/v1/university-admin/university-setup/departments-programs/import/apply',
    payload,
  )
  return response.data
}

export async function getActiveDepartmentsProgramsImportSession(): Promise<DepartmentsProgramsImportSession | null> {
  const response = await apiClient.get<DepartmentsProgramsImportSessionLookupResponse>(
    '/api/v1/university-admin/university-setup/departments-programs/import/sessions/active',
  )
  return response.data.session
}

export async function getDepartmentsProgramsImportSession(
  sessionId: number,
): Promise<DepartmentsProgramsImportSession> {
  const response = await apiClient.get<DepartmentsProgramsImportSession>(
    `/api/v1/university-admin/university-setup/departments-programs/import/sessions/${sessionId}`,
  )
  return response.data
}

export async function discardDepartmentsProgramsImportSession(
  sessionId: number,
): Promise<UniversitySetupImportDiscardResponse> {
  const response = await apiClient.delete<UniversitySetupImportDiscardResponse>(
    `/api/v1/university-admin/university-setup/departments-programs/import/sessions/${sessionId}`,
  )
  return response.data
}

export async function listDepartmentsProgramsImportRows(params: {
  sessionId: number
  page: number
  pageSize: number
  status: 'all' | 'valid' | 'warning' | 'error' | 'issue'
  rowType: 'all' | 'major_department' | 'department' | 'program'
}): Promise<DepartmentsProgramsImportRowsResponse> {
  const response = await apiClient.get<DepartmentsProgramsImportRowsResponse>(
    `/api/v1/university-admin/university-setup/departments-programs/import/sessions/${params.sessionId}/rows`,
    {
      params: {
        page: params.page,
        pageSize: params.pageSize,
        status: params.status,
        rowType: params.rowType,
      },
    },
  )
  return response.data
}

export function downloadDepartmentsProgramsTemplate(): void {
  const link = document.createElement('a')
  link.href = '/university-setup/import-templates/departments_programs_template.csv'
  link.download = 'departments_programs_template.csv'
  document.body.append(link)
  link.click()
  link.remove()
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
