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
