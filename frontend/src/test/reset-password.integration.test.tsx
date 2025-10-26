import type { ReactNode } from 'react'

import { http, HttpResponse } from 'msw'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import ResetPasswordRoute from '@/routes/public/reset-password'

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
  })

  it('updates password requirements as the user types', async () => {
    const user = userEvent.setup()
    render(<ResetPasswordRoute />)

    const lengthRequirement = screen.getByTestId('password-requirement-length')
    expect(lengthRequirement).toHaveClass('text-muted-foreground')

    await user.type(screen.getByLabelText(/New Password/i), 'NewPass!2')

    expect(lengthRequirement).toHaveClass('text-primary')
    expect(screen.getByTestId('password-requirement-letter')).toHaveClass('text-primary')
    expect(screen.getByTestId('password-requirement-number')).toHaveClass('text-primary')
    expect(screen.getByTestId('password-requirement-symbol')).toHaveClass('text-primary')
  })

  it('submits a compliant password and redirects to log in', async () => {
    server.use(
      http.post('http://localhost:8000/api/v1/auth/reset-password', async () =>
        HttpResponse.json({}, { status: 200 }),
      ),
    )

    const user = userEvent.setup()
    render(<ResetPasswordRoute />)

    await user.type(screen.getByLabelText(/New Password/i), 'NewPass!2')
    await user.click(screen.getByRole('button', { name: /Reset password/i }))

    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalled()
      const call = navigateMock.mock.calls.at(-1)?.[0]
      expect(call).toMatchObject({ to: '/login', replace: true })
      expect(typeof call.search).toBe('function')
    })
  })

  it('shows neutral error messaging when the token is invalid', async () => {
    server.use(
      http.post('http://localhost:8000/api/v1/auth/reset-password', async () =>
        HttpResponse.json({}, { status: 400 }),
      ),
    )

    const user = userEvent.setup()
    render(<ResetPasswordRoute />)

    await user.type(screen.getByLabelText(/New Password/i), 'NewPass!2')
    await user.click(screen.getByRole('button', { name: /Reset password/i }))

    await waitFor(() =>
      expect(
        screen.getByText(
          /This reset link is invalid, expired, or was already used. Please send a new request to reset and change your password./i,
        ),
      ).toBeInTheDocument(),
    )
  })

  it('renders an informational state when the token is missing', () => {
    routerStateMock.location.search = ''
    render(<ResetPasswordRoute />)

    expect(
      screen.getByText(
        /The reset link is invalid or has expired. Request a new email to continue/i,
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Request new reset link/i })).toBeInTheDocument()
  })
})
