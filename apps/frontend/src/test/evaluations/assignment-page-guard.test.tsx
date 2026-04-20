import { createBrowserHistory, RouterProvider } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RoleName } from '@/api/auth'
import { createAppRouter } from '@/routes/router'
import { routeForRole } from '@/routes/role-route-map'
import { getTestApiBase } from '@/test/api'
import { selectOptionByLabel } from '@/test/utils'

import { waitForAssignmentPageReady } from './assignment-page.helpers'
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

async function dirtyComposerDraft(dialog: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
  await selectOptionByLabel(user, /^School year$/i, /AY 2025 - 2026/i, dialog)
}

describe('AssignmentPage navigation guard', { timeout: 60000 }, () => {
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

    await waitForAssignmentPageReady(router)
    await act(async () => {
      history.push('/university-admin/dashboard?view=home')
    })

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({ view: 'home' })
    })
    expect(screen.queryByRole('dialog', { name: /unsaved changes/i })).not.toBeInTheDocument()
  })

  it('keeps navigation unblocked when the create dialog is opened but still clean', async () => {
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

    await waitForAssignmentPageReady(router)
    const user = userEvent.setup()
    const newAssignmentButton = screen.getByRole('button', { name: /new assignment/i })
    expect(newAssignmentButton).toBeEnabled()
    await user.click(newAssignmentButton)
    await screen.findByRole('dialog', { name: /schedule one-off assignment/i })

    await act(async () => {
      history.push('/university-admin/dashboard?view=home')
    })

    expect(screen.queryByRole('dialog', { name: /unsaved changes/i })).not.toBeInTheDocument()

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({ view: 'home' })
    })
  })

  it('blocks dirty composer navigation, preserves the draft on continue, and discards on confirm', async () => {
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

    await waitForAssignmentPageReady(router)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /new assignment/i }))
    const composerDialog = await screen.findByRole('dialog', {
      name: /schedule one-off assignment/i,
    })

    await dirtyComposerDraft(composerDialog, user)

    await act(async () => {
      history.push('/university-admin/dashboard?view=home')
    })

    const unsavedDialog = await screen.findByRole('dialog', {
      name: /leave assignment scheduling/i,
    })
    expect(getSearchFromHref(router.state.location.href)).toMatchObject({
      view: 'evaluation_assignment',
    })

    await user.click(within(unsavedDialog).getByRole('button', { name: /continue editing/i }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /leave assignment scheduling/i })).toBeNull()
    })
    expect(getSearchFromHref(router.state.location.href)).toMatchObject({
      view: 'evaluation_assignment',
    })
    expect(
      within(composerDialog).getByRole('combobox', { name: /^School year$/i }),
    ).toHaveTextContent('AY 2025 - 2026')

    await act(async () => {
      history.push('/university-admin/dashboard?view=home')
    })

    const discardDialog = await screen.findByRole('dialog', {
      name: /leave assignment scheduling/i,
    })
    await user.click(within(discardDialog).getByRole('button', { name: /discard changes/i }))

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({ view: 'home' })
    })
    expect(screen.queryByRole('dialog', { name: /schedule one-off assignment/i })).toBeNull()
  })

  it('registers beforeunload while the composer is dirty and removes it after discard', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockSession('university_admin')

    const addListenerSpy = vi.spyOn(window, 'addEventListener')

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

    await waitForAssignmentPageReady(router)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /new assignment/i }))
    const composerDialog = await screen.findByRole('dialog', {
      name: /schedule one-off assignment/i,
    })

    await dirtyComposerDraft(composerDialog, user)

    await waitFor(() => {
      expect(addListenerSpy.mock.calls.some(([eventName]) => eventName === 'beforeunload')).toBe(
        true,
      )
    })
    const activeBeforeUnloadEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(activeBeforeUnloadEvent)
    expect(activeBeforeUnloadEvent.defaultPrevented).toBe(true)

    await user.click(within(composerDialog).getByRole('button', { name: /cancel/i }))
    const unsavedDialog = await screen.findByRole('dialog', {
      name: /leave assignment scheduling/i,
    })
    await user.click(within(unsavedDialog).getByRole('button', { name: /discard changes/i }))

    const inactiveBeforeUnloadEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(inactiveBeforeUnloadEvent)
    expect(inactiveBeforeUnloadEvent.defaultPrevented).toBe(false)
    expect(router.state.location.pathname).toBe('/university-admin/dashboard')
  })

  it.each([
    ['platform_admin', '/super-admin/dashboard?view=evaluation_assignment', /^dashboard$/i],
    [
      'department_head',
      '/department-head/dashboard?view=evaluation_assignment',
      /evaluation results/i,
    ],
  ] as const)(
    'redirects %s away from the assignment surface',
    async (role, entry, expectedHeading) => {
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
      expect(await screen.findByRole('heading', { name: expectedHeading })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /new assignment/i })).not.toBeInTheDocument()
    },
  )
})
