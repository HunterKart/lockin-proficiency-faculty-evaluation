import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import RegisterUniversityRoute from '@/routes/public/signup/register-university'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
}))

describe('Register University placeholder', () => {
  beforeEach(() => {
    navigateMock.mockClear()
  })

  it('communicates upcoming full registration and contact guidance', () => {
    render(<RegisterUniversityRoute />)

    expect(
      screen.getByRole('heading', { name: /Bring Proficiency to your institution/i }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Full registration will be available in the next release/i),
    ).toBeInTheDocument()
    expect(screen.getByText(/Reach out below/i)).toBeInTheDocument()
  })

  it('routes to contact with returnTo back to Step 1', async () => {
    const user = userEvent.setup()
    render(<RegisterUniversityRoute />)

    await user.click(screen.getByRole('button', { name: /Contact the Proficiency team/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/contact',
      search: { returnTo: '/signup/university' },
    })
  })
})
