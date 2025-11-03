import { apiClient } from '@/api/client'
import type { ForgotPasswordPolicyHints } from '@/api/auth'

export type UserUpdatePayload = {
  first_name?: string
  last_name?: string
  middle_name?: string | null
  username?: string
}

export type PasswordChangePayload = {
  current_password: string
  new_password: string
  verificationToken?: string
  idempotencyKey?: string
}

export type PasswordChangeResponse = {
  message: string
  policy: ForgotPasswordPolicyHints
  requestId: string | null
  changed?: boolean
}

export type PinChangePayload = {
  current_pin: string
  new_pin: string
  verificationToken?: string
  idempotencyKey?: string
}

export type PinChangeResponse = {
  message: string
  policy: ForgotPasswordPolicyHints
  requestId: string | null
  changed?: boolean
}

export type EmailChangeStartPayload = {
  new_email: string
  old_email?: string
  current_password: string
  verificationToken?: string
  idempotencyKey?: string
}

export type EmailChangeResponse = {
  message: string
  policy: ForgotPasswordPolicyHints
  requestId: string | null
}

export type EmailChangeStatus = {
  pending: boolean
  new_email?: string
}

export type ProfileImageUploadResponse = {
  url: string
}

export async function updateMyProfile(payload: UserUpdatePayload) {
  const response = await apiClient.patch('/api/v1/users/me', payload)
  return response.data
}

export async function changePassword(
  payload: PasswordChangePayload,
): Promise<PasswordChangeResponse> {
  const response = await apiClient.post<PasswordChangeResponse>(
    '/api/v1/auth/password/change',
    payload,
  )
  return response.data
}

export async function changePin(payload: PinChangePayload): Promise<PinChangeResponse> {
  const response = await apiClient.post<PinChangeResponse>('/api/v1/auth/pin/change', payload)
  return response.data
}

export async function startEmailChange(
  payload: EmailChangeStartPayload,
): Promise<EmailChangeResponse> {
  const response = await apiClient.post<EmailChangeResponse>(
    '/api/v1/users/me/email/change-initiate',
    payload,
  )
  return response.data
}

export async function getEmailChangeStatus(): Promise<EmailChangeStatus> {
  const response = await apiClient.get<EmailChangeStatus>('/api/v1/users/me/email/change-status')
  return response.data
}

export async function confirmEmailChange(token: string): Promise<{ email: string }> {
  const response = await apiClient.post<{ email: string }>(
    '/api/v1/users/me/email/change-confirm',
    { token },
  )
  return response.data
}

export async function uploadProfileImage(file: File): Promise<ProfileImageUploadResponse> {
  const form = new FormData()
  form.append('file', file)
  const response = await apiClient.post<ProfileImageUploadResponse>(
    '/api/v1/users/me/profile-image',
    form,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data
}

export async function deleteProfileImage(): Promise<void> {
  await apiClient.delete('/api/v1/users/me/profile-image')
}

export type ThemeMode = 'light' | 'dark' | 'system'

export type UserPreferences = {
  theme_mode: ThemeMode
  panel_collapsed: boolean
  admin_group_state?: Record<string, unknown> | null
}

export type UserPreferencesUpdate = Partial<{
  theme_mode: ThemeMode
  panel_collapsed: boolean
  admin_group_state: Record<string, unknown> | null
}>

export async function getMyPreferences(): Promise<UserPreferences> {
  const response = await apiClient.get<UserPreferences>('/api/v1/users/me/preferences')
  return response.data
}

export async function updateMyPreferences(
  payload: UserPreferencesUpdate,
): Promise<UserPreferences> {
  const response = await apiClient.put<UserPreferences>('/api/v1/users/me/preferences', payload)
  return response.data
}
