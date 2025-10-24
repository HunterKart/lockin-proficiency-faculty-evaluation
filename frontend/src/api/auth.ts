import axios from 'axios'

import { apiClient } from '@/api/client'

export type RoleName =
  | 'student'
  | 'faculty'
  | 'department_head'
  | 'university_admin'
  | 'super_admin'

export type StandardRole = 'student' | 'faculty' | 'department_head'
export type ElevatedRole = 'university_admin' | 'super_admin'

export const STANDARD_ROLES: StandardRole[] = ['student', 'faculty', 'department_head']
export const ELEVATED_ROLES: ElevatedRole[] = ['university_admin', 'super_admin']

export type LoginRequestPayload = {
  identifier: string
  password: string
  rememberMe: boolean
}

export type ForgotPasswordPayload = {
  email: string
}

export type ResetPasswordPayload = {
  token: string
  password: string
}

export type LoginSuccessResponse = {
  role: RoleName
  tenantId: number
}

export type PinChallengeResponse = {
  pin_required: true
  pin_challenge_id: string
}

export type LoginResult =
  | { type: 'standard'; data: LoginSuccessResponse }
  | { type: 'pin'; data: PinChallengeResponse }

export type PinVerifyPayload = {
  pin_challenge_id: string
  pin: string
}

export type ApiError = {
  status: number
  data: unknown
}

function toApiError(error: unknown): ApiError {
  if (axios.isAxiosError(error) && error.response) {
    return {
      status: error.response.status,
      data: error.response.data,
    }
  }

  throw error
}

export async function login(payload: LoginRequestPayload): Promise<LoginResult> {
  try {
    const response = await apiClient.post<LoginSuccessResponse | PinChallengeResponse>(
      '/api/v1/auth/login',
      payload,
    )

    if (response.status === 202) {
      return { type: 'pin', data: response.data as PinChallengeResponse }
    }

    return { type: 'standard', data: response.data as LoginSuccessResponse }
  } catch (error) {
    throw toApiError(error)
  }
}

export async function verifyPin(payload: PinVerifyPayload): Promise<LoginSuccessResponse> {
  try {
    const response = await apiClient.post<LoginSuccessResponse>('/api/v1/auth/pin/verify', payload)
    return response.data
  } catch (error) {
    throw toApiError(error)
  }
}

export async function requestPasswordReset(payload: ForgotPasswordPayload): Promise<void> {
  try {
    await apiClient.post('/api/v1/auth/forgot-password', payload)
  } catch (error) {
    throw toApiError(error)
  }
}

export async function resetPassword(payload: ResetPasswordPayload): Promise<void> {
  try {
    await apiClient.post('/api/v1/auth/reset-password', payload)
  } catch (error) {
    throw toApiError(error)
  }
}

export function isStandardRole(role: RoleName): role is StandardRole {
  return STANDARD_ROLES.includes(role as StandardRole)
}

export function isElevatedRole(role: RoleName): role is ElevatedRole {
  return ELEVATED_ROLES.includes(role as ElevatedRole)
}
