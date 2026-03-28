import { createBrowserHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'

import { resetServerState, server } from './msw/server'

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

describe('Registration management generation guard', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    resetServerState()
  })

  it('blocks sidebar re-click to Registration Management and returns to base list after discard', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createBrowserHistoryWithEntry(
      '/university-admin/dashboard?view=registration_management',
    )
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await screen.findByRole('heading', { name: /access codes/i }, { timeout: 5000 })
    await user.click(screen.getByRole('button', { name: /generate access code/i }))
    await screen.findByRole('heading', { name: /generate access code/i })

    await user.click(screen.getByRole('button', { name: /^registration management$/i }))

    const dialog = await screen.findByRole('dialog', { name: /leave access code generation/i })
    expect(dialog).toBeVisible()
    expect(getSearchFromHref(router.state.location.href)).toMatchObject({
      view: 'registration_management',
      registrationMode: 'generate',
    })

    await user.click(within(dialog).getByRole('button', { name: /discard changes/i }))

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'registration_management',
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('registrationMode')
    })
    expect(screen.getByRole('heading', { name: /access codes/i })).toBeInTheDocument()
  }, 45000)

  it('supports continue editing or discard when leaving to another sidebar destination', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createBrowserHistoryWithEntry(
      '/university-admin/dashboard?view=registration_management',
    )
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await screen.findByRole('heading', { name: /access codes/i }, { timeout: 5000 })
    await user.click(screen.getByRole('button', { name: /generate access code/i }))
    await screen.findByRole('heading', { name: /generate access code/i })

    await user.click(screen.getByRole('button', { name: /^dashboard$/i }))

    const firstDialog = await screen.findByRole('dialog', { name: /leave access code generation/i })
    await user.click(within(firstDialog).getByRole('button', { name: /continue editing/i }))
    expect(getSearchFromHref(router.state.location.href)).toMatchObject({
      view: 'registration_management',
      registrationMode: 'generate',
    })
    expect(screen.getByRole('heading', { name: /generate access code/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^dashboard$/i }))
    const secondDialog = await screen.findByRole('dialog', {
      name: /leave access code generation/i,
    })
    await user.click(within(secondDialog).getByRole('button', { name: /discard changes/i }))

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'home',
      })
    })
  })
})
