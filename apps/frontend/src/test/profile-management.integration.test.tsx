import { http, HttpResponse } from 'msw'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { server } from './msw/server'

const API_BASE_URL = getTestApiBase()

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

describe('Manage Profile (US3) end-to-end UI', () => {
  it('edits profile fields, changes password, initiates/confirms email change, and uploads/removes avatar', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    type TestProfile = {
      university_id: number
      school_id: string
      first_name: string
      last_name: string
      middle_name: string | null
      username: string
      token_version: number
      profile_image_path: string | null
      email?: string
    }

    let currentProfile: TestProfile = {
      university_id: 1,
      school_id: 'S-2000',
      first_name: 'Alice',
      last_name: 'Anderson',
      middle_name: null as string | null,
      username: 'alice.a',
      token_version: 1,
      profile_image_path: 'uploads/profile_images/initial.png',
      email: 'alice.a@example.edu',
    }
    let passwordChangeAttempts = 0
    let pendingEmail: string | null = null

    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          { userId: 1, role: 'student', tenantId: 1, redirectPath: '/student/dashboard' },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/users/me/preferences`, () =>
        HttpResponse.json(
          { theme_mode: 'system', panel_collapsed: false, admin_group_state: null },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(currentProfile, { status: 200 }),
      ),
      http.patch(`${API_BASE_URL}/api/v1/users/me`, async ({ request }) => {
        const body = (await request.json()) as Partial<typeof currentProfile>
        currentProfile = { ...currentProfile, ...body }
        return HttpResponse.json(currentProfile, { status: 200 })
      }),
      http.post(`${API_BASE_URL}/api/v1/auth/password/change`, async () => {
        passwordChangeAttempts += 1
        if (passwordChangeAttempts === 1) {
          return HttpResponse.json(
            { error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' }, requestId: 'x' },
            { status: 400 },
          )
        }
        return HttpResponse.json(
          {
            message: 'If the change can proceed, your password will be updated shortly.',
            policy: {
              accepted: true,
              attemptIndex: 1,
              cooldown: {
                active: true,
                secondsRemaining: 900,
                endsAt: new Date(Date.now() + 900_000).toISOString(),
              },
              daily: { limitReached: false, nextAllowedAt: null },
              verification: { required: false, passed: true, provider: null, error: null },
              ipBackstop: { status: 'none', retryAfterSeconds: null },
            },
            requestId: 'pw-change',
            changed: true,
          },
          { status: 200 },
        )
      }),
      http.post(`${API_BASE_URL}/api/v1/users/me/email/change-initiate`, async ({ request }) => {
        const body = (await request.json()) as { new_email: string }
        pendingEmail = body.new_email
        return HttpResponse.json(
          {
            message:
              'If this email can be updated, confirmation instructions will be sent shortly.',
            policy: {
              accepted: true,
              attemptIndex: 1,
              cooldown: {
                active: true,
                secondsRemaining: 900,
                endsAt: new Date(Date.now() + 900_000).toISOString(),
              },
              daily: { limitReached: false, nextAllowedAt: null },
              verification: { required: false, passed: true, provider: null, error: null },
              ipBackstop: { status: 'none', retryAfterSeconds: null },
            },
            requestId: 'email-change',
          },
          { status: 202 },
        )
      }),
      http.get(`${API_BASE_URL}/api/v1/users/me/email/change-status`, () => {
        if (pendingEmail) {
          return HttpResponse.json({ pending: true, new_email: pendingEmail }, { status: 200 })
        }
        return HttpResponse.json({ pending: false }, { status: 200 })
      }),
      http.post(`${API_BASE_URL}/api/v1/users/me/email/change-confirm`, async () => {
        if (!pendingEmail) {
          return HttpResponse.json(
            { error: { code: 'EMAIL_CHANGE_TOKEN_INVALID', message: 'Invalid' }, requestId: 'y' },
            { status: 400 },
          )
        }
        currentProfile = { ...currentProfile, email: pendingEmail }
        pendingEmail = null
        return HttpResponse.json({ email: currentProfile.email }, { status: 200 })
      }),
      http.post(`${API_BASE_URL}/api/v1/users/me/profile-image`, () => {
        currentProfile = {
          ...currentProfile,
          profile_image_path: 'uploads/profile_images/1-updated.png',
        }
        return HttpResponse.json(
          { url: '/static/uploads/profile_images/1-updated.png' },
          { status: 201 },
        )
      }),
      http.delete(`${API_BASE_URL}/api/v1/users/me/profile-image`, () => {
        currentProfile = { ...currentProfile, profile_image_path: null }
        return HttpResponse.text('', { status: 204 })
      }),
    )

    renderWithRouter('/student/dashboard?view=profile', queryClient)

    // ManageProfile fields populated
    const firstName = await screen.findByLabelText(/first name/i, undefined, { timeout: 5000 })
    const lastName = await screen.findByLabelText(/last name/i, undefined, { timeout: 5000 })
    const username = await screen.findByLabelText(/username/i, undefined, { timeout: 5000 })
    expect((firstName as HTMLInputElement).value).toBe('Alice')
    expect((lastName as HTMLInputElement).value).toBe('Anderson')
    expect((username as HTMLInputElement).value).toBe('alice.a')

    // Save profile changes
    await userEvent.clear(firstName)
    await userEvent.type(firstName, 'Alicia')
    const saveBtn = await screen.findByRole('button', { name: /save changes/i })
    await userEvent.click(saveBtn)
    await waitFor(() => expect(saveBtn).toBeEnabled())

    // Password change: first attempt error, second success
    const passwordHeading = await screen.findByRole('heading', { name: /^Password$/i })
    const passwordSection = (passwordHeading.closest('section') ?? document.body) as HTMLElement
    const currentPassword = await within(passwordSection).findByPlaceholderText(/current password/i)
    const [newPassword] = await screen.findAllByLabelText(/new password/i)
    const confirmNewPassword =
      await within(passwordSection).findByPlaceholderText(/confirm new password/i)
    const changeBtn = await within(passwordSection).findByRole('button', {
      name: /change password/i,
    })

    await userEvent.type(currentPassword, 'WrongPass!1')
    await userEvent.type(newPassword, 'NewPass!1')
    await userEvent.type(confirmNewPassword, 'NewPass!1')
    await userEvent.click(changeBtn)
    await screen.findByText(/unable to change password/i)

    await userEvent.clear(currentPassword)
    await userEvent.clear(newPassword)
    await userEvent.clear(confirmNewPassword)
    await userEvent.type(currentPassword, 'ValidPass!1')
    await userEvent.type(newPassword, 'NewPass!1')
    await userEvent.type(confirmNewPassword, 'NewPass!1')
    await userEvent.click(changeBtn)
    await screen.findByText(/your password has been changed/i)

    // Email change initiate → pending → confirm
    const emailHeading = await screen.findByRole('heading', { name: /^Email$/i })
    const emailSection = (emailHeading.closest('section') ?? document.body) as HTMLElement
    const currentEmailInput = await within(emailSection).findByRole('textbox', {
      name: /^current email$/i,
    })
    const emailInput = within(emailSection).getByPlaceholderText(/^New email$/i) as HTMLInputElement
    const emailConfirmInput = within(emailSection).getByPlaceholderText(
      /^Confirm new email$/i,
    ) as HTMLInputElement
    const emailInitBtn = await screen.findByRole('button', { name: /initiate email change/i })
    await userEvent.type(currentEmailInput, 'change.me@example.edu')
    await userEvent.type(emailInput, 'new@example.edu')
    await userEvent.type(emailConfirmInput, 'new@example.edu')
    await userEvent.click(emailInitBtn)
    // Modal appears requesting account password
    const pwdField = await screen.findByLabelText(/account password/i)
    await userEvent.type(pwdField, 'ValidPass!1')
    await userEvent.click(screen.getByRole('button', { name: /confirm/i }))
    await screen.findByText(/pending — new email/i)

    // Reveal the manual token input (now hidden behind a collapsible)
    await userEvent.click(
      within(emailSection).getByRole('button', { name: /enter token manually/i }),
    )
    const tokenInput = await within(emailSection).findByPlaceholderText(/^Confirmation token$/i)
    const tokenBtn = await within(emailSection).findByRole('button', {
      name: /confirm email change/i,
    })
    await userEvent.type(tokenInput, 'token-123')
    await userEvent.click(tokenBtn)
    await screen.findByText(/your email has been updated/i)

    // Initial avatar uses existing path
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument()

    // Avatar upload and remove
    const fileInput = await screen.findByLabelText(/file/i)
    const file = new File([new Uint8Array([0, 1, 2, 3])], 'avatar.png', { type: 'image/png' })
    await userEvent.upload(fileInput, file)

    const uploadBtn = await screen.findByRole('button', { name: /upload/i })
    await userEvent.click(uploadBtn)
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument()

    const removeBtn = await screen.findByRole('button', { name: /remove/i })
    await userEvent.click(removeBtn)
    await screen.findByText(/profile image removed/i)
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument()
  }, 30000)

  it('keeps remove disabled when no profile image exists', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          { userId: 1, role: 'student', tenantId: 1, redirectPath: '/student/dashboard' },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/users/me/preferences`, () =>
        HttpResponse.json(
          { theme_mode: 'system', panel_collapsed: false, admin_group_state: null },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(
          {
            university_id: 1,
            school_id: 'S-2000',
            first_name: 'Alice',
            last_name: 'Anderson',
            middle_name: null,
            username: 'alice.a',
            token_version: 1,
            profile_image_path: null,
            email: 'alice.a@example.edu',
          },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/users/me/email/change-status`, () =>
        HttpResponse.json({ pending: false }, { status: 200 }),
      ),
    )

    renderWithRouter('/student/dashboard?view=profile', queryClient)

    const removeBtn = await screen.findByRole('button', { name: /remove/i })
    expect(removeBtn).toBeDisabled()
    expect(screen.queryByText(/profile image removed/i)).not.toBeInTheDocument()
  })
})
