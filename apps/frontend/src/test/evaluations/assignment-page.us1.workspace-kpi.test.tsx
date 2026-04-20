import { describe, it } from 'vitest'

import {
  API_BASE_URL,
  ROUTING_STARTUP_TIMEOUT_MS,
  buildAssignmentSummary,
  expect,
  expectKpiValue,
  getSearchFromHref,
  http,
  HttpResponse,
  mockUniversityAdminSession,
  renderAssignmentRoute,
  screen,
  server,
  userEvent,
  waitFor,
  setupAssignmentPageSuite,
} from './assignment-page.helpers'

describe('AssignmentPage US1 - workspace and KPI behavior', { timeout: 90000 }, () => {
  setupAssignmentPageSuite()

  it('renders lifecycle KPI cards from summary data and applies status filtering on click with canonical search state', async () => {
    mockUniversityAdminSession()

    const periods = [
      {
        id: 11,
        school_year_id: 2,
        school_year_label: 'AY 2025 - 2026',
        term_id: 4,
        semester: '1st Semester',
        modality_id: 2,
        modality_label: 'Face-to-Face',
        assessment_period: 'midterm' as const,
        state: 'scheduled' as const,
        notification_enabled: true,
        version: 1,
        start_at: '2026-05-01T01:00:00.000Z',
        end_at: '2026-05-05T09:00:00.000Z',
        template_setup: {
          mode: 'separate' as const,
          student_template: {
            template_id: 1,
            template_name: 'Student Faculty Evaluation',
            intended_evaluator: 'student' as const,
            template_version_id: 1001,
            template_version_number: 1,
          },
          department_head_template: {
            template_id: 2,
            template_name: 'Department Head Evaluation',
            intended_evaluator: 'department_head' as const,
            template_version_id: 1002,
            template_version_number: 1,
          },
        },
      },
      {
        id: 12,
        school_year_id: 2,
        school_year_label: 'AY 2025 - 2026',
        term_id: 4,
        semester: '1st Semester',
        modality_id: 2,
        modality_label: 'Face-to-Face',
        assessment_period: 'final' as const,
        state: 'active' as const,
        notification_enabled: true,
        version: 1,
        start_at: '2026-06-01T01:00:00.000Z',
        end_at: '2026-06-05T09:00:00.000Z',
        template_setup: {
          mode: 'shared' as const,
          shared_template: {
            template_id: 3,
            template_name: 'Shared Faculty Evaluation',
            intended_evaluator: 'shared' as const,
            template_version_id: 1003,
            template_version_number: 1,
          },
        },
      },
      {
        id: 13,
        school_year_id: 1,
        school_year_label: 'AY 2024 - 2025',
        term_id: 2,
        semester: '2nd Semester',
        modality_id: 1,
        modality_label: 'Online',
        assessment_period: 'midterm' as const,
        state: 'ended' as const,
        notification_enabled: false,
        version: 1,
        start_at: '2026-03-01T01:00:00.000Z',
        end_at: '2026-03-05T09:00:00.000Z',
        template_setup: {
          mode: 'separate' as const,
          student_template: {
            template_id: 1,
            template_name: 'Student Faculty Evaluation',
            intended_evaluator: 'student' as const,
            template_version_id: 1001,
            template_version_number: 1,
          },
          department_head_template: {
            template_id: 2,
            template_name: 'Department Head Evaluation',
            intended_evaluator: 'department_head' as const,
            template_version_id: 1002,
            template_version_number: 1,
          },
        },
      },
      {
        id: 14,
        school_year_id: 1,
        school_year_label: 'AY 2024 - 2025',
        term_id: 1,
        semester: '1st Semester',
        modality_id: 3,
        modality_label: 'Hybrid',
        assessment_period: 'final' as const,
        state: 'archived' as const,
        notification_enabled: false,
        version: 1,
        start_at: '2026-01-01T01:00:00.000Z',
        end_at: '2026-01-05T09:00:00.000Z',
        template_setup: {
          mode: 'separate' as const,
          student_template: {
            template_id: 1,
            template_name: 'Student Faculty Evaluation',
            intended_evaluator: 'student' as const,
            template_version_id: 1001,
            template_version_number: 1,
          },
          department_head_template: {
            template_id: 2,
            template_name: 'Department Head Evaluation',
            intended_evaluator: 'department_head' as const,
            template_version_id: 1002,
            template_version_number: 1,
          },
        },
      },
    ]
    const requestedStatuses: Array<string | null> = []
    const requestedRoles: Array<string | null> = []

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods`, ({ request }) => {
        const url = new URL(request.url)
        const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1)
        const pageSize = Math.max(1, Number(url.searchParams.get('page_size') ?? '5') || 5)
        const state = url.searchParams.get('state')
        const role = url.searchParams.get('role')
        requestedStatuses.push(state)
        requestedRoles.push(role)

        const filtered = periods.filter((period) => {
          if (state && state !== 'all' && period.state !== state) return false
          if (role === 'student') {
            return (
              period.template_setup.mode === 'shared' || period.template_setup.mode === 'separate'
            )
          }
          return true
        })

        const start = (page - 1) * pageSize
        return HttpResponse.json({
          data: filtered.slice(start, start + pageSize),
          pagination: {
            page,
            page_size: pageSize,
            total_items: filtered.length,
            total_pages: filtered.length === 0 ? 0 : Math.ceil(filtered.length / pageSize),
          },
          summary: buildAssignmentSummary(periods),
        })
      }),
    )

    const { router } = renderAssignmentRoute(
      '/university-admin/dashboard?view=evaluation_assignment&assignmentRole=student&assignmentPage=2&assignmentPageSize=1',
    )

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    await waitFor(() => {
      expectKpiValue('Total Assignments', '4', { buttonName: /show all assignment statuses/i })
      expectKpiValue('Scheduled', '1', {
        buttonName: /filter assignments by scheduled status/i,
      })
      expectKpiValue('Active', '1', { buttonName: /filter assignments by active status/i })
      expectKpiValue('Closed', '1', { buttonName: /filter assignments by closed status/i })
      expectKpiValue('Archived', '1', {
        buttonName: /filter assignments by archived status/i,
      })
    })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /filter assignments by active status/i }))

    await waitFor(() => {
      expect(requestedStatuses).toContain('active')
      expect(requestedRoles).toContain('student')
      expect(screen.getByRole('button', { name: /filter by status/i })).toHaveTextContent(
        /^active$/i,
      )
      expect(screen.getByText(/Jun 1, 2026 - Jun 5, 2026/i)).toBeInTheDocument()
      expect(screen.queryByText(/May 1, 2026 - May 5, 2026/i)).not.toBeInTheDocument()
      expectKpiValue('Total Assignments', '4', { buttonName: /show all assignment statuses/i })
    })

    const search = getSearchFromHref(router.state.location.href)
    expect(search.assignmentStatus).toBe('active')
    expect(search.assignmentRole).toBe('student')
    expect(search.assignmentPage).toBeUndefined()
  })

  it('persists hide and show KPI preference through admin_group_state', async () => {
    mockUniversityAdminSession()
    let adminGroupState: Record<string, unknown> | null = null
    const preferencePayloads: Record<string, unknown>[] = []

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods`, () =>
        HttpResponse.json({
          data: [],
          pagination: { page: 1, page_size: 5, total_items: 0, total_pages: 0 },
          summary: {
            total: 0,
            scheduled: 0,
            active: 0,
            ended: 0,
            archived: 0,
          },
        }),
      ),
      http.get(`${API_BASE_URL}/api/v1/users/me/preferences`, () =>
        HttpResponse.json(
          {
            theme_mode: 'system',
            panel_collapsed: false,
            admin_group_state: adminGroupState,
          },
          { status: 200 },
        ),
      ),
      http.put(`${API_BASE_URL}/api/v1/users/me/preferences`, async ({ request }) => {
        const payload = (await request.json()) as Record<string, unknown>
        preferencePayloads.push(payload)
        adminGroupState =
          (payload.admin_group_state as Record<string, unknown> | undefined | null) ?? null
        return HttpResponse.json(
          {
            theme_mode: 'system',
            panel_collapsed: false,
            admin_group_state: adminGroupState,
          },
          { status: 200 },
        )
      }),
    )

    renderAssignmentRoute('/university-admin/dashboard?view=evaluation_assignment')

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    await user.click(screen.getByRole('button', { name: /hide kpis/i }))

    await waitFor(() => {
      expect(screen.getByText(/kpis hidden\./i)).toBeInTheDocument()
      expect(preferencePayloads).toHaveLength(1)
    })

    const firstAdminGroupState = preferencePayloads[0].admin_group_state as Record<string, unknown>
    expect(firstAdminGroupState.evaluation_assignment).toEqual({ kpis_hidden: true })

    await user.click(screen.getByRole('button', { name: /show kpis/i }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /hide kpis/i })).toBeInTheDocument()
      expect(preferencePayloads).toHaveLength(2)
    })

    const secondAdminGroupState = preferencePayloads[1].admin_group_state as Record<string, unknown>
    expect(secondAdminGroupState.evaluation_assignment).toEqual({ kpis_hidden: false })
  })
})
