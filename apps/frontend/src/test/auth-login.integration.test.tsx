import type { ReactNode } from 'react'

import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SessionResponse } from '@/api/auth'
import { SESSION_QUERY_KEY } from '@/api/auth'
import { isRememberMeEnabled, markRememberMeEnabled } from '@/lib/auth-cache'
import LoginRoute from '@/routes/public/login'
import { getTestApiBase } from '@/test/api'

import { server } from './msw/server'
import { renderWithQueryClient } from './utils'

const navigateMock = vi.fn()
const invalidateMock = vi.fn().mockResolvedValue(undefined)
const clearCacheMock = vi.fn()
const routerStateMock = {
  location: {
    state: undefined,
    search: {} as Record<string, unknown>,
  },
}

const API_BASE_URL = getTestApiBase()

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
  useRouterState: () => routerStateMock,
  useRouter: () => ({ invalidate: invalidateMock, clearCache: clearCacheMock }),
}))

describe('LoginRoute authentication flow', () => {
  beforeEach(() => {
    navigateMock.mockReset()
    invalidateMock.mockClear()
    clearCacheMock.mockClear()
    window.localStorage.clear()
    routerStateMock.location.state = undefined
    routerStateMock.location.search = {}
  })

  it('requires identifier and password before attempting login', async () => {
    const user = userEvent.setup()
    const { queryClient } = renderWithQueryClient(<LoginRoute />)
    const existingSession: SessionResponse = {
      userId: 99,
      role: 'faculty',
      tenantId: 2,
      redirectPath: '/dashboard/faculty',
    }
    queryClient.setQueryData(SESSION_QUERY_KEY, existingSession)

    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await screen.findByText(/Enter your email or username and password/i)
    expect(navigateMock).not.toHaveBeenCalled()
  })

  it('requires a password when only identifier is provided', async () => {
    const user = userEvent.setup()
    const { queryClient } = renderWithQueryClient(<LoginRoute />)
    const existingSession: SessionResponse = {
      userId: 99,
      role: 'faculty',
      tenantId: 2,
      redirectPath: '/dashboard/faculty',
    }
    queryClient.setQueryData(SESSION_QUERY_KEY, existingSession)

    await user.type(screen.getByLabelText(/Email or Username/i), 'student.one@example.edu')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await screen.findByText(/Enter your password/i)
    expect(navigateMock).not.toHaveBeenCalled()
  })

  it('routes standard users to their dashboard path on success', async () => {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/login`, async () =>
        HttpResponse.json(
          { role: 'student', tenantId: 1, redirectPath: '/dashboard/student' },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/session`, async () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'student',
            tenantId: 1,
            redirectPath: '/dashboard/student',
          },
          { status: 200 },
        ),
      ),
    )

    const user = userEvent.setup()
    const { queryClient } = renderWithQueryClient(<LoginRoute />)
    const existingSession: SessionResponse = {
      userId: 99,
      role: 'faculty',
      tenantId: 2,
      redirectPath: '/dashboard/faculty',
    }
    queryClient.setQueryData(SESSION_QUERY_KEY, existingSession)

    await user.type(screen.getByLabelText(/Email or Username/i), 'student.one@example.edu')
    await user.type(screen.getByLabelText(/Password/i), 'Password!1')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith({ to: '/dashboard/student', replace: true }),
    )
  })

  it('persists the remembered-session hint after a remember-me login succeeds', async () => {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/login`, async () =>
        HttpResponse.json(
          { role: 'student', tenantId: 1, redirectPath: '/dashboard/student' },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/session`, async () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'student',
            tenantId: 1,
            redirectPath: '/dashboard/student',
          },
          { status: 200 },
        ),
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<LoginRoute />)

    await user.type(screen.getByLabelText(/Email or Username/i), 'student.one@example.edu')
    await user.type(screen.getByLabelText(/Password/i), 'Password!1')
    await user.click(screen.getByLabelText(/Remember me/i))
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith({ to: '/dashboard/student', replace: true }),
    )
    expect(isRememberMeEnabled()).toBe(true)
  })

  it('clears a stale remembered-session hint when the new login is session-only', async () => {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/login`, async () =>
        HttpResponse.json(
          { role: 'student', tenantId: 1, redirectPath: '/dashboard/student' },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/session`, async () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'student',
            tenantId: 1,
            redirectPath: '/dashboard/student',
          },
          { status: 200 },
        ),
      ),
    )

    markRememberMeEnabled()
    const user = userEvent.setup()
    renderWithQueryClient(<LoginRoute />)

    await user.type(screen.getByLabelText(/Email or Username/i), 'student.one@example.edu')
    await user.type(screen.getByLabelText(/Password/i), 'Password!1')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith({ to: '/dashboard/student', replace: true }),
    )
    expect(isRememberMeEnabled()).toBe(false)
  })

  it('disables browser autofill on login inputs', () => {
    renderWithQueryClient(<LoginRoute />)

    const identifier = screen.getByLabelText(/Email or Username/i)
    const password = screen.getByLabelText(/Password/i)

    for (const field of [identifier, password]) {
      expect(field).toHaveAttribute('autocomplete', 'off')
      expect(field).toHaveAttribute('autocapitalize', 'none')
      expect(field).toHaveAttribute('autocorrect', 'off')
      expect(field).toHaveAttribute('spellcheck', 'false')
      expect(field).toHaveAttribute('data-1p-ignore', 'true')
      expect(field).toHaveAttribute('data-lpignore', 'true')
      expect(field).toHaveAttribute('data-form-type', 'other')
    }
  })

  it('shows neutral error message on invalid credentials', async () => {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/login`, async () =>
        HttpResponse.json(
          {
            error: {
              code: 'AUTH_NEUTRAL',
              message: 'Invalid credentials or not authorized.',
            },
            requestId: 'test-request',
          },
          { status: 401 },
        ),
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<LoginRoute />)

    await user.type(screen.getByLabelText(/Email or Username/i), 'invalid@example.edu')
    await user.type(screen.getByLabelText(/Password/i), 'wrong-password')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await screen.findByText(/Invalid credentials or not authorized/i)
    expect(navigateMock).not.toHaveBeenCalled()
  })

  it('navigates to the search redirect after successful login when present', async () => {
    routerStateMock.location.search = { redirect: '/dashboard/faculty?tab=grades#section' }

    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/login`, async () =>
        HttpResponse.json(
          { role: 'student', tenantId: 1, redirectPath: '/dashboard/student' },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/session`, async () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'student',
            tenantId: 1,
            redirectPath: '/dashboard/student',
          },
          { status: 200 },
        ),
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<LoginRoute />)

    await user.type(screen.getByLabelText(/Email or Username/i), 'student.one@example.edu')
    await user.type(screen.getByLabelText(/Password/i), 'Password!1')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith({ to: '/dashboard/student', replace: true }),
    )
  })

  it('surfaces server validation feedback when provided', async () => {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/login`, async () =>
        HttpResponse.json(
          {
            error: {
              code: 'AUTH_LOGIN_INPUT',
              message: 'Enter your email or username.',
            },
            requestId: 'validation-request',
          },
          { status: 400 },
        ),
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<LoginRoute />)

    await user.type(screen.getByLabelText(/Email or Username/i), 'student.one@example.edu')
    await user.type(screen.getByLabelText(/Password/i), 'Password!1')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await screen.findByText(/Enter your email or username\./i)
    expect(navigateMock).not.toHaveBeenCalled()
  })

  it('shows a countdown message when the server reports a lockout', async () => {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/login`, async () =>
        HttpResponse.json(
          {
            error: {
              code: 'AUTH_LOGIN_LOCKOUT',
              message: 'You have failed 5 times. Please wait 30 seconds before trying again.',
              meta: {
                attempts: 5,
                retryAfterSeconds: 30,
                reason: 'username_window',
                lockout: {
                  failedAttempts: 5,
                  lockoutStage: 1,
                  maxLockouts: 3,
                  retryAfterSeconds: 30,
                  lockExpiresAt: null,
                  accountLocked: false,
                  reason: 'username_window',
                },
              },
            },
            requestId: 'throttle-request',
          },
          { status: 429 },
        ),
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<LoginRoute />)

    await user.type(screen.getByLabelText(/Email or Username/i), 'student.one@example.edu')
    await user.type(screen.getByLabelText(/Password/i), 'wrong-password')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await screen.findByText(/You have failed 5 times/i)
    await screen.findByText(/Try again in/i)
    await waitFor(() => expect(screen.getByRole('button', { name: /Log in/i })).toBeDisabled())
    expect(navigateMock).not.toHaveBeenCalled()
  })
})
