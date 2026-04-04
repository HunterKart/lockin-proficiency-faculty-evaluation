import { apiClient } from '@/api/client'

export type UniversitySetupSubject = {
  id: number
  courseCode: string
  descriptiveTitle: string | null
}

export type UniversitySetupSubjectsResponse = {
  subjects: UniversitySetupSubject[]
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
