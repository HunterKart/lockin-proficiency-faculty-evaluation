import { apiClient } from '@/api/client'
import type {
  UniversitySetupImportStatus,
  UniversitySetupPagination,
} from '@/api/university-admin/university-setup-imports'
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
  academicYearOptions: string[]
  semesterOptions: string[]
  pagination: UniversitySetupPagination
}

export type UniversitySetupEnrollmentImportRow = {
  rowNumber: number
  studentSchoolId: string
  edpCode: string
}

export type UniversitySetupEnrollmentImportRowPreview = UniversitySetupEnrollmentImportRow & {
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

export type UniversitySetupEnrollmentImportApplyPayload = {
  sessionId: number
}

export type UniversitySetupEnrollmentImportApplyResponse = {
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  enrollmentsCreated: number
  enrollmentsSkipped: number
}

export type UniversitySetupEnrollmentImportSession = {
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
  duplicateMatches: UniversitySetupEnrollmentImportDuplicateMatch[]
  result: UniversitySetupEnrollmentImportApplyResponse | null
}

export type UniversitySetupEnrollmentImportSessionLookupResponse = {
  session: UniversitySetupEnrollmentImportSession | null
}

export type UniversitySetupEnrollmentImportRowsResponse = {
  rows: UniversitySetupEnrollmentImportRowPreview[]
  pagination: UniversitySetupPagination
}

export async function listUniversitySetupEnrollmentImportBatches(params?: {
  q?: string
  academicYear?: string
  semester?: string
  page?: number
  pageSize?: number
}): Promise<UniversitySetupEnrollmentImportBatchesResponse> {
  const response = await apiClient.get<UniversitySetupEnrollmentImportBatchesResponse>(
    '/api/v1/university-admin/university-setup/enrollments/import-batches',
    {
      params: {
        q: params?.q ?? '',
        academicYear: params?.academicYear ?? 'all',
        semester: params?.semester ?? 'all',
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 25,
      },
    },
  )
  return response.data
}

export async function analyzeUniversitySetupEnrollmentImport(
  file: File,
): Promise<UniversitySetupEnrollmentImportSession> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await apiClient.post<UniversitySetupEnrollmentImportSession>(
    '/api/v1/university-admin/university-setup/enrollments/import/analyze',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data
}

export async function applyUniversitySetupEnrollmentImport(
  payload: UniversitySetupEnrollmentImportApplyPayload,
): Promise<UniversitySetupEnrollmentImportSession> {
  const response = await apiClient.post<UniversitySetupEnrollmentImportSession>(
    '/api/v1/university-admin/university-setup/enrollments/import/apply',
    payload,
  )
  return response.data
}

export async function getActiveUniversitySetupEnrollmentImportSession(): Promise<UniversitySetupEnrollmentImportSession | null> {
  const response = await apiClient.get<UniversitySetupEnrollmentImportSessionLookupResponse>(
    '/api/v1/university-admin/university-setup/enrollments/import/sessions/active',
  )
  return response.data.session
}

export async function getUniversitySetupEnrollmentImportSession(
  sessionId: number,
): Promise<UniversitySetupEnrollmentImportSession> {
  const response = await apiClient.get<UniversitySetupEnrollmentImportSession>(
    `/api/v1/university-admin/university-setup/enrollments/import/sessions/${sessionId}`,
  )
  return response.data
}

export async function listUniversitySetupEnrollmentImportRows(params: {
  sessionId: number
  page: number
  pageSize: number
  status: 'all' | 'valid' | 'warning' | 'error' | 'issue'
}): Promise<UniversitySetupEnrollmentImportRowsResponse> {
  const response = await apiClient.get<UniversitySetupEnrollmentImportRowsResponse>(
    `/api/v1/university-admin/university-setup/enrollments/import/sessions/${params.sessionId}/rows`,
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
