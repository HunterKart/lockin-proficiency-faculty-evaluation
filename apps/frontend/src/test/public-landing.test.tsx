import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import PublicFooter from '@/components/layout/PublicFooter'
import PublicHeader from '@/components/layout/PublicHeader'
import TermsModal from '@/components/legal/TermsModal'
import PublicHomeRoute from '@/routes/public/home'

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

describe('Public landing experience', () => {
  it('renders navigation links and actions in the header', () => {
    render(<PublicHeader />)

    expect(screen.getAllByRole('link', { name: /home/i })).not.toHaveLength(0)
    expect(screen.getByRole('link', { name: /About Us/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Contact Us/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Log in/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Sign up/i })).toBeInTheDocument()
  })

  it('invokes footer terms handler when button is pressed', async () => {
    const user = userEvent.setup()
    const onOpenTerms = vi.fn()

    render(<PublicFooter termsOpen={false} onOpenTerms={onOpenTerms} />)

    await user.click(screen.getByRole('button', { name: /Terms & Conditions/i }))
    expect(onOpenTerms).toHaveBeenCalledTimes(1)
  })

  it('renders hero messaging and highlight list', () => {
    render(<PublicHomeRoute />)

    expect(
      screen.getByRole('heading', {
        name: /Smarter faculty evaluations—powered by real-time student feedback\./i,
      }),
    ).toBeInTheDocument()

    const highlights = screen.getAllByRole('listitem')
    expect(highlights).toHaveLength(3)
    expect(highlights[0].textContent).toMatch(/collect student feedback/i)
  })

  it('shows terms modal content when open', () => {
    render(<TermsModal open onOpenChange={vi.fn()} />)

    expect(
      screen.getByRole('heading', { name: /Terms & Conditions/i, level: 2 }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/These guidelines explain how prospective institutions/i),
    ).toBeInTheDocument()
  })
})
