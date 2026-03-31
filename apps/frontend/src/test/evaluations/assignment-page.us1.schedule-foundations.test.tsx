import { describe, it } from 'vitest'

import {
  API_BASE_URL,
  ROUTING_STARTUP_TIMEOUT_MS,
  act,
  buildAssignmentSummary,
  expect,
  fillAcademicSlice,
  fireEvent,
  pickComposerDate,
  fillScheduleWindow,
  http,
  HttpResponse,
  mockUniversityAdminSession,
  renderAssignmentRoute,
  screen,
  selectOptionByLabel,
  server,
  userEvent,
  vi,
  waitFor,
  within,
  setupAssignmentPageSuite,
} from './assignment-page.helpers'

describe('AssignmentPage US1 - schedule foundations', { timeout: 90000 }, () => {
  setupAssignmentPageSuite()

  it('schedules a one-off assignment with PST-preserved values and refreshes the workspace', async () => {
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
        assessment_period: 'midterm',
        state: 'scheduled',
        notification_enabled: true,
        version: 1,
        start_at: '2026-05-01T01:00:00.000Z',
        end_at: '2026-05-05T09:00:00.000Z',
        template_setup: {
          mode: 'separate',
          student_template: {
            template_id: 1,
            template_name: 'Student Faculty Evaluation',
            intended_evaluator: 'student',
            template_version_id: 1001,
            template_version_number: 1,
          },
          department_head_template: {
            template_id: 2,
            template_name: 'Department Head Evaluation',
            intended_evaluator: 'department_head',
            template_version_id: 1002,
            template_version_number: 1,
          },
        },
      },
    ]
    const validateRequests: Array<Record<string, unknown>> = []
    const createRequests: Array<Record<string, unknown>> = []

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods`, ({ request }) => {
        const url = new URL(request.url)
        const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1)
        const pageSize = Math.max(1, Number(url.searchParams.get('page_size') ?? '5') || 5)
        const templateIdParam = url.searchParams.get('template_id')
        const templateId = templateIdParam ? Number(templateIdParam) : null
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()

        let filtered = [...periods]
        if (templateId != null) {
          filtered = filtered.filter((period) => {
            if (period.template_setup.mode === 'shared') {
              return period.template_setup.shared_template.template_id === templateId
            }
            return (
              period.template_setup.student_template.template_id === templateId ||
              period.template_setup.department_head_template.template_id === templateId
            )
          })
        }
        if (q) {
          filtered = filtered.filter((period) =>
            [
              period.school_year_label,
              period.semester,
              period.modality_label,
              period.assessment_period,
            ].some((value) => value.toLowerCase().includes(q)),
          )
        }

        const start = (page - 1) * pageSize
        const pageData = filtered.slice(start, start + pageSize)
        return HttpResponse.json({
          data: pageData,
          pagination: {
            page,
            page_size: pageSize,
            total_items: filtered.length,
            total_pages: filtered.length === 0 ? 0 : Math.ceil(filtered.length / pageSize),
          },
          summary: buildAssignmentSummary(periods),
        })
      }),
      http.post(`${API_BASE_URL}/api/v1/evaluations/periods/validate`, async ({ request }) => {
        const payload = (await request.json()) as Record<string, unknown>
        validateRequests.push(payload)
        return new HttpResponse(null, { status: 204 })
      }),
      http.post(`${API_BASE_URL}/api/v1/evaluations/periods`, async ({ request }) => {
        const payload = (await request.json()) as Record<string, unknown>
        createRequests.push(payload)

        const newPeriod = {
          id: 100,
          school_year_id: Number(payload.school_year_id),
          school_year_label: 'AY 2027 - 2028',
          term_id: Number(payload.term_id),
          semester: '1st Semester',
          modality_id: Number(payload.modality_id),
          modality_label: 'Face-to-Face',
          assessment_period: payload.assessment_period as 'midterm' | 'final',
          state: 'scheduled' as const,
          notification_enabled: Boolean(payload.notification_enabled),
          version: 1,
          start_at: String(payload.start_at),
          end_at: String(payload.end_at),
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
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          can_edit: true,
          can_archive: true,
          can_restore: false,
          audit_events: [
            {
              id: 1,
              action: 'EVALUATION_ASSIGNMENT_CREATED',
              label: 'Created',
              actor_name: 'Ava Admin',
              happened_at: new Date().toISOString(),
              details: { notification_enabled: Boolean(payload.notification_enabled) },
            },
          ],
        }
        periods.unshift(newPeriod)
        return HttpResponse.json(newPeriod, { status: 201 })
      }),
    )

    const { router } = renderAssignmentRoute(
      '/university-admin/dashboard?view=evaluation_assignment',
    )

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /new assignment/i }))
    const composerDialog = await screen.findByRole('dialog', {
      name: /schedule one-off assignment/i,
    })

    expect(within(composerDialog).getByText(/academic term/i)).toBeVisible()
    expect(within(composerDialog).queryByText(/schedule window/i)).not.toBeInTheDocument()
    expect(within(composerDialog).queryByText(/template specification/i)).not.toBeInTheDocument()

    await fillAcademicSlice(composerDialog, user)
    await selectOptionByLabel(user, /^Assessment period$/i, /^Midterm$/i, composerDialog)
    expect(await within(composerDialog).findByText(/schedule window/i)).toBeVisible()
    expect(within(composerDialog).queryByText(/template specification/i)).not.toBeInTheDocument()

    await fillScheduleWindow(composerDialog, user, {
      startDate: '2027-06-15',
      startTime: '09:00',
      endDate: '2027-06-19',
      endTime: '17:30',
    })

    expect(await within(composerDialog).findByText(/template specification/i)).toBeVisible()
    expect(within(composerDialog).queryByLabelText(/^Student template$/i)).not.toBeInTheDocument()
    await user.click(within(composerDialog).getByRole('radio', { name: /separate templates/i }))
    await selectOptionByLabel(
      user,
      /^Student template$/i,
      /Student Faculty Evaluation/i,
      composerDialog,
    )
    await selectOptionByLabel(
      user,
      /^Department Head template$/i,
      /Department Head Evaluation/i,
      composerDialog,
    )

    await user.click(within(composerDialog).getByRole('button', { name: /review schedule/i }))

    const summaryDialog = await screen.findByRole('dialog', {
      name: /review assignment schedule/i,
    })
    expect(within(summaryDialog).getByText(/Jun 15, 2027, 9:00 AM PST/i)).toBeVisible()
    expect(within(summaryDialog).getByText(/Jun 19, 2027, 5:30 PM PST/i)).toBeVisible()

    const confirmButton = within(summaryDialog).getByRole('button', { name: /confirm schedule/i })
    const confirmationInput = within(summaryDialog).getByLabelText(/type SCHEDULE to confirm/i)
    expect(confirmButton).toBeDisabled()
    await user.type(confirmationInput, 'SCHEDULE')
    expect(confirmButton).toBeEnabled()
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(validateRequests).toHaveLength(1)
      expect(createRequests).toHaveLength(1)
    })

    expect(validateRequests[0]).toMatchObject({
      school_year_id: 3,
      term_id: 7,
      modality_id: 2,
      assessment_period: 'midterm',
      notification_enabled: true,
      template_setup: {
        mode: 'separate',
        student_template_id: 1,
        department_head_template_id: 2,
      },
      start_at: '2027-06-15T01:00:00.000Z',
      end_at: '2027-06-19T09:30:00.000Z',
    })
    expect(validateRequests[0]).not.toHaveProperty('confirmation_phrase')

    expect(createRequests[0]).toMatchObject({
      school_year_id: 3,
      term_id: 7,
      modality_id: 2,
      assessment_period: 'midterm',
      confirmation_phrase: 'SCHEDULE',
      notification_enabled: true,
      template_setup: {
        mode: 'separate',
        student_template_id: 1,
        department_head_template_id: 2,
      },
      start_at: '2027-06-15T01:00:00.000Z',
      end_at: '2027-06-19T09:30:00.000Z',
    })

    await waitFor(() => {
      expect(screen.getByText(/Jun 15, 2027 - Jun 19, 2027/i)).toBeInTheDocument()
    })
    const refreshedRow = screen.getByText(/Jun 15, 2027 - Jun 19, 2027/i).closest('tr')
    expect(refreshedRow).not.toBeNull()
    expect(within(refreshedRow as HTMLElement).getByText(/Notifications enabled/i)).toBeVisible()
    expect(within(refreshedRow as HTMLElement).getByText(/^Student$/)).toBeVisible()
    expect(within(refreshedRow as HTMLElement).getByText(/^Department Head$/)).toBeVisible()
    expect(await screen.findAllByText(/AY 2027 - 2028 · 1st Semester/i)).not.toHaveLength(0)
    expect(router.state.location.pathname).toBe('/university-admin/dashboard')
  })

  it('shows schedule defaults, auto-fills the minimum end boundary, and unlocks end time immediately after the start is valid', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2027-07-18T10:00:00+08:00',
            min_window_days: 3,
            max_window_days: 365,
            allowed_assessment_periods: ['midterm', 'final'],
            min_start_lead_hours: 2,
            default_start_time: '06:00',
            default_end_time: '23:59',
            min_end_offset_days: 3,
            default_notification_enabled: true,
            planner_occupancy: {
              occupied_slots: [
                {
                  school_year_id: 2,
                  school_year_label: 'AY 2025 - 2026',
                  year_start: 2025,
                  year_end: 2026,
                  term_id: 4,
                  semester: '1st Semester',
                  assessment_period: 'midterm',
                  period_id: 11,
                },
              ],
              occupied_windows: [
                {
                  school_year_id: 2,
                  school_year_label: 'AY 2025 - 2026',
                  year_start: 2025,
                  year_end: 2026,
                  term_id: 4,
                  semester: '1st Semester',
                  assessment_period: 'midterm',
                  period_id: 11,
                  start_at: '2025-10-01T01:00:00.000Z',
                  end_at: '2025-10-05T09:00:00.000Z',
                },
              ],
            },
            template_availability: {
              has_any_eligible_templates: true,
              has_shared_templates: true,
              has_separate_templates: true,
              shared_count: 1,
              student_count: 1,
              department_head_count: 1,
            },
          },
          { status: 200 },
        ),
      ),
    )

    renderAssignmentRoute('/university-admin/dashboard?view=evaluation_assignment')

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /new assignment/i }))
    const composerDialog = await screen.findByRole('dialog', {
      name: /schedule one-off assignment/i,
    })

    await fillAcademicSlice(composerDialog, user)
    expect(await within(composerDialog).findByText(/schedule window/i)).toBeVisible()

    const startTimeInput = within(composerDialog).getByRole('textbox', { name: /^Start time$/i })
    const endDateButton = within(composerDialog).getByLabelText(/end date/i)
    const endTimeInput = within(composerDialog).getByRole('textbox', { name: /^End time$/i })

    expect(startTimeInput).toHaveValue('6:00 AM')
    expect(endDateButton).toBeDisabled()
    expect(endTimeInput).toHaveValue('11:59 PM')
    expect(endTimeInput).toBeDisabled()

    await pickComposerDate(composerDialog, user, /start date/i, '2027-07-20')

    expect(startTimeInput).toHaveValue('6:00 AM')
    expect(endDateButton).toHaveTextContent(/Jul 23, 2027/i)
    expect(endTimeInput).toHaveValue('11:59 PM')
    expect(endTimeInput).not.toBeDisabled()
    expect(document.querySelector('[data-slot="calendar"]')).not.toBeNull()
    expect(
      within(composerDialog).queryByText(
        /times are preserved and reviewed in philippines standard time/i,
      ),
    ).not.toBeInTheDocument()
    expect(
      within(composerDialog).queryByText(/11:59 PM is the only valid end time/i),
    ).not.toBeInTheDocument()

    fireEvent.change(endTimeInput, { target: { value: '12:15' } })
    fireEvent.blur(endTimeInput)
    expect(endTimeInput).toHaveValue('11:59 PM')

    await pickComposerDate(composerDialog, user, /end date/i, '2027-07-24')
    expect(endTimeInput).not.toBeDisabled()
    expect(document.querySelector('[data-slot="calendar"]')).not.toBeNull()
    fireEvent.change(endTimeInput, { target: { value: '18:45' } })
    fireEvent.blur(endTimeInput)
    expect(endTimeInput).toHaveValue('6:45 PM')
    fireEvent.change(endTimeInput, { target: { value: '12:15 PM' } })
    fireEvent.blur(endTimeInput)
    expect(endTimeInput).toHaveValue('12:15 PM')
  })

  it('defaults same-day starts to the 2-hour lead window and keeps later sections visible when a manual edit becomes too soon', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2027-08-10T10:00:00+08:00',
            min_window_days: 3,
            max_window_days: 365,
            allowed_assessment_periods: ['midterm', 'final'],
            min_start_lead_hours: 2,
            default_start_time: '06:00',
            default_end_time: '23:59',
            min_end_offset_days: 3,
            default_notification_enabled: true,
            planner_occupancy: {
              occupied_slots: [
                {
                  school_year_id: 2,
                  school_year_label: 'AY 2025 - 2026',
                  year_start: 2025,
                  year_end: 2026,
                  term_id: 4,
                  semester: '1st Semester',
                  assessment_period: 'midterm',
                  period_id: 11,
                },
              ],
              occupied_windows: [
                {
                  school_year_id: 2,
                  school_year_label: 'AY 2025 - 2026',
                  year_start: 2025,
                  year_end: 2026,
                  term_id: 4,
                  semester: '1st Semester',
                  assessment_period: 'midterm',
                  period_id: 11,
                  start_at: '2025-10-01T01:00:00.000Z',
                  end_at: '2025-10-05T09:00:00.000Z',
                },
              ],
            },
            template_availability: {
              has_any_eligible_templates: true,
              has_shared_templates: true,
              has_separate_templates: true,
              shared_count: 1,
              student_count: 1,
              department_head_count: 1,
            },
          },
          { status: 200 },
        ),
      ),
    )

    renderAssignmentRoute('/university-admin/dashboard?view=evaluation_assignment')

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /new assignment/i }))
    const composerDialog = await screen.findByRole('dialog', {
      name: /schedule one-off assignment/i,
    })

    await fillAcademicSlice(composerDialog, user)
    expect(await within(composerDialog).findByText(/schedule window/i)).toBeVisible()

    const startTimeInput = within(composerDialog).getByRole('textbox', { name: /^Start time$/i })
    const endDateButton = within(composerDialog).getByLabelText(/end date/i)

    await pickComposerDate(composerDialog, user, /start date/i, '2027-08-10')

    expect(startTimeInput).toHaveValue('12:00 PM')
    expect(endDateButton).toHaveTextContent(/Aug 13, 2027/i)
    expect(within(composerDialog).getByText(/template specification/i)).toBeVisible()

    fireEvent.change(startTimeInput, { target: { value: '11:30' } })
    fireEvent.blur(startTimeInput)

    expect(startTimeInput).toHaveValue('11:30 AM')
    expect(within(composerDialog).getByText(/template specification/i)).toBeVisible()
    expect(within(composerDialog).getByRole('button', { name: /review schedule/i })).toBeDisabled()
    expect(
      within(composerDialog).getByText(/start time must be at least 2 hours ahead/i),
    ).toBeVisible()
  })

  it('keeps the template section and selected templates visible when live time drift makes the start too soon', async () => {
    mockUniversityAdminSession()
    const intervalCallbacks: Array<() => void> = []
    let nowMs = Date.parse('2027-08-10T02:00:00.000Z')

    vi.spyOn(Date, 'now').mockImplementation(() => nowMs)
    vi.spyOn(window, 'setInterval').mockImplementation((handler) => {
      if (typeof handler === 'function') {
        intervalCallbacks.push(() => handler())
      }
      return 1 as unknown as number
    })
    vi.spyOn(window, 'clearInterval').mockImplementation(() => undefined)

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2027-08-10T10:00:00+08:00',
            min_window_days: 3,
            max_window_days: 365,
            allowed_assessment_periods: ['midterm', 'final'],
            min_start_lead_hours: 2,
            default_start_time: '06:00',
            default_end_time: '23:59',
            min_end_offset_days: 3,
            default_notification_enabled: true,
            template_availability: {
              has_any_eligible_templates: true,
              has_shared_templates: false,
              has_separate_templates: true,
              shared_count: 0,
              student_count: 1,
              department_head_count: 1,
            },
          },
          { status: 200 },
        ),
      ),
    )

    renderAssignmentRoute('/university-admin/dashboard?view=evaluation_assignment')

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /new assignment/i }))
    const composerDialog = await screen.findByRole('dialog', {
      name: /schedule one-off assignment/i,
    })

    await fillAcademicSlice(composerDialog, user)
    await pickComposerDate(composerDialog, user, /start date/i, '2027-08-10')
    await pickComposerDate(composerDialog, user, /end date/i, '2027-08-13')
    expect(await within(composerDialog).findByText(/template specification/i)).toBeVisible()

    await user.click(within(composerDialog).getByRole('radio', { name: /separate templates/i }))
    await selectOptionByLabel(
      user,
      /^Student template$/i,
      /Student Faculty Evaluation/i,
      composerDialog,
    )
    await selectOptionByLabel(
      user,
      /^Department Head template$/i,
      /Department Head Evaluation/i,
      composerDialog,
    )

    expect(within(composerDialog).getByLabelText(/^Student template$/i)).toHaveTextContent(
      /Student Faculty Evaluation/i,
    )
    expect(within(composerDialog).getByLabelText(/^Department Head template$/i)).toHaveTextContent(
      /Department Head Evaluation/i,
    )

    nowMs += 31 * 60 * 1000
    await act(async () => {
      intervalCallbacks.forEach((callback) => callback())
    })

    expect(
      within(composerDialog).getByText(/start time must be at least 2 hours ahead/i),
    ).toBeVisible()
    expect(within(composerDialog).getByText(/template specification/i)).toBeVisible()
    expect(within(composerDialog).getByLabelText(/^Student template$/i)).toHaveTextContent(
      /Student Faculty Evaluation/i,
    )
    expect(within(composerDialog).getByLabelText(/^Department Head template$/i)).toHaveTextContent(
      /Department Head Evaluation/i,
    )
    expect(within(composerDialog).getByRole('button', { name: /review schedule/i })).toBeDisabled()
  })
})
