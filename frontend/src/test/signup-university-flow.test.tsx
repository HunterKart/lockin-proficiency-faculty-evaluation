import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import SignUpUniversityRoute from '@/routes/public/signup/university'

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

  it('navigates to Step 2 when Continue is pressed', async () => {
    const user = userEvent.setup()
    render(<SignUpUniversityRoute />)

    await user.click(screen.getByRole('button', { name: /Continue/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/signup/university/register',
      state: { from: '/signup' },
    })
  })

  it('routes to the explanation page from the missing link', async () => {
    const user = userEvent.setup()
    render(<SignUpUniversityRoute />)

    await user.click(screen.getByRole('button', { name: /Your university isn’t here/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/signup/university/missing',
      state: { from: '/signup' },
    })
  })

  it('labels the back link with the originating route when provided', () => {
    routerStateMock.location.state = { from: '/login' }
    render(<SignUpUniversityRoute />)

    expect(screen.getByRole('button', { name: /Back to Log in/i })).toBeInTheDocument()
  })
})
