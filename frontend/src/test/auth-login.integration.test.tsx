import type { ReactNode } from 'react'

import { http, HttpResponse } from 'msw'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import LoginRoute from '@/routes/public/login'

import { server } from './msw/server'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
}))

describe('LoginRoute authentication flow', () => {
  beforeEach(() => {
    navigateMock.mockReset()
    window.localStorage.clear()
  })

  it('routes standard users to their dashboard path on success', async () => {
    server.use(
      http.post('http://localhost:8000/api/v1/auth/login', async () =>
        HttpResponse.json({ role: 'student', tenantId: 1 }, { status: 200 }),
      ),
    )

    const user = userEvent.setup()
    render(<LoginRoute />)

    await user.type(screen.getByLabelText(/Email or Username/i), 'student.one@example.edu')
    await user.type(screen.getByLabelText(/Password/i), 'Password!1')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith({ to: '/dashboard/student' }))
  })

  it('shows neutral error message on invalid credentials', async () => {
    server.use(
      http.post('http://localhost:8000/api/v1/auth/login', async () =>
        HttpResponse.json(
          {
            error: { code: 'AUTH_NEUTRAL', message: 'Invalid credentials or not allowed at this time.' },
            requestId: 'test-request',
          },
          { status: 401 },
        ),
      ),
    )

    const user = userEvent.setup()
    render(<LoginRoute />)

    await user.type(screen.getByLabelText(/Email or Username/i), 'invalid@example.edu')
    await user.type(screen.getByLabelText(/Password/i), 'wrong-password')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await screen.findByText(/Invalid credentials or not allowed at this time/i)
    expect(navigateMock).not.toHaveBeenCalled()
  })
})
