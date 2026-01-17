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
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          { error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' }, requestId: 'test-auth' },
          { status: 401 },
        ),
      ),
    )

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
    await user.type(screen.getByLabelText(/Username/i), 'tu-23210792')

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
})
