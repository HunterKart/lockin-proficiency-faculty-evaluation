import { apiClient } from '@/api/client'

export type UniversitySetupSubjectOffering = {
  id: number
  edpCode: string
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
}

export type UniversitySetupSubjectOfferingsImportRow = {
  rowNumber: number
  academicYearLabel: string
  semester: string
  modality: string
  edpCode: string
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

export type UniversitySetupSubjectOfferingsImportAnalyzeResponse = {
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  globalErrors: string[]
  rows: UniversitySetupSubjectOfferingsImportRowPreview[]
  duplicateMatches: UniversitySetupSubjectOfferingsImportDuplicateMatch[]
}

export type UniversitySetupSubjectOfferingsImportApplyPayload = {
  duplicateMode: 'replace' | 'skip'
  rows: UniversitySetupSubjectOfferingsImportRow[]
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

export async function listUniversitySetupSubjectOfferings(): Promise<UniversitySetupSubjectOfferingsResponse> {
  const response = await apiClient.get<UniversitySetupSubjectOfferingsResponse>(
    '/api/v1/university-admin/university-setup/subject-offerings',
  )
  return response.data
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
): Promise<UniversitySetupSubjectOfferingsImportAnalyzeResponse> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await apiClient.post<UniversitySetupSubjectOfferingsImportAnalyzeResponse>(
    '/api/v1/university-admin/university-setup/subject-offerings/import/analyze',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data
}

export async function applyUniversitySetupSubjectOfferingsImport(
  payload: UniversitySetupSubjectOfferingsImportApplyPayload,
): Promise<UniversitySetupSubjectOfferingsImportApplyResponse> {
  const response = await apiClient.post<UniversitySetupSubjectOfferingsImportApplyResponse>(
    '/api/v1/university-admin/university-setup/subject-offerings/import/apply',
    payload,
  )
  return response.data
}

export function downloadSubjectOfferingsTemplate(): void {
  const content = [
    'academic_year_label,semester,modality,edp_code,subject_code,faculty_school_id,subject_type,days,start_time,end_time,room',
    '2025-2026,1st Semester,Face-to-Face,16,CHEM101,20240021,Standard,MWF,08:00,09:00,RM-201',
    '2025-2026,1st Semester,Hybrid,452,HRM35,20240031,Lab,TTh,13:00,15:00,HRM-LAB',
    '2025-2026,2nd Semester,Online,108,MATH101,20240045,Elective,MW,10:00,11:30,ONLINE',
  ].join('\n')
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'subject_offerings_template.csv'
  document.body.append(link)
  link.click()
  link.remove()
  window.URL.revokeObjectURL(url)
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
  await apiClient.delete(`/api/v1/university-admin/university-setup/subject-offerings/${offeringId}`)
}
