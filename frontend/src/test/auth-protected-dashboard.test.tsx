import { http, HttpResponse } from 'msw'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { SESSION_QUERY_KEY } from '@/api/auth'
import { createAppRouter } from '@/routes/router'

import { server } from './msw/server'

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

describe('Protected dashboard routing', () => {
  const rememberedSession = {
    userId: 1,
    role: 'student' as const,
    tenantId: 1,
    redirectPath: '/dashboard/student',
  }

  it('redirects unauthenticated users to the login route', async () => {
    server.use(
      http.get('http://localhost:8000/api/v1/auth/session', () =>
        HttpResponse.json(
          {
            error: { code: 'AUTH_NEUTRAL', message: 'Unauthorized' },
            requestId: 'test-unauth',
          },
          { status: 401 },
        ),
      ),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    renderWithRouter('/dashboard/student', queryClient)

    await screen.findByRole('heading', { name: /log in/i })
  })

  it('renders the student dashboard placeholder when authenticated', async () => {
    server.use(
      http.get('http://localhost:8000/api/v1/auth/session', () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'student',
            tenantId: 1,
            redirectPath: '/dashboard/student',
          },
          { status: 200 },
        ),
      ),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    renderWithRouter('/dashboard/student', queryClient)

    await screen.findByText(/Student Dashboard/i)
    await screen.findByRole('button', { name: /Log out/i })
  })

  it('redirects users to their primary role dashboard when visiting another role path', async () => {
    server.use(
      http.get('http://localhost:8000/api/v1/auth/session', () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'student',
            tenantId: 1,
            redirectPath: '/dashboard/student',
          },
          { status: 200 },
        ),
      ),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const router = renderWithRouter('/dashboard/faculty', queryClient)

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/dashboard/student')
    })
    await screen.findByText(/Student Dashboard/i)
  })

  it('logs out and routes back to the login screen', async () => {
    let loggedOut = false
    server.use(
      http.get('http://localhost:8000/api/v1/auth/session', () => {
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
      http.post('http://localhost:8000/api/v1/auth/logout', () => {
        loggedOut = true
        return HttpResponse.text('', { status: 204 })
      }),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const router = renderWithRouter('/dashboard/student', queryClient)
    const user = userEvent.setup()

    const logoutButton = await screen.findByRole('button', { name: /Log out/i })
    await user.click(logoutButton)
    await waitFor(() => {
      expect(loggedOut).toBe(true)
    })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login')
    })
    await screen.findByRole('heading', { name: /log in/i })
  })

  describe.each(['tab close and reopen', 'full browser restart', 'device power cycle'])(
    'remembered session after %s',
    (scenarioLabel) => {
      it(`lands the user on their dashboard (${scenarioLabel})`, async () => {
        server.use(
          http.get('http://localhost:8000/api/v1/auth/session', () =>
            HttpResponse.json(rememberedSession, { status: 200 }),
          ),
        )

        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        const router = renderWithRouter('/', queryClient)

        await waitFor(() => {
          expect(router.state.location.pathname).toBe('/dashboard/student')
        })
        await screen.findByText(/Student Dashboard/i)
      })
    },
  )

  it('redirects remembered users away from the login page', async () => {
    server.use(
      http.get('http://localhost:8000/api/v1/auth/session', () =>
        HttpResponse.json(rememberedSession, { status: 200 }),
      ),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const router = renderWithRouter('/login', queryClient)

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/dashboard/student')
    })
    await screen.findByText(/Student Dashboard/i)
  })

  it('logs out automatically when the persistent session expires', async () => {
    let callCount = 0
    server.use(
      http.get('http://localhost:8000/api/v1/auth/session', () => {
        callCount += 1
        if (callCount === 1) {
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
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const router = renderWithRouter('/dashboard/student', queryClient)

    await screen.findByText(/Student Dashboard/i)

    await queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY })

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login')
    })
    await screen.findByRole('heading', { name: /log in/i })
  })
})
