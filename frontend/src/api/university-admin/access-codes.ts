import { apiClient } from '@/api/client'

export type AccessCodeRole = 'student' | 'faculty' | 'department_head'
export type AccessCodeStatus = 'active' | 'used' | 'expired' | 'revoked'
export type AccessCodeTab = 'operational' | 'active' | 'closed' | 'archived'

export type AccessCodeUserSummary = {
  id: number
  fullName: string
}

export type AccessCodeSummary = {
  totalGenerated: number
  active: number
  used: number
  expired: number
  revoked: number
}

export type AccessCodePagination = {
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
}

export type AccessCodeListItem = {
  id: number
  code: string
  role: AccessCodeRole
  status: AccessCodeStatus
  usesCurrent: number
  usesLimit: number | null
  expiresAt: string | null
  createdAt: string
  updatedAt: string | null
  archivedAt: string | null
  restoreUntil: string | null
  version: number
}

export type AccessCodeDetail = AccessCodeListItem & {
  createdBy: AccessCodeUserSummary | null
  updatedBy: AccessCodeUserSummary | null
}

export type AccessCodeListResponse = {
  summary: AccessCodeSummary
  data: AccessCodeListItem[]
  pagination: AccessCodePagination
}

export type AccessCodeAuditActorType = 'system' | 'admin' | 'user'
export type AccessCodeAuditAction =
  | 'ACCESS_CODE_CREATED'
  | 'ACCESS_CODE_UPDATED'
  | 'ACCESS_CODE_REVOKED'
  | 'ACCESS_CODE_ARCHIVED'
  | 'ACCESS_CODE_RESTORED'
  | 'ACCESS_CODE_REACTIVATED'
  | 'ACCESS_CODE_DELETED'
  | 'ACCESS_CODE_REDEEMED'
  | 'ACCESS_CODE_MAX_USAGE_REACHED'
  | 'ACCESS_CODE_EXPIRED'

export type AccessCodeAuditLogEntry = {
  id: number
  action: AccessCodeAuditAction
  title: string
  description: string
  timestamp: string
  actorType: AccessCodeAuditActorType
  actorUser: AccessCodeUserSummary | null
}

export type AccessCodeAuditLogResponse = {
  data: AccessCodeAuditLogEntry[]
  pagination: AccessCodePagination
}

export type AccessCodeListParams = {
  tab?: AccessCodeTab
  role?: 'all' | AccessCodeRole
  status?: 'all' | AccessCodeStatus
  includeArchived?: boolean
  q?: string
  page?: number
  pageSize?: number
}

export type AccessCodeCreatePayload = {
  role: AccessCodeRole
  usesLimit: number | null
  expiresAt: string | null
}

export type AccessCodePreviewPayload = {
  role: AccessCodeRole
  usesLimit: number | null
  expiresAt: string | null
}

export type AccessCodePreviewResponse = {
  reservationId: string
  code: string
  role: AccessCodeRole
  usesLimit: number | null
  expiresAt: string | null
  expiresInSeconds: number
}

export type AccessCodeConfirmPayload = {
  reservationId: string
}

export type AccessCodeUpdatePayload = {
  version: number
  usesLimit?: number | null
  expiresAt?: string | null
}

export type AccessCodeRevokePayload = {
  version: number
  confirmationPhrase: string
}

export type AccessCodeArchivePayload = {
  version: number
  confirmationPhrase: string
}

export type AccessCodeVersionPayload = {
  version: number
}

export async function listAccessCodes(
  params: AccessCodeListParams = {},
): Promise<AccessCodeListResponse> {
  const response = await apiClient.get<AccessCodeListResponse>(
    '/api/v1/university-admin/registration/access-codes',
    {
      params: {
        tab: params.tab ?? 'operational',
        role: params.role ?? 'all',
        status: params.status ?? 'all',
        includeArchived: params.includeArchived ? 'true' : undefined,
        q: params.q || undefined,
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 25,
      },
    },
  )
  return response.data
}

export async function createAccessCode(
  payload: AccessCodeCreatePayload,
): Promise<AccessCodeDetail> {
  const response = await apiClient.post<AccessCodeDetail>(
    '/api/v1/university-admin/registration/access-codes',
    payload,
  )
  return response.data
}

export async function previewAccessCode(
  payload: AccessCodePreviewPayload,
): Promise<AccessCodePreviewResponse> {
  const response = await apiClient.post<AccessCodePreviewResponse>(
    '/api/v1/university-admin/registration/access-codes/preview',
    payload,
  )
  return response.data
}

export async function confirmAccessCode(
  payload: AccessCodeConfirmPayload,
): Promise<AccessCodeDetail> {
  const response = await apiClient.post<AccessCodeDetail>(
    '/api/v1/university-admin/registration/access-codes/confirm',
    payload,
  )
  return response.data
}

export async function discardAccessCodePreview(reservationId: string): Promise<void> {
  await apiClient.delete(
    `/api/v1/university-admin/registration/access-codes/preview/${reservationId}`,
  )
}

export async function getAccessCodeDetail(accessCodeId: number): Promise<AccessCodeDetail> {
  const response = await apiClient.get<AccessCodeDetail>(
    `/api/v1/university-admin/registration/access-codes/${accessCodeId}`,
  )
  return response.data
}

export async function updateAccessCode(
  accessCodeId: number,
  payload: AccessCodeUpdatePayload,
): Promise<AccessCodeDetail> {
  const response = await apiClient.patch<AccessCodeDetail>(
    `/api/v1/university-admin/registration/access-codes/${accessCodeId}`,
    payload,
  )
  return response.data
}

export async function revokeAccessCode(
  accessCodeId: number,
  payload: AccessCodeRevokePayload,
): Promise<AccessCodeDetail> {
  const response = await apiClient.post<AccessCodeDetail>(
    `/api/v1/university-admin/registration/access-codes/${accessCodeId}/revoke`,
    payload,
  )
  return response.data
}

export async function archiveAccessCode(
  accessCodeId: number,
  payload: AccessCodeArchivePayload,
): Promise<void> {
  await apiClient.post(
    `/api/v1/university-admin/registration/access-codes/${accessCodeId}/archive`,
    payload,
  )
}

export async function restoreAccessCode(
  accessCodeId: number,
  payload: AccessCodeVersionPayload,
): Promise<AccessCodeDetail> {
  const response = await apiClient.post<AccessCodeDetail>(
    `/api/v1/university-admin/registration/access-codes/${accessCodeId}/restore`,
    payload,
  )
  return response.data
}

export async function reactivateAccessCode(
  accessCodeId: number,
  payload: AccessCodeVersionPayload,
): Promise<AccessCodeDetail> {
  const response = await apiClient.post<AccessCodeDetail>(
    `/api/v1/university-admin/registration/access-codes/${accessCodeId}/reactivate`,
    payload,
  )
  return response.data
}

export async function getAccessCodeAuditLog(
  accessCodeId: number,
  params: {
    page?: number
    pageSize?: number
  } = {},
): Promise<AccessCodeAuditLogResponse> {
  const response = await apiClient.get<AccessCodeAuditLogResponse>(
    `/api/v1/university-admin/registration/access-codes/${accessCodeId}/audit-log`,
    {
      params: {
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 50,
      },
    },
  )
  return response.data
}
