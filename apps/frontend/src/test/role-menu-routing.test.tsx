import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { createTestQueryClient } from '@/test/utils'

import { server } from './msw/server'

const API_BASE_URL = getTestApiBase()
const STUDENT_DASHBOARD_HOME_HEADING = /welcome back/i

function getSearchObject(search: unknown): Record<string, unknown> {
  if (!search) return {}
  if (typeof search === 'string') {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
    return Object.fromEntries(params.entries())
  }
  return search as Record<string, unknown>
}

function renderWithRouter(initialEntry: string) {
  const queryClient = createTestQueryClient()
  const history = createMemoryHistory({ initialEntries: [initialEntry] })
  const router = createAppRouter(queryClient, { history })

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return router
}

describe('Role menu routing & unauthorized view redirects', () => {
  it('renders student menu items and navigates by setting view=', async () => {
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
      http.get('*/api/v1/university-admin/university-setup/enrollments/import-batches', () =>
        HttpResponse.json({ batches: [] }, { status: 200 }),
      ),
    )

    const router = renderWithRouter('/student/dashboard?view=home')

    await screen.findByLabelText(/go to dashboard/i, undefined, { timeout: 5000 })
    await screen.findByRole('heading', { name: STUDENT_DASHBOARD_HOME_HEADING }, { timeout: 5000 })

    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Evaluation History' }))

    await waitFor(
      () => {
        expect(getSearchObject(router.state.location.search)).toMatchObject({
          view: 'evaluation_history',
        })
      },
      { timeout: 5000 },
    )
    // Account header (top of sidebar) opens menu; selecting Account routes to profile
    await user.click(await screen.findByRole('button', { name: /Student One/i }))
    await user.click(await screen.findByRole('menuitem', { name: /Account/i }))
    await waitFor(
      () => {
        expect(getSearchObject(router.state.location.search)).toMatchObject({ view: 'profile' })
      },
      { timeout: 5000 },
    )

    await user.click(await screen.findByRole('button', { name: /Student One/i }))
    await user.click(await screen.findByRole('menuitem', { name: /Visit Public Pages/i }))
    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/')
      },
      { timeout: 5000 },
    )
    expect(screen.getByRole('link', { name: /Back to Dashboard/i })).toHaveAttribute(
      'href',
      '/student/dashboard?view=home',
    )
  })

  it('redirects unknown views to ?view=home and shows a notice', async () => {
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

    const router = renderWithRouter('/student/dashboard?view=unknown')

    await screen.findByLabelText(/go to dashboard/i, undefined, { timeout: 5000 })

    await waitFor(
      () => {
        expect(getSearchObject(router.state.location.search)).toMatchObject({
          view: 'home',
          notice: 'invalid_view',
        })
      },
      { timeout: 5000 },
    )

    await screen.findByText(/the requested view is not available for your role/i, undefined, {
      timeout: 5000,
    })
  })

  it('redirects the legacy university setup overview view to departments and programs', async () => {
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
            school_id: 'UA-1001',
            first_name: 'Alice',
            last_name: 'Reeves',
            middle_name: null,
            username: 'alice.reeves',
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
      http.get(
        `${API_BASE_URL}/api/v1/university-admin/university-setup/departments-programs`,
        () =>
          HttpResponse.json(
            { departments: [], majorDepartments: [], headUsers: [] },
            { status: 200 },
          ),
      ),
    )

    const queryClient = createTestQueryClient()
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=university_setup'],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await waitFor(
      () => {
        expect(getSearchObject(router.state.location.search)).toMatchObject({
          view: 'university_setup_departments_programs',
        })
      },
      { timeout: 5000 },
    )

    await screen.findByRole('heading', { name: /Departments & Programs/i }, { timeout: 5000 })
  })

  it('navigates from the university setup group to the enrollments page for university admins', async () => {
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
            school_id: 'UA-1001',
            first_name: 'Alice',
            last_name: 'Reeves',
            middle_name: null,
            username: 'alice.reeves',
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

    const queryClient = createTestQueryClient()
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=home'],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('button', { name: 'University Setup' }, { timeout: 5000 })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'University Setup' }))
    await user.click(screen.getByRole('link', { name: 'Enrollments' }))

    await waitFor(
      () => {
        expect(getSearchObject(router.state.location.search)).toMatchObject({
          view: 'university_setup_enrollments',
        })
      },
      { timeout: 5000 },
    )

    await screen.findByRole('heading', { name: /Enrollments/i }, { timeout: 5000 })
    const importButtons = await screen.findAllByRole(
      'button',
      { name: /Import Enrollments/i },
      { timeout: 5000 },
    )
    expect(importButtons.length).toBeGreaterThan(0)
  })
})
