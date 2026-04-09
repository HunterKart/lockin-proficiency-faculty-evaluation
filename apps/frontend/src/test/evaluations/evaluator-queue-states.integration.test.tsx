import { createBrowserHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import type {
  EvaluationExecutionOverviewResult,
  EvaluationExecutionRole,
  EvaluationOverviewPeriod,
} from '@/api/evaluations/execution'
import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { mutateEvaluationExecutionState } from '@/test/api/evaluation-execution'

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

  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

function buildPeriod(overrides: Partial<EvaluationOverviewPeriod> = {}): EvaluationOverviewPeriod {
  return {
    period_id: 7001,
    school_year_label: 'AY 2025 - 2026',
    semester: '1st Semester',
    assessment_period: 'midterm',
    modality_label: 'Face-to-Face',
    template_mode: 'separate',
    start_at: '2026-04-01T08:00:00+08:00',
    end_at: '2026-04-20T17:00:00+08:00',
    state: 'active',
    ...overrides,
  }
}

function buildOverview(
  role: EvaluationExecutionRole,
  overrides: Partial<EvaluationExecutionOverviewResult> = {},
): EvaluationExecutionOverviewResult {
  return {
    role,
    active_periods: [],
    recently_ended_period: null,
    upcoming_periods: [],
    ...overrides,
  }
}

describe('Evaluator queue states', () => {
  afterEach(() => {
    cleanup()
    window.localStorage.clear()
    resetServerState()
  })

  it('keeps the student queue pending-only and shows the active banner only when overview reports an active period', async () => {
    mockStudentSession()
    renderRoute('/student/dashboard?view=home')

    await screen.findByText('Prof. Elena Rivera')
    expect(screen.queryByRole('button', { name: /filter by status/i })).not.toBeInTheDocument()
    expect(screen.getByText(/active evaluation period/i)).toBeInTheDocument()
    expect(screen.getByText(/evaluations completed/i)).toBeVisible()
  })

  it('shows the recently ended student empty state with upcoming schedules and no queue table', async () => {
    mutateEvaluationExecutionState((state) => {
      state.pendingByRole.student = []
      state.overviewByRole.student = buildOverview('student', {
        active_periods: [],
        recently_ended_period: buildPeriod({
          period_id: 8101,
          state: 'ended',
          start_at: '2026-03-20T08:00:00+08:00',
          end_at: '2026-03-31T17:00:00+08:00',
        }),
        upcoming_periods: [
          buildPeriod({
            period_id: 8201,
            state: 'scheduled',
            start_at: '2026-05-10T08:00:00+08:00',
            end_at: '2026-05-20T17:00:00+08:00',
          }),
          buildPeriod({
            period_id: 8202,
            assessment_period: 'final',
            state: 'scheduled',
            start_at: '2026-06-10T08:00:00+08:00',
            end_at: '2026-06-20T17:00:00+08:00',
          }),
        ],
      })
    })
    mockStudentSession()
    renderRoute('/student/dashboard?view=home')

    await screen.findByRole('heading', { name: /the evaluation period has ended/i })
    expect(
      screen.getByRole('table', { name: /upcoming evaluation periods/i }),
    ).toBeVisible()
    expect(screen.getByRole('heading', { name: /upcoming evaluation periods/i })).toBeVisible()
    expect(screen.getAllByText('AY 2025 - 2026')).toHaveLength(2)
    expect(screen.getAllByText('1st Semester')).toHaveLength(2)
    expect(screen.getByText('Midterm evaluation')).toBeVisible()
    expect(screen.getByText('May 10, 2026 to May 20, 2026')).toBeVisible()
    expect(screen.getAllByText('Face-to-Face • Separate forms')).toHaveLength(2)
    expect(screen.getByText('Final evaluation')).toBeVisible()
    expect(screen.getByText('Jun 10, 2026 to Jun 20, 2026')).toBeVisible()
    expect(screen.queryByRole('searchbox', { name: /search evaluations/i })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: /assigned evaluations/i }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/active evaluation period/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/evaluations completed/i)).not.toBeInTheDocument()
  })

  it('shows an empty upcoming-periods row when no student schedules are posted yet', async () => {
    mutateEvaluationExecutionState((state) => {
      state.pendingByRole.student = []
      state.overviewByRole.student = buildOverview('student', {
        active_periods: [],
        recently_ended_period: null,
        upcoming_periods: [],
      })
    })
    mockStudentSession()
    renderRoute('/student/dashboard?view=home')

    await screen.findByRole('heading', { name: /no evaluations right now/i })
    expect(
      screen.getByRole('table', { name: /upcoming evaluation periods/i }),
    ).toBeVisible()
    expect(screen.getByText(/there are no upcoming evaluation periods posted yet\./i)).toBeVisible()
  })

  it('shows the student finished state when the schedule is open but no queue rows are assigned', async () => {
    mutateEvaluationExecutionState((state) => {
      state.pendingByRole.student = []
      state.overviewByRole.student = buildOverview('student', {
        active_periods: [buildPeriod({ period_id: 8251 })],
      })
    })
    mockStudentSession()
    renderRoute('/student/dashboard?view=home')

    await screen.findByRole('heading', { name: /you have finished all your evaluations/i })
    await waitFor(() => {
      expect(screen.queryByRole('table')).not.toBeInTheDocument()
    })
    expect(
      screen.getByText(
        /you have already completed all evaluations assigned to you for this period/i,
      ),
    ).toBeVisible()
    expect(screen.getByText(/evaluations completed/i)).toBeVisible()
  })

  it('shows the default department-head no-active empty state when no schedules are open', async () => {
    mutateEvaluationExecutionState((state) => {
      state.pendingByRole.department_head = []
      state.overviewByRole.department_head = buildOverview('department_head', {
        upcoming_periods: [
          buildPeriod({
            period_id: 8301,
            state: 'scheduled',
            start_at: '2026-05-18T08:00:00+08:00',
            end_at: '2026-05-28T17:00:00+08:00',
          }),
        ],
      })
    })
    mockDepartmentHeadSession()
    renderRoute('/department-head/dashboard?view=evaluate_faculty')

    await screen.findByRole('heading', { name: /no faculty evaluations right now/i })
    expect(
      screen.getByRole('table', { name: /upcoming evaluation periods/i }),
    ).toBeVisible()
    expect(screen.getByRole('heading', { name: /upcoming evaluation periods/i })).toBeVisible()
    expect(screen.getByText('May 18, 2026 to May 28, 2026')).toBeVisible()
    expect(screen.queryByRole('searchbox', { name: /search faculty queue/i })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: /department faculty queue/i }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/evaluations completed/i)).not.toBeInTheDocument()
  })

  it('shows the department-head finished state when the schedule is open but no queue rows are assigned', async () => {
    mutateEvaluationExecutionState((state) => {
      state.pendingByRole.department_head = []
      state.overviewByRole.department_head = buildOverview('department_head', {
        active_periods: [buildPeriod({ period_id: 8401 })],
      })
    })
    mockDepartmentHeadSession()
    renderRoute('/department-head/dashboard?view=evaluate_faculty')

    await screen.findByRole('heading', { name: /you have finished all your teacher evaluations/i })
    expect(
      screen.queryByRole('table', { name: /upcoming evaluation periods/i }),
    ).not.toBeInTheDocument()
    expect(screen.getByText(/active evaluation period/i)).toBeInTheDocument()
    expect(
      screen.getByText(
        /you have already completed all teacher evaluations assigned to you for this period/i,
      ),
    ).toBeVisible()
    expect(screen.getByText(/evaluations completed/i)).toBeVisible()
  })

  it('persists the department-head active banner hide state in browser storage', async () => {
    mockDepartmentHeadSession()
    const user = userEvent.setup()
    const firstRender = renderRoute('/department-head/dashboard?view=evaluate_faculty')

    await screen.findByText('Dr. Mateo Santos')
    expect(screen.queryByRole('button', { name: /filter by status/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^hide$/i }))
    expect(
      await screen.findByRole('button', { name: /show active evaluation period/i }),
    ).toBeVisible()

    firstRender.unmount()
    renderRoute('/department-head/dashboard?view=evaluate_faculty')

    await screen.findByRole('button', { name: /show active evaluation period/i })
    expect(
      screen.queryByRole('heading', { name: /active evaluation period/i }),
    ).not.toBeInTheDocument()
  })
})
