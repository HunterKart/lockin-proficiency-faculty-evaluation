import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import { vi } from 'vitest'

import PublicHeader from '@/components/layout/PublicHeader'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useRouterState: ({
    select,
  }: {
    select?: (state: { location: { pathname: string } }) => unknown
  }) => {
    const state = { location: { pathname: '/' } }
    return select ? select(state) : state
  },
}))

describe('Navbar CTA routing', () => {
  it('routes Sign up links to /signup throughout the header', () => {
    render(<PublicHeader />)

    const signUpLinks = screen.getAllByRole('link', { name: /sign up/i })
    expect(signUpLinks.length).toBeGreaterThan(0)
    signUpLinks.forEach((link) => {
      expect(link).toHaveAttribute('href', '/signup')
    })
  })

  it('routes Login links to /login throughout the header', () => {
    render(<PublicHeader />)

    const loginLinks = screen.getAllByRole('link', { name: /log in/i })
    expect(loginLinks.length).toBeGreaterThan(0)
    loginLinks.forEach((link) => {
      expect(link).toHaveAttribute('href', '/login')
    })
  })

  it('shows Back to Dashboard and hides auth CTAs when already authenticated', () => {
    render(<PublicHeader authenticatedRedirectPath="/student/dashboard" />)

    const backToDashboard = screen.getByRole('link', { name: /Back to Dashboard/i })
    expect(backToDashboard).toHaveAttribute('href', '/student/dashboard?view=home')
    expect(screen.queryByRole('link', { name: /Log in/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Sign up/i })).not.toBeInTheDocument()
  })
})
