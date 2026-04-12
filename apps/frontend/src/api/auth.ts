import axios, { type AxiosError } from 'axios'
import { queryOptions, type QueryClient, type QueryFunctionContext } from '@tanstack/react-query'

import { apiClient } from '@/api/client'

export type RoleName =
  | 'student'
  | 'faculty'
  | 'department_head'
  | 'university_admin'
  | 'platform_admin'

export type StandardRole = 'student' | 'faculty' | 'department_head'
export type ElevatedRole = 'university_admin' | 'platform_admin'

export const STANDARD_ROLES: StandardRole[] = ['student', 'faculty', 'department_head']
export const ELEVATED_ROLES: ElevatedRole[] = ['university_admin', 'platform_admin']

export type LoginRequestPayload = {
  identifier: string
  password: string
  rememberMe: boolean
}

export type ForgotPasswordPayload = {
  email: string
  verificationToken?: string
  idempotencyKey?: string
}

export type ForgotPasswordCooldownHint = {
  active: boolean
  secondsRemaining: number | null
  endsAt: string | null
}

export type ForgotPasswordDailyHint = {
  limitReached: boolean
  nextAllowedAt: string | null
}

export type ForgotPasswordVerificationHint = {
  required: boolean
  passed: boolean | null
  provider: string | null
  error: string | null
}

export type ForgotPasswordIPBackstopHint = {
  status: 'none' | 'friction' | 'deferred'
  retryAfterSeconds: number | null
}

export type ForgotPasswordPolicyHints = {
  accepted: boolean
  attemptIndex: number | null
  cooldown: ForgotPasswordCooldownHint
  daily: ForgotPasswordDailyHint
  verification: ForgotPasswordVerificationHint
  ipBackstop: ForgotPasswordIPBackstopHint
}

export type ForgotPasswordResponse = {
  message: string
  policy: ForgotPasswordPolicyHints
  requestId: string | null
}

export type ResetPasswordPayload = {
  token: string
  password: string
}

export type ResetPasswordValidatePayload = {
  token: string
}

export type LoginSuccessResponse = {
  role: RoleName
  tenantId: number
  redirectPath: string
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
  requestId?: string
  retryAfter?: number | null
}

function toApiError(error: unknown): ApiError {
  if (axios.isAxiosError(error) && error.response) {
    const requestId = (error as AxiosError & { requestId?: string }).requestId
    const retryAfterHeader = error.response.headers?.['retry-after']
    const retryAfter = typeof retryAfterHeader === 'string' ? Number(retryAfterHeader) : null
    return {
      status: error.response.status,
      data: error.response.data,
      requestId,
      retryAfter: Number.isFinite(retryAfter) ? (retryAfter as number) : null,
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

export async function requestPasswordReset(
  payload: ForgotPasswordPayload,
): Promise<ForgotPasswordResponse> {
  try {
    const response = await apiClient.post<ForgotPasswordResponse>(
      '/api/v1/auth/forgot-password',
      payload,
    )
    return response.data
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

export async function validateResetPasswordToken(
  payload: ResetPasswordValidatePayload,
): Promise<void> {
  try {
    await apiClient.post('/api/v1/auth/reset-password/validate', payload)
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

export type SessionResponse = {
  userId: number
  role: RoleName
  tenantId: number
  redirectPath: string
}

export class UnauthorizedError extends Error {
  constructor(message = 'Unauthorized') {
    super(message)
    this.name = 'UnauthorizedError'
  }
}

export const SESSION_QUERY_KEY = ['auth', 'session'] as const

export const sessionQueryOptions = () =>
  queryOptions({
    queryKey: SESSION_QUERY_KEY,
    queryFn: ({ signal }) => fetchSession(signal),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })

export async function fetchSession(
  signal?: QueryFunctionContext<typeof SESSION_QUERY_KEY>['signal'],
): Promise<SessionResponse> {
  try {
    const response = await apiClient.get<SessionResponse>('/api/v1/auth/session', { signal })
    return response.data
  } catch (error) {
    if (axios.isAxiosError(error) && error.response) {
      if (error.response.status === 401) {
        throw new UnauthorizedError()
      }

      throw {
        status: error.response.status,
        data: error.response.data,
      } satisfies ApiError
    }

    throw error
  }
}

export async function ensureSession(queryClient: QueryClient): Promise<SessionResponse> {
  return queryClient.ensureQueryData(sessionQueryOptions())
}

export type LogoutResult = 'completed' | 'expired'

export async function logout(): Promise<LogoutResult> {
  try {
    await apiClient.post('/api/v1/auth/logout')
    return 'completed'
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      return 'expired'
    }
    throw toApiError(error)
  }
}

export type CurrentUserProfile = {
  university_id: number
  university_name?: string | null
  school_id: string
  first_name: string
  last_name: string
  middle_name?: string | null
  username: string
  token_version: number
  profile_image_path?: string | null
  email?: string
}

export async function fetchCurrentUserProfile(): Promise<CurrentUserProfile> {
  try {
    const response = await apiClient.get<CurrentUserProfile>('/api/v1/auth/me')
    return response.data
  } catch (error) {
    throw toApiError(error)
  }
}
