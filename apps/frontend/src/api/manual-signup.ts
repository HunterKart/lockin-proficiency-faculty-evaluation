import { apiClient } from '@/api/client'

export type RoleName = 'student' | 'faculty' | 'department_head'

export type UniversitySummary = {
  id: number
  name: string
  acronym: string
}

export type DepartmentSummary = {
  id: number
  name: string
}

export type ProgramSummary = {
  id: number
  departmentId: number
  name: string
  programCode: string
}

export type AccessCodeVerifyRequest = {
  accessCode: string
  verificationToken?: string | null
}

export type AccessCodeVerifyResponse = {
  ticket: string
  ticketExpiresAt: string
  role: RoleName
  university: UniversitySummary
  departments: DepartmentSummary[]
  programsLookup: {
    mode: 'byDepartment'
  }
}

export type SignupDetailsPayload = {
  schoolId: string
  email: string
  firstName: string
  lastName: string
  username?: string | null
  departmentId: number
  programId?: number | null
}

export type SignupDetailsConfirmRequest = {
  ticket: string
  details: SignupDetailsPayload
}

export type SignupDetailsConfirmResponse = {
  ok: boolean
}

export type SignupCreateAccountRequest = {
  ticket: string
  details: SignupDetailsPayload
  password: string
  confirmPassword: string
}

export type SignupCreateAccountResponse = {
  pending: boolean
  email: string
  otpExpiresAt: string
  resendAvailableAt: string
}

export type PendingSignupStatusResponse = {
  email: string
  otpExpiresAt: string
  resendAvailableAt: string
  verifyLockedUntil?: string | null
  resendLockedUntil?: string | null
  emailChangeLockedUntil?: string | null
  emailChangeRemaining?: number | null
}

export type PendingSignupDiscardResponse = {
  ok: boolean
  cleaned: boolean
}

export type PendingSignupResumeRequest = {
  identifier: string
  password: string
  verificationToken?: string | null
}

export type PendingPasswordResetRequest = {
  identifier: string
  verificationToken?: string | null
}

export type PendingPasswordResetRequestResponse = {
  message: string
}

export type PendingPasswordResetConfirmRequest = {
  token: string
  newPassword: string
  confirmPassword: string
}

export type PendingPasswordResetConfirmResponse = {
  ok: boolean
}

export type OtpVerifyRequest = {
  code: string
  verificationToken?: string | null
}

export type OtpVerifyResponse = {
  activated: boolean
}

export type OtpResendRequest = {
  verificationToken?: string | null
}

export type OtpResendResponse = {
  otpExpiresAt: string
  resendAvailableAt: string
  resendLockedUntil?: string | null
}

export type SignupEmailChangeRequest = {
  oldEmail: string
  newEmail: string
  password: string
  verificationToken?: string | null
}

export type SignupEmailChangeResponse = {
  email: string
  otpExpiresAt: string
  resendAvailableAt: string
  emailChangeLockedUntil?: string | null
}

export type PendingSignupDetailsResponse = {
  role: RoleName
  universityAcronym: string
  email: string
  schoolId: string
  firstName: string
  lastName: string
  username: string
  departmentId: number
  programId?: number | null
  departments: DepartmentSummary[]
  programs: ProgramSummary[]
}

export type PendingSignupDetailsUpdateRequest = {
  schoolId: string
  firstName: string
  lastName: string
  departmentId: number
  programId?: number | null
}

export async function verifyManualSignupAccessCode(
  payload: AccessCodeVerifyRequest,
): Promise<AccessCodeVerifyResponse> {
  const response = await apiClient.post<AccessCodeVerifyResponse>(
    '/api/v1/public/manual-signup/access-code/verify',
    payload,
  )
  return response.data
}

export async function listManualSignupPrograms(
  ticket: string,
  departmentId: number,
): Promise<{ programs: ProgramSummary[] }> {
  const response = await apiClient.get<{ programs: ProgramSummary[] }>(
    '/api/v1/public/manual-signup/programs',
    { params: { ticket, departmentId } },
  )
  return response.data
}

export async function confirmManualSignupDetails(
  payload: SignupDetailsConfirmRequest,
): Promise<SignupDetailsConfirmResponse> {
  const response = await apiClient.post<SignupDetailsConfirmResponse>(
    '/api/v1/public/manual-signup/details/confirm',
    payload,
  )
  return response.data
}

export async function createManualSignupAccount(
  payload: SignupCreateAccountRequest,
): Promise<SignupCreateAccountResponse> {
  const response = await apiClient.post<SignupCreateAccountResponse>(
    '/api/v1/public/manual-signup/create-account',
    payload,
  )
  return response.data
}

export async function getPendingManualSignup(): Promise<PendingSignupStatusResponse> {
  const response = await apiClient.get<PendingSignupStatusResponse>(
    '/api/v1/public/manual-signup/pending',
  )
  return response.data
}

export async function discardPendingManualSignup(): Promise<PendingSignupDiscardResponse> {
  const response = await apiClient.post<PendingSignupDiscardResponse>(
    '/api/v1/public/manual-signup/pending/discard',
  )
  return response.data
}

export async function resumePendingManualSignup(
  payload: PendingSignupResumeRequest,
): Promise<PendingSignupStatusResponse> {
  const response = await apiClient.post<PendingSignupStatusResponse>(
    '/api/v1/public/manual-signup/pending/resume',
    payload,
  )
  return response.data
}

export async function verifyManualSignupOtp(payload: OtpVerifyRequest): Promise<OtpVerifyResponse> {
  const response = await apiClient.post<OtpVerifyResponse>(
    '/api/v1/public/manual-signup/otp/verify',
    payload,
  )
  return response.data
}

export async function resendManualSignupOtp(payload: OtpResendRequest): Promise<OtpResendResponse> {
  const response = await apiClient.post<OtpResendResponse>(
    '/api/v1/public/manual-signup/otp/resend',
    payload,
  )
  return response.data
}

export async function changeManualSignupEmail(
  payload: SignupEmailChangeRequest,
): Promise<SignupEmailChangeResponse> {
  const response = await apiClient.post<SignupEmailChangeResponse>(
    '/api/v1/public/manual-signup/email/change',
    payload,
  )
  return response.data
}

export async function getPendingManualSignupDetails(): Promise<PendingSignupDetailsResponse> {
  const response = await apiClient.get<PendingSignupDetailsResponse>(
    '/api/v1/public/manual-signup/pending/details',
  )
  return response.data
}

export async function updatePendingManualSignupDetails(
  payload: PendingSignupDetailsUpdateRequest,
): Promise<PendingSignupDetailsResponse> {
  const response = await apiClient.post<PendingSignupDetailsResponse>(
    '/api/v1/public/manual-signup/pending/details',
    payload,
  )
  return response.data
}

export async function listPendingManualSignupPrograms(
  departmentId: number,
): Promise<{ programs: ProgramSummary[] }> {
  const response = await apiClient.get<{ programs: ProgramSummary[] }>(
    '/api/v1/public/manual-signup/pending/programs',
    { params: { departmentId } },
  )
  return response.data
}

export async function requestPendingManualSignupPasswordReset(
  payload: PendingPasswordResetRequest,
): Promise<PendingPasswordResetRequestResponse> {
  const response = await apiClient.post<PendingPasswordResetRequestResponse>(
    '/api/v1/public/manual-signup/password/reset/request',
    payload,
  )
  return response.data
}

export async function confirmPendingManualSignupPasswordReset(
  payload: PendingPasswordResetConfirmRequest,
): Promise<PendingPasswordResetConfirmResponse> {
  const response = await apiClient.post<PendingPasswordResetConfirmResponse>(
    '/api/v1/public/manual-signup/password/reset/confirm',
    payload,
  )
  return response.data
}
