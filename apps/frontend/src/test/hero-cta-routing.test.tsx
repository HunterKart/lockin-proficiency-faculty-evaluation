import { render, screen } from '@testing-library/react'

import PublicHomeRoute from '@/routes/public/home'

describe('Hero CTA routing', () => {
  it('routes primary CTA to /signup and secondary CTA to /login', () => {
    render(<PublicHomeRoute />)

    const signUpLink = screen.getByRole('link', { name: /sign up/i })
    expect(signUpLink).toHaveAttribute('href', '/signup')

    const loginLink = screen.getByRole('link', { name: /log in/i })
    expect(loginLink).toHaveAttribute('href', '/login')
  })
})
