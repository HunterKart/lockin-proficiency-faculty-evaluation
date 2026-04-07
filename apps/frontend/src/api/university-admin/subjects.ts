import { apiClient } from '@/api/client'

export type UniversitySetupSubject = {
  id: number
  courseCode: string
  descriptiveTitle: string | null
}

export type UniversitySetupSubjectsResponse = {
  subjects: UniversitySetupSubject[]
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

export type UniversitySetupSubjectsImportAnalyzeResponse = {
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  globalErrors: string[]
  rows: UniversitySetupSubjectsImportRowPreview[]
  duplicateMatches: UniversitySetupSubjectsImportDuplicateMatch[]
}

export type UniversitySetupSubjectsImportApplyPayload = {
  duplicateMode: 'replace' | 'skip'
  rows: UniversitySetupSubjectsImportRow[]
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

export type UniversitySetupSubjectPayload = {
  courseCode: string
  descriptiveTitle?: string | null
}

export async function listUniversitySetupSubjects(): Promise<UniversitySetupSubjectsResponse> {
  const response = await apiClient.get<UniversitySetupSubjectsResponse>(
    '/api/v1/university-admin/university-setup/subjects',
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
): Promise<UniversitySetupSubjectsImportAnalyzeResponse> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await apiClient.post<UniversitySetupSubjectsImportAnalyzeResponse>(
    '/api/v1/university-admin/university-setup/subjects/import/analyze',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data
}

export async function applyUniversitySetupSubjectsImport(
  payload: UniversitySetupSubjectsImportApplyPayload,
): Promise<UniversitySetupSubjectsImportApplyResponse> {
  const response = await apiClient.post<UniversitySetupSubjectsImportApplyResponse>(
    '/api/v1/university-admin/university-setup/subjects/import/apply',
    payload,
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
