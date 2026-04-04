import { apiClient } from '@/api/client'

export type UniversitySetupUser = {
  id: number
  schoolId: string
  username: string
  firstName: string
  lastName: string
  role: string
  departmentId: number | null
  departmentName: string | null
  programId: number | null
  programName: string | null
  status: string
}

export type UniversitySetupUserRoleOption = {
  id: number
  name: string
  label: string
}

export type UniversitySetupUserDepartmentOption = {
  id: number
  name: string
  shortName: string | null
}

export type UniversitySetupUserProgramOption = {
  id: number
  departmentId: number
  name: string
  programCode: string
}

export type UniversitySetupUsersResponse = {
  users: UniversitySetupUser[]
  meta: {
    roles: UniversitySetupUserRoleOption[]
    departments: UniversitySetupUserDepartmentOption[]
    programs: UniversitySetupUserProgramOption[]
  }
}

export type UniversitySetupUserPayload = {
  schoolId: string
  role: string
  departmentId: number
  programId?: number | null
  firstName: string
  lastName: string
}

export async function listUniversitySetupUsers(): Promise<UniversitySetupUsersResponse> {
  const response = await apiClient.get<UniversitySetupUsersResponse>(
    '/api/v1/university-admin/university-setup/users',
  )
  return response.data
}

export async function createUniversitySetupUser(
  payload: UniversitySetupUserPayload,
): Promise<UniversitySetupUser> {
  const response = await apiClient.post<UniversitySetupUser>(
    '/api/v1/university-admin/university-setup/users',
    payload,
  )
  return response.data
}

export async function updateUniversitySetupUser(
  userId: number,
  payload: UniversitySetupUserPayload,
): Promise<UniversitySetupUser> {
  const response = await apiClient.patch<UniversitySetupUser>(
    `/api/v1/university-admin/university-setup/users/${userId}`,
    payload,
  )
  return response.data
}

export async function softDeleteUniversitySetupUser(userId: number): Promise<void> {
  await apiClient.delete(`/api/v1/university-admin/university-setup/users/${userId}`)
}
