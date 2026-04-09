import { apiClient } from '@/api/client'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'

export type HistoricalEvaluationArchive = {
  id: number
  sourceKind: 'imported_file' | 'auto_archived_submission'
  sourceLabel: string
  educationLevel: 'basic_ed' | 'senior_high' | 'college'
  scopeLevel: 'period' | 'semester' | 'academic_year'
  academicYearLabel: string
  semesterLabel: string | null
  assessmentPeriodLabel: string | null
  templateId: number
  templateVersionId: number | null
  templateVersionNumber: number
  templateNameSnapshot: string
  sourcePeriodId: number | null
  createdByUserId: number | null
  rowCount: number
  warningCount: number
  errorCount: number
  analysisStatus: 'stored' | 'analyzing' | 'analyzed' | 'failed'
  linkageStatus: 'unlinked' | 'partially_linked' | 'fully_linked'
  unmatchedStudentCount: number
  unmatchedFacultyCount: number
  unmatchedSubjectOfferingCount: number
  availableResultScopes: Array<{
    scopeId: number
    scopeLevel: 'period' | 'semester' | 'academic_year'
    scopeLabel: string
  }>
  createdAt: string
  downloadAvailable: boolean
}

export type HistoricalEvaluationArchivesResponse = {
  archives: HistoricalEvaluationArchive[]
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
  educationLevel: 'basic_ed' | 'senior_high' | 'college'
  scopeLevel?: 'period' | 'semester' | 'academic_year'
  academicYearLabel: string
  semesterLabel?: string
  assessmentPeriodLabel?: string
  templateId: number
  templateVersionNumber: number
}

export type HistoricalEvaluationsImportApplyPayload = HistoricalEvaluationsImportAnalyzeMetadata & {
  rows: HistoricalEvaluationsImportRow[]
}

export type HistoricalEvaluationsImportApplyResponse = {
  archiveId: number
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  recordsCreated: number
  sectionsCreated: number
  analysisStatus: 'stored' | 'analyzing' | 'analyzed' | 'failed'
}

export async function listHistoricalEvaluationArchives(): Promise<HistoricalEvaluationArchivesResponse> {
  const response = await apiClient.get<HistoricalEvaluationArchivesResponse>(
    '/api/v1/university-admin/university-setup/historical-evaluations/archives',
  )
  return response.data
}

export async function analyzeHistoricalEvaluationsImport(
  metadata: HistoricalEvaluationsImportAnalyzeMetadata,
  file: File,
): Promise<HistoricalEvaluationsImportAnalyzeResponse> {
  const formData = new FormData()
  formData.append('source_label', metadata.sourceLabel)
  formData.append('education_level', metadata.educationLevel)
  formData.append('academic_year_label', metadata.academicYearLabel)
  if (metadata.scopeLevel) {
    formData.append('scope_level', metadata.scopeLevel)
  }
  if (metadata.semesterLabel) {
    formData.append('semester_label', metadata.semesterLabel)
  }
  if (metadata.assessmentPeriodLabel) {
    formData.append('assessment_period_label', metadata.assessmentPeriodLabel)
  }
  formData.append('template_id', String(metadata.templateId))
  formData.append('template_version_number', String(metadata.templateVersionNumber))
  formData.append('file', file)

  const response = await apiClient.post<HistoricalEvaluationsImportAnalyzeResponse>(
    '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data
}

export async function applyHistoricalEvaluationsImport(
  payload: HistoricalEvaluationsImportApplyPayload,
): Promise<HistoricalEvaluationsImportApplyResponse> {
  const response = await apiClient.post<HistoricalEvaluationsImportApplyResponse>(
    '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
    payload,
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
