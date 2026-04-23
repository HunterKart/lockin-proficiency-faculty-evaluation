import { http, HttpResponse } from 'msw'
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import { SESSION_QUERY_KEY } from '@/api/auth'
import { markRememberMeEnabled } from '@/lib/auth-cache'
import { getRouteSessionSnapshot } from '@/lib/route-session-cache'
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

const STUDENT_DASHBOARD_HOME_HEADING = /welcome back/i

function renderWithRouter(initialEntry: string): {
  queryClient: QueryClient
  router: ReturnType<typeof createAppRouter>
} {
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

async function clickLogout(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /ID:\s*/i }, { timeout: 5000 }))
  await user.click(await screen.findByRole('menuitem', { name: /Log out/i }))
}

describe('Protected dashboard routing', () => {
  const rememberedSession = {
    userId: 1,
    role: 'student' as const,
    tenantId: 1,
    redirectPath: '/student/dashboard',
  }

  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
  })

  it('does not probe session on anonymous public page loads', async () => {
    let sessionRequests = 0
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () => {
        sessionRequests += 1
        return HttpResponse.json(
          {
            error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' },
            requestId: 'unexpected-public-probe',
          },
          { status: 401 },
        )
      }),
    )

    renderWithRouter('/')

    await screen.findByRole('heading', {
      name: /smarter faculty evaluations—powered by real-time student feedback/i,
    })
    expect(sessionRequests).toBe(0)
    expect(screen.getAllByRole('link', { name: /Log in/i }).length).toBeGreaterThan(0)
  })

  it('redirects unauthenticated users to the login route', async () => {
    let sessionRequests = 0
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () => {
        sessionRequests += 1
        return HttpResponse.json(
          {
            error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' },
            requestId: 'test-unauth',
          },
          { status: 401 },
        )
      }),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(
          {
            error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' },
            requestId: 'test-unauth-profile',
          },
          { status: 401 },
        ),
      ),
    )

    const { router } = renderWithRouter('/student/dashboard?view=home')

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/login')
      },
      { timeout: 5000 },
    )
    await screen.findByRole('heading', { name: /log in/i }, { timeout: 5000 })
    expect((router.state.location.search as { redirect?: string }).redirect).toBe(
      '/student/dashboard?view=home',
    )
    expect(sessionRequests).toBe(1)
  })

  it('does not mount the protected shell from a stale route-session snapshot after the session expires', async () => {
    let sessionRequests = 0
    let profileRequests = 0
    let preferencesRequests = 0
    let notificationsRequests = 0
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () => {
        sessionRequests += 1
        return HttpResponse.json(
          {
            error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' },
            requestId: 'stale-route-session',
          },
          { status: 401 },
        )
      }),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () => {
        profileRequests += 1
        return HttpResponse.json(
          {
            error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' },
            requestId: 'stale-route-session-profile',
          },
          { status: 401 },
        )
      }),
      http.get(`${API_BASE_URL}/api/v1/users/me/preferences`, () => {
        preferencesRequests += 1
        return HttpResponse.json(
          {
            error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' },
            requestId: 'stale-route-session-preferences',
          },
          { status: 401 },
        )
      }),
      http.get(`${API_BASE_URL}/api/v1/notifications`, () => {
        notificationsRequests += 1
        return HttpResponse.json(
          {
            error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' },
            requestId: 'stale-route-session-notifications',
          },
          { status: 401 },
        )
      }),
    )

    const queryClient = createTestQueryClient()
    const snapshot = getRouteSessionSnapshot(queryClient)
    snapshot.session = rememberedSession
    snapshot.sessionAt = Date.now()

    const history = createMemoryHistory({ initialEntries: ['/student/dashboard?view=home'] })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/login')
      },
      { timeout: 5000 },
    )
    await screen.findByRole('heading', { name: /log in/i }, { timeout: 5000 })
    expect(sessionRequests).toBe(1)
    expect(profileRequests).toBe(0)
    expect(preferencesRequests).toBe(0)
    expect(notificationsRequests).toBe(0)
  })

  it('renders the student dashboard when authenticated', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'student',
            tenantId: 1,
            redirectPath: '/student/dashboard',
          },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(studentProfile, { status: 200 }),
      ),
    )

    renderWithRouter('/student/dashboard?view=home')

    await screen.findByRole('heading', { name: STUDENT_DASHBOARD_HOME_HEADING }, { timeout: 5000 })
    expect(
      await screen.findByRole('button', { name: /ID:\s*/i }, { timeout: 5000 }),
    ).toBeInTheDocument()
  })

  it('redirects users to their primary role dashboard when visiting another role path', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'student',
            tenantId: 1,
            redirectPath: '/student/dashboard',
          },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(studentProfile, { status: 200 }),
      ),
    )

    const { router } = renderWithRouter('/faculty/dashboard?view=home')

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/student/dashboard')
      },
      { timeout: 5000 },
    )
    await screen.findByRole('heading', { name: STUDENT_DASHBOARD_HOME_HEADING }, { timeout: 5000 })
  })

  it('logs out and routes back to the login screen', async () => {
    let loggedOut = false
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () => {
        if (loggedOut) {
          return HttpResponse.json(
            {
              error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' },
              requestId: 'logged-out',
            },
            { status: 401 },
          )
        }
        return HttpResponse.json(rememberedSession, { status: 200 })
      }),
      http.post(`${API_BASE_URL}/api/v1/auth/logout`, () => {
        loggedOut = true
        return HttpResponse.text('', { status: 204 })
      }),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(studentProfile, { status: 200 }),
      ),
    )

    const { router } = renderWithRouter('/student/dashboard?view=home')
    const user = userEvent.setup()

    await clickLogout(user)
    await waitFor(
      () => {
        expect(loggedOut).toBe(true)
      },
      { timeout: 5000 },
    )
    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/login')
      },
      { timeout: 5000 },
    )
    await screen.findByRole('heading', { name: /log in/i }, { timeout: 5000 })
  })

  describe.each(['tab close and reopen', 'full browser restart', 'device power cycle'])(
    'remembered session after %s',
    (scenarioLabel) => {
      it(`lands the user on their dashboard (${scenarioLabel})`, async () => {
        server.use(
          http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
            HttpResponse.json(rememberedSession, { status: 200 }),
          ),
          http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
            HttpResponse.json(studentProfile, { status: 200 }),
          ),
        )

        markRememberMeEnabled()
        const { router } = renderWithRouter('/')

        await waitFor(() => {
          expect(router.state.location.pathname).toBe('/student/dashboard')
        })
        await screen.findByRole('heading', { name: STUDENT_DASHBOARD_HOME_HEADING })
      })
    },
  )

  it('redirects remembered users away from the login page', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(rememberedSession, { status: 200 }),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(studentProfile, { status: 200 }),
      ),
    )

    markRememberMeEnabled()
    const { router } = renderWithRouter('/login')

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/student/dashboard')
    })
    await screen.findByRole('heading', { name: STUDENT_DASHBOARD_HOME_HEADING })
  })

  it('shows a Back to Dashboard CTA on public pages when session is active', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(rememberedSession, { status: 200 }),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(studentProfile, { status: 200 }),
      ),
    )

    markRememberMeEnabled()
    renderWithRouter('/contact')

    const backToDashboardLink = await screen.findByRole('link', { name: /Back to Dashboard/i })
    expect(backToDashboardLink).toHaveAttribute('href', '/student/dashboard?view=home')
    expect(screen.queryByRole('link', { name: /Log in/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Sign up/i })).not.toBeInTheDocument()
  })

  it('redirects back to dashboard when an authenticated user navigates to /login', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(rememberedSession, { status: 200 }),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(studentProfile, { status: 200 }),
      ),
    )

    markRememberMeEnabled()
    const { router } = renderWithRouter('/contact')

    await screen.findByRole('link', { name: /Back to Dashboard/i })

    await act(async () => {
      await router.navigate({ to: '/login' })
    })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/student/dashboard')
    })
    await screen.findByRole('heading', { name: STUDENT_DASHBOARD_HOME_HEADING })
  })

  it('logs out automatically when the persistent session expires', async () => {
    let callCount = 0
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () => {
        callCount += 1
        if (callCount <= 2) {
          return HttpResponse.json(rememberedSession, { status: 200 })
        }
        return HttpResponse.json(
          {
            error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' },
            requestId: 'expired-session',
          },
          { status: 401 },
        )
      }),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(studentProfile, { status: 200 }),
      ),
    )

    const { queryClient, router } = renderWithRouter('/student/dashboard')

    await screen.findByRole('heading', { name: STUDENT_DASHBOARD_HOME_HEADING })

    await queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY })

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login')
    })
    await screen.findByRole('heading', { name: /log in/i })
  })
})
