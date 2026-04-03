import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { createTestQueryClient } from '@/test/utils'

import { server } from './msw/server'

const API_BASE_URL = getTestApiBase()

const studentProfile = {
  university_id: 1,
  school_id: 'S-1001',
  first_name: 'Student',
  last_name: 'One',
  middle_name: null,
  username: 'student.one',
  token_version: 1,
}

const facultyProfile = {
  university_id: 2,
  school_id: 'F-2001',
  first_name: 'Faculty',
  last_name: 'One',
  middle_name: null,
  username: 'faculty.one',
  token_version: 1,
}

type SessionFixture = {
  userId: number
  role: 'student' | 'faculty'
  tenantId: number
  redirectPath: string
}

const studentSession: SessionFixture = {
  userId: 1,
  role: 'student',
  tenantId: 10,
  redirectPath: '/student/dashboard',
}

const facultySession: SessionFixture = {
  userId: 2,
  role: 'faculty',
  tenantId: 20,
  redirectPath: '/faculty/dashboard',
}

function renderApp(initialEntry = '/login') {
  const queryClient = createTestQueryClient()
  const history = createMemoryHistory({ initialEntries: [initialEntry] })
  const router = createAppRouter(queryClient, { history })

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return { queryClient, router }
}

async function expectActiveDashboard(router: ReturnType<typeof createAppRouter>, pathname: string) {
  await waitFor(() => {
    expect(router.state.location.pathname).toBe(pathname)
    expect(router.state.location.search).toMatchObject({ view: 'home' })
  })
}

async function clickLogout(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /ID:\s*/i }, { timeout: 15000 }))
  await user.click(await screen.findByRole('menuitem', { name: /Log out/i }))
}

async function returnToLogin(
  router: ReturnType<typeof createAppRouter>,
  user: ReturnType<typeof userEvent.setup>,
) {
  await clickLogout(user)
  await waitFor(() => {
    expect(router.state.location.pathname).toBe('/login')
  })
  await screen.findByRole('heading', { name: /log in/i }, { timeout: 5000 })
}

function submitCredentials(identifier: string, password: string) {
  fireEvent.change(screen.getByLabelText(/Email or Username/i), {
    target: { value: identifier },
  })
  fireEvent.change(screen.getByLabelText(/Password/i), {
    target: { value: password },
  })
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
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () => {
        if (activeRole === 'student') {
          return HttpResponse.json(studentProfile, { status: 200 })
        }
        if (activeRole === 'faculty') {
          return HttpResponse.json(facultyProfile, { status: 200 })
        }
        return HttpResponse.json(
          {
            error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' },
            requestId: 'role-switch-test-profile',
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

    submitCredentials('student.one@example.edu', 'Password!1')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await expectActiveDashboard(router, '/student/dashboard')

    await returnToLogin(router, user)

    // Next login should still honor the refreshed session path even if the login
    // response returns a stale redirect from the previous role.
    forceStaleRedirect = true

    submitCredentials('faculty.one@example.edu', 'Password!2')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await expectActiveDashboard(router, '/faculty/dashboard')

    await returnToLogin(router, user)

    submitCredentials('student.one@example.edu', 'Password!1')
    await user.click(screen.getByRole('button', { name: /Log in/i }))

    await expectActiveDashboard(router, '/student/dashboard')
  }, 60000)
})
