import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import UniversityMissingRoute from '@/routes/public/signup/university-missing'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
}))

describe('Missing university explanation', () => {
  beforeEach(() => {
    navigateMock.mockClear()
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
      search: { returnTo: '/signup/university' },
    })
  })
})
