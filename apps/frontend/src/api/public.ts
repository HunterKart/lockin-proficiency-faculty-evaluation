import { apiClient } from '@/api/client'

export type ContactInquiryPayload = {
  name: string
  email: string
  message: string
}

export type ContactInquiryResponse = {
  status: 'ok'
  receivedAt: string
}

export async function submitContactInquiry(
  payload: ContactInquiryPayload,
): Promise<ContactInquiryResponse> {
  const response = await apiClient.post<ContactInquiryResponse>(
    '/api/v1/public/contact-inquiries',
    payload,
  )
  return response.data
}

export type UniversityRegistrationSubmissionResponse = {
  requestId: number
  status: string
  reviewEta: string
}

export type UniversityRegistrationStatusResponse = {
  allowed: boolean
  requestId: number | null
  status: 'pending_review' | 'pending_contract' | 'approved' | 'rejected' | null
}

export type UniversityActivationStatusResponse = {
  state: 'valid' | 'expired' | 'used'
  requestId: number
  status: 'approved' | 'rejected' | 'pending_review' | 'pending_contract'
  universityName: string
  registrantName: string
  registrantEmail?: string | null
  expiresAt: string
}

type NodeFormDataLike = {
  append(name: string, value: string | Blob, fileName?: string): void
  getHeaders(): Record<string, string>
}

export async function submitUniversityRegistration(
  formData: FormData,
): Promise<UniversityRegistrationSubmissionResponse> {
  const payload = await normalizeFormDataPayload(formData)
  const headers = hasNodeHeaders(payload) ? payload.getHeaders() : undefined
  const response = await apiClient.post<UniversityRegistrationSubmissionResponse>(
    '/api/v1/public/university-registration',
    payload,
    { headers },
  )
  return response.data
}

async function normalizeFormDataPayload(formData: FormData): Promise<FormData | NodeFormDataLike> {
  const isTestEnvironment = typeof process !== 'undefined' && process.env?.VITEST === 'true'
  if (typeof window !== 'undefined' && !isTestEnvironment) {
    return formData
  }
  const { default: NodeFormData } = (await import('form-data')) as {
    default: new () => NodeFormDataLike
  }
  const nodeForm = new NodeFormData()
  formData.forEach((value, key) => {
    if (typeof value === 'string') {
      nodeForm.append(key, value)
    } else {
      const blob = value as Blob
      nodeForm.append(key, blob, blob instanceof File ? blob.name : undefined)
    }
  })
  return nodeForm
}

function hasNodeHeaders(payload: FormData | NodeFormDataLike): payload is NodeFormDataLike {
  return typeof (payload as NodeFormDataLike).getHeaders === 'function'
}

export async function getUniversityRegistrationStatus(): Promise<UniversityRegistrationStatusResponse> {
  const response = await apiClient.get<UniversityRegistrationStatusResponse>(
    '/api/v1/public/university-registration/status',
  )
  return response.data
}

export async function getUniversityActivationStatus(
  token: string,
): Promise<UniversityActivationStatusResponse> {
  const response = await apiClient.get<UniversityActivationStatusResponse>(
    `/api/v1/public/university-registration/activation/${token}`,
  )
  return response.data
}

export type UniversityAdminInvitationStatusResponse = {
  state: 'valid' | 'expired' | 'used'
  universityId: number
  universityName: string
  adminName: string
  adminEmail: string | null
  expiresAt: string
}

export async function resendUniversityActivationLink(
  token: string,
): Promise<{ status: string; activationExpiresAt: string }> {
  const response = await apiClient.post(
    `/api/v1/public/university-registration/activation/${token}/resend`,
  )
  return response.data
}

export async function getUniversityAdminInvitationStatus(
  token: string,
): Promise<UniversityAdminInvitationStatusResponse> {
  const response = await apiClient.get<UniversityAdminInvitationStatusResponse>(
    `/api/v1/public/university-admin-invitations/${token}`,
  )
  return response.data
}

export async function completeUniversityAdminInvitation(
  token: string,
  payload: {
    password: string
    passwordConfirmation: string
    pin: string
    pinConfirmation: string
  },
): Promise<{ redirectPath: string; tenantId: number }> {
  const response = await apiClient.post(
    `/api/v1/public/university-admin-invitations/${token}/complete`,
    payload,
  )
  return response.data
}

export async function completeUniversityActivation(
  token: string,
  payload: {
    password: string
    passwordConfirmation: string
    pin: string
    pinConfirmation: string
  },
): Promise<{ redirectPath: string; tenantId: number }> {
  const response = await apiClient.post(
    `/api/v1/public/university-registration/activation/${token}/complete`,
    payload,
  )
  return response.data
}
