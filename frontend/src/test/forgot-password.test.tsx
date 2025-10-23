import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import ForgotPasswordRoute from '@/routes/public/forgot-password'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
}))

describe('Forgot password placeholder', () => {
  beforeEach(() => {
    navigateMock.mockClear()
  })

  it('shows benign feedback message when submitting the form', async () => {
    const user = userEvent.setup()
    render(<ForgotPasswordRoute />)

    await user.click(screen.getByRole('button', { name: /Send reset instructions/i }))

    expect(screen.getByText(/Check your inbox soon/i)).toBeInTheDocument()
  })

  it('routes back to login when the link is selected', async () => {
    const user = userEvent.setup()
    render(<ForgotPasswordRoute />)

    const buttons = screen.getAllByRole('button', { name: /Back to Log in/i })
    await user.click(buttons[buttons.length - 1])

    expect(navigateMock).toHaveBeenCalledWith({ to: '/login' })
  })
})
