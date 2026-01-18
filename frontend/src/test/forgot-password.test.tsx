import type { ReactNode } from 'react'

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import ForgotPasswordRoute from '@/routes/public/forgot-password'
import { requestPasswordReset } from '@/api/auth'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
  useRouterState: () => ({ location: { search: '' } }),
}))

vi.mock('@marsidev/react-turnstile', () => ({
  Turnstile: () => <div data-testid="turnstile" />,
}))

vi.mock('@/api/auth', async (importOriginal) => {
  const actual = (await importOriginal()) as object
  return {
    ...actual,
    requestPasswordReset: vi.fn().mockResolvedValue({
      message: 'If the email is registered, you will receive reset instructions shortly.',
      requestId: 'req-test',
      policy: {
        accepted: true,
        attemptIndex: 1,
        cooldown: {
          active: true,
          secondsRemaining: 900,
          endsAt: new Date(Date.now() + 900_000).toISOString(),
        },
        daily: {
          limitReached: false,
          nextAllowedAt: null,
        },
        verification: {
          required: false,
          passed: null,
          provider: null,
          error: null,
        },
        ipBackstop: {
          status: 'none',
          retryAfterSeconds: null,
        },
      },
    }),
  }
})

const requestPasswordResetMock = vi.mocked(requestPasswordReset)

describe('Forgot password route', () => {
  beforeEach(() => {
    navigateMock.mockClear()
    requestPasswordResetMock.mockClear()
  })

  it('submits the email and shows confirmation message', async () => {
    const user = userEvent.setup()
    render(<ForgotPasswordRoute />)

    await user.type(screen.getByLabelText(/Email/i), '  student.one@example.edu  ')
    await user.click(screen.getByRole('button', { name: /Send reset instructions/i }))

    await waitFor(() => expect(requestPasswordResetMock).toHaveBeenCalledTimes(1))
    const payload = requestPasswordResetMock.mock.calls[0][0]
    expect(payload.email).toEqual('student.one@example.edu')
    expect(typeof payload.idempotencyKey).toBe('string')
    expect(
      screen.getByText(/If the email is registered, you will receive reset instructions shortly/i),
    ).toBeInTheDocument()
  })

  it('routes back to login when the link is selected', async () => {
    const user = userEvent.setup()
    render(<ForgotPasswordRoute />)

    const buttons = screen.getAllByRole('button', { name: /Back to Log in/i })
    await user.click(buttons[buttons.length - 1])

    expect(navigateMock).toHaveBeenCalledWith({ to: '/login' })
  })
})
