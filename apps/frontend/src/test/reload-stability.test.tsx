import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import { vi } from 'vitest'

import SignUpRoute from '@/routes/public/signup'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
}))

describe('Reload stability', () => {
  it('keeps the user on the same Sign-Up page after remount', () => {
    const { rerender } = render(<SignUpRoute />)

    expect(
      screen.getByRole('heading', { name: /Welcome to the Proficiency onboarding hub/i }),
    ).toBeInTheDocument()

    rerender(<SignUpRoute />)

    expect(
      screen.getByRole('heading', { name: /Welcome to the Proficiency onboarding hub/i }),
    ).toBeInTheDocument()
  })
})
