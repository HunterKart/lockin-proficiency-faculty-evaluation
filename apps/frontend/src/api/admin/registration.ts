import { apiClient } from '@/api/client'

export type RegistrationStatus = 'submitted' | 'in_review' | 'approved' | 'rejected'
export type RegistrationQueryStatus = 'submitted' | 'in_review' | 'completed' | 'all'

export interface RegistrationListItem {
  id: number
  universityName: string
  acronym: string
  status: RegistrationStatus
  requestedAt: string | null
  decisionAt: string | null
  claimedBy: { id: number; fullName: string } | null
  registrant?: {
    fullName: string
    jobTitle: string
    email: string
    phone: string | null
  }
}

export interface RegistrationAttachment {
  id: number
  originalFilename: string
  mimeType: string
  fileSize: number
  downloadUrl: string | null
}

export interface RegistrationDetail {
  id: number
  status: RegistrationStatus
  registrant: {
    firstName: string
    lastName: string
    jobTitle: string
    email: string
    phone: string | null
  }
  university: {
    name: string
    acronym: string
    website: string
    street: string
    city: string
    country: string
    postalCode: string | null
  }
  claim: {
    status: 'unclaimed' | 'active' | 'expired'
    claimedBy: { id: number; fullName: string } | null
    claimStartedAt: string | null
    lastHeartbeatAt: string | null
  }
  decision: {
    outcome: 'approved' | 'rejected' | null
    code: string | null
    note: string | null
    decidedBy: { id: number; fullName: string } | null
    decidedAt: string | null
  }
  attachments: RegistrationAttachment[]
  resubmission: {
    parentRequestId: number | null
    latestChildRequestId: number | null
    sequence: number
  }
}

export interface ListRegistrationRequestsParams {
  status?: RegistrationQueryStatus
  decision?: 'approved' | 'rejected'
  search?: string
  page?: number
  pageSize?: number
  requestedBetween?: [string?, string?]
  decidedBetween?: [string?, string?]
}

export interface RegistrationListResponse {
  items: RegistrationListItem[]
  page: number
  pageSize: number
  total: number
}

export async function listRegistrationRequests(
  params: ListRegistrationRequestsParams = {},
): Promise<RegistrationListResponse> {
  const response = await apiClient.get<RegistrationListResponse>('/api/v1/super-admin/requests', {
    params,
  })
  return response.data
}

export async function getRegistrationRequestDetail(id: number): Promise<RegistrationDetail> {
  const response = await apiClient.get<RegistrationDetail>(`/api/v1/super-admin/requests/${id}`)
  return response.data
}

export async function claimRegistrationRequest(id: number): Promise<{ claimExpiresAt: string }> {
  const response = await apiClient.post<{ claimExpiresAt: string }>(
    `/api/v1/super-admin/requests/${id}/claim`,
  )
  return response.data
}

export async function heartbeatRegistrationRequest(id: number): Promise<void> {
  await apiClient.post(`/api/v1/super-admin/requests/${id}/claim/heartbeat`)
}

export async function unclaimRegistrationRequest(id: number): Promise<void> {
  await apiClient.post(`/api/v1/super-admin/requests/${id}/unclaim`)
}

export async function approveRegistrationRequest(
  id: number,
  payload: { reasonCode: string; customNote?: string | null },
): Promise<{
  universityId: number
  firstAdminUserId: number
  activationExpiresAt: string
}> {
  const response = await apiClient.post(`/api/v1/super-admin/requests/${id}/approve`, payload)
  return response.data
}

export async function rejectRegistrationRequest(
  id: number,
  payload: { reasonCode: string; customNote?: string | null },
): Promise<{ status: RegistrationStatus }> {
  const response = await apiClient.post(`/api/v1/super-admin/requests/${id}/reject`, payload)
  return response.data
}

export interface SuperAdminNotification {
  id: number
  actionType: string
  content: string
  status: 'unread' | 'read' | 'archived'
  createdAt: string | null
}

export interface NotificationsResponse {
  unreadCount: number
  items: SuperAdminNotification[]
}

export async function fetchSuperAdminNotifications(limit = 20): Promise<NotificationsResponse> {
  const response = await apiClient.get<NotificationsResponse>('/api/v1/super-admin/notifications', {
    params: { limit },
  })
  return response.data
}

export async function acknowledgeNotification(id: number): Promise<void> {
  await apiClient.post(`/api/v1/super-admin/notifications/${id}/acknowledge`)
}
