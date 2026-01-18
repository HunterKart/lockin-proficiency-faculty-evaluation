import type { HttpHandler } from 'msw'
import { http, HttpResponse } from 'msw'

import { getTestApiBase } from '@/test/api'

const API_BASE_URL = `${getTestApiBase()}/api/v1`

type ManualSignupState = {
  ticket: string
  ticketExpiresAt: string
  email: string
  otpExpiresAt: string
  resendAvailableAt: string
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
    email: 'account@gmail.com',
    otpExpiresAt: new Date(now + 5 * 60 * 1000).toISOString(),
    resendAvailableAt: new Date(now + 60 * 1000).toISOString(),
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
      const payload = (await request.json()) as { newEmail?: string }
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
