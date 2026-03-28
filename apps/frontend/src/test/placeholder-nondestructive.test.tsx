import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import UniversityRegisterRoute from '@/routes/public/signup/university-register'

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

describe('Placeholder primary actions remain non-destructive', () => {
  beforeEach(() => {
    navigateMock.mockClear()
    invalidateMock.mockClear()
    clearCacheMock.mockClear()
    routerStateMock.location.state = undefined
  })

  it('keeps Step 2 registration button as a coming soon placeholder', async () => {
    const user = userEvent.setup()
    render(<UniversityRegisterRoute />)

    await user.click(screen.getByRole('button', { name: /Submit registration request/i }))

    expect(screen.getByText(/Coming soon/i)).toBeInTheDocument()
    expect(navigateMock).not.toHaveBeenCalled()
  })
})
