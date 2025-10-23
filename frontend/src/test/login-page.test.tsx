import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import LoginRoute from '@/routes/public/login'

const navigateMock = vi.fn()
const routerStateMock = { location: { state: undefined as { from?: string } | undefined } }

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
  useRouterState: () => routerStateMock,
}))

describe('Login placeholder', () => {
  beforeEach(() => {
    navigateMock.mockClear()
    window.localStorage.clear()
  })

  it('renders form fields, checkbox, and forgot password link', () => {
    render(<LoginRoute />)

    expect(screen.getByLabelText(/Email or Username/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Password/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Remember me/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Forgot Password/i })).toBeInTheDocument()
  })

  it('navigates to forgot password view when link is clicked', async () => {
    const user = userEvent.setup()
    render(<LoginRoute />)

    await user.click(screen.getByRole('button', { name: /Forgot Password/i }))

    expect(navigateMock).toHaveBeenCalledWith({ to: '/forgot-password' })
  })

  it('shows coming soon feedback when submitting the form', async () => {
    const user = userEvent.setup()
    render(<LoginRoute />)

    await user.click(screen.getByRole('button', { name: /^Log in$/i }))

    expect(screen.getByText(/Coming soon/i)).toBeInTheDocument()
  })

  it('opens the eligibility modal before routing to sign-up', async () => {
    const user = userEvent.setup()
    render(<LoginRoute />)

    await user.click(screen.getByTestId('login-signup-trigger'))

    expect(screen.getByRole('heading', { name: /Before you continue/i })).toBeInTheDocument()
    expect(navigateMock).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /Continue to Sign up/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/signup/university',
      state: { from: '/login' },
    })
  })

  it('allows opting out of future signup warnings', async () => {
    const user = userEvent.setup()
    render(<LoginRoute />)

    await user.click(screen.getByTestId('login-signup-trigger'))
    await user.click(screen.getByLabelText(/Do not show this again/i))
    await user.click(screen.getByRole('button', { name: /Continue to Sign up/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/signup/university',
      state: { from: '/login' },
    })

    navigateMock.mockClear()
    await user.click(screen.getByTestId('login-signup-trigger'))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/signup/university',
      state: { from: '/login' },
    })
    expect(screen.queryByRole('heading', { name: /Before you continue/i })).not.toBeInTheDocument()
  })

  it('places the sign-up prompt outside the login form', () => {
    render(<LoginRoute />)

    const form = screen.getByTestId('login-form')
    const signUpTrigger = screen.getByTestId('login-signup-trigger')

    expect(form.contains(signUpTrigger)).toBe(false)
  })
})
