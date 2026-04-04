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
