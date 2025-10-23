import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import LoginRoute from '@/routes/public/login'
import UniversityRegisterRoute from '@/routes/public/signup/university-register'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
}))

describe('Placeholder primary actions remain non-destructive', () => {
  beforeEach(() => {
    navigateMock.mockClear()
  })

  it('keeps Step 2 registration button as a coming soon placeholder', async () => {
    const user = userEvent.setup()
    render(<UniversityRegisterRoute />)

    await user.click(screen.getByRole('button', { name: /Submit registration request/i }))

    expect(screen.getByText(/Coming soon/i)).toBeInTheDocument()
    expect(navigateMock).not.toHaveBeenCalled()
  })

  it('keeps login submission as a coming soon placeholder', async () => {
    const user = userEvent.setup()
    render(<LoginRoute />)

    await user.click(screen.getByRole('button', { name: /^Log in$/i }))

    expect(screen.getByText(/Coming soon/i)).toBeInTheDocument()
    expect(navigateMock).not.toHaveBeenCalledWith({ to: expect.any(String) })
  })
})
