import type { ReactNode } from 'react'

import { http, HttpResponse } from 'msw'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import ForgotPasswordRoute from '@/routes/public/forgot-password'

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

describe('ForgotPassword integration', () => {
  beforeEach(() => {
    navigateMock.mockReset()
  })

  it('shows neutral confirmation when the request succeeds', async () => {
    server.use(
      http.post('http://localhost:8000/api/v1/auth/forgot-password', async () =>
        HttpResponse.json({}, { status: 202 }),
      ),
    )

    const user = userEvent.setup()
    render(<ForgotPasswordRoute />)

    await user.type(screen.getByLabelText(/Email/i), 'student.one@example.edu')
    await user.click(screen.getByRole('button', { name: /Send reset instructions/i }))

    await waitFor(() =>
      expect(
        screen.getByText(
          /If the email is registered, you will receive reset instructions shortly/i,
        ),
      ).toBeInTheDocument(),
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('maintains neutral copy when rate limits respond', async () => {
    server.use(
      http.post('http://localhost:8000/api/v1/auth/forgot-password', async () =>
        HttpResponse.json(
          {
            error: {
              code: 'RATE_LIMIT',
              message: 'Too many requests',
            },
          },
          { status: 429 },
        ),
      ),
    )

    const user = userEvent.setup()
    render(<ForgotPasswordRoute />)

    await user.type(screen.getByLabelText(/Email/i), 'student.one@example.edu')
    await user.click(screen.getByRole('button', { name: /Send reset instructions/i }))

    await waitFor(() =>
      expect(
        screen.getByText(
          /If the email is registered, you will receive reset instructions shortly/i,
        ),
      ).toBeInTheDocument(),
    )

    expect(
      screen.getByText(/Too many requests\. Please wait a moment before trying again\./i),
    ).toBeInTheDocument()
  })
})
