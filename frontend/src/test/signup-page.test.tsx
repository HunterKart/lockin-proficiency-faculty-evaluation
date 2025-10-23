import type { ReactNode } from 'react'

import { render, screen, within } from '@testing-library/react'
import { vi } from 'vitest'

import SignUpRoute from '@/routes/public/signup'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
}))

describe('Sign-Up page layout', () => {
  beforeEach(() => {
    navigateMock.mockClear()
  })

  it('renders actions in the correct order with helper copy and login link', () => {
    render(<SignUpRoute />)

    const actions = within(screen.getByTestId('signup-primary-actions'))
    const [registerButton, universityButton] = actions.getAllByRole('button')

    expect(registerButton).toHaveTextContent(/register a university/i)
    expect(universityButton).toHaveTextContent(/sign up with your university/i)

    expect(actions.getByText(/Bring Proficiency to your institution./i)).toBeInTheDocument()
    expect(
      actions.getByText(/Your university already uses Proficiency\? Create your account here./i),
    ).toBeInTheDocument()

    const loginLink = screen.getByRole('link', { name: /log in/i })
    expect(loginLink).toHaveAttribute('href', '/login')
  })

  it('displays visual column with branded logo asset', () => {
    render(<SignUpRoute />)

    const logo = screen.getByRole('img', { name: /proficiency logo/i })
    expect(logo).toBeInTheDocument()
  })
})
