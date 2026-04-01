import { createBrowserHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'

import { resetServerState, server } from '../msw/server'

const API_BASE_URL = getTestApiBase()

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

function renderRoute(entry: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createAppRouter(queryClient, { history: createBrowserHistoryWithEntry(entry) })

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return { router }
}

describe('Evaluator execution live integration', () => {
  afterEach(() => {
    window.localStorage.clear()
    resetServerState()
  })

  it('submits a student evaluation through the live pending/draft/history flow', async () => {
    mockStudentSession()
    renderRoute('/student/dashboard?view=home')
    const user = userEvent.setup()

    await screen.findByRole('heading', { name: /welcome back/i }, { timeout: 7000 })
    expect(await screen.findByText('Prof. Elena Rivera')).toBeVisible()

    await user.click(screen.getByRole('button', { name: /^evaluate$/i }))
    await screen.findByRole('heading', { name: /faculty evaluation/i }, { timeout: 7000 })

    const radios = screen.getAllByRole('radio')
    await user.click(radios[4]!)
    await user.click(radios[9]!)

    await screen.findByText(/all changes saved just now/i, undefined, { timeout: 7000 })
    await user.click(screen.getByRole('button', { name: 'Next' }))

    const responseField = await screen.findByRole('textbox', {
      name: /what helped or hindered your learning the most/i,
    })
    await user.type(
      responseField,
      'The practical walkthroughs and timely coaching made the difficult concepts much easier to apply during class activities.',
    )

    await screen.findByText(/all changes saved just now/i, undefined, { timeout: 7000 })
    await user.click(screen.getByRole('button', { name: 'Submit' }))

    const submitAnywayButton = await screen
      .findByRole('button', { name: /submit anyway/i }, { timeout: 3000 })
      .catch(() => null)
    if (submitAnywayButton) {
      await user.click(submitAnywayButton)
    }

    const goToDashboardButton = await screen
      .findByRole('button', { name: /go to dashboard \(\d+s\)/i }, { timeout: 2000 })
      .catch(() => null)
    if (goToDashboardButton) {
      await user.click(goToDashboardButton)
    }

    await user.click(screen.getByRole('button', { name: 'Evaluation History' }))
    await screen.findByRole('heading', { name: /evaluation history/i }, { timeout: 7000 })
    expect(await screen.findByText('Prof. Elena Rivera')).toBeVisible()

    const historyTable = screen.getByRole('table')
    const newestRow = within(historyTable)
      .getAllByRole('row')
      .find((row) => within(row).queryByText('Prof. Elena Rivera'))
    expect(newestRow).toBeDefined()

    const viewButton = within(newestRow!).getByRole('button', { name: /view evaluation/i })
    await user.click(viewButton)

    const dialog = await screen.findByRole(
      'dialog',
      { name: /view evaluation details/i },
      { timeout: 7000 },
    )
    expect(
      await within(dialog).findByText(
        /The practical walkthroughs and timely coaching made the difficult concepts much easier to apply during class activities\./i,
      ),
    ).toBeVisible()
  }, 90_000)

  it('loads department-head history from the live endpoint and opens detail modal', async () => {
    mockDepartmentHeadSession()
    renderRoute('/department-head/dashboard?view=evaluation_history')
    const user = userEvent.setup()

    await screen.findByRole('heading', { name: /faculty evaluation history/i }, { timeout: 7000 })
    expect(await screen.findByText('Dr. Sofia Lim')).toBeVisible()

    const historyTable = screen.getByRole('table')
    const historyRow = within(historyTable)
      .getAllByRole('row')
      .find((row) => within(row).queryByText('Dr. Sofia Lim'))
    expect(historyRow).toBeDefined()

    await user.click(within(historyRow!).getByRole('button', { name: /view evaluation/i }))

    const dialog = await screen.findByRole(
      'dialog',
      { name: /view evaluation details/i },
      { timeout: 7000 },
    )
    expect(within(dialog).getByText('College of Computer Studies')).toBeVisible()
    expect(
      await within(dialog).findByText(
        /The regular faculty mentoring checkpoints and shared planning sessions should continue/i,
      ),
    ).toBeVisible()
  }, 60_000)
})
