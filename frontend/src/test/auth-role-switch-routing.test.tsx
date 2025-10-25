import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { createAppRouter } from '@/routes/router'

import { server } from './msw/server'

const API_BASE_URL = 'http://localhost:8000'

type SessionFixture = {
  userId: number
  role: 'student' | 'faculty'
  tenantId: number
  redirectPath: `/dashboard/${string}`
}

const studentSession: SessionFixture = {
  userId: 1,
  role: 'student',
  tenantId: 10,
  redirectPath: '/dashboard/student',
}

const facultySession: SessionFixture = {
  userId: 2,
  role: 'faculty',
  tenantId: 20,
  redirectPath: '/dashboard/faculty',
}

function renderApp(initialEntry = '/login') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  })
  const history = createMemoryHistory({ initialEntries: [initialEntry] })
  const router = createAppRouter(queryClient, { history })

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return { queryClient, router }
}

describe('Role-sensitive routing', () => {
  it('routes to the active role dashboard after sequential logins', async () => {
    let activeRole: 'student' | 'faculty' | null = null
    let forceStaleRedirect = false

    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () => {
        if (activeRole === 'student') {
          return HttpResponse.json(studentSession, { status: 200 })
        }
        if (activeRole === 'faculty') {
          return HttpResponse.json(facultySession, { status: 200 })
        }
        return HttpResponse.json(
          {
            error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' },
            requestId: 'role-switch-test',
          },
          { status: 401 },
        )
      }),
      http.post(`${API_BASE_URL}/api/v1/auth/login`, async ({ request }) => {
        const body = (await request.json()) as { identifier: string }
        if (body.identifier.includes('student')) {
          activeRole = 'student'
          return HttpResponse.json(studentSession, { status: 200 })
        }
        activeRole = 'faculty'
        const responseBody = forceStaleRedirect
          ? { ...facultySession, redirectPath: studentSession.redirectPath }
          : facultySession
        forceStaleRedirect = false
        return HttpResponse.json(responseBody, { status: 200 })
      }),
      http.post(`${API_BASE_URL}/api/v1/auth/logout`, () => {
        activeRole = null
        return HttpResponse.text('', { status: 204 })
      }),
    )

    const user = userEvent.setup()
    const { router } = renderApp('/login')

    await screen.findByRole('heading', { name: /log in/i })

    await user.type(screen.getByLabelText(/Email or Username/i), 'student.one@example.edu')
    await user.type(screen.getByLabelText(/Password/i), 'Password!1')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/dashboard/student')
    })
    await screen.findByText(/Student Dashboard/i)

    await user.click(await screen.findByRole('button', { name: /Log out/i }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login')
    })
    await screen.findByRole('heading', { name: /log in/i })

    // Next login should still honor the refreshed session path even if the login
    // response returns a stale redirect from the previous role.
    forceStaleRedirect = true

    await user.clear(screen.getByLabelText(/Email or Username/i))
    await user.type(screen.getByLabelText(/Email or Username/i), 'faculty.one@example.edu')
    await user.clear(screen.getByLabelText(/Password/i))
    await user.type(screen.getByLabelText(/Password/i), 'Password!2')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/dashboard/faculty')
    })
    await screen.findByText(/Faculty Dashboard/i)

    await user.click(await screen.findByRole('button', { name: /Log out/i }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login')
    })

    await user.clear(screen.getByLabelText(/Email or Username/i))
    await user.type(screen.getByLabelText(/Email or Username/i), 'student.one@example.edu')
    await user.clear(screen.getByLabelText(/Password/i))
    await user.type(screen.getByLabelText(/Password/i), 'Password!1')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/dashboard/student')
    })
    await screen.findByText(/Student Dashboard/i)
  })
})
