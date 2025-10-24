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
}))

vi.mock('@/api/auth', async (importOriginal) => {
  const actual = (await importOriginal()) as object
  return {
    ...actual,
    requestPasswordReset: vi.fn().mockResolvedValue(undefined),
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

    await waitFor(() =>
      expect(requestPasswordResetMock).toHaveBeenCalledWith({ email: 'student.one@example.edu' }),
    )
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
