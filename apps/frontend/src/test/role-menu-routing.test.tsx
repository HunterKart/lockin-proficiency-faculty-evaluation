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
const UNIVERSITY_SETUP_READINESS_ITEMS = [
  {
    view: 'university_setup_departments_programs',
    title: 'Departments & Programs',
    status: 'ready',
    message: 'Manage departments and programs.',
    actionLabel: 'Manage structure',
    actionView: 'university_setup_departments_programs',
    count: 0,
  },
  {
    view: 'university_setup_subjects',
    title: 'Subjects',
    status: 'ready',
    message: 'Manage subjects.',
    actionLabel: 'Manage subjects',
    actionView: 'university_setup_subjects',
    count: 0,
  },
  {
    view: 'university_setup_subject_offerings',
    title: 'Subject Offerings',
    status: 'ready',
    message: 'Manage subject offerings.',
    actionLabel: 'Manage offerings',
    actionView: 'university_setup_subject_offerings',
    count: 0,
  },
  {
    view: 'university_setup_enrollments',
    title: 'Enrollments',
    status: 'ready',
    message: 'Manage enrollments.',
    actionLabel: 'Manage enrollments',
    actionView: 'university_setup_enrollments',
    count: 0,
  },
  {
    view: 'university_setup_historical_data',
    title: 'Historical Evaluations',
    status: 'ready',
    message: 'Manage historical evaluations.',
    actionLabel: 'Manage historical evaluations',
    actionView: 'university_setup_historical_data',
    count: 0,
  },
]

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

  it('redirects the legacy university setup overview view to the overview page', async () => {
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
      http.get(`${API_BASE_URL}/api/v1/university-admin/university-setup/readiness`, () =>
        HttpResponse.json({ items: UNIVERSITY_SETUP_READINESS_ITEMS }, { status: 200 }),
      ),
      http.get(`${API_BASE_URL}/api/v1/university-admin/university-setup/import-sessions`, () =>
        HttpResponse.json(
          {
            items: [],
            pagination: { page: 1, pageSize: 10, totalItems: 0, totalPages: 1 },
            summary: {
              totalCount: 0,
              inProgressCount: 0,
              readyForReviewCount: 0,
              failedCount: 0,
              completedCount: 0,
            },
          },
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
          view: 'university_setup_overview',
        })
      },
      { timeout: 5000 },
    )

    await screen.findByRole('heading', { name: /Overview/i }, { timeout: 5000 })
  })

  it('strips foreign dashboard params while preserving setup deep-link params', async () => {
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
      http.get(`${API_BASE_URL}/api/v1/university-admin/university-setup/readiness`, () =>
        HttpResponse.json({ items: UNIVERSITY_SETUP_READINESS_ITEMS }, { status: 200 }),
      ),
      http.get(`${API_BASE_URL}/api/v1/university-admin/university-setup/import-sessions`, () =>
        HttpResponse.json(
          {
            items: [],
            pagination: { page: 1, pageSize: 10, totalItems: 0, totalPages: 1 },
            summary: {
              totalCount: 0,
              inProgressCount: 0,
              readyForReviewCount: 0,
              failedCount: 0,
              completedCount: 0,
            },
          },
          { status: 200 },
        ),
      ),
    )

    const queryClient = createTestQueryClient()
    const history = createMemoryHistory({
      initialEntries: [
        '/university-admin/dashboard?view=university_setup_overview&importSessionId=19&assignmentSearch=stale&random=value',
      ],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await waitFor(
      () => {
        expect(getSearchObject(router.state.location.search)).toEqual({
          view: 'university_setup_overview',
          importSessionId: '19',
        })
      },
      { timeout: 5000 },
    )
  })

  it('preserves report-center deep-link params while stripping foreign dashboard params', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'faculty',
            tenantId: 1,
            redirectPath: '/faculty/dashboard',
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
            school_id: 'FA-1001',
            first_name: 'Faye',
            last_name: 'Ortiz',
            middle_name: null,
            username: 'faye.ortiz',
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
      initialEntries: [
        '/faculty/dashboard?view=reports_center&report_context_token=faculty-directory-14-report&assignmentSearch=stale&random=value',
      ],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await waitFor(
      () => {
        expect(getSearchObject(router.state.location.search)).toEqual({
          view: 'reports_center',
          report_context_token: 'faculty-directory-14-report',
        })
      },
      { timeout: 5000 },
    )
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
      http.get(`${API_BASE_URL}/api/v1/university-admin/university-setup/readiness`, () =>
        HttpResponse.json({ items: UNIVERSITY_SETUP_READINESS_ITEMS }, { status: 200 }),
      ),
      http.get(`${API_BASE_URL}/api/v1/academic/terms`, () =>
        HttpResponse.json(
          {
            data: [
              {
                id: 1,
                year_start: 2025,
                year_end: 2026,
                label: 'AY 2025 - 2026',
                is_active: true,
                can_retire: true,
                retire_lock_message: null,
                version: 1,
                owned_by_tenant: true,
                source: 'tenant',
                terms: [
                  { id: 301, semester: '1st Semester', label: '1st Semester' },
                  { id: 302, semester: '2nd Semester', label: '2nd Semester' },
                ],
              },
            ],
          },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/university-admin/university-setup/enrollments`, () =>
        HttpResponse.json(
          {
            enrollments: [],
            students: [],
            subjectOfferings: [],
            pagination: { page: 1, pageSize: 5, totalItems: 0, totalPages: 1 },
          },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/university-admin/university-setup/enrollments/terms`, () =>
        HttpResponse.json(
          {
            terms: [],
            pagination: { page: 1, pageSize: 5, totalItems: 0, totalPages: 1 },
          },
          { status: 200 },
        ),
      ),
      http.get(
        `${API_BASE_URL}/api/v1/university-admin/university-setup/enrollments/closed-term-archive-preview`,
        () =>
          HttpResponse.json(
            {
              terms: [],
              totalEligibleEnrollments: 0,
            },
            { status: 200 },
          ),
      ),
      http.get(`${API_BASE_URL}/api/v1/university-admin/university-setup/import-sessions`, () =>
        HttpResponse.json(
          {
            items: [],
            pagination: { page: 1, pageSize: 5, totalItems: 0, totalPages: 1 },
            summary: {
              totalCount: 0,
              inProgressCount: 0,
              readyForReviewCount: 0,
              failedCount: 0,
              completedCount: 0,
            },
          },
          { status: 200 },
        ),
      ),
      http.get(
        `${API_BASE_URL}/api/v1/university-admin/university-setup/enrollments/import-batches`,
        () =>
          HttpResponse.json(
            {
              batches: [],
              academicYearOptions: [],
              semesterOptions: [],
              pagination: { page: 1, pageSize: 5, totalItems: 0, totalPages: 1 },
            },
            { status: 200 },
          ),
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
      { name: /^Import$/i },
      { timeout: 5000 },
    )
    expect(importButtons.length).toBeGreaterThan(0)
  })
})
