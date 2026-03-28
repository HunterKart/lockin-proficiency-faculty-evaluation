import type { ReactNode } from 'react'

import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import LoginRoute from '@/routes/public/login'
import { renderWithQueryClient } from './utils'

const navigateMock = vi.fn()
const invalidateMock = vi.fn().mockResolvedValue(undefined)
const clearCacheMock = vi.fn()
const routerStateMock = {
  location: {
    search: { resetSuccess: '1' } as Record<string, unknown>,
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

describe('LoginRoute reset success messaging', () => {
  it('displays a success message when returning from reset password', () => {
    renderWithQueryClient(<LoginRoute />)

    expect(
      screen.getByText(/Password updated\. Sign in with your new credentials to continue\./i),
    ).toBeInTheDocument()

    expect(navigateMock).toHaveBeenCalledWith(
      expect.objectContaining({ to: '/login', replace: true, search: expect.any(Function) }),
    )
  })
})
