import type { HttpHandler } from 'msw'
import { http, HttpResponse } from 'msw'

import { generateUsernameSuggestion } from '@/lib/strings/acronym'
import { getTestApiBase } from '@/test/api'

const API_BASE_URL = `${getTestApiBase()}/api/v1`

type ManualSignupState = {
  ticket: string
  ticketExpiresAt: string
  role: 'student' | 'faculty' | 'department_head'
  universityAcronym: string
  email: string
  otpExpiresAt: string
  resendAvailableAt: string
  schoolId: string
  firstName: string
  lastName: string
  username: string
  departmentId: number
  programId: number | null
  departments: { id: number; name: string }[]
  programsByDepartment: Record<
    number,
    { id: number; departmentId: number; name: string; programCode: string }[]
  >
}

function buildDefaultState(): ManualSignupState {
  const now = Date.now()
  return {
    ticket: 'ticket-123',
    ticketExpiresAt: new Date(now + 15 * 60 * 1000).toISOString(),
    role: 'student',
    universityAcronym: 'tu',
    email: 'account@gmail.com',
    otpExpiresAt: new Date(now + 5 * 60 * 1000).toISOString(),
    resendAvailableAt: new Date(now + 60 * 1000).toISOString(),
    schoolId: '23210792',
    firstName: 'John',
    lastName: 'Doe',
    username: 'tu-23210792',
    departmentId: 1,
    programId: 11,
    departments: [{ id: 1, name: 'College of Computer Studies' }],
    programsByDepartment: {
      1: [
        {
          id: 11,
          departmentId: 1,
          name: 'Bachelor of Science in Information Technology',
          programCode: 'BSIT',
        },
      ],
    },
  }
}

let manualSignupState = buildDefaultState()

export function resetManualSignupState(): void {
  manualSignupState = buildDefaultState()
}

function errorResponse(code: string, message: string, status = 400): HttpResponse {
  return HttpResponse.json({ error: { code, message }, requestId: 'test-request' }, { status })
}

export function getManualSignupHandlers(): HttpHandler[] {
  return [
    http.post(`${API_BASE_URL}/public/manual-signup/access-code/verify`, async ({ request }) => {
      const payload = (await request.json()) as { accessCode?: string }
      if (!payload.accessCode || payload.accessCode !== 'CODE0000') {
        return errorResponse('ACCESS_CODE_INVALID', 'Invalid or expired access code.')
      }
      return HttpResponse.json(
        {
          ticket: manualSignupState.ticket,
          ticketExpiresAt: manualSignupState.ticketExpiresAt,
          role: 'student',
          university: { id: 1, name: 'Test University', acronym: 'TU' },
          departments: manualSignupState.departments,
          programsLookup: { mode: 'byDepartment' },
        },
        { status: 200 },
      )
    }),
    http.get(`${API_BASE_URL}/public/manual-signup/programs`, ({ request }) => {
      const url = new URL(request.url)
      const ticket = url.searchParams.get('ticket')
      const departmentId = Number(url.searchParams.get('departmentId'))
      if (!ticket || ticket !== manualSignupState.ticket) {
        return errorResponse('INVALID_TICKET', 'Invalid or expired ticket.')
      }
      const programs = manualSignupState.programsByDepartment[departmentId]
      if (!programs) {
        return errorResponse('INVALID_DEPARTMENT', 'Invalid department.')
      }
      return HttpResponse.json({ programs }, { status: 200 })
    }),
    http.post(`${API_BASE_URL}/public/manual-signup/details/confirm`, async ({ request }) => {
      const payload = (await request.json()) as { ticket?: string }
      if (!payload.ticket || payload.ticket !== manualSignupState.ticket) {
        return errorResponse('INVALID_TICKET', 'Invalid or expired ticket.')
      }
      return HttpResponse.json({ ok: true }, { status: 200 })
    }),
    http.post(`${API_BASE_URL}/public/manual-signup/create-account`, async ({ request }) => {
      const payload = (await request.json()) as {
        ticket?: string
        details?: { email?: string }
      }
      if (!payload.ticket || payload.ticket !== manualSignupState.ticket) {
        return errorResponse('INVALID_TICKET', 'Invalid or expired ticket.')
      }
      manualSignupState = {
        ...manualSignupState,
        email: payload.details?.email ?? manualSignupState.email,
        schoolId: payload.details?.schoolId ?? manualSignupState.schoolId,
        firstName: payload.details?.firstName ?? manualSignupState.firstName,
        lastName: payload.details?.lastName ?? manualSignupState.lastName,
        username: generateUsernameSuggestion(
          manualSignupState.universityAcronym,
          payload.details?.schoolId ?? manualSignupState.schoolId,
        ),
        departmentId: payload.details?.departmentId ?? manualSignupState.departmentId,
        programId:
          typeof payload.details?.programId === 'number'
            ? payload.details.programId
            : manualSignupState.programId,
      }
      return HttpResponse.json(
        {
          pending: true,
          email: manualSignupState.email,
          otpExpiresAt: manualSignupState.otpExpiresAt,
          resendAvailableAt: manualSignupState.resendAvailableAt,
        },
        {
          status: 201,
          headers: {
            'Set-Cookie': 'manual_signup_token=test; Path=/api/v1/public/manual-signup; HttpOnly',
          },
        },
      )
    }),
    http.get(`${API_BASE_URL}/public/manual-signup/pending`, () =>
      HttpResponse.json(
        {
          email: manualSignupState.email,
          otpExpiresAt: manualSignupState.otpExpiresAt,
          resendAvailableAt: manualSignupState.resendAvailableAt,
          verifyLockedUntil: null,
          resendLockedUntil: null,
          emailChangeLockedUntil: null,
          emailChangeRemaining: 3,
        },
        { status: 200 },
      ),
    ),
    http.post(`${API_BASE_URL}/public/manual-signup/otp/verify`, async ({ request }) => {
      const payload = (await request.json()) as { code?: string }
      if (payload.code !== '123456') {
        return errorResponse('OTP_INVALID', 'Invalid or expired code.')
      }
      return HttpResponse.json({ activated: true }, { status: 200 })
    }),
    http.post(`${API_BASE_URL}/public/manual-signup/otp/resend`, () => {
      const now = Date.now()
      manualSignupState = {
        ...manualSignupState,
        otpExpiresAt: new Date(now + 5 * 60 * 1000).toISOString(),
        resendAvailableAt: new Date(now + 60 * 1000).toISOString(),
      }
      return HttpResponse.json(
        {
          otpExpiresAt: manualSignupState.otpExpiresAt,
          resendAvailableAt: manualSignupState.resendAvailableAt,
          resendLockedUntil: null,
        },
        { status: 200 },
      )
    }),
    http.post(`${API_BASE_URL}/public/manual-signup/email/change`, async ({ request }) => {
      const payload = (await request.json()) as { newEmail?: string; password?: string }
      if (!payload.password || payload.password.trim().length === 0) {
        return errorResponse(
          'PENDING_PASSWORD_INVALID',
          'Password is incorrect. Please enter the password you set for this signup.',
          401,
        )
      }
      const nextEmail = payload.newEmail ?? manualSignupState.email
      const now = Date.now()
      manualSignupState = {
        ...manualSignupState,
        email: nextEmail,
        otpExpiresAt: new Date(now + 5 * 60 * 1000).toISOString(),
        resendAvailableAt: new Date(now + 60 * 1000).toISOString(),
      }
      return HttpResponse.json(
        {
          email: manualSignupState.email,
          otpExpiresAt: manualSignupState.otpExpiresAt,
          resendAvailableAt: manualSignupState.resendAvailableAt,
          emailChangeLockedUntil: null,
        },
        { status: 200 },
      )
    }),
    http.get(`${API_BASE_URL}/public/manual-signup/pending/details`, () =>
      HttpResponse.json(
        {
          role: manualSignupState.role,
          universityAcronym: manualSignupState.universityAcronym,
          email: manualSignupState.email,
          schoolId: manualSignupState.schoolId,
          firstName: manualSignupState.firstName,
          lastName: manualSignupState.lastName,
          username: manualSignupState.username,
          departmentId: manualSignupState.departmentId,
          programId: manualSignupState.programId,
          departments: manualSignupState.departments,
          programs: manualSignupState.departmentId
            ? (manualSignupState.programsByDepartment[manualSignupState.departmentId] ?? [])
            : [],
        },
        { status: 200 },
      ),
    ),
    http.post(`${API_BASE_URL}/public/manual-signup/pending/details`, async ({ request }) => {
      const payload = (await request.json()) as {
        schoolId?: string
        firstName?: string
        lastName?: string
        departmentId?: number
        programId?: number | null
      }
      const nextSchoolId = payload.schoolId ?? manualSignupState.schoolId
      manualSignupState = {
        ...manualSignupState,
        schoolId: nextSchoolId,
        firstName: payload.firstName ?? manualSignupState.firstName,
        lastName: payload.lastName ?? manualSignupState.lastName,
        username: generateUsernameSuggestion(manualSignupState.universityAcronym, nextSchoolId),
        departmentId: payload.departmentId ?? manualSignupState.departmentId,
        programId:
          payload.programId === null
            ? null
            : typeof payload.programId === 'number'
              ? payload.programId
              : manualSignupState.programId,
      }
      return HttpResponse.json(
        {
          role: manualSignupState.role,
          universityAcronym: manualSignupState.universityAcronym,
          email: manualSignupState.email,
          schoolId: manualSignupState.schoolId,
          firstName: manualSignupState.firstName,
          lastName: manualSignupState.lastName,
          username: manualSignupState.username,
          departmentId: manualSignupState.departmentId,
          programId: manualSignupState.programId,
          departments: manualSignupState.departments,
          programs: manualSignupState.departmentId
            ? (manualSignupState.programsByDepartment[manualSignupState.departmentId] ?? [])
            : [],
        },
        { status: 200 },
      )
    }),
    http.get(`${API_BASE_URL}/public/manual-signup/pending/programs`, ({ request }) => {
      const url = new URL(request.url)
      const departmentId = Number(url.searchParams.get('departmentId'))
      if (!departmentId || Number.isNaN(departmentId)) {
        return errorResponse('INVALID_DEPARTMENT', 'Invalid department.')
      }
      return HttpResponse.json(
        { programs: manualSignupState.programsByDepartment[departmentId] ?? [] },
        { status: 200 },
      )
    }),
    http.post(`${API_BASE_URL}/public/manual-signup/pending/resume`, () =>
      HttpResponse.json(
        {
          email: manualSignupState.email,
          otpExpiresAt: manualSignupState.otpExpiresAt,
          resendAvailableAt: manualSignupState.resendAvailableAt,
          verifyLockedUntil: null,
          resendLockedUntil: null,
          emailChangeLockedUntil: null,
          emailChangeRemaining: 3,
        },
        {
          status: 200,
          headers: {
            'Set-Cookie': 'manual_signup_token=test; Path=/api/v1/public/manual-signup; HttpOnly',
          },
        },
      ),
    ),
    http.post(`${API_BASE_URL}/public/manual-signup/pending/discard`, () =>
      HttpResponse.json({ ok: true, cleaned: true }, { status: 200 }),
    ),
    http.post(`${API_BASE_URL}/public/manual-signup/password/reset/request`, () =>
      HttpResponse.json(
        { message: 'If an account exists, instructions will be sent shortly.' },
        { status: 200 },
      ),
    ),
    http.post(`${API_BASE_URL}/public/manual-signup/password/reset/confirm`, () =>
      HttpResponse.json({ ok: true }, { status: 200 }),
    ),
  ]
}
