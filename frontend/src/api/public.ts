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

export async function submitUniversityRegistration(
  formData: FormData,
): Promise<UniversityRegistrationSubmissionResponse> {
  const response = await apiClient.post<UniversityRegistrationSubmissionResponse>(
    '/api/v1/public/university-registration',
    formData,
  )
  return response.data
}
