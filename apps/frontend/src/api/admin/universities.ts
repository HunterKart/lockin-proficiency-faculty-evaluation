import { apiClient } from '@/api/client'

export type UniversityDirectoryStatus = 'active' | 'inactive'
export type UniversityAdminAccountStatus = 'active' | 'inactive' | 'unverified' | 'locked'

export interface UniversityDirectoryPrimaryAdmin {
  fullName: string
  email: string | null
}

export interface UniversityDirectoryListItem {
  id: number
  name: string
  acronym: string
  universityType: string | null
  onboardedAt: string | null
  status: UniversityDirectoryStatus
  primaryAdmin: UniversityDirectoryPrimaryAdmin
}

export interface UniversityDirectoryListResponse {
  items: UniversityDirectoryListItem[]
  page: number
  pageSize: number
  total: number
  summary: {
    total: number
    active: number
    inactive: number
  }
}

export interface UniversityAdminAccount {
  id: number
  fullName: string
  email: string | null
  status: UniversityAdminAccountStatus
}

export interface UniversityDirectoryDetail {
  university: {
    id: number
    name: string
    acronym: string
    universityType: string | null
    address: string
    phone: string | null
    website: string | null
    status: UniversityDirectoryStatus
    onboardedAt: string | null
    primaryAdmin: UniversityDirectoryPrimaryAdmin
  }
  adminAccounts: UniversityAdminAccount[]
  onboarding: {
    accountActivated: boolean
    hasUniversityAdmin: boolean
    hasDepartments: boolean
    hasNonAdminUsers: boolean
    complete: boolean
  }
}

export interface ListUniversityDirectoryParams {
  search?: string
  status?: 'all' | UniversityDirectoryStatus
  page?: number
  pageSize?: number
}

export interface UniversityAdminInvitationPayload {
  firstName: string
  lastName: string
  email: string
}

export interface BulkDeactivateUniversitiesResponse {
  updated: number[]
  skipped: Array<{ id: number; reason: string }>
}

async function postStatus(url: string): Promise<{ status: string }> {
  const response = await apiClient.post<{ status: string }>(url)
  return response.data
}

export async function listUniversityDirectory(
  params: ListUniversityDirectoryParams = {},
): Promise<UniversityDirectoryListResponse> {
  const response = await apiClient.get<UniversityDirectoryListResponse>(
    '/api/v1/super-admin/universities',
    {
      params,
    },
  )
  return response.data
}

export async function getUniversityDirectoryDetail(
  universityId: number,
): Promise<UniversityDirectoryDetail> {
  const response = await apiClient.get<UniversityDirectoryDetail>(
    `/api/v1/super-admin/universities/${universityId}`,
  )
  return response.data
}

export async function addUniversityAdmin(
  universityId: number,
  payload: UniversityAdminInvitationPayload,
): Promise<{ status: string }> {
  const response = await apiClient.post<{ status: string }>(
    `/api/v1/super-admin/universities/${universityId}/admin-accounts`,
    payload,
  )
  return response.data
}

export async function deactivateUniversityAdmin(
  universityId: number,
  adminUserId: number,
): Promise<{ status: string }> {
  return postStatus(
    `/api/v1/super-admin/universities/${universityId}/admin-accounts/${adminUserId}/deactivate`,
  )
}

export async function reactivateUniversityAdmin(
  universityId: number,
  adminUserId: number,
): Promise<{ status: string }> {
  return postStatus(
    `/api/v1/super-admin/universities/${universityId}/admin-accounts/${adminUserId}/reactivate`,
  )
}

export async function resendUniversityAdminVerification(
  universityId: number,
  adminUserId: number,
): Promise<{ status: string }> {
  return postStatus(
    `/api/v1/super-admin/universities/${universityId}/admin-accounts/${adminUserId}/resend-verification`,
  )
}

export async function deactivateUniversity(universityId: number): Promise<{ status: string }> {
  return postStatus(`/api/v1/super-admin/universities/${universityId}/deactivate`)
}

export async function reactivateUniversity(universityId: number): Promise<{ status: string }> {
  return postStatus(`/api/v1/super-admin/universities/${universityId}/reactivate`)
}

export async function bulkDeactivateUniversities(
  universityIds: number[],
): Promise<BulkDeactivateUniversitiesResponse> {
  const response = await apiClient.post<BulkDeactivateUniversitiesResponse>(
    '/api/v1/super-admin/universities/deactivate/bulk',
    {
      universityIds,
    },
  )
  return response.data
}
