import { apiClient } from '@/api/client'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'

export type UniversitySetupEnrollmentImportBatch = {
  id: number
  academicYear: string
  semester: string
  uploadedAt: string
  fileName: string
  fileSizeBytes: number
  rowsDetected: number
  archived: boolean
  downloadAvailable: boolean
}

export type UniversitySetupEnrollmentImportBatchesResponse = {
  batches: UniversitySetupEnrollmentImportBatch[]
}

export type UniversitySetupEnrollmentImportRow = {
  rowNumber: number
  studentSchoolId: string
  edpCode: string
}

export type UniversitySetupEnrollmentImportRowPreview =
  UniversitySetupEnrollmentImportRow & {
    status: 'valid' | 'warning' | 'error'
    messages: string[]
    studentName: string | null
    courseCode: string | null
    descriptiveTitle: string | null
    academicTermLabel: string | null
  }

export type UniversitySetupEnrollmentImportDuplicateMatch = {
  rowNumber: number
  studentSchoolId: string
  edpCode: string
  existingId: number
  existingStudentName: string | null
  existingCourseCode: string | null
  existingAcademicTermLabel: string | null
}

export type UniversitySetupEnrollmentImportAnalyzeResponse = {
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  globalErrors: string[]
  rows: UniversitySetupEnrollmentImportRowPreview[]
  duplicateMatches: UniversitySetupEnrollmentImportDuplicateMatch[]
}

export type UniversitySetupEnrollmentImportApplyPayload = {
  duplicateMode: 'replace' | 'skip'
  fileName: string
  fileSizeBytes: number
  rows: UniversitySetupEnrollmentImportRow[]
}

export type UniversitySetupEnrollmentImportApplyResponse = {
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  enrollmentsCreated: number
  enrollmentsSkipped: number
}

export async function listUniversitySetupEnrollmentImportBatches(): Promise<UniversitySetupEnrollmentImportBatchesResponse> {
  const response = await apiClient.get<UniversitySetupEnrollmentImportBatchesResponse>(
    '/api/v1/university-admin/university-setup/enrollments/import-batches',
  )
  return response.data
}

export async function analyzeUniversitySetupEnrollmentImport(
  file: File,
): Promise<UniversitySetupEnrollmentImportAnalyzeResponse> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await apiClient.post<UniversitySetupEnrollmentImportAnalyzeResponse>(
    '/api/v1/university-admin/university-setup/enrollments/import/analyze',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data
}

export async function applyUniversitySetupEnrollmentImport(
  payload: UniversitySetupEnrollmentImportApplyPayload,
): Promise<UniversitySetupEnrollmentImportApplyResponse> {
  const response = await apiClient.post<UniversitySetupEnrollmentImportApplyResponse>(
    '/api/v1/university-admin/university-setup/enrollments/import/apply',
    payload,
  )
  return response.data
}

export async function downloadUniversitySetupEnrollmentBatch(batchId: number): Promise<void> {
  const response = await apiClient.get<Blob>(
    `/api/v1/university-admin/university-setup/enrollments/import-batches/${batchId}/download`,
    { responseType: 'blob' },
  )
  const disposition = response.headers['content-disposition']
  const match = disposition?.match(/filename="?([^"]+)"?/)
  const filename = match?.[1] ?? 'enrollments-exported.csv'
  triggerBlobDownload(response.data, filename)
}

export function downloadEnrollmentImportTemplate(): void {
  const link = document.createElement('a')
  link.href = '/university-setup/import-templates/enrollments_template.csv'
  link.download = 'enrollments_template.csv'
  document.body.append(link)
  link.click()
  link.remove()
}
