import { describe, it } from 'vitest'

import {
  API_BASE_URL,
  ROUTING_STARTUP_TIMEOUT_MS,
  act,
  buildAssignmentSummary,
  expect,
  expectKpiValue,
  getAssignmentDetailButtons,
  http,
  HttpResponse,
  mockUniversityAdminSession,
  renderAssignmentRoute,
  screen,
  server,
  userEvent,
  waitFor,
  within,
  setupAssignmentPageSuite,
} from './assignment-page.helpers'

describe('AssignmentPage US3 - read-only and lifecycle updates', { timeout: 90000 }, () => {
  setupAssignmentPageSuite()

  it('keeps active and ended assignments viewable but read-only', async () => {
    mockUniversityAdminSession()

    const buildTemplateSetup = () => ({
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
    })

    const activePeriod = {
      id: 41,
      school_year_id: 2,
      school_year_label: 'AY 2025 - 2026',
      term_id: 4,
      semester: '1st Semester' as const,
      modality_id: 2,
      modality_label: 'Face-to-Face',
      assessment_period: 'midterm' as const,
      state: 'active' as const,
      notification_enabled: true,
      version: 3,
      start_at: '2027-05-01T01:00:00.000Z',
      end_at: '2027-05-05T09:00:00.000Z',
      created_at: '2027-04-20T01:00:00.000Z',
      updated_at: '2027-05-01T01:05:00.000Z',
      template_setup: buildTemplateSetup(),
      can_edit: false,
      can_archive: false,
      can_restore: false,
      audit_events: [
        {
          id: 940,
          action: 'EVALUATION_ASSIGNMENT_CREATED',
          label: 'Assignment created',
          actor_name: 'Ava Admin',
          happened_at: '2027-04-20T01:00:00.000Z',
          details: null,
        },
      ],
    }
    const endedPeriod = {
      ...activePeriod,
      id: 42,
      assessment_period: 'final' as const,
      state: 'ended' as const,
      version: 4,
      start_at: '2027-01-10T01:00:00.000Z',
      end_at: '2027-01-14T09:00:00.000Z',
      updated_at: '2027-01-14T09:05:00.000Z',
    }
    const listPeriods = [activePeriod, endedPeriod]

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods`, () =>
        HttpResponse.json({
          data: listPeriods.map((period) => ({
            id: period.id,
            school_year_id: period.school_year_id,
            school_year_label: period.school_year_label,
            term_id: period.term_id,
            semester: period.semester,
            modality_id: period.modality_id,
            modality_label: period.modality_label,
            assessment_period: period.assessment_period,
            state: period.state,
            notification_enabled: period.notification_enabled,
            version: period.version,
            start_at: period.start_at,
            end_at: period.end_at,
            template_setup: period.template_setup,
          })),
          pagination: {
            page: 1,
            page_size: 5,
            total_items: listPeriods.length,
            total_pages: 1,
          },
          summary: buildAssignmentSummary(listPeriods),
        }),
      ),
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/:periodId`, ({ params }) => {
        const periodId = Number(params.periodId)
        const period = listPeriods.find((item) => item.id === periodId)
        if (!period) {
          return HttpResponse.json(
            { error: { code: 'ASSIGNMENT_NOT_FOUND', message: 'Missing assignment.' } },
            { status: 404 },
          )
        }
        return HttpResponse.json(period, { status: 200 })
      }),
    )

    renderAssignmentRoute('/university-admin/dashboard?view=evaluation_assignment')

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    const detailButtons = await getAssignmentDetailButtons()

    await user.click(detailButtons[0])
    let detailDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    expect(
      within(detailDialog).getByText(
        /this assignment is view-only because it has already started/i,
      ),
    ).toBeVisible()
    expect(
      within(detailDialog).queryByRole('button', { name: /edit assignment/i }),
    ).not.toBeInTheDocument()
    expect(
      within(detailDialog).queryByRole('button', { name: /archive assignment/i }),
    ).not.toBeInTheDocument()
    await user.click(within(detailDialog).getAllByRole('button', { name: /close/i })[0])

    await user.click(detailButtons[1])
    detailDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    expect(
      within(detailDialog).getByText(/this assignment is view-only because it is already closed/i),
    ).toBeVisible()
    expect(
      within(detailDialog).queryByRole('button', { name: /edit assignment/i }),
    ).not.toBeInTheDocument()
    expect(
      within(detailDialog).queryByRole('button', { name: /archive assignment/i }),
    ).not.toBeInTheDocument()
  })

  it('polls worker-driven lifecycle changes into the KPI cards, table, and open detail dialog', async () => {
    mockUniversityAdminSession()

    const buildTemplateSetup = () => ({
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
    })

    let serverPeriods: Array<{
      id: number
      school_year_id: number
      school_year_label: string
      term_id: number
      semester: '1st Semester' | '2nd Semester' | 'Summer'
      modality_id: number
      modality_label: string
      assessment_period: 'midterm' | 'final'
      state: 'scheduled' | 'active' | 'ended' | 'archived'
      notification_enabled: boolean
      version: number
      start_at: string
      end_at: string
      template_setup: ReturnType<typeof buildTemplateSetup>
    }> = [
      {
        id: 51,
        school_year_id: 2,
        school_year_label: 'AY 2025 - 2026',
        term_id: 4,
        semester: '1st Semester' as const,
        modality_id: 2,
        modality_label: 'Face-to-Face',
        assessment_period: 'midterm' as const,
        state: 'scheduled' as const,
        notification_enabled: true,
        version: 1,
        start_at: '2027-05-20T01:00:00.000Z',
        end_at: '2027-05-25T09:00:00.000Z',
        template_setup: buildTemplateSetup(),
      },
      {
        id: 52,
        school_year_id: 2,
        school_year_label: 'AY 2025 - 2026',
        term_id: 5,
        semester: '2nd Semester' as const,
        modality_id: 2,
        modality_label: 'Face-to-Face',
        assessment_period: 'final' as const,
        state: 'active' as const,
        notification_enabled: true,
        version: 3,
        start_at: '2027-05-15T01:00:00.000Z',
        end_at: '2027-05-20T09:00:00.000Z',
        template_setup: buildTemplateSetup(),
      },
    ]

    const buildDetailPeriod = (period: (typeof serverPeriods)[number]) => ({
      ...period,
      created_at: '2027-04-20T01:00:00.000Z',
      updated_at:
        period.state === 'ended' ? '2027-05-20T10:05:00.000Z' : '2027-05-20T10:00:00.000Z',
      can_edit: period.state === 'scheduled',
      can_archive: period.state === 'scheduled',
      can_restore: false,
      audit_events: [
        {
          id: 940 + period.id,
          action: 'EVALUATION_ASSIGNMENT_CREATED',
          label: 'Assignment created',
          actor_name: 'Ava Admin',
          happened_at: '2027-04-20T01:00:00.000Z',
          details: null,
        },
      ],
    })

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods`, () =>
        HttpResponse.json({
          data: serverPeriods,
          pagination: {
            page: 1,
            page_size: 5,
            total_items: serverPeriods.length,
            total_pages: 1,
          },
          summary: buildAssignmentSummary(serverPeriods),
        }),
      ),
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/:periodId`, ({ params }) => {
        const periodId = Number(params.periodId)
        const period = serverPeriods.find((item) => item.id === periodId)
        if (!period) {
          return HttpResponse.json(
            { error: { code: 'ASSIGNMENT_NOT_FOUND', message: 'Missing assignment.' } },
            { status: 404 },
          )
        }
        return HttpResponse.json(buildDetailPeriod(period), { status: 200 })
      }),
    )

    const { queryClient, router } = renderAssignmentRoute(
      '/university-admin/dashboard?view=evaluation_assignment',
    )

    await act(async () => {
      await router.load()
    })

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    await waitFor(() => {
      expectKpiValue('Scheduled', '1', { buttonName: /filter assignments by scheduled status/i })
      expectKpiValue('Active', '1', { buttonName: /filter assignments by active status/i })
      expectKpiValue('Closed', '0', { buttonName: /filter assignments by closed status/i })
    })
    await waitFor(() => {
      const periodsQuery = queryClient
        .getQueryCache()
        .findAll({ queryKey: ['evaluation-periods'] })[0]
      expect(periodsQuery?.options.refetchInterval).toBe(15_000)
      expect(periodsQuery?.options.staleTime).toBe(7_500)
    })

    await user.click(
      screen.getByRole('button', {
        name: /view details for ay 2025 - 2026 · 1st semester midterm/i,
      }),
    )

    let detailDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    expect(within(detailDialog).getByText('Scheduled')).toBeVisible()
    expect(within(detailDialog).getByRole('button', { name: /edit assignment/i })).toBeVisible()
    await waitFor(() => {
      const detailQuery = queryClient.getQueryCache().find({ queryKey: ['evaluation-period', 51] })
      expect(detailQuery?.options.refetchInterval).toBe(15_000)
      expect(detailQuery?.options.staleTime).toBe(7_500)
    })

    serverPeriods = serverPeriods.map((period) => {
      if (period.id === 51) {
        return {
          ...period,
          state: 'active' as const,
          version: 2,
        }
      }
      if (period.id === 52) {
        return {
          ...period,
          state: 'ended' as const,
          version: 4,
        }
      }
      return period
    })

    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['evaluation-periods'], exact: false })
      await queryClient.refetchQueries({ queryKey: ['evaluation-period', 51], exact: true })
    })

    detailDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    await waitFor(() => {
      expect(within(detailDialog).getByText('Active')).toBeVisible()
      expect(
        within(detailDialog).getByText(
          /this assignment is view-only because it has already started/i,
        ),
      ).toBeVisible()
    })
    expect(
      within(detailDialog).queryByRole('button', { name: /edit assignment/i }),
    ).not.toBeInTheDocument()
    await user.click(within(detailDialog).getAllByRole('button', { name: /close/i })[0])

    await waitFor(() => {
      expectKpiValue('Scheduled', '0', { buttonName: /filter assignments by scheduled status/i })
      expectKpiValue('Active', '1', { buttonName: /filter assignments by active status/i })
      expectKpiValue('Closed', '1', { buttonName: /filter assignments by closed status/i })
    })

    const assignmentsTable = await screen.findByRole('table', { name: /evaluation assignments/i })
    const firstSemesterRow = screen.getByText('AY 2025 - 2026 · 1st Semester').closest('tr')
    const secondSemesterRow = screen.getByText('AY 2025 - 2026 · 2nd Semester').closest('tr')
    expect(firstSemesterRow).not.toBeNull()
    expect(secondSemesterRow).not.toBeNull()
    expect(within(firstSemesterRow as HTMLElement).getByText('Active')).toBeVisible()
    expect(within(secondSemesterRow as HTMLElement).getByText('Closed')).toBeVisible()
    expect(assignmentsTable).toBeVisible()
  })
})
