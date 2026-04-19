import { apiClient } from '@/api/client'
import type {
  UniversitySetupImportDiscardResponse,
  UniversitySetupPagination,
} from '@/api/university-admin/university-setup-imports'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'

export type HistoricalEvaluationArchiveGroup = {
  academicYearLabel: string
  semesterLabel: string
  archiveCount: number
  rowCount: number
  warningCount: number
  errorCount: number
  latestCreatedAt: string
  majorDepartmentLabels: string[]
  importModes: Array<'students_only' | 'separate' | 'shared'>
  evaluatorSources: Array<'student' | 'department_head'>
  templateNames: string[]
  downloadAvailable: boolean
}

export type HistoricalEvaluationArchiveGroupsResponse = {
  groups: HistoricalEvaluationArchiveGroup[]
  academicYearOptions: string[]
  semesterOptions: string[]
  pagination: UniversitySetupPagination
}

export type HistoricalEvaluationSectionInput = {
  sectionNumber: number
  ratingValuesCsv: string
  sectionScore: number | null
}

export type HistoricalEvaluationOpenResponseInput = {
  responseOrder: number
  responseText: string | null
}

export type HistoricalEvaluationsImportRow = {
  rowNumber: number
  studentSchoolId: string | null
  studentLastName: string
  studentFirstName: string
  subjectOfferingEdpCode: string | null
  subjectTitle: string
  subjectSubType: string | null
  facultySchoolId: string | null
  facultyLastName: string
  facultyFirstName: string
  majorDepartmentLabel: string
  departmentLabel: string | null
  programLabel: string | null
  classSectionLabel: string | null
  activeTermLabel: string | null
  registeredOn: string
  sections: HistoricalEvaluationSectionInput[]
  openResponses: HistoricalEvaluationOpenResponseInput[]
}

export type HistoricalEvaluationsImportRowPreview = HistoricalEvaluationsImportRow & {
  status: 'valid' | 'warning' | 'error'
  messages: string[]
  matchedStudentId: number | null
  matchedFacultyId: number | null
  matchedSubjectOfferingId: number | null
  resolvedMajorDepartmentLabel: string | null
  resolvedDepartmentLabel: string | null
  majorDepartmentResolutionStatus: 'provided' | 'confirmed' | 'unresolved'
  departmentResolutionStatus: 'provided' | 'confirmed' | 'unresolved'
  suggestedMajorDepartmentId: number | null
  suggestedMajorDepartmentLabel: string | null
  suggestedDepartmentId: number | null
  suggestedDepartmentLabel: string | null
}

export type HistoricalEvaluationsImportDuplicateCandidate = {
  rowNumber: number
  matchingRowNumbers: number[]
  studentSchoolId: string | null
  subjectOfferingEdpCode: string | null
  registeredOn: string
}

export type HistoricalEvaluationsImportAnalyzeResponse = {
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  globalErrors: string[]
  rows: HistoricalEvaluationsImportRowPreview[]
  duplicateCandidates: HistoricalEvaluationsImportDuplicateCandidate[]
}

export type HistoricalEvaluationsImportAnalyzeMetadata = {
  sourceLabel: string
  academicYearLabel: string
  semesterLabel: string
  majorDepartmentId: number
  groupId?: string | null
  importMode: 'students_only' | 'separate' | 'shared'
  evaluatorSource: 'student' | 'department_head'
  templateId: number
  templateVersionNumber: number
}

export type HistoricalTaxonomyMappingInput = {
  labelType: 'major_department' | 'department' | 'program'
  sourceLabel: string
  targetId: number | null
}

export type HistoricalTaxonomyMappingOption = {
  id: number
  label: string
}

export type HistoricalTaxonomyMappingSummary = {
  labelType: 'major_department' | 'department' | 'program'
  sourceLabel: string
  matchedId: number | null
  matchedLabel: string | null
  options: HistoricalTaxonomyMappingOption[]
  matchedAutomatically: boolean
}

export type HistoricalImportRowResolutionInput = {
  rowNumber: number
  departmentTargetId: number | null
  majorDepartmentTargetId: number | null
}

export type HistoricalPotentialDuplicateMode = 'keep' | 'skip_later'

export type HistoricalEvaluationsImportApplyPayload = {
  sessionId: number
  duplicateWarningsAcknowledged: boolean
  potentialDuplicateMode?: HistoricalPotentialDuplicateMode | null
  taxonomyMappings?: HistoricalTaxonomyMappingInput[]
  rowResolutions?: HistoricalImportRowResolutionInput[]
}

export type HistoricalEvaluationsImportRevalidatePayload = {
  sessionId: number
  potentialDuplicateMode?: HistoricalPotentialDuplicateMode | null
  taxonomyMappings?: HistoricalTaxonomyMappingInput[]
  rowResolutions?: HistoricalImportRowResolutionInput[]
}

export type HistoricalEvaluationsImportApplyResponse = {
  archiveId: number
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  recordsCreated: number
  sectionsCreated: number
}

export type HistoricalEvaluationsImportSessionStatus =
  | 'analysis_queued'
  | 'analyzing'
  | 'ready_for_apply'
  | 'analysis_failed'
  | 'apply_queued'
  | 'applying'
  | 'apply_failed'
  | 'completed'
  | 'expired'

export type HistoricalEvaluationsImportSession = {
  sessionId: number
  status: HistoricalEvaluationsImportSessionStatus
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
  sourceLabel: string
  academicYearLabel: string
  semesterLabel: string
  majorDepartmentId: number
  majorDepartmentLabel: string
  groupId: string | null
  importMode: 'students_only' | 'separate' | 'shared'
  evaluatorSource: 'student' | 'department_head'
  templateId: number
  templateVersionNumber: number
  taxonomyMappings: HistoricalTaxonomyMappingSummary[]
  rowResolutions: HistoricalImportRowResolutionInput[]
  departmentResolutionOptions: HistoricalTaxonomyMappingOption[]
  majorDepartmentResolutionOptions: HistoricalTaxonomyMappingOption[]
  duplicateCandidates: HistoricalEvaluationsImportDuplicateCandidate[]
  potentialDuplicateMode: HistoricalPotentialDuplicateMode | null
  result: HistoricalEvaluationsImportApplyResponse | null
}

export type HistoricalEvaluationsImportSessionLookupResponse = {
  session: HistoricalEvaluationsImportSession | null
}

export type HistoricalEvaluationsImportRowsResponse = {
  rows: HistoricalEvaluationsImportRowPreview[]
  pagination: {
    page: number
    pageSize: number
    totalItems: number
    totalPages: number
  }
}

export async function listHistoricalEvaluationArchives(params?: {
  q?: string
  academicYear?: string
  semester?: string
  page?: number
  pageSize?: number
}): Promise<HistoricalEvaluationArchiveGroupsResponse> {
  const response = await apiClient.get<HistoricalEvaluationArchiveGroupsResponse>(
    '/api/v1/university-admin/university-setup/historical-evaluations/archives',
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

export async function analyzeHistoricalEvaluationsImport(
  metadata: HistoricalEvaluationsImportAnalyzeMetadata,
  file: File,
): Promise<HistoricalEvaluationsImportSession> {
  const formData = new FormData()
  formData.append('source_label', metadata.sourceLabel)
  formData.append('academic_year_label', metadata.academicYearLabel)
  formData.append('semester_label', metadata.semesterLabel)
  formData.append('major_department_id', String(metadata.majorDepartmentId))
  if (metadata.groupId && metadata.groupId.trim().length > 0) {
    formData.append('group_id', metadata.groupId)
  }
  formData.append('import_mode', metadata.importMode)
  formData.append('evaluator_source', metadata.evaluatorSource)
  formData.append('template_id', String(metadata.templateId))
  formData.append('template_version_number', String(metadata.templateVersionNumber))
  formData.append('file', file)

  const response = await apiClient.post<HistoricalEvaluationsImportSession>(
    '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data
}

export async function applyHistoricalEvaluationsImport(
  payload: HistoricalEvaluationsImportApplyPayload,
): Promise<HistoricalEvaluationsImportSession> {
  const response = await apiClient.post<HistoricalEvaluationsImportSession>(
    '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
    {
      sessionId: payload.sessionId,
      duplicateWarningsAcknowledged: payload.duplicateWarningsAcknowledged,
      potentialDuplicateMode: payload.potentialDuplicateMode ?? null,
      taxonomyMappings: payload.taxonomyMappings ?? [],
      rowResolutions: payload.rowResolutions ?? [],
    },
  )
  return response.data
}

export async function revalidateHistoricalEvaluationsImport(
  payload: HistoricalEvaluationsImportRevalidatePayload,
): Promise<HistoricalEvaluationsImportSession> {
  const response = await apiClient.post<HistoricalEvaluationsImportSession>(
    '/api/v1/university-admin/university-setup/historical-evaluations/import/revalidate',
    {
      sessionId: payload.sessionId,
      potentialDuplicateMode: payload.potentialDuplicateMode ?? null,
      taxonomyMappings: payload.taxonomyMappings ?? [],
      rowResolutions: payload.rowResolutions ?? [],
    },
  )
  return response.data
}

export async function getActiveHistoricalEvaluationsImportSession(): Promise<HistoricalEvaluationsImportSession | null> {
  const response = await apiClient.get<HistoricalEvaluationsImportSessionLookupResponse>(
    '/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/active',
  )
  return response.data.session
}

export async function getHistoricalEvaluationsImportSession(
  sessionId: number,
): Promise<HistoricalEvaluationsImportSession> {
  const response = await apiClient.get<HistoricalEvaluationsImportSession>(
    `/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/${sessionId}`,
  )
  return response.data
}

export async function discardHistoricalEvaluationsImportSession(
  sessionId: number,
): Promise<UniversitySetupImportDiscardResponse> {
  const response = await apiClient.delete<UniversitySetupImportDiscardResponse>(
    `/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/${sessionId}`,
  )
  return response.data
}

export async function listHistoricalEvaluationsImportRows(params: {
  sessionId: number
  page: number
  pageSize: number
  status: 'all' | 'valid' | 'warning' | 'error' | 'issue'
}): Promise<HistoricalEvaluationsImportRowsResponse> {
  const response = await apiClient.get<HistoricalEvaluationsImportRowsResponse>(
    `/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/${params.sessionId}/rows`,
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

export async function downloadHistoricalEvaluationArchive(archiveId: number): Promise<void> {
  const response = await apiClient.get<Blob>(
    `/api/v1/university-admin/university-setup/historical-evaluations/archives/${archiveId}/download`,
    { responseType: 'blob' },
  )
  const disposition = response.headers['content-disposition']
  const match = disposition?.match(/filename="?([^"]+)"?/)
  const filename = match?.[1] ?? 'historical-evaluations-export.csv'
  triggerBlobDownload(response.data, filename)
}

export async function downloadHistoricalEvaluationArchiveGroup(params: {
  academicYear: string
  semester: string
}): Promise<void> {
  const response = await apiClient.get<Blob>(
    '/api/v1/university-admin/university-setup/historical-evaluations/archive-groups/download',
    {
      params: {
        academicYear: params.academicYear,
        semester: params.semester,
      },
      responseType: 'blob',
    },
  )
  const disposition = response.headers['content-disposition']
  const match = disposition?.match(/filename="?([^"]+)"?/)
  const filename = match?.[1] ?? 'historical-evaluations-export.zip'
  triggerBlobDownload(response.data, filename)
}

export async function downloadHistoricalEvaluationsImportTemplate(params: {
  templateId: number
  templateVersionNumber: number
}): Promise<void> {
  const response = await apiClient.get<Blob>(
    '/api/v1/university-admin/university-setup/historical-evaluations/import-template',
    {
      params: {
        template_id: params.templateId,
        template_version_number: params.templateVersionNumber,
      },
      responseType: 'blob',
    },
  )
  const disposition = response.headers['content-disposition']
  const match = disposition?.match(/filename="?([^"]+)"?/)
  const filename = match?.[1] ?? 'historical-evaluations-import-template.csv'
  triggerBlobDownload(response.data, filename)
}
