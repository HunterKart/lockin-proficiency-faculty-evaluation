import { apiClient } from '@/api/client'

export type RegistrationStatus = 'pending_review' | 'pending_contract' | 'approved' | 'rejected'
export type RegistrationQueryStatus = RegistrationStatus | 'all'

export interface RegistrationListItem {
  id: number
  universityName: string
  acronym: string
  status: RegistrationStatus
  submittedAt: string | null
  decisionAt: string | null
  registrant: {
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
  submittedAt: string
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
    universityType: string
    street: string
    city: string
    province: string
    country: string
    postalCode: string | null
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
  statusHistory: Array<{
    action: string
    status: RegistrationStatus
    actor: { id: number; fullName: string } | null
    occurredAt: string
  }>
  approvalEmailSentAt: string | null
  activationCompletedAt: string | null
}

export interface ListRegistrationRequestsParams {
  status?: RegistrationQueryStatus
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

export async function moveRegistrationRequestToPendingContract(
  id: number,
): Promise<{ status: RegistrationStatus }> {
  const response = await apiClient.post<{ status: RegistrationStatus }>(
    `/api/v1/super-admin/requests/${id}/pending-contract`,
  )
  return response.data
}

export async function approveRegistrationRequest(
  id: number,
  payload: { moaConfirmed: boolean },
): Promise<{ status: RegistrationStatus; activationExpiresAt: string }> {
  const response = await apiClient.post(`/api/v1/super-admin/requests/${id}/approve`, payload)
  return response.data
}

export async function rejectRegistrationRequest(
  id: number,
  payload: { reason: string },
): Promise<{ status: RegistrationStatus }> {
  const response = await apiClient.post(`/api/v1/super-admin/requests/${id}/reject`, payload)
  return response.data
}

export async function resendRegistrationVerification(
  id: number,
): Promise<{ status: RegistrationStatus; activationExpiresAt: string }> {
  const response = await apiClient.post(`/api/v1/super-admin/requests/${id}/resend-verification`)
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
