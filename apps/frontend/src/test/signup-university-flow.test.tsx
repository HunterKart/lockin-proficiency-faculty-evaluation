import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createBrowserHistory, createMemoryHistory } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { resetManualSignupDraft, setManualSignupDraftStep1 } from '@/lib/manual-signup/draft'
import { publicPaths } from '@/routes/paths'
import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { createTestQueryClient, selectOptionByLabel } from '@/test/utils'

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

function renderWithBrowserRouter(initialEntry: string, queryClient: QueryClient) {
  window.history.replaceState({}, '', initialEntry)
  const history = createBrowserHistory()
  const router = createAppRouter(queryClient, { history })

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return router
}

describe('Sign up with your University flow', { timeout: 45000 }, () => {
  beforeEach(() => {
    resetManualSignupDraft()
  })

  it('generates username suggestions for short numeric school IDs without repeated digits', async () => {
    mockNoSession()

    const queryClient = createTestQueryClient()
    renderWithRouter(publicPaths.signupVerifyInvitation, queryClient)

    const user = userEvent.setup()
    const accessCodeInput = await screen.findByLabelText(/Access Code/i)
    await user.type(accessCodeInput, 'CODE0000')
    await user.click(screen.getByRole('button', { name: /Verify Code/i }))

    expect(await screen.findByRole('heading', { name: /Account Details/i })).toBeTruthy()

    await user.type(screen.getByLabelText(/University\/School ID/i), '2')
    await waitFor(() => expect(screen.getByLabelText(/Username/i)).toHaveValue('tu-20000'))
  })

  it('accepts school IDs with underscores and hyphens during manual signup', async () => {
    mockNoSession()

    const queryClient = createTestQueryClient()
    renderWithRouter(publicPaths.signupVerifyInvitation, queryClient)

    const user = userEvent.setup()
    const accessCodeInput = await screen.findByLabelText(/Access Code/i)
    await user.type(accessCodeInput, 'CODE0000')
    await user.click(screen.getByRole('button', { name: /Verify Code/i }))

    expect(await screen.findByRole('heading', { name: /Account Details/i })).toBeTruthy()

    await selectOptionByLabel(user, /Department/i, /College of Computer Studies/i)
    const programSelect = screen.getByRole('combobox', { name: /Program/i })
    await waitFor(() => expect(programSelect).not.toBeDisabled())
    await selectOptionByLabel(
      user,
      /Program/i,
      /BSIT · Bachelor of Science in Information Technology/i,
    )

    await user.type(screen.getByLabelText(/University\/School ID/i), 'TU-2024_01')
    await user.type(screen.getByLabelText(/Email/i), 'account@gmail.com')
    await user.type(screen.getByLabelText(/First Name/i), 'John Angel')
    await user.type(screen.getByLabelText(/Last Name/i), 'De Jesus')

    await user.click(screen.getByRole('button', { name: /Continue/i }))

    expect(await screen.findByRole('heading', { name: /Set Password/i })).toBeTruthy()
  })

  it('completes the happy path from access code to success', async () => {
    mockNoSession()

    const queryClient = createTestQueryClient()
    renderWithRouter(publicPaths.signupVerifyInvitation, queryClient)

    const user = userEvent.setup()

    const accessCodeInput = await screen.findByLabelText(/Access Code/i)
    await user.type(accessCodeInput, 'CODE0000')
    await user.click(screen.getByRole('button', { name: /Verify Code/i }))

    expect(await screen.findByRole('heading', { name: /Account Details/i })).toBeTruthy()

    await selectOptionByLabel(user, /Department/i, /College of Computer Studies/i)
    const programSelect = screen.getByRole('combobox', { name: /Program/i })
    await waitFor(() => expect(programSelect).not.toBeDisabled())
    await selectOptionByLabel(
      user,
      /Program/i,
      /BSIT · Bachelor of Science in Information Technology/i,
    )

    await user.type(screen.getByLabelText(/University\/School ID/i), '23210792')
    await user.type(screen.getByLabelText(/Email/i), 'account@gmail.com')
    await user.type(screen.getByLabelText(/First Name/i), 'John Angel')
    await user.type(screen.getByLabelText(/Last Name/i), 'De Jesus')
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

  it('returns to /signup when Step 1 is opened from the sign-up chooser', async () => {
    mockNoSession()

    const queryClient = createTestQueryClient()
    const router = renderWithRouter(publicPaths.signup, queryClient)

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /^Create Account$/i }))
    expect(await screen.findByRole('heading', { name: /Verify Invitation/i })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Back$/i }))
    await waitFor(() => expect(router.state.location.pathname).toBe(publicPaths.signup))
  })

  it('redirects Step 2 to Step 1 when signup progress is missing', async () => {
    mockNoSession()

    const queryClient = createTestQueryClient()
    const router = renderWithRouter(publicPaths.signupAccountDetails, queryClient)

    expect(await screen.findByRole('heading', { name: /Verify Invitation/i })).toBeTruthy()
    expect(await screen.findByText(/couldn’t find your previous signup steps/i)).toBeTruthy()
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(publicPaths.signupVerifyInvitation),
    )
  })

  it('redirects Step 3 to Step 1 when signup progress is missing', async () => {
    mockNoSession()

    const queryClient = createTestQueryClient()
    const router = renderWithRouter(publicPaths.signupSetPassword, queryClient)

    expect(await screen.findByRole('heading', { name: /Verify Invitation/i })).toBeTruthy()
    expect(await screen.findByText(/couldn’t find your previous signup steps/i)).toBeTruthy()
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(publicPaths.signupVerifyInvitation),
    )
  })

  it('redirects expired signup tickets to Step 1 with an expiry notice', async () => {
    mockNoSession()
    setManualSignupDraftStep1({
      accessCode: 'CODE0000',
      ticket: 'ticket-expired',
      ticketExpiresAt: new Date(Date.now() - 60_000).toISOString(),
    })

    const queryClient = createTestQueryClient()
    const router = renderWithRouter(publicPaths.signupAccountDetails, queryClient)

    expect(await screen.findByRole('heading', { name: /Verify Invitation/i })).toBeTruthy()
    expect(await screen.findByText(/verification session expired/i)).toBeTruthy()
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(publicPaths.signupVerifyInvitation),
    )
  })

  it('returns to /login when Step 1 is opened from login', async () => {
    mockNoSession()

    const queryClient = createTestQueryClient()
    const router = renderWithRouter(publicPaths.login, queryClient)

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /^Sign up$/i }))
    await user.click(await screen.findByRole('button', { name: /Continue to Sign up/i }))

    expect(await screen.findByRole('heading', { name: /Verify Invitation/i })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Back to Log in/i }))
    await waitFor(() => expect(router.state.location.pathname).toBe(publicPaths.login))
    expect(await screen.findByRole('heading', { name: /^Log in$/i })).toBeTruthy()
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

    const queryClient = createTestQueryClient()
    renderWithRouter(publicPaths.signupEmailVerification, queryClient)

    const user = userEvent.setup()
    const identifierInput = await screen.findByLabelText(/Email or username/i)
    await user.type(identifierInput, 'account@gmail.com')
    await user.type(screen.getByLabelText(/^Password$/i), 'Passw0rd!@')
    await user.click(screen.getByRole('button', { name: /Resume Verification/i }))

    const otpInput = await screen.findByLabelText(/Digit 1 of 6/i)
    await waitFor(() => expect(otpInput).not.toBeDisabled())
  })

  it('prompts and discards pending signup when leaving email verification', async () => {
    mockNoSession()
    let discardCalls = 0
    server.use(
      http.post(`${API_BASE_URL}/api/v1/public/manual-signup/pending/discard`, () => {
        discardCalls += 1
        return HttpResponse.json({ ok: true, cleaned: true }, { status: 200 })
      }),
    )

    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    try {
      const queryClient = createTestQueryClient()
      const router = renderWithBrowserRouter(publicPaths.signupEmailVerification, queryClient)

      const user = userEvent.setup()
      expect(await screen.findByRole('heading', { name: /Email Verification/i })).toBeTruthy()

      await user.click(screen.getByRole('link', { name: /Go to Home/i }))
      expect(await screen.findByRole('dialog', { name: /Unsaved changes/i })).toBeTruthy()

      await user.click(screen.getByRole('button', { name: /Leave and discard inputs/i }))

      await waitFor(() => expect(discardCalls).toBe(1))
      await waitFor(() => expect(router.state.location.pathname).toBe(publicPaths.home))
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows resume guidance when access code is exhausted by a pending signup', async () => {
    mockNoSession()
    server.use(
      http.post(`${API_BASE_URL}/api/v1/public/manual-signup/access-code/verify`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_EXHAUSTED',
              message: 'Access code is no longer available.',
            },
            requestId: 'req-exhausted',
          },
          { status: 409 },
        ),
      ),
    )

    const queryClient = createTestQueryClient()
    renderWithRouter(publicPaths.signupVerifyInvitation, queryClient)

    const user = userEvent.setup()
    await user.type(await screen.findByLabelText(/Access Code/i), 'CODE0000')
    await user.click(screen.getByRole('button', { name: /Verify Code/i }))

    expect(
      await screen.findByText(/continue to Email Verification and use Resume Verification/i),
    ).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Resume Pending Signup/i }))
    expect(await screen.findByRole('heading', { name: /Email Verification/i })).toBeTruthy()
  })

  it('requires the current signup password before changing pending email', async () => {
    mockNoSession()

    const queryClient = createTestQueryClient()
    renderWithRouter(publicPaths.signupEmailVerification, queryClient)

    const user = userEvent.setup()
    expect(await screen.findByRole('heading', { name: /Email Verification/i })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Change email address/i }))
    const changeEmailInput = screen.getByLabelText(/New email address/i)
    await user.type(changeEmailInput, 'account@gmail.com')

    expect(await screen.findByText(/must be different from your current email/i)).toBeTruthy()

    await user.clear(changeEmailInput)
    await user.type(changeEmailInput, 'account+next@gmail.com')

    const updateButton = screen.getByRole('button', { name: /Update email/i })
    expect(updateButton).toBeDisabled()

    const passwordInput = screen.getByLabelText(/Current signup password/i)
    await user.type(passwordInput, 'short')
    expect(
      await screen.findByText(
        /Enter at least 8 characters so we can show the verification challenge/i,
      ),
    ).toBeTruthy()
    expect(updateButton).toBeDisabled()

    await user.clear(passwordInput)
    await user.type(passwordInput, 'Passw0rd!@')
    expect(updateButton).not.toBeDisabled()

    await user.click(updateButton)
    expect(
      (await screen.findAllByText(/sending a new verification code to your updated email now/i))
        .length,
    ).toBeGreaterThan(0)
  })

  it('shows confirmation feedback after editing account details during verification', async () => {
    mockNoSession()

    const queryClient = createTestQueryClient()
    renderWithRouter(publicPaths.signupEmailVerification, queryClient)

    const user = userEvent.setup()
    expect(await screen.findByRole('heading', { name: /Email Verification/i })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Edit account details/i }))
    expect(await screen.findByRole('dialog', { name: /Edit account details/i })).toBeTruthy()

    const lastNameInput = await screen.findByLabelText(/Last Name/i)
    await user.clear(lastNameInput)
    await user.type(lastNameInput, 'Santos')

    const saveButton = screen.getByRole('button', { name: /Save Changes/i })
    expect(saveButton).not.toBeDisabled()
    await user.click(saveButton)

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: /Edit account details/i }),
      ).not.toBeInTheDocument(),
    )
    expect(
      (await screen.findAllByText(/Account details updated successfully/i)).length,
    ).toBeGreaterThan(0)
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

    const queryClient = createTestQueryClient()
    renderWithRouter(`${publicPaths.forgotPassword}?flow=manual-signup-pending`, queryClient)

    const user = userEvent.setup()
    await user.type(await screen.findByLabelText(/Email or username/i), 'account@gmail.com')
    await user.click(screen.getByRole('button', { name: /Send reset instructions/i }))

    expect(requestIdentifier).toBe('account@gmail.com')
    expect(await screen.findByText(/instructions will be sent shortly/i)).toBeTruthy()

    const resetQueryClient = createTestQueryClient()
    renderWithRouter(
      `${publicPaths.resetPassword}?token=manual-token&flow=manual-signup-pending`,
      resetQueryClient,
    )

    await user.type(await screen.findByLabelText(/^New Password$/i), 'NewPass!2')
    await user.type(screen.getByLabelText(/Confirm New Password/i), 'NewPass!2')
    await user.click(screen.getByRole('button', { name: /Reset password/i }))

    expect(await screen.findByRole('heading', { name: /Email Verification/i })).toBeTruthy()
  })

  it('retains draft values within steps but discards when returning to step 1', async () => {
    mockNoSession()

    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    try {
      const queryClient = createTestQueryClient()
      renderWithBrowserRouter(publicPaths.signupVerifyInvitation, queryClient)

      const user = userEvent.setup()

      const accessCodeInput = await screen.findByLabelText(/Access Code/i)
      await user.type(accessCodeInput, 'CODE0000')
      await user.click(screen.getByRole('button', { name: /Verify Code/i }))

      expect(await screen.findByRole('heading', { name: /Account Details/i })).toBeTruthy()

      await selectOptionByLabel(user, /Department/i, /College of Computer Studies/i)
      const programSelect = screen.getByRole('combobox', { name: /Program/i })
      await waitFor(() => expect(programSelect).not.toBeDisabled())
      await selectOptionByLabel(
        user,
        /Program/i,
        /BSIT · Bachelor of Science in Information Technology/i,
      )

      await user.type(screen.getByLabelText(/University\/School ID/i), '23210792')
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
      expect(screen.getByLabelText(/University\/School ID/i)).toHaveValue('23210792')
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
      expect(
        await screen.findByRole('dialog', { name: /Discard current signup progress/i }),
      ).toBeTruthy()
      expect(
        screen.getByText(/Returning to Step 1 will clear your current manual signup progress/i),
      ).toBeTruthy()

      await user.click(screen.getByRole('button', { name: /Discard and go to Step 1/i }))

      const accessCode = await screen.findByLabelText(/Access Code/i)
      expect(accessCode).toHaveValue('')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('prompts before leaving Step 3 even when password fields are empty', async () => {
    mockNoSession()

    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    try {
      const queryClient = createTestQueryClient()
      const router = renderWithBrowserRouter(publicPaths.signupVerifyInvitation, queryClient)
      const user = userEvent.setup()

      await user.type(await screen.findByLabelText(/Access Code/i), 'CODE0000')
      await user.click(screen.getByRole('button', { name: /Verify Code/i }))
      expect(await screen.findByRole('heading', { name: /Account Details/i })).toBeTruthy()

      await selectOptionByLabel(user, /Department/i, /College of Computer Studies/i)
      const programSelect = screen.getByRole('combobox', { name: /Program/i })
      await waitFor(() => expect(programSelect).not.toBeDisabled())
      await selectOptionByLabel(
        user,
        /Program/i,
        /BSIT · Bachelor of Science in Information Technology/i,
      )

      await user.type(screen.getByLabelText(/University\/School ID/i), '23210792')
      await user.type(screen.getByLabelText(/Email/i), 'account@gmail.com')
      await user.type(screen.getByLabelText(/First Name/i), 'John')
      await user.type(screen.getByLabelText(/Last Name/i), 'Doe')

      await user.click(screen.getByRole('button', { name: /Continue/i }))
      expect(await screen.findByRole('heading', { name: /Set Password/i })).toBeTruthy()

      await user.click(screen.getByRole('link', { name: /Go to Home/i }))
      expect(await screen.findByRole('dialog', { name: /Unsaved changes/i })).toBeTruthy()

      await user.click(screen.getByRole('button', { name: /Continue Editing/i }))
      await waitFor(() =>
        expect(router.state.location.pathname).toBe(publicPaths.signupSetPassword),
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
