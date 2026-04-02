import { createBrowserHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'

import { resetServerState, server } from '../msw/server'

const API_BASE_URL = getTestApiBase()

function getSearchObject(search: unknown): Record<string, unknown> {
  if (!search) return {}
  if (typeof search === 'string') {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
    return Object.fromEntries(params.entries())
  }
  return search as Record<string, unknown>
}

function createBrowserHistoryWithEntry(entry: string) {
  window.history.replaceState({}, '', entry)
  return createBrowserHistory()
}

function mockDepartmentHeadSession() {
  server.use(
    http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
      HttpResponse.json(
        {
          userId: 101,
          role: 'department_head',
          tenantId: 1,
          redirectPath: '/department-head/dashboard',
        },
        { status: 200 },
      ),
    ),
    http.get(`${API_BASE_URL}/api/v1/users/me/preferences`, () =>
      HttpResponse.json(
        { theme_mode: 'system', panel_collapsed: false, admin_group_state: null },
        { status: 200 },
      ),
    ),
    http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
      HttpResponse.json(
        {
          university_id: 1,
          school_id: 'DH-1001',
          first_name: 'Department',
          last_name: 'Head',
          middle_name: null,
          username: 'department.head',
          token_version: 1,
        },
        { status: 200 },
      ),
    ),
    http.get(`${API_BASE_URL}/api/v1/users/me/email/change-status`, () =>
      HttpResponse.json({ pending: false, new_email: null }, { status: 200 }),
    ),
    http.options(`${API_BASE_URL}/api/v1/users/me/email/change-status`, () =>
      HttpResponse.json({}, { status: 200 }),
    ),
  )
}

describe('Department head faculty evaluation navigation warning', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  afterEach(() => {
    window.localStorage.clear()
    vi.unstubAllGlobals()
    resetServerState()
  })

  it('blocks sidebar navigation when evaluation answers have unsaved changes', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockDepartmentHeadSession()
    const discardSpy = vi.fn()
    server.use(
      http.delete(
        `${API_BASE_URL}/api/v1/me/evaluations/pending/:evaluationId/draft`,
        ({ params }) => {
          discardSpy(params.evaluationId)
          return HttpResponse.json(
            {
              task_id: Number(params.evaluationId),
              discarded: true,
            },
            { status: 200 },
          )
        },
      ),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createBrowserHistoryWithEntry(
      '/department-head/dashboard?view=evaluate_faculty',
    )
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await screen.findByRole('heading', { name: /evaluation faculty/i }, { timeout: 7000 })

    await user.click((await screen.findAllByRole('button', { name: /^evaluate$/i }))[0])
    await screen.findByRole('heading', { name: /teacher details/i }, { timeout: 7000 })

    await user.click(screen.getByRole('button', { name: /proceed to evaluation/i }))
    await screen.findByRole('heading', { name: /faculty evaluation/i }, { timeout: 7000 })

    fireEvent.click(screen.getAllByRole('radio')[0])
    expect(screen.getByText(/unsaved changes/i)).toBeVisible()

    const evaluationHistoryButton = screen.getByRole('button', { name: 'Evaluation History' })
    fireEvent.click(evaluationHistoryButton)

    const dialogTitle = await screen.findByText('Unsaved Changes')
    expect(dialogTitle).toBeVisible()
    expect(getSearchObject(router.state.location.search)).toMatchObject({
      view: 'evaluate_faculty',
    })

    await user.click(screen.getByRole('button', { name: 'Stay and Continue Evaluation' }))
    await waitFor(() => {
      expect(screen.queryByText('Unsaved Changes')).not.toBeInTheDocument()
    })
    expect(getSearchObject(router.state.location.search)).toMatchObject({
      view: 'evaluate_faculty',
    })

    fireEvent.click(screen.getAllByRole('radio')[1])
    expect(screen.getByText(/unsaved changes/i)).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Evaluation History' }))
    await screen.findByText('Unsaved Changes')
    await user.click(screen.getByRole('button', { name: 'Leave Page' }))

    await waitFor(() => {
      expect(getSearchObject(router.state.location.search)).toMatchObject({
        view: 'evaluation_history',
      })
    })
    await waitFor(
      () => {
        expect(discardSpy).toHaveBeenCalledTimes(1)
      },
      {
        timeout: 5000,
      },
    )
  }, 60_000)

  it('also blocks Dashboard tab navigation while evaluation has unsaved changes', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockDepartmentHeadSession()

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createBrowserHistoryWithEntry(
      '/department-head/dashboard?view=evaluate_faculty',
    )
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await screen.findByRole('heading', { name: /evaluation faculty/i }, { timeout: 7000 })

    await user.click((await screen.findAllByRole('button', { name: /^evaluate$/i }))[0])
    await screen.findByRole('heading', { name: /teacher details/i }, { timeout: 7000 })
    await user.click(screen.getByRole('button', { name: /proceed to evaluation/i }))
    await screen.findByRole('heading', { name: /faculty evaluation/i }, { timeout: 7000 })

    fireEvent.click(screen.getAllByRole('radio')[0])
    expect(screen.getByText(/unsaved changes/i)).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Dashboard' }))
    await screen.findByText('Unsaved Changes')
    expect(getSearchObject(router.state.location.search)).toMatchObject({
      view: 'evaluate_faculty',
    })

    await user.click(screen.getByRole('button', { name: 'Leave Page' }))
    await waitFor(() => {
      expect(getSearchObject(router.state.location.search)).toMatchObject({
        view: 'home',
      })
    })
  }, 60_000)

  it('still shows warning after autosave once department head has started answering', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockDepartmentHeadSession()

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createBrowserHistoryWithEntry(
      '/department-head/dashboard?view=evaluate_faculty',
    )
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await screen.findByRole('heading', { name: /evaluation faculty/i }, { timeout: 7000 })

    await user.click((await screen.findAllByRole('button', { name: /^evaluate$/i }))[0])
    await screen.findByRole('heading', { name: /teacher details/i }, { timeout: 7000 })
    await user.click(screen.getByRole('button', { name: /proceed to evaluation/i }))
    await screen.findByRole('heading', { name: /faculty evaluation/i }, { timeout: 7000 })

    await user.click(screen.getAllByRole('radio')[0])
    await screen.findByText(/all changes saved just now/i, undefined, { timeout: 7000 })

    await user.click(screen.getByRole('button', { name: 'Evaluation History' }))
    await screen.findByText('Unsaved Changes')
    expect(getSearchObject(router.state.location.search)).toMatchObject({
      view: 'evaluate_faculty',
    })
  }, 60_000)
})
