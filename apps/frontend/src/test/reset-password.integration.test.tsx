import type { ReactNode } from 'react'

import { http, HttpResponse } from 'msw'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import ResetPasswordRoute from '@/routes/public/reset-password'
import { getTestApiBase } from '@/test/api'

import { server } from './msw/server'

const navigateMock = vi.fn()
const invalidateMock = vi.fn().mockResolvedValue(undefined)
const clearCacheMock = vi.fn()
const routerStateMock = {
  location: {
    search: '?token=test-token',
    state: undefined,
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

describe('ResetPasswordRoute', () => {
  beforeEach(() => {
    navigateMock.mockReset()
    invalidateMock.mockClear()
    clearCacheMock.mockClear()
    routerStateMock.location.search = '?token=test-token'
    routerStateMock.location.state = undefined
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/reset-password/validate`, async () =>
        HttpResponse.json({}, { status: 204 }),
      ),
      http.post(`${API_BASE_URL}/api/v1/auth/reset-password`, async () =>
        HttpResponse.json({}, { status: 200 }),
      ),
    )
  })

  it('updates password requirements as the user types', async () => {
    const user = userEvent.setup()
    render(<ResetPasswordRoute />)

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Choose a New Password/i })).toBeInTheDocument(),
    )

    const lengthRequirement = screen.getByTestId('password-requirement-length')
    expect(lengthRequirement).toHaveClass('text-muted-foreground')

    await user.type(screen.getByLabelText(/^New Password$/i), 'NewPass!2')

    expect(lengthRequirement).toHaveClass('text-primary')
    expect(screen.getByTestId('password-requirement-letter')).toHaveClass('text-primary')
    expect(screen.getByTestId('password-requirement-number')).toHaveClass('text-primary')
    expect(screen.getByTestId('password-requirement-symbol')).toHaveClass('text-primary')
  })

  it('submits a compliant password and redirects to log in', async () => {
    const user = userEvent.setup()
    render(<ResetPasswordRoute />)

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Choose a New Password/i })).toBeInTheDocument(),
    )

    await user.type(screen.getByLabelText(/^New Password$/i), 'NewPass!2')
    await user.type(screen.getByLabelText(/Confirm New Password/i), 'NewPass!2')
    await user.click(screen.getByRole('button', { name: /Reset password/i }))

    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalled()
      const call = navigateMock.mock.calls.at(-1)?.[0]
      expect(call).toMatchObject({ to: '/login', replace: true })
      expect(typeof call.search).toBe('function')
    })
  })

  it('provides real-time feedback for confirm password mismatches', async () => {
    const user = userEvent.setup()
    render(<ResetPasswordRoute />)

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Choose a New Password/i })).toBeInTheDocument(),
    )

    await user.type(screen.getByLabelText(/^New Password$/i), 'NewPass!2')
    const confirmField = screen.getByLabelText(/Confirm New Password/i)
    await user.type(confirmField, 'Different!2')

    expect(screen.getByText(/Passwords do not match/i)).toBeInTheDocument()

    await user.clear(confirmField)
    expect(screen.queryByText(/Passwords do not match/i)).not.toBeInTheDocument()

    await user.type(confirmField, 'NewPass!2')
    expect(screen.queryByText(/Passwords do not match/i)).not.toBeInTheDocument()
  })
  it('shows neutral error messaging when the server rejects during submission', async () => {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/reset-password`, async () =>
        HttpResponse.json({}, { status: 400 }),
      ),
    )

    const user = userEvent.setup()
    render(<ResetPasswordRoute />)

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Choose a New Password/i })).toBeInTheDocument(),
    )

    await user.type(screen.getByLabelText(/^New Password$/i), 'NewPass!2')
    await user.type(screen.getByLabelText(/Confirm New Password/i), 'NewPass!2')
    await user.click(screen.getByRole('button', { name: /Reset password/i }))

    await waitFor(() =>
      expect(
        screen.getByText(
          /This reset link is invalid, expired, or was already used. Please send a new request to reset and change your password./i,
        ),
      ).toBeInTheDocument(),
    )
  })

  it('shows a specific message when the new password matches the current password', async () => {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/reset-password`, async () =>
        HttpResponse.json(
          {
            error: {
              code: 'RESET_PASSWORD_REUSED',
              message: 'New password must be different from your current password.',
            },
            requestId: 'reset-reused',
          },
          { status: 400 },
        ),
      ),
    )

    const user = userEvent.setup()
    render(<ResetPasswordRoute />)

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Choose a New Password/i })).toBeInTheDocument(),
    )

    await user.type(screen.getByLabelText(/^New Password$/i), 'NewPass!2')
    await user.type(screen.getByLabelText(/Confirm New Password/i), 'NewPass!2')
    await user.click(screen.getByRole('button', { name: /Reset password/i }))

    await screen.findByText(/New password must be different from your current password\./i)
  })

  it('shows a specific server policy message when the reset request is rejected', async () => {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/reset-password`, async () =>
        HttpResponse.json(
          {
            error: {
              code: 'RESET_PASSWORD_INVALID',
              message: 'Password must contain at least one symbol.',
            },
            requestId: 'reset-policy',
          },
          { status: 400 },
        ),
      ),
    )

    const user = userEvent.setup()
    render(<ResetPasswordRoute />)

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Choose a New Password/i })).toBeInTheDocument(),
    )

    await user.type(screen.getByLabelText(/^New Password$/i), 'NewPass!2')
    await user.type(screen.getByLabelText(/Confirm New Password/i), 'NewPass!2')
    await user.click(screen.getByRole('button', { name: /Reset password/i }))

    await screen.findByText(/Password must contain at least one symbol\./i)
  })

  it('requires confirmation before submitting', async () => {
    const user = userEvent.setup()
    render(<ResetPasswordRoute />)

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Choose a New Password/i })).toBeInTheDocument(),
    )

    await user.type(screen.getByLabelText(/^New Password$/i), 'NewPass!2')
    await user.click(screen.getByRole('button', { name: /Reset password/i }))

    expect(screen.getByText(/Confirm your new password to continue/i)).toBeInTheDocument()
    expect(navigateMock).not.toHaveBeenCalled()
  })
  it('blocks submission when the confirmation does not match', async () => {
    const user = userEvent.setup()
    render(<ResetPasswordRoute />)

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Choose a New Password/i })).toBeInTheDocument(),
    )

    await user.type(screen.getByLabelText(/^New Password$/i), 'NewPass!2')
    await user.type(screen.getByLabelText(/Confirm New Password/i), 'Different!2')
    await user.click(screen.getByRole('button', { name: /Reset password/i }))

    expect(screen.getByText(/Passwords do not match/i)).toBeInTheDocument()
    expect(navigateMock).not.toHaveBeenCalled()
  })

  it('renders an invalid-link view when token validation fails', async () => {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/reset-password/validate`, async () =>
        HttpResponse.json({}, { status: 400 }),
      ),
    )

    render(<ResetPasswordRoute />)

    await waitFor(() =>
      expect(screen.getByText(/We couldn't verify this reset link/i)).toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: /Request new reset link/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Return to Log in/i })).toBeInTheDocument()
  })

  it('renders a neutral error view when validation encounters an unexpected error', async () => {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/auth/reset-password/validate`, async () =>
        HttpResponse.json({}, { status: 500 }),
      ),
    )

    render(<ResetPasswordRoute />)

    await waitFor(() =>
      expect(screen.getByText(/We couldn't verify this reset link right now/i)).toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: /Request new reset link/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Return to Log in/i })).toBeInTheDocument()
  })

  it('renders an informational state when the token is missing', () => {
    routerStateMock.location.search = ''
    render(<ResetPasswordRoute />)

    expect(
      screen.getByText(/This reset link is incomplete. Request a new email to start over/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Request new reset link/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Return to Log in/i })).toBeInTheDocument()
  })

  it('shows manual-signup password reset errors without misclassifying them as token failures', async () => {
    routerStateMock.location.search = '?token=test-token&flow=manual-signup-pending'
    server.use(
      http.post(`${API_BASE_URL}/api/v1/public/manual-signup/password/reset/confirm`, async () =>
        HttpResponse.json(
          {
            error: {
              code: 'PASSWORD_INVALID',
              message: 'New password must be different from your current password.',
            },
            requestId: 'manual-reset-reused',
          },
          { status: 400 },
        ),
      ),
    )

    const user = userEvent.setup()
    render(<ResetPasswordRoute />)

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Choose a New Password/i })).toBeInTheDocument(),
    )

    await user.type(screen.getByLabelText(/^New Password$/i), 'NewPass!2')
    await user.type(screen.getByLabelText(/Confirm New Password/i), 'NewPass!2')
    await user.click(screen.getByRole('button', { name: /Reset password/i }))

    await screen.findByText(/New password must be different from your current password\./i)
    expect(
      screen.queryByText(/This reset link is invalid, expired, or was already used/i),
    ).not.toBeInTheDocument()
  })
})
