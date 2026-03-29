import type { ReactNode } from 'react'

import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import LoginRoute from '@/routes/public/login'
import { renderWithQueryClient } from './utils'

const navigateMock = vi.fn()
const invalidateMock = vi.fn().mockResolvedValue(undefined)
const clearCacheMock = vi.fn()
const routerStateMock = { location: { state: undefined as { from?: string } | undefined } }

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

describe('Login sign-up eligibility modal', () => {
  beforeEach(() => {
    navigateMock.mockClear()
    invalidateMock.mockClear()
    clearCacheMock.mockClear()
    routerStateMock.location.state = undefined
  })

  it('is dismissible via Escape without routing away', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<LoginRoute />)

    await user.click(screen.getByTestId('login-signup-trigger'))
    expect(screen.getByRole('heading', { name: /Before you continue/i })).toBeInTheDocument()

    await user.keyboard('{Escape}')

    expect(navigateMock).not.toHaveBeenCalled()
  })

  it('allows closing via outside click (Continue button) and routes appropriately', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<LoginRoute />)

    await user.click(screen.getByTestId('login-signup-trigger'))
    await user.click(screen.getByRole('button', { name: /Continue to Sign up/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/signup/university/verify-invitation',
      state: { from: '/login' },
    })
  })
})
