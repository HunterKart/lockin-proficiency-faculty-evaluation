import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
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

function renderWithRouter(initialEntry: string, queryClient: QueryClient) {
  const history = createMemoryHistory({ initialEntries: [initialEntry] })
  const router = createAppRouter(queryClient, { history })

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return router
}

describe('Sign up with your University flow', () => {
  it('completes the happy path from access code to success', async () => {
    mockNoSession()

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    renderWithRouter(publicPaths.signupVerifyInvitation, queryClient)

    const user = userEvent.setup()

    const accessCodeInput = await screen.findByLabelText(/Access Code/i)
    await user.type(accessCodeInput, 'CODE0000')
    await user.click(screen.getByRole('button', { name: /Verify Code/i }))

    expect(await screen.findByRole('heading', { name: /Account Details/i })).toBeTruthy()

    await user.selectOptions(screen.getByLabelText(/Department/i), '1')
    const programSelect = screen.getByLabelText(/Program/i)
    await waitFor(() => expect(programSelect).not.toBeDisabled())
    await user.selectOptions(programSelect, '11')

    await user.type(screen.getByLabelText(/University ID/i), '23210792')
    await user.type(screen.getByLabelText(/Email/i), 'account@gmail.com')
    await user.type(screen.getByLabelText(/First Name/i), 'John')
    await user.type(screen.getByLabelText(/Last Name/i), 'Doe')
    await waitFor(() => expect(screen.getByLabelText(/Username/i)).toHaveValue('tu-23210792'))

    await user.click(screen.getByRole('button', { name: /Continue/i }))

    expect(await screen.findByRole('heading', { name: /Set Password/i })).toBeTruthy()

    await user.type(screen.getByLabelText(/^Password$/i), 'Passw0rd!@')
    await user.type(screen.getByLabelText(/Confirm Password/i), 'Passw0rd!@')
    await user.click(screen.getByRole('button', { name: /Create Account/i }))

    expect(await screen.findByRole('heading', { name: /Email Verification/i })).toBeTruthy()

    const otpInput = await screen.findByLabelText(/Digit 1 of 6/i)
    await waitFor(() => expect(otpInput).not.toBeDisabled())
    await user.type(otpInput, '123456')
    await user.click(screen.getByRole('button', { name: /Verify Code/i }))

    expect(await screen.findByRole('heading', { name: /Account Created/i })).toBeTruthy()
  })

  it('resumes pending signup when cookie is missing', async () => {
    mockNoSession()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/public/manual-signup/pending`, () =>
        HttpResponse.json(
          { error: { code: 'PENDING_TOKEN_INVALID', message: 'Invalid token.' }, requestId: 't1' },
          { status: 401 },
        ),
      ),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    renderWithRouter(publicPaths.signupEmailVerification, queryClient)

    const user = userEvent.setup()
    const identifierInput = await screen.findByLabelText(/Email or username/i)
    await user.type(identifierInput, 'account@gmail.com')
    await user.type(screen.getByLabelText(/^Password$/i), 'Passw0rd!@')
    await user.click(screen.getByRole('button', { name: /Resume Verification/i }))

    const otpInput = await screen.findByLabelText(/Digit 1 of 6/i)
    await waitFor(() => expect(otpInput).not.toBeDisabled())
  })

  it('uses manual-signup reset endpoints when flow is manual-signup-pending', async () => {
    mockNoSession()
    let requestIdentifier = ''
    server.use(
      http.post(
        `${API_BASE_URL}/api/v1/public/manual-signup/password/reset/request`,
        async ({ request }) => {
          const body = (await request.json()) as { identifier?: string }
          requestIdentifier = body.identifier ?? ''
          return HttpResponse.json(
            { message: 'If an account exists, instructions will be sent shortly.' },
            { status: 200 },
          )
        },
      ),
      http.post(
        `${API_BASE_URL}/api/v1/public/manual-signup/password/reset/confirm`,
        async ({ request }) => {
          const body = (await request.json()) as { token?: string }
          return body.token
            ? HttpResponse.json({ ok: true }, { status: 200 })
            : HttpResponse.json(
                { error: { code: 'INVALID', message: 'Invalid token.' }, requestId: 't2' },
                { status: 400 },
              )
        },
      ),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    renderWithRouter(`${publicPaths.forgotPassword}?flow=manual-signup-pending`, queryClient)

    const user = userEvent.setup()
    await user.type(await screen.findByLabelText(/Email or username/i), 'account@gmail.com')
    await user.click(screen.getByRole('button', { name: /Send reset instructions/i }))

    expect(requestIdentifier).toBe('account@gmail.com')
    expect(await screen.findByText(/instructions will be sent shortly/i)).toBeTruthy()

    const resetQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    renderWithRouter(
      `${publicPaths.resetPassword}?token=manual-token&flow=manual-signup-pending`,
      resetQueryClient,
    )

    await user.type(await screen.findByLabelText(/^New Password$/i), 'NewPass!2')
    await user.type(screen.getByLabelText(/Confirm New Password/i), 'NewPass!2')
    await user.click(screen.getByRole('button', { name: /Reset password/i }))

    expect(await screen.findByRole('heading', { name: /Email Verification/i })).toBeTruthy()
  })

  it('retains draft values when navigating back', async () => {
    mockNoSession()

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    renderWithRouter(publicPaths.signupVerifyInvitation, queryClient)

    const user = userEvent.setup()

    const accessCodeInput = await screen.findByLabelText(/Access Code/i)
    await user.type(accessCodeInput, 'CODE0000')
    await user.click(screen.getByRole('button', { name: /Verify Code/i }))

    expect(await screen.findByRole('heading', { name: /Account Details/i })).toBeTruthy()

    await user.selectOptions(screen.getByLabelText(/Department/i), '1')
    const programSelect = screen.getByLabelText(/Program/i)
    await waitFor(() => expect(programSelect).not.toBeDisabled())
    await user.selectOptions(programSelect, '11')

    await user.type(screen.getByLabelText(/University ID/i), '23210792')
    await user.type(screen.getByLabelText(/Email/i), 'account@gmail.com')
    await user.type(screen.getByLabelText(/First Name/i), 'John')
    await user.type(screen.getByLabelText(/Last Name/i), 'Doe')
    await waitFor(() => expect(screen.getByLabelText(/Username/i)).toHaveValue('tu-23210792'))

    await user.click(screen.getByRole('button', { name: /Continue/i }))

    expect(await screen.findByRole('heading', { name: /Set Password/i })).toBeTruthy()

    await user.type(screen.getByLabelText(/^Password$/i), 'Passw0rd!@')
    await user.type(screen.getByLabelText(/Confirm Password/i), 'Passw0rd!@')

    await user.click(screen.getByRole('button', { name: /Back to Account Details/i }))

    expect(await screen.findByRole('heading', { name: /Account Details/i })).toBeTruthy()
    expect(screen.getByLabelText(/University ID/i)).toHaveValue('23210792')
    expect(screen.getByLabelText(/Email/i)).toHaveValue('account@gmail.com')
    expect(screen.getByLabelText(/First Name/i)).toHaveValue('John')
    expect(screen.getByLabelText(/Last Name/i)).toHaveValue('Doe')
    expect(screen.getByLabelText(/Username/i)).toHaveValue('tu-23210792')

    await user.click(screen.getByRole('button', { name: /Continue/i }))

    const passwordInput = await screen.findByLabelText(/^Password$/i)
    expect(passwordInput).toHaveValue('Passw0rd!@')
    expect(screen.getByLabelText(/Confirm Password/i)).toHaveValue('Passw0rd!@')

    await user.click(screen.getByRole('button', { name: /Back to Account Details/i }))
    expect(await screen.findByRole('heading', { name: /Account Details/i })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Back to Verify Invitation/i }))

    const accessCode = await screen.findByLabelText(/Access Code/i)
    expect(accessCode).toHaveValue('CODE0000')
  })
})
