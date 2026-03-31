import { describe, it } from 'vitest'

import {
  API_BASE_URL,
  ROUTING_STARTUP_TIMEOUT_MS,
  buildAssignmentSummary,
  expect,
  fillScheduleWindow,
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

describe('AssignmentPage US3 - lock, archive, and restore rules', { timeout: 90000 }, () => {
  setupAssignmentPageSuite()

  it('archives with a typed confirmation phrase and restores from the detail view', async () => {
    mockUniversityAdminSession()

    renderAssignmentRoute('/university-admin/dashboard?view=evaluation_assignment')

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    const [detailButton] = await getAssignmentDetailButtons()
    await user.click(detailButton)

    let detailDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    await user.click(within(detailDialog).getByRole('button', { name: /archive assignment/i }))

    let actionDialog = await screen.findByRole('dialog', { name: /archive assignment/i })
    const archiveButton = within(actionDialog).getByRole('button', {
      name: /^archive assignment$/i,
    })
    expect(archiveButton).toBeDisabled()

    await user.type(
      within(actionDialog).getByLabelText(/archive assignment confirmation phrase/i),
      'Archive Assignment',
    )
    expect(archiveButton).toBeEnabled()

    await user.click(archiveButton)

    detailDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    await waitFor(() => {
      expect(within(detailDialog).getByText(/^Archived$/i)).toBeVisible()
      expect(
        within(detailDialog).getByRole('button', { name: /restore assignment/i }),
      ).toBeVisible()
    })
    await user.click(within(detailDialog).getByRole('button', { name: /view audit log/i }))
    await waitFor(() => {
      expect(within(detailDialog).getByText(/assignment archived/i)).toBeVisible()
    })

    await user.click(within(detailDialog).getByRole('button', { name: /restore assignment/i }))
    actionDialog = await screen.findByRole('dialog', { name: /restore assignment/i })
    await user.click(within(actionDialog).getByRole('button', { name: /^restore assignment$/i }))

    await waitFor(() => {
      expect(within(detailDialog).getByText(/^Scheduled$/i)).toBeVisible()
      expect(within(detailDialog).getByText(/assignment restored/i)).toBeVisible()
      expect(
        within(detailDialog).getByRole('button', { name: /archive assignment/i }),
      ).toBeVisible()
    })
  })

  it('keeps scheduled assignments viewable but hides edit and archive inside the 30-minute lock window', async () => {
    mockUniversityAdminSession()

    const lockedPeriod = {
      id: 62,
      school_year_id: 2,
      school_year_label: 'AY 2025 - 2026',
      term_id: 4,
      semester: '1st Semester' as const,
      modality_id: 2,
      modality_label: 'Face-to-Face',
      assessment_period: 'midterm' as const,
      state: 'scheduled' as const,
      notification_enabled: true,
      version: 3,
      start_at: '2027-07-10T01:00:00.000Z',
      end_at: '2027-07-14T09:00:00.000Z',
      created_at: '2027-06-20T01:00:00.000Z',
      updated_at: '2027-07-10T00:35:00.000Z',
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
      can_edit: false,
      can_archive: false,
      can_restore: false,
      audit_events: [],
    }
    const listPeriods = [lockedPeriod]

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
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/:periodId`, () =>
        HttpResponse.json(lockedPeriod),
      ),
    )

    renderAssignmentRoute('/university-admin/dashboard?view=evaluation_assignment')

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    const [detailButton] = await getAssignmentDetailButtons()
    await user.click(detailButton)

    const detailDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    expect(within(detailDialog).getByText(/within 30 minutes of its start time/i)).toBeVisible()
    expect(
      within(detailDialog).queryByRole('button', { name: /edit assignment/i }),
    ).not.toBeInTheDocument()
    expect(
      within(detailDialog).queryByRole('button', { name: /archive assignment/i }),
    ).not.toBeInTheDocument()
    expect(
      within(detailDialog).queryByRole('button', { name: /restore assignment/i }),
    ).not.toBeInTheDocument()
  })

  it('keeps archived assignments viewable but hides restore when downstream activity blocks it', async () => {
    mockUniversityAdminSession()

    const archivedPeriod = {
      id: 61,
      school_year_id: 2,
      school_year_label: 'AY 2025 - 2026',
      term_id: 4,
      semester: '1st Semester' as const,
      modality_id: 2,
      modality_label: 'Face-to-Face',
      assessment_period: 'midterm' as const,
      state: 'archived' as const,
      notification_enabled: true,
      version: 5,
      start_at: '2027-07-10T01:00:00.000Z',
      end_at: '2027-07-14T09:00:00.000Z',
      created_at: '2027-06-20T01:00:00.000Z',
      updated_at: '2027-06-25T08:30:00.000Z',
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
      can_edit: false,
      can_archive: false,
      can_restore: false,
      audit_events: [
        {
          id: 950,
          action: 'EVALUATION_ASSIGNMENT_ARCHIVED',
          label: 'Assignment archived',
          actor_name: 'Ava Admin',
          happened_at: '2027-06-25T08:30:00.000Z',
          details: null,
        },
      ],
    }
    const listPeriods = [archivedPeriod]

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
    const [detailButton] = await getAssignmentDetailButtons()
    await user.click(detailButton)

    const detailDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    expect(
      within(detailDialog).getByText(/this assignment is archived and can no longer be restored/i),
    ).toBeVisible()
    expect(
      within(detailDialog).queryByRole('button', { name: /restore assignment/i }),
    ).not.toBeInTheDocument()
  })

  it('keeps the review dialog open and surfaces stale write conflicts during edit', async () => {
    mockUniversityAdminSession()

    renderAssignmentRoute('/university-admin/dashboard?view=evaluation_assignment')

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    const [detailButton] = await getAssignmentDetailButtons()
    await user.click(detailButton)
    const detailDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    await user.click(within(detailDialog).getByRole('button', { name: /edit assignment/i }))

    const composerDialog = await screen.findByRole('dialog', { name: /edit assignment/i })
    await fillScheduleWindow(composerDialog, user, {
      startDate: '2027-08-12',
      startTime: '10:00',
      endDate: '2027-08-16',
      endTime: '17:00',
    })
    await user.click(within(composerDialog).getByRole('button', { name: /review changes/i }))

    const summaryDialog = await screen.findByRole('dialog', {
      name: /review assignment changes/i,
    })
    server.use(
      http.put(`${API_BASE_URL}/api/v1/evaluations/periods/:periodId`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'ASSIGNMENT_VERSION_CONFLICT',
              message: 'This assignment was changed by another admin. Refresh and try again.',
              meta: { current_version: 2 },
            },
          },
          { status: 409 },
        ),
      ),
    )

    await user.click(within(summaryDialog).getByRole('button', { name: /save changes/i }))

    expect(
      await within(summaryDialog).findByText(
        /this assignment was changed by another admin\. refresh and try again\./i,
      ),
    ).toBeVisible()
    expect(within(summaryDialog).getByRole('button', { name: /save changes/i })).toBeVisible()
  })
})
