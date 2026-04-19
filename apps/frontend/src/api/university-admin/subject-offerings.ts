import { apiClient } from '@/api/client'
import type { UniversitySetupTermScopeMeta } from '@/api/university-admin/term-scope'
import type {
  UniversitySetupImportDiscardResponse,
  UniversitySetupImportStatus,
  UniversitySetupPagination,
} from '@/api/university-admin/university-setup-imports'

export type UniversitySetupSubjectOffering = {
  id: number
  edpCode: string
  historicalEdpCode?: string | null
  subjectId: number
  courseCode: string
  descriptiveTitle: string | null
  days: string | null
  startTime: string | null
  endTime: string | null
  room: string | null
  subjectType: string
  facultyId: number
  instructorName: string
  schoolTermId: number
  academicTermLabel: string
  modalityId: number | null
  modalityLabel: string | null
}

export type UniversitySetupSubjectOfferingSubjectOption = {
  id: number
  courseCode: string
  descriptiveTitle: string | null
}

export type UniversitySetupSubjectOfferingFacultyOption = {
  id: number
  fullName: string
}

export type UniversitySetupSubjectOfferingsResponse = {
  offerings: UniversitySetupSubjectOffering[]
  subjects: UniversitySetupSubjectOfferingSubjectOption[]
  faculty: UniversitySetupSubjectOfferingFacultyOption[]
  pagination: UniversitySetupPagination
  scopeMeta: UniversitySetupTermScopeMeta
}

export type UniversitySetupSubjectOfferingSubjectOptionsResponse = {
  subjects: UniversitySetupSubjectOfferingSubjectOption[]
}

export type UniversitySetupSubjectOfferingFacultyOptionsResponse = {
  faculty: UniversitySetupSubjectOfferingFacultyOption[]
}

export type UniversitySetupSubjectOfferingsImportRow = {
  rowNumber: number
  academicYearLabel: string
  semester: string
  modality: string
  edpCode: string
  historicalEdpCode?: string | null
  subjectCode: string
  facultySchoolId: string
  subjectType: string
  days: string
  startTime: string
  endTime: string
  room: string
}

export type UniversitySetupSubjectOfferingsImportRowPreview =
  UniversitySetupSubjectOfferingsImportRow & {
    status: 'valid' | 'warning' | 'error'
    messages: string[]
    courseCode: string | null
    descriptiveTitle: string | null
    instructorName: string | null
    academicTermLabel: string | null
  }

export type UniversitySetupSubjectOfferingsImportDuplicateMatch = {
  rowNumber: number
  edpCode: string
  existingId: number
  existingCourseCode: string
  existingAcademicTermLabel: string
}

export type UniversitySetupSubjectOfferingsImportInstructorConflict = {
  rowNumber: number
  facultySchoolId: string
  existingId: number
  existingSchoolId: string
  existingFullName: string
}

export type UniversitySetupSubjectOfferingsImportApplyPayload = {
  sessionId: number
  duplicateMode: 'replace' | 'skip'
  instructorConflictMode: 'use_existing' | 'skip_affected'
}

export type UniversitySetupSubjectOfferingsImportApplyResponse = {
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  offeringsCreated: number
  offeringsUpdated: number
  offeringsSkipped: number
}

export type UniversitySetupSubjectOfferingsImportSession = {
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
  duplicateMatches: UniversitySetupSubjectOfferingsImportDuplicateMatch[]
  instructorConflicts: UniversitySetupSubjectOfferingsImportInstructorConflict[]
  result: UniversitySetupSubjectOfferingsImportApplyResponse | null
}

export type UniversitySetupSubjectOfferingsImportSessionLookupResponse = {
  session: UniversitySetupSubjectOfferingsImportSession | null
}

export type UniversitySetupSubjectOfferingsImportRowsResponse = {
  rows: UniversitySetupSubjectOfferingsImportRowPreview[]
  pagination: UniversitySetupPagination
}

export type UniversitySetupSubjectOfferingPayload = {
  edpCode: string
  subjectId: number
  facultyId: number
  schoolTermId: number
  modalityId: number
  subjectType: string
  days: string
  startTime: string
  endTime: string
  room: string
}

export async function listUniversitySetupSubjectOfferings(params?: {
  q?: string
  subjectId?: number | null
  facultyId?: number | null
  schoolTermId?: number | null
  currentOnly?: boolean
  includeOptions?: boolean
  includeRecords?: boolean
  page?: number
  pageSize?: number
}): Promise<UniversitySetupSubjectOfferingsResponse> {
  const response = await apiClient.get<UniversitySetupSubjectOfferingsResponse>(
    '/api/v1/university-admin/university-setup/subject-offerings',
    {
      params: {
        q: params?.q ?? '',
        subjectId: params?.subjectId ?? undefined,
        facultyId: params?.facultyId ?? undefined,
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

export async function listUniversitySetupSubjectOfferingSubjectOptions(params?: {
  q?: string
  limit?: number
}): Promise<UniversitySetupSubjectOfferingSubjectOption[]> {
  const response = await apiClient.get<UniversitySetupSubjectOfferingSubjectOptionsResponse>(
    '/api/v1/university-admin/university-setup/subject-offerings/subject-options',
    {
      params: {
        q: params?.q ?? '',
        limit: params?.limit ?? 25,
      },
    },
  )
  return response.data.subjects
}

export async function listUniversitySetupSubjectOfferingFacultyOptions(params?: {
  q?: string
  limit?: number
}): Promise<UniversitySetupSubjectOfferingFacultyOption[]> {
  const response = await apiClient.get<UniversitySetupSubjectOfferingFacultyOptionsResponse>(
    '/api/v1/university-admin/university-setup/subject-offerings/faculty-options',
    {
      params: {
        q: params?.q ?? '',
        limit: params?.limit ?? 25,
      },
    },
  )
  return response.data.faculty
}

export async function createUniversitySetupSubjectOffering(
  payload: UniversitySetupSubjectOfferingPayload,
): Promise<UniversitySetupSubjectOffering> {
  const response = await apiClient.post<UniversitySetupSubjectOffering>(
    '/api/v1/university-admin/university-setup/subject-offerings',
    payload,
  )
  return response.data
}

export async function analyzeUniversitySetupSubjectOfferingsImport(
  file: File,
): Promise<UniversitySetupSubjectOfferingsImportSession> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await apiClient.post<UniversitySetupSubjectOfferingsImportSession>(
    '/api/v1/university-admin/university-setup/subject-offerings/import/analyze',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data
}

export async function applyUniversitySetupSubjectOfferingsImport(
  payload: UniversitySetupSubjectOfferingsImportApplyPayload,
): Promise<UniversitySetupSubjectOfferingsImportSession> {
  const response = await apiClient.post<UniversitySetupSubjectOfferingsImportSession>(
    '/api/v1/university-admin/university-setup/subject-offerings/import/apply',
    payload,
  )
  return response.data
}

export async function getActiveUniversitySetupSubjectOfferingsImportSession(): Promise<UniversitySetupSubjectOfferingsImportSession | null> {
  const response = await apiClient.get<UniversitySetupSubjectOfferingsImportSessionLookupResponse>(
    '/api/v1/university-admin/university-setup/subject-offerings/import/sessions/active',
  )
  return response.data.session
}

export async function getUniversitySetupSubjectOfferingsImportSession(
  sessionId: number,
): Promise<UniversitySetupSubjectOfferingsImportSession> {
  const response = await apiClient.get<UniversitySetupSubjectOfferingsImportSession>(
    `/api/v1/university-admin/university-setup/subject-offerings/import/sessions/${sessionId}`,
  )
  return response.data
}

export async function discardUniversitySetupSubjectOfferingsImportSession(
  sessionId: number,
): Promise<UniversitySetupImportDiscardResponse> {
  const response = await apiClient.delete<UniversitySetupImportDiscardResponse>(
    `/api/v1/university-admin/university-setup/subject-offerings/import/sessions/${sessionId}`,
  )
  return response.data
}

export async function listUniversitySetupSubjectOfferingsImportRows(params: {
  sessionId: number
  page: number
  pageSize: number
  status: 'all' | 'valid' | 'warning' | 'error' | 'issue'
}): Promise<UniversitySetupSubjectOfferingsImportRowsResponse> {
  const response = await apiClient.get<UniversitySetupSubjectOfferingsImportRowsResponse>(
    `/api/v1/university-admin/university-setup/subject-offerings/import/sessions/${params.sessionId}/rows`,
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

export function downloadSubjectOfferingsTemplate(): void {
  const link = document.createElement('a')
  link.href = '/university-setup/import-templates/subject_offerings_template.csv'
  link.download = 'subject_offerings_template.csv'
  document.body.append(link)
  link.click()
  link.remove()
}

export async function updateUniversitySetupSubjectOffering(
  offeringId: number,
  payload: UniversitySetupSubjectOfferingPayload,
): Promise<UniversitySetupSubjectOffering> {
  const response = await apiClient.patch<UniversitySetupSubjectOffering>(
    `/api/v1/university-admin/university-setup/subject-offerings/${offeringId}`,
    payload,
  )
  return response.data
}

export async function deleteUniversitySetupSubjectOffering(offeringId: number): Promise<void> {
  await apiClient.delete(
    `/api/v1/university-admin/university-setup/subject-offerings/${offeringId}`,
  )
}
