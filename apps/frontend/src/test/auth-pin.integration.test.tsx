import type { ReactNode } from 'react'

import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SessionResponse } from '@/api/auth'
import { SESSION_QUERY_KEY } from '@/api/auth'
import LoginRoute from '@/routes/public/login'
import { getTestApiBase } from '@/test/api'

import { server } from './msw/server'
import { renderWithQueryClient } from './utils'

const navigateMock = vi.fn()
const invalidateMock = vi.fn().mockResolvedValue(undefined)
const clearCacheMock = vi.fn()
const routerStateMock = {
  location: { state: undefined, search: {} },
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

describe('Elevated login PIN flow', { timeout: 45000 }, () => {
  beforeEach(() => {
    navigateMock.mockReset()
    invalidateMock.mockClear()
    clearCacheMock.mockClear()
    window.localStorage.clear()
    routerStateMock.location.state = undefined
  })

  it('respects Retry-After by disabling submit and showing countdown text', async () => {
    const pinChallengeId = 'challenge-token'
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/login`, async () =>
        HttpResponse.json(
          { pin_required: true, pin_challenge_id: pinChallengeId },
          { status: 202 },
        ),
      ),
      http.post(`${API_BASE_URL}/api/v1/auth/pin/verify`, async () =>
        HttpResponse.json(
          { error: { code: 'AUTH_NEUTRAL', message: 'Invalid' } },
          { status: 401, headers: { 'Retry-After': '5' } },
        ),
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<LoginRoute />)

    await user.type(screen.getByLabelText(/Email or Username/i), 'admin@example.edu')
    await user.type(screen.getByLabelText(/Password/i), 'SecurePass!2')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await screen.findByText(/Enter your security PIN/i)
    await user.type(screen.getByLabelText(/^PIN$/i), '000000')
    await user.click(screen.getByRole('button', { name: /Verify PIN/i }))

    await screen.findByText(/Too many attempts/i)
    // Button text switches to countdown
    expect(await screen.findByRole('button', { name: /Try again in/i })).toBeInTheDocument()
  })

  it('verifies PIN and routes to the elevated dashboard', async () => {
    const pinChallengeId = 'challenge-token'

    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/login`, async () =>
        HttpResponse.json(
          { pin_required: true, pin_challenge_id: pinChallengeId },
          { status: 202 },
        ),
      ),
      http.post(`${API_BASE_URL}/api/v1/auth/pin/verify`, async () =>
        HttpResponse.json(
          { role: 'super_admin', tenantId: 1, redirectPath: '/dashboard/super-admin' },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/session`, async () =>
        HttpResponse.json(
          {
            userId: 10,
            role: 'super_admin',
            tenantId: 1,
            redirectPath: '/dashboard/super-admin',
          },
          { status: 200 },
        ),
      ),
    )

    const user = userEvent.setup()
    const { queryClient } = renderWithQueryClient(<LoginRoute />)
    const previousSession: SessionResponse = {
      userId: 42,
      role: 'student',
      tenantId: 1,
      redirectPath: '/dashboard/student',
    }
    queryClient.setQueryData(SESSION_QUERY_KEY, previousSession)

    await user.type(screen.getByLabelText(/Email or Username/i), 'admin@example.edu')
    await user.type(screen.getByLabelText(/Password/i), 'SecurePass!2')
    await user.click(screen.getByLabelText(/Remember me/i))
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    const modalTitle = await screen.findByText(/Enter your security PIN/i)
    expect(modalTitle).toBeInTheDocument()
    expect(
      screen.queryByText(/Remember me is disabled for admin accounts/i),
    ).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Remember me/i)).toBeChecked()
    expect(
      screen.getByText(
        /You will stay signed in on this device after you enter your PIN\. Use a private device\./i,
      ),
    ).toBeInTheDocument()

    await user.type(screen.getByLabelText(/^PIN$/i), '123456')
    await user.click(screen.getByRole('button', { name: /Verify PIN/i }))

    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith({ to: '/dashboard/super-admin', replace: true }),
    )
  })

  it('shows neutral error when PIN verification fails', async () => {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/login`, async () =>
        HttpResponse.json({ pin_required: true, pin_challenge_id: 'pin-token' }, { status: 202 }),
      ),
      http.post(`${API_BASE_URL}/api/v1/auth/pin/verify`, async () =>
        HttpResponse.json(
          {
            error: {
              code: 'AUTH_NEUTRAL',
              message: 'Invalid credentials or not authorized.',
            },
            requestId: 'pin-test',
          },
          { status: 401 },
        ),
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<LoginRoute />)

    await user.type(screen.getByLabelText(/Email or Username/i), 'admin@example.edu')
    await user.type(screen.getByLabelText(/Password/i), 'SecurePass!2')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await screen.findByText(/Enter your security PIN/i)
    expect(
      screen.queryByText(
        /You will stay signed in on this device after you enter your PIN\. Use a private device\./i,
      ),
    ).not.toBeInTheDocument()
    await user.type(screen.getByLabelText(/^PIN$/i), '000000')
    await user.click(screen.getByRole('button', { name: /Verify PIN/i }))

    await screen.findByText(/Invalid PIN or not authorized/i)
    expect(navigateMock).not.toHaveBeenCalled()
  })
})
