import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import UniversityMissingRoute from '@/routes/public/signup/university-missing'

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

describe('Missing university explanation', () => {
  beforeEach(() => {
    navigateMock.mockClear()
    invalidateMock.mockClear()
    clearCacheMock.mockClear()
    routerStateMock.location.state = undefined
  })

  it('lists reasons why a university may be missing', () => {
    render(<UniversityMissingRoute />)

    expect(
      screen.getByText(/The university may not be registered with Proficiency yet./i),
    ).toBeInTheDocument()
    expect(screen.getByText(/under setup or partnership review/i)).toBeInTheDocument()
    expect(screen.getByText(/system may be experiencing an issue/i)).toBeInTheDocument()
  })

  it('routes to contact with returnTo pointing back to Step 1', async () => {
    const user = userEvent.setup()
    render(<UniversityMissingRoute />)

    await user.click(screen.getByRole('button', { name: /Contact us/i }))
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/contact',
      search: { returnTo: '/signup/university/verify-invitation' },
    })
  })

  it('preserves the originating route when returning to Step 1', async () => {
    routerStateMock.location.state = { from: '/login' }
    const user = userEvent.setup()
    render(<UniversityMissingRoute />)

    await user.click(screen.getByRole('button', { name: /Return to Sign up/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/signup/university/verify-invitation',
      state: { from: '/login' },
    })
  })
})
