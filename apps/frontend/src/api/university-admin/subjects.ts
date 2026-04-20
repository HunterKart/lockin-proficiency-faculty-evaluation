import { apiClient } from '@/api/client'
import type {
  UniversitySetupImportDiscardResponse,
  UniversitySetupImportStatus,
  UniversitySetupPagination,
} from '@/api/university-admin/university-setup-imports'

export type UniversitySetupSubject = {
  id: number
  courseCode: string
  descriptiveTitle: string | null
}

export type UniversitySetupSubjectsResponse = {
  subjects: UniversitySetupSubject[]
  pagination: UniversitySetupPagination
}

export type UniversitySetupSubjectsImportRow = {
  rowNumber: number
  subjectCode: string
  subjectTitle: string | null
}

export type UniversitySetupSubjectsImportRowPreview = UniversitySetupSubjectsImportRow & {
  status: 'valid' | 'warning' | 'error'
  messages: string[]
}

export type UniversitySetupSubjectsImportDuplicateMatch = {
  rowNumber: number
  subjectCode: string
  subjectTitle: string | null
  existingId: number
  existingCourseCode: string
  existingDescriptiveTitle: string | null
}

export type UniversitySetupSubjectsImportApplyPayload = {
  sessionId: number
  duplicateMode: 'replace' | 'skip'
}

export type UniversitySetupSubjectsImportApplyResponse = {
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  subjectsCreated: number
  subjectsUpdated: number
  subjectsSkipped: number
}

export type UniversitySetupSubjectsImportSession = {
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
  duplicateMatches: UniversitySetupSubjectsImportDuplicateMatch[]
  result: UniversitySetupSubjectsImportApplyResponse | null
}

export type UniversitySetupSubjectsImportSessionLookupResponse = {
  session: UniversitySetupSubjectsImportSession | null
}

export type UniversitySetupSubjectsImportRowsResponse = {
  rows: UniversitySetupSubjectsImportRowPreview[]
  pagination: UniversitySetupPagination
}

export type UniversitySetupSubjectPayload = {
  courseCode: string
  descriptiveTitle?: string | null
}

export async function listUniversitySetupSubjects(params?: {
  q?: string
  page?: number
  pageSize?: number
}): Promise<UniversitySetupSubjectsResponse> {
  const response = await apiClient.get<UniversitySetupSubjectsResponse>(
    '/api/v1/university-admin/university-setup/subjects',
    {
      params: {
        q: params?.q ?? '',
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 25,
      },
    },
  )
  return response.data
}

export async function createUniversitySetupSubject(
  payload: UniversitySetupSubjectPayload,
): Promise<UniversitySetupSubject> {
  const response = await apiClient.post<UniversitySetupSubject>(
    '/api/v1/university-admin/university-setup/subjects',
    payload,
  )
  return response.data
}

export async function analyzeUniversitySetupSubjectsImport(
  file: File,
): Promise<UniversitySetupSubjectsImportSession> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await apiClient.post<UniversitySetupSubjectsImportSession>(
    '/api/v1/university-admin/university-setup/subjects/import/analyze',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data
}

export async function applyUniversitySetupSubjectsImport(
  payload: UniversitySetupSubjectsImportApplyPayload,
): Promise<UniversitySetupSubjectsImportSession> {
  const response = await apiClient.post<UniversitySetupSubjectsImportSession>(
    '/api/v1/university-admin/university-setup/subjects/import/apply',
    payload,
  )
  return response.data
}

export async function getActiveUniversitySetupSubjectsImportSession(): Promise<UniversitySetupSubjectsImportSession | null> {
  const response = await apiClient.get<UniversitySetupSubjectsImportSessionLookupResponse>(
    '/api/v1/university-admin/university-setup/subjects/import/sessions/active',
  )
  return response.data.session
}

export async function getUniversitySetupSubjectsImportSession(
  sessionId: number,
): Promise<UniversitySetupSubjectsImportSession> {
  const response = await apiClient.get<UniversitySetupSubjectsImportSession>(
    `/api/v1/university-admin/university-setup/subjects/import/sessions/${sessionId}`,
  )
  return response.data
}

export async function discardUniversitySetupSubjectsImportSession(
  sessionId: number,
): Promise<UniversitySetupImportDiscardResponse> {
  const response = await apiClient.delete<UniversitySetupImportDiscardResponse>(
    `/api/v1/university-admin/university-setup/subjects/import/sessions/${sessionId}`,
  )
  return response.data
}

export async function listUniversitySetupSubjectsImportRows(params: {
  sessionId: number
  page: number
  pageSize: number
  status: 'all' | 'valid' | 'warning' | 'error' | 'issue'
}): Promise<UniversitySetupSubjectsImportRowsResponse> {
  const response = await apiClient.get<UniversitySetupSubjectsImportRowsResponse>(
    `/api/v1/university-admin/university-setup/subjects/import/sessions/${params.sessionId}/rows`,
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

export function downloadSubjectImportTemplate(): void {
  const link = document.createElement('a')
  link.href = '/university-setup/import-templates/subject_import_template.csv'
  link.download = 'subject_import_template.csv'
  document.body.append(link)
  link.click()
  link.remove()
}

export async function updateUniversitySetupSubject(
  subjectId: number,
  payload: UniversitySetupSubjectPayload,
): Promise<UniversitySetupSubject> {
  const response = await apiClient.patch<UniversitySetupSubject>(
    `/api/v1/university-admin/university-setup/subjects/${subjectId}`,
    payload,
  )
  return response.data
}

export async function deleteUniversitySetupSubject(subjectId: number): Promise<void> {
  await apiClient.delete(`/api/v1/university-admin/university-setup/subjects/${subjectId}`)
}
