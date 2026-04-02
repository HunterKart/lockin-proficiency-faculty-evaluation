import { createBrowserHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { createDeferred } from '@/test/deferred'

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

function mockStudentSession() {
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
    http.get(`${API_BASE_URL}/api/v1/users/me/email/change-status`, () =>
      HttpResponse.json({ pending: false, new_email: null }, { status: 200 }),
    ),
    http.options(`${API_BASE_URL}/api/v1/users/me/email/change-status`, () =>
      HttpResponse.json({}, { status: 200 }),
    ),
  )
}

describe('Faculty evaluation navigation warning', () => {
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
    mockStudentSession()
    const discardSpy = vi.fn()
    const saveDraftResponseGate = createDeferred<void>()
    server.use(
      http.put(
        `${API_BASE_URL}/api/v1/me/evaluations/pending/:evaluationId/draft`,
        async ({ params, request }) => {
          const payload = (await request.json()) as {
            responses?: unknown[]
            progress_pct?: number
            started_at?: string | null
          }

          await saveDraftResponseGate.promise

          return HttpResponse.json(
            {
              task_id: Number(params.evaluationId),
              responses: payload.responses ?? [],
              progress_pct: payload.progress_pct ?? 0,
              started_at: payload.started_at ?? new Date().toISOString(),
              draft_saved_at: new Date().toISOString(),
            },
            { status: 200 },
          )
        },
      ),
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
    const history = createBrowserHistoryWithEntry('/student/dashboard?view=home')
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await screen.findByRole('heading', { name: /welcome back/i }, { timeout: 5000 })

    await user.click((await screen.findAllByRole('button', { name: /^evaluate$/i }))[0])
    await screen.findByRole('heading', { name: /faculty evaluation/i }, { timeout: 5000 })

    fireEvent.click(screen.getAllByRole('radio')[0])
    expect(screen.getByText(/unsaved changes/i)).toBeVisible()
    const evaluationHistoryButton = screen.getByRole('button', { name: 'Evaluation History' })
    fireEvent.click(evaluationHistoryButton)

    const dialogTitle = await screen.findByText('Unsaved Changes')
    expect(dialogTitle).toBeVisible()
    expect(getSearchObject(router.state.location.search)).toMatchObject({ view: 'home' })

    await user.click(screen.getByRole('button', { name: 'Stay and Continue Evaluation' }))
    await waitFor(() => {
      expect(screen.queryByText('Unsaved Changes')).not.toBeInTheDocument()
    })
    expect(getSearchObject(router.state.location.search)).toMatchObject({ view: 'home' })
    expect(screen.getByRole('button', { name: 'Evaluation History' })).toHaveAttribute(
      'data-active',
      'false',
    )
    expect(screen.getByRole('button', { name: 'Dashboard' })).toHaveAttribute('data-active', 'true')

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

    saveDraftResponseGate.resolve()
  }, 60_000)

  it('allows navigation when autosave has already completed', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockStudentSession()

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createBrowserHistoryWithEntry('/student/dashboard?view=home')
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await screen.findByRole('heading', { name: /welcome back/i }, { timeout: 5000 })

    await user.click((await screen.findAllByRole('button', { name: /^evaluate$/i }))[0])
    await screen.findByRole('heading', { name: /faculty evaluation/i }, { timeout: 5000 })

    await user.click(screen.getAllByRole('radio')[0])
    await screen.findByText(/all changes saved just now/i, undefined, { timeout: 6000 })

    await user.click(screen.getByRole('button', { name: 'Evaluation History' }))

    await waitFor(() => {
      expect(getSearchObject(router.state.location.search)).toMatchObject({
        view: 'evaluation_history',
      })
    })
    expect(screen.queryByText('Unsaved Changes')).not.toBeInTheDocument()
  }, 60_000)
})
