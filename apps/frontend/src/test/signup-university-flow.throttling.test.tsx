import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { publicPaths } from '@/routes/paths'
import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'

import { server } from './msw/server'

const API_BASE_URL = getTestApiBase()

function mockNoSession() {
  server.use(
    http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
      HttpResponse.json(
        { error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' }, requestId: 'test-auth' },
        { status: 401 },
      ),
    ),
    http.options(`${API_BASE_URL}/api/v1/auth/session`, () =>
      HttpResponse.text('', { status: 204 }),
    ),
  )
}

async function renderWithRouter(initialEntry: string, queryClient: QueryClient) {
  const history = createMemoryHistory({ initialEntries: [initialEntry] })
  const router = createAppRouter(queryClient, { history })

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  await act(async () => {
    await router.load()
  })

  return router
}

describe('Manual signup throttling UI', () => {
  it('shows resend cooldown messaging and disables the resend button', async () => {
    mockNoSession()
    const now = Date.now()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/public/manual-signup/pending`, () =>
        HttpResponse.json(
          {
            email: 'account@gmail.com',
            otpExpiresAt: new Date(now + 5 * 60 * 1000).toISOString(),
            resendAvailableAt: new Date(now + 60 * 1000).toISOString(),
            verifyLockedUntil: null,
            resendLockedUntil: null,
            emailChangeLockedUntil: null,
            emailChangeRemaining: 3,
          },
          { status: 200 },
        ),
      ),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    await renderWithRouter(publicPaths.signupEmailVerification, queryClient)

    expect(
      await screen.findByRole('heading', { name: /Email Verification/i }, { timeout: 5000 }),
    ).toBeTruthy()

    const resendButton = screen.getByRole('button', { name: /Resend Code/i })
    expect(resendButton).toBeDisabled()
    expect(await screen.findByText(/Resend available in/i)).toBeTruthy()
  })

  it('resends the code and updates the countdown', async () => {
    mockNoSession()
    const now = Date.now()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/public/manual-signup/pending`, () =>
        HttpResponse.json(
          {
            email: 'account@gmail.com',
            otpExpiresAt: new Date(now + 5 * 60 * 1000).toISOString(),
            resendAvailableAt: new Date(now - 5 * 1000).toISOString(),
            verifyLockedUntil: null,
            resendLockedUntil: null,
            emailChangeLockedUntil: null,
            emailChangeRemaining: 3,
          },
          { status: 200 },
        ),
      ),
      http.post(`${API_BASE_URL}/api/v1/public/manual-signup/otp/resend`, () =>
        HttpResponse.json(
          {
            otpExpiresAt: new Date(now + 6 * 60 * 1000).toISOString(),
            resendAvailableAt: new Date(now + 90 * 1000).toISOString(),
            resendLockedUntil: null,
          },
          { status: 200 },
        ),
      ),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    await renderWithRouter(publicPaths.signupEmailVerification, queryClient)

    const user = userEvent.setup()
    const otpInput = await screen.findByLabelText(/Digit 1 of 6/i)
    await waitFor(() => expect(otpInput).not.toBeDisabled())
    await user.type(otpInput, '123456')

    const resendButton = await screen.findByRole('button', { name: /Resend Code/i })
    await waitFor(() => expect(resendButton).not.toBeDisabled())

    await user.click(resendButton)

    expect(
      (
        await screen.findAllByText(
          /We queued a new verification code. The previous code is now invalid. Please allow a short delay for delivery./i,
        )
      ).length,
    ).toBeGreaterThan(0)
    await waitFor(() => expect(screen.getByLabelText(/Digit 1 of 6/i)).toHaveValue('1'))
    await waitFor(() => expect(screen.getByText(/Resend available in/i)).toBeTruthy())
    expect(resendButton).toBeDisabled()
  })
})
