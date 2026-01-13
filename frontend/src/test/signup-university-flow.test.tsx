import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import VerifyInvitationRoute from '@/routes/public/signup/verify-invitation'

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

describe('Sign up with your University flow', () => {
  beforeEach(() => {
    navigateMock.mockClear()
    invalidateMock.mockClear()
    clearCacheMock.mockClear()
    routerStateMock.location.state = undefined
  })

  it('navigates to Step 2 when Verify Code is pressed', async () => {
    const user = userEvent.setup()
    render(<VerifyInvitationRoute />)

    await user.type(screen.getByLabelText(/Access Code/i), 'CODE0000')
    await user.click(screen.getByRole('button', { name: /Verify Code/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/signup/university/account-details',
    })
  })

  it('labels the back link with the originating route when provided', () => {
    routerStateMock.location.state = { from: '/login' }
    render(<VerifyInvitationRoute />)

    expect(screen.getByRole('button', { name: /Back to Log in/i })).toBeTruthy()
  })
})
