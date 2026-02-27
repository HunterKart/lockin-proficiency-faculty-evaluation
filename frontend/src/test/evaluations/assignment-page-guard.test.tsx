import { createBrowserHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createAppRouter } from '@/routes/router'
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

function mockUniversityAdminSession() {
  server.use(
    http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
      HttpResponse.json(
        {
          userId: 1,
          role: 'university_admin',
          tenantId: 1,
          redirectPath: '/university-admin/dashboard',
        },
        { status: 200 },
      ),
    ),
  )
}

describe('AssignmentPage navigation guard', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    resetServerState()
  })

  it('does not block navigation for UI-only changes', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockUniversityAdminSession()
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

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /manage school year/i }))

    history.push('/university-admin/dashboard?view=home')

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({ view: 'home' })
    })
    expect(screen.queryByRole('dialog', { name: /unsaved changes/i })).not.toBeInTheDocument()
  })

  it('blocks navigation after submission-impacting edits', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockUniversityAdminSession()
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
    await user.click(await screen.findByRole('button', { name: /new assignment/i }))
    const assignmentDialog = await screen.findByRole('dialog', { name: /create new assignment/i })
    const yearSelect = within(assignmentDialog).getByRole('combobox', { name: /academic year/i })
    await user.selectOptions(yearSelect, '1')

    history.push('/university-admin/dashboard?view=home')

    const unsavedDialog = await screen.findByRole('dialog', { name: /unsaved changes/i })
    expect(unsavedDialog).toBeVisible()
    expect(getSearchFromHref(router.state.location.href)).toMatchObject({
      view: 'evaluation_assignment',
    })

    await user.click(screen.getByRole('button', { name: /leave without saving/i }))

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({ view: 'home' })
    })
  })
})
