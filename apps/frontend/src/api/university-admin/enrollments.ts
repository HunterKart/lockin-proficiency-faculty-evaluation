import { apiClient } from '@/api/client'
import type { UniversitySetupTermScopeMeta } from '@/api/university-admin/term-scope'
import type {
  UniversitySetupImportDiscardResponse,
  UniversitySetupImportStatus,
  UniversitySetupPagination,
} from '@/api/university-admin/university-setup-imports'

export type UniversitySetupEnrollmentStudentOption = {
  id: number
  schoolId: string
  fullName: string
  departmentName: string | null
  programName: string | null
}

export type UniversitySetupEnrollmentSubjectOfferingOption = {
  id: number
  edpCode: string
  courseCode: string
  descriptiveTitle: string | null
  instructorName: string
  academicTermLabel: string
  scheduleLabel: string | null
}

export type UniversitySetupEnrollment = {
  id: number
  studentId: number
  studentSchoolId: string
  studentName: string
  departmentName: string | null
  programName: string | null
  subjectOfferingId: number
  edpCode: string
  courseCode: string
  descriptiveTitle: string | null
  instructorName: string
  academicTermLabel: string
  scheduleLabel: string | null
  archivedAt: string | null
}

export type UniversitySetupEnrollmentTermState = 'current' | 'historical'

export type UniversitySetupEnrollmentTermSummary = {
  schoolTermId: number
  academicTermLabel: string
  termState: UniversitySetupEnrollmentTermState
  recordCount: number
  studentCount: number
  subjectOfferingCount: number
  activeRecordCount: number
  archivedRecordCount: number
  lastRecordAddedAt: string | null
  lastRecordUpdatedAt: string | null
}

export type UniversitySetupEnrollmentTermsResponse = {
  terms: UniversitySetupEnrollmentTermSummary[]
  pagination: UniversitySetupPagination
}

export type UniversitySetupEnrollmentTermDetailResponse = {
  term: UniversitySetupEnrollmentTermSummary
}

export type UniversitySetupEnrollmentTermRecordsResponse = {
  records: UniversitySetupEnrollment[]
  pagination: UniversitySetupPagination
}

export type UniversitySetupEnrollmentClosedTermArchiveOption = {
  schoolTermId: number
  academicTermLabel: string
  activeEnrollmentCount: number
}

export type UniversitySetupEnrollmentClosedTermArchivePreviewResponse = {
  terms: UniversitySetupEnrollmentClosedTermArchiveOption[]
  totalEligibleEnrollments: number
}

export type UniversitySetupEnrollmentClosedTermArchivePayload = {
  schoolTermId: number
}

export type UniversitySetupEnrollmentClosedTermArchiveResponse = {
  schoolTermId: number
  academicTermLabel: string
  archivedEnrollmentCount: number
}

export type UniversitySetupEnrollmentsResponse = {
  enrollments: UniversitySetupEnrollment[]
  students: UniversitySetupEnrollmentStudentOption[]
  subjectOfferings: UniversitySetupEnrollmentSubjectOfferingOption[]
  pagination: UniversitySetupPagination
  scopeMeta: UniversitySetupTermScopeMeta
}

export type UniversitySetupEnrollmentStudentOptionsResponse = {
  students: UniversitySetupEnrollmentStudentOption[]
}

export type UniversitySetupEnrollmentSubjectOfferingOptionsResponse = {
  subjectOfferings: UniversitySetupEnrollmentSubjectOfferingOption[]
}

export type UniversitySetupEnrollmentPayload = {
  studentId: number
  subjectOfferingId: number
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

export async function listUniversitySetupEnrollments(params?: {
  q?: string
  status?: 'active' | 'archived' | 'all'
  schoolTermId?: number | null
  currentOnly?: boolean
  includeOptions?: boolean
  includeRecords?: boolean
  page?: number
  pageSize?: number
}): Promise<UniversitySetupEnrollmentsResponse> {
  const response = await apiClient.get<UniversitySetupEnrollmentsResponse>(
    '/api/v1/university-admin/university-setup/enrollments',
    {
      params: {
        q: params?.q ?? '',
        status: params?.status ?? 'active',
        schoolTermId: params?.schoolTermId ?? undefined,
        currentOnly: params?.currentOnly ?? undefined,
        includeOptions: params?.includeOptions ?? false,
        includeRecords: params?.includeRecords ?? undefined,
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 25,
      },
    },
  )
  return response.data
}

export async function listUniversitySetupEnrollmentTerms(params?: {
  q?: string
  termState?: 'all' | 'current' | 'historical'
  page?: number
  pageSize?: number
}): Promise<UniversitySetupEnrollmentTermsResponse> {
  const response = await apiClient.get<UniversitySetupEnrollmentTermsResponse>(
    '/api/v1/university-admin/university-setup/enrollments/terms',
    {
      params: {
        q: params?.q ?? '',
        termState: params?.termState ?? 'all',
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 25,
      },
    },
  )
  return response.data
}

export async function getUniversitySetupEnrollmentTermDetail(
  schoolTermId: number,
): Promise<UniversitySetupEnrollmentTermDetailResponse> {
  const response = await apiClient.get<UniversitySetupEnrollmentTermDetailResponse>(
    `/api/v1/university-admin/university-setup/enrollments/terms/${schoolTermId}`,
  )
  return response.data
}

export async function listUniversitySetupEnrollmentTermRecords(params: {
  schoolTermId: number
  q?: string
  page?: number
  pageSize?: number
}): Promise<UniversitySetupEnrollmentTermRecordsResponse> {
  const response = await apiClient.get<UniversitySetupEnrollmentTermRecordsResponse>(
    `/api/v1/university-admin/university-setup/enrollments/terms/${params.schoolTermId}/records`,
    {
      params: {
        q: params.q ?? '',
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 25,
      },
    },
  )
  return response.data
}

export async function listUniversitySetupEnrollmentStudentOptions(params?: {
  q?: string
  limit?: number
}): Promise<UniversitySetupEnrollmentStudentOption[]> {
  const response = await apiClient.get<UniversitySetupEnrollmentStudentOptionsResponse>(
    '/api/v1/university-admin/university-setup/enrollments/student-options',
    {
      params: {
        q: params?.q ?? '',
        limit: params?.limit ?? 25,
      },
    },
  )
  return response.data.students
}

export async function listUniversitySetupEnrollmentSubjectOfferingOptions(params?: {
  q?: string
  schoolTermId?: number | null
  currentOnly?: boolean
  limit?: number
}): Promise<UniversitySetupEnrollmentSubjectOfferingOption[]> {
  const response = await apiClient.get<UniversitySetupEnrollmentSubjectOfferingOptionsResponse>(
    '/api/v1/university-admin/university-setup/enrollments/subject-offering-options',
    {
      params: {
        q: params?.q ?? '',
        schoolTermId: params?.schoolTermId ?? undefined,
        currentOnly: params?.currentOnly ?? undefined,
        limit: params?.limit ?? 25,
      },
    },
  )
  return response.data.subjectOfferings
}

export async function createUniversitySetupEnrollment(
  payload: UniversitySetupEnrollmentPayload,
): Promise<UniversitySetupEnrollment> {
  const response = await apiClient.post<UniversitySetupEnrollment>(
    '/api/v1/university-admin/university-setup/enrollments',
    payload,
  )
  return response.data
}

export async function getUniversitySetupEnrollmentClosedTermArchivePreview(): Promise<UniversitySetupEnrollmentClosedTermArchivePreviewResponse> {
  const response = await apiClient.get<UniversitySetupEnrollmentClosedTermArchivePreviewResponse>(
    '/api/v1/university-admin/university-setup/enrollments/closed-term-archive-preview',
  )
  return response.data
}

export async function archiveUniversitySetupClosedTermEnrollments(
  payload: UniversitySetupEnrollmentClosedTermArchivePayload,
): Promise<UniversitySetupEnrollmentClosedTermArchiveResponse> {
  const response = await apiClient.post<UniversitySetupEnrollmentClosedTermArchiveResponse>(
    '/api/v1/university-admin/university-setup/enrollments/closed-term-archive',
    payload,
  )
  return response.data
}

export async function updateUniversitySetupEnrollment(
  enrollmentId: number,
  payload: UniversitySetupEnrollmentPayload,
): Promise<UniversitySetupEnrollment> {
  const response = await apiClient.patch<UniversitySetupEnrollment>(
    `/api/v1/university-admin/university-setup/enrollments/${enrollmentId}`,
    payload,
  )
  return response.data
}

export async function archiveUniversitySetupEnrollment(enrollmentId: number): Promise<void> {
  await apiClient.delete(`/api/v1/university-admin/university-setup/enrollments/${enrollmentId}`)
}

export async function restoreUniversitySetupEnrollment(
  enrollmentId: number,
): Promise<UniversitySetupEnrollment> {
  const response = await apiClient.post<UniversitySetupEnrollment>(
    `/api/v1/university-admin/university-setup/enrollments/${enrollmentId}/restore`,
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

export async function discardUniversitySetupEnrollmentImportSession(
  sessionId: number,
): Promise<UniversitySetupImportDiscardResponse> {
  const response = await apiClient.delete<UniversitySetupImportDiscardResponse>(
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

export function downloadEnrollmentImportTemplate(): void {
  const link = document.createElement('a')
  link.href = '/university-setup/import-templates/enrollments_template.csv'
  link.download = 'enrollments_template.csv'
  document.body.append(link)
  link.click()
  link.remove()
}
