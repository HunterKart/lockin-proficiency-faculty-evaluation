import { createBrowserHistory, RouterProvider } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RoleName } from '@/api/auth'
import { createAppRouter } from '@/routes/router'
import { routeForRole } from '@/routes/role-route-map'
import { getTestApiBase } from '@/test/api'

import { resetServerState, server } from '../msw/server'

const API_BASE_URL = getTestApiBase()

function getSearchFromHref(href: string) {
  const queryIndex = href.indexOf('?')
  if (queryIndex === -1) return {}
  const params = new URLSearchParams(href.slice(queryIndex + 1))
  const result: Record<string, string> = {}
  params.forEach((value, key) => {
    result[key] = value
  })
  return result
}

function createBrowserHistoryWithEntry(entry: string) {
  window.history.replaceState({}, '', entry)
  return createBrowserHistory()
}

function mockSession(role: RoleName) {
  server.use(
    http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
      HttpResponse.json(
        {
          userId: 1,
          role,
          tenantId: 1,
          redirectPath: routeForRole(role),
        },
        { status: 200 },
      ),
    ),
  )
}

describe('AssignmentPage navigation guard (read-only mode)', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    resetServerState()
  })

  it('does not block navigation away from evaluation assignment', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockSession('university_admin')

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createBrowserHistoryWithEntry(
      '/university-admin/dashboard?view=evaluation_assignment',
    )
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('button', { name: /new assignment/i }, { timeout: 10000 })
    history.push('/university-admin/dashboard?view=home')

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({ view: 'home' })
    })
    expect(screen.queryByRole('dialog', { name: /unsaved changes/i })).not.toBeInTheDocument()
  })

  it('keeps navigation unblocked when write controls are disabled', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockSession('university_admin')

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createBrowserHistoryWithEntry(
      '/university-admin/dashboard?view=evaluation_assignment',
    )
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    const newAssignmentButton = await screen.findByRole('button', { name: /new assignment/i })
    expect(newAssignmentButton).toBeDisabled()
    await user.click(newAssignmentButton)

    history.push('/university-admin/dashboard?view=home')

    expect(screen.queryByRole('dialog', { name: /unsaved changes/i })).not.toBeInTheDocument()

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({ view: 'home' })
    })
  })

  it.each([
    ['super_admin', '/super-admin/dashboard?view=evaluation_assignment'],
    ['department_head', '/department-head/dashboard?view=evaluation_assignment'],
  ] as const)('redirects %s away from the assignment surface', async (role, entry) => {
    mockSession(role)

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createBrowserHistoryWithEntry(entry)
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByText(/showing home instead/i, {}, { timeout: 10000 })
    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'home',
        notice: 'invalid_view',
      })
    })
    expect(screen.getByRole('heading', { name: /overview/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /new assignment/i })).not.toBeInTheDocument()
  })
})
