import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import SignUpUniversityRoute from '@/routes/public/signup/university'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
}))

describe('Sign up with your University flow', () => {
  beforeEach(() => {
    navigateMock.mockClear()
  })

  it('navigates to Step 2 when Continue is pressed', async () => {
    const user = userEvent.setup()
    render(<SignUpUniversityRoute />)

    await user.click(screen.getByRole('button', { name: /Continue/i }))

    expect(navigateMock).toHaveBeenCalledWith({ to: '/signup/university/register' })
  })

  it('routes to the explanation page from the missing link', async () => {
    const user = userEvent.setup()
    render(<SignUpUniversityRoute />)

    await user.click(screen.getByRole('button', { name: /Your university isn’t here/i }))

    expect(navigateMock).toHaveBeenCalledWith({ to: '/signup/university/missing' })
  })
})
