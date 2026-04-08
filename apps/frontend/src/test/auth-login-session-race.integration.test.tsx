import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { createDeferred } from '@/test/deferred'
import { createTestQueryClient } from '@/test/utils'

import { server } from './msw/server'

const API_BASE_URL = getTestApiBase()

describe('Login session race handling', () => {
  it('keeps the new login valid when a stale session probe resolves late', async () => {
    const staleSessionGate = createDeferred<void>()
    let sessionRequestCount = 0

    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, async () => {
        sessionRequestCount += 1
        if (sessionRequestCount === 1) {
          await staleSessionGate.promise
          return HttpResponse.json(
            {
              error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' },
              requestId: 'stale-session-probe',
            },
            { status: 401 },
          )
        }

        return HttpResponse.json(
          {
            userId: 1,
            role: 'student',
            tenantId: 1,
            redirectPath: '/student/dashboard',
          },
          { status: 200 },
        )
      }),
      http.post(`${API_BASE_URL}/api/v1/auth/login`, () =>
        HttpResponse.json(
          { role: 'student', tenantId: 1, redirectPath: '/student/dashboard' },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(
          {
            university_id: 1,
            school_id: 'S-1001',
            first_name: 'Student',
            last_name: 'One',
            middle_name: null,
            username: 'student.one',
            token_version: 1,
          },
          { status: 200 },
        ),
      ),
    )

    const queryClient = createTestQueryClient()
    const history = createMemoryHistory({ initialEntries: ['/login'] })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await user.type(await screen.findByLabelText(/Email or Username/i), 'student.one@example.edu')
    await user.type(screen.getByLabelText(/^Password$/i), 'Password!1')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/student/dashboard')
    })

    staleSessionGate.resolve()

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/student/dashboard')
    })
    await screen.findByRole('heading', { name: /welcome back/i })
  })
})
