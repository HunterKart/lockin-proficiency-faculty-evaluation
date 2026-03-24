import type { ReactNode } from 'react'

import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import { markSessionEndedNotice } from '@/lib/auth-cache'
import LoginRoute from '@/routes/public/login'
import { renderWithQueryClient } from './utils'

const navigateMock = vi.fn()
const invalidateMock = vi.fn().mockResolvedValue(undefined)
const clearCacheMock = vi.fn()
const routerStateMock = {
  location: { state: undefined, search: {} },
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

describe('LoginRoute UI', () => {
  beforeEach(() => {
    navigateMock.mockReset()
    invalidateMock.mockClear()
    clearCacheMock.mockClear()
    window.localStorage.clear()
    window.sessionStorage.clear()
    routerStateMock.location.state = undefined
  })

  it('renders form fields, remember me checkbox, and forgot password link', () => {
    renderWithQueryClient(<LoginRoute />)

    expect(screen.getByLabelText(/Email or Username/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Password/i)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /^Remember Me$/i })).toBeInTheDocument()
    expect(screen.queryByText(/Use this only on a private device/i)).not.toBeInTheDocument()
    expect(
      screen.queryByText(
        /You will stay signed in on this device after you enter your PIN\. Use a private device\./i,
      ),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Forgot Password/i })).toBeInTheDocument()
  })

  it('shows a session-ended banner when redirected after a remembered session ends', () => {
    markSessionEndedNotice()

    renderWithQueryClient(<LoginRoute />)

    expect(screen.getByText(/Your session has ended\. Please sign in again\./i)).toBeInTheDocument()
  })

  it('navigates to forgot password view when link is clicked', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<LoginRoute />)

    await user.click(screen.getByRole('button', { name: /Forgot Password/i }))

    expect(navigateMock).toHaveBeenCalledWith({ to: '/forgot-password' })
  })

  it('opens the eligibility modal before routing to sign-up', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<LoginRoute />)

    await user.click(screen.getByTestId('login-signup-trigger'))

    expect(screen.getByRole('heading', { name: /Before you continue/i })).toBeInTheDocument()
    expect(screen.queryByLabelText(/Do not show this again/i)).not.toBeInTheDocument()
    expect(navigateMock).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /Continue to Sign up/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/signup/university/verify-invitation',
      state: { from: '/login' },
    })
  })

  it('shows the eligibility modal every time the sign-up trigger is used', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<LoginRoute />)

    await user.click(screen.getByTestId('login-signup-trigger'))
    expect(screen.getByRole('heading', { name: /Before you continue/i })).toBeInTheDocument()
    expect(screen.queryByLabelText(/Do not show this again/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Continue to Sign up/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/signup/university/verify-invitation',
      state: { from: '/login' },
    })

    navigateMock.mockReset()
    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: /Before you continue/i }),
      ).not.toBeInTheDocument()
    })

    const secondUser = userEvent.setup()
    await secondUser.click(screen.getByTestId('login-signup-trigger'))

    expect(screen.getByRole('heading', { name: /Before you continue/i })).toBeInTheDocument()
    expect(navigateMock).not.toHaveBeenCalled()
  })

  it('places the sign-up prompt outside the login form', () => {
    renderWithQueryClient(<LoginRoute />)

    const form = screen.getByTestId('login-form')
    const signUpTrigger = screen.getByTestId('login-signup-trigger')

    expect(form.contains(signUpTrigger)).toBe(false)
  })

  it('clears the signup confirm timeout on unmount', () => {
    vi.useFakeTimers()
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout')
    const { unmount } = renderWithQueryClient(<LoginRoute />)

    fireEvent.click(screen.getByTestId('login-signup-trigger'))
    fireEvent.click(screen.getByRole('button', { name: /Continue to Sign up/i }))

    unmount()

    expect(clearTimeoutSpy).toHaveBeenCalled()

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
    clearTimeoutSpy.mockRestore()
  })
})
