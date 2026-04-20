import { apiClient } from '@/api/client'
import type { NotificationItem, NotificationListResponse } from '@/api/notifications'

export type RegistrationStatus =
  | 'pending_review'
  | 'pending_contract'
  | 'approved'
  | 'rejected'
  | 'archived'
export type RegistrationQueryStatus = RegistrationStatus | 'all' | 'in_review'
export type RegistrationClaimStatus = 'unclaimed' | 'active' | 'expired'

export interface RegistrationClaimSummary {
  status: RegistrationClaimStatus
  claimedBy: { id: number; fullName: string } | null
  claimStartedAt: string | null
  lastHeartbeatAt: string | null
  expiresAt: string | null
  isOwnedByRequester: boolean
}

export interface RegistrationListItem {
  id: number
  universityName: string
  acronym: string
  status: RegistrationStatus
  submittedAt: string | null
  decisionAt: string | null
  claim: RegistrationClaimSummary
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

export interface RegistrationAttachmentDownloadResult {
  blob: Blob
  filename: string
}

export interface RegistrationDetail {
  id: number
  status: RegistrationStatus
  submittedAt: string
  claim: RegistrationClaimSummary
  registrant: {
    firstName: string
    lastName: string
    jobTitle: string
    email: string
    phone: string | null
    schoolId: string | null
    username: string | null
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

export interface BulkArchiveRegistrationRequestsResponse {
  archived: number[]
  skipped: Array<{ id: number; reason: string }>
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

function resolveFilename(disposition: string | undefined, fallback: string): string {
  if (!disposition) return fallback
  const match = disposition.match(/filename="?([^";]+)"?/i)
  return match?.[1] ?? fallback
}

export async function downloadRegistrationAttachment(
  downloadUrl: string,
  fallbackFilename: string,
): Promise<RegistrationAttachmentDownloadResult> {
  const response = await apiClient.get(downloadUrl, {
    responseType: 'blob',
  })
  const filename = resolveFilename(response.headers['content-disposition'], fallbackFilename)
  return {
    blob: response.data,
    filename,
  }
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
  payload: { reasonCode: string; customNote?: string },
): Promise<{ status: RegistrationStatus; activationExpiresAt: string }> {
  const response = await apiClient.post(`/api/v1/super-admin/requests/${id}/approve`, payload)
  return response.data
}

export async function rejectRegistrationRequest(
  id: number,
  payload: { reasonCode: string; customNote?: string },
): Promise<{ status: RegistrationStatus }> {
  const response = await apiClient.post(`/api/v1/super-admin/requests/${id}/reject`, payload)
  return response.data
}

export async function claimRegistrationRequest(
  id: number,
): Promise<{ status: RegistrationClaimStatus; claimExpiresAt: string | null }> {
  const response = await apiClient.post(`/api/v1/super-admin/requests/${id}/claim`)
  return response.data
}

export async function heartbeatRegistrationClaim(
  id: number,
): Promise<{ status: RegistrationClaimStatus; claimExpiresAt: string | null }> {
  const response = await apiClient.post(`/api/v1/super-admin/requests/${id}/claim/heartbeat`)
  return response.data
}

export async function unclaimRegistrationRequest(
  id: number,
): Promise<{ status: RegistrationClaimStatus; claimExpiresAt: string | null }> {
  const response = await apiClient.post(`/api/v1/super-admin/requests/${id}/unclaim`)
  return response.data
}

export async function resendRegistrationVerification(
  id: number,
): Promise<{ status: RegistrationStatus; activationExpiresAt: string }> {
  const response = await apiClient.post(`/api/v1/super-admin/requests/${id}/resend-verification`)
  return response.data
}

export async function bulkArchiveRegistrationRequests(
  requestIds: number[],
): Promise<BulkArchiveRegistrationRequestsResponse> {
  const response = await apiClient.post<BulkArchiveRegistrationRequestsResponse>(
    '/api/v1/super-admin/requests/archive/bulk',
    {
      requestIds,
    },
  )
  return response.data
}

export type SuperAdminNotification = NotificationItem
export type NotificationsResponse = NotificationListResponse

export async function fetchSuperAdminNotifications(limit = 20): Promise<NotificationsResponse> {
  const response = await apiClient.get<NotificationsResponse>('/api/v1/super-admin/notifications', {
    params: { limit },
  })
  return response.data
}

export async function acknowledgeNotification(id: number): Promise<void> {
  await apiClient.post(`/api/v1/super-admin/notifications/${id}/acknowledge`)
}

export async function acknowledgeAllSuperAdminNotifications(): Promise<void> {
  await apiClient.post('/api/v1/super-admin/notifications/acknowledge-all')
}
