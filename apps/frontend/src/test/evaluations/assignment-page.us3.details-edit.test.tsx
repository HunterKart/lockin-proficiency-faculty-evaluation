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
  selectOptionByLabel,
  server,
  userEvent,
  waitFor,
  within,
  setupAssignmentPageSuite,
} from './assignment-page.helpers'

describe('AssignmentPage US3 - details and edit flows', { timeout: 90000 }, () => {
  setupAssignmentPageSuite()

  it('shows assignment details, preserves PST edits, and records persisted audit history', async () => {
    mockUniversityAdminSession()

    renderAssignmentRoute('/university-admin/dashboard?view=evaluation_assignment')

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    const table = await screen.findByRole('table', { name: /evaluation assignments/i })
    const [assignmentRow] = within(table).getAllByRole('row').slice(1)
    await user.click(assignmentRow)
    expect(screen.queryByRole('dialog', { name: /assignment details/i })).not.toBeInTheDocument()

    const [detailButton] = within(table).getAllByRole('button', { name: /view details for/i })
    await user.click(detailButton)

    let detailDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    expect(within(detailDialog).getByText(/^v1$/i)).toBeVisible()
    expect(within(detailDialog).getByText(/student faculty evaluation/i)).toBeVisible()
    expect(within(detailDialog).getByText(/department head evaluation/i)).toBeVisible()
    expect(within(detailDialog).queryByText(/assignment created/i)).not.toBeInTheDocument()

    await user.click(within(detailDialog).getByRole('button', { name: /view audit log/i }))
    await waitFor(() => {
      expect(within(detailDialog).getByText(/assignment created/i)).toBeVisible()
    })

    await user.click(within(detailDialog).getByRole('button', { name: /edit assignment/i }))

    const composerDialog = await screen.findByRole('dialog', { name: /edit assignment/i })
    expect(
      within(composerDialog).getByRole('combobox', { name: /^School year$/i }),
    ).toHaveTextContent('AY 2025 - 2026')
    expect(within(composerDialog).getByRole('combobox', { name: /^Semester$/i })).toHaveTextContent(
      '1st Semester',
    )

    await fillScheduleWindow(composerDialog, user, {
      startDate: '2027-06-18',
      startTime: '09:15',
      endDate: '2027-06-22',
      endTime: '18:45',
    })
    await user.click(within(composerDialog).getByRole('checkbox', { name: /notify participants/i }))
    await user.click(within(composerDialog).getByRole('button', { name: /review changes/i }))

    const summaryDialog = await screen.findByRole('dialog', {
      name: /review assignment changes/i,
    })
    expect(within(summaryDialog).getByText(/Jun 18, 2027, 9:15 AM PST/i)).toBeVisible()
    expect(within(summaryDialog).getByText(/Jun 22, 2027, 6:45 PM PST/i)).toBeVisible()
    expect(
      within(summaryDialog).queryByLabelText(/type SCHEDULE to confirm/i),
    ).not.toBeInTheDocument()

    await user.click(within(summaryDialog).getByRole('button', { name: /save changes/i }))

    detailDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    await waitFor(() => {
      expect(within(detailDialog).getByText(/^v2$/i)).toBeVisible()
    })
    expect(within(detailDialog).getByText(/9:15 AM PST - 6:45 PM PST/i)).toBeVisible()
    expect(within(detailDialog).getByText(/^Disabled$/i)).toBeVisible()

    await user.click(within(detailDialog).getByRole('button', { name: /view audit log/i }))
    await waitFor(() => {
      expect(within(detailDialog).getByText(/assignment updated/i)).toBeVisible()
    })
    expect(within(detailDialog).getByText(/Changed:/i)).toBeVisible()

    await waitFor(() => {
      expect(screen.getAllByText(/Jun 18, 2027 - Jun 22, 2027/i).length).toBeGreaterThan(0)
    })
  })

  it('keeps downstream sections visible when the assessment period changes during edit', async () => {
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
    const studentTemplate = within(composerDialog).getByRole('combobox', {
      name: /^Student template$/i,
    })
    const departmentTemplate = within(composerDialog).getByRole('combobox', {
      name: /^Department Head template$/i,
    })

    expect(within(composerDialog).getByText(/schedule window/i)).toBeVisible()
    expect(within(composerDialog).queryByText(/^Range:/i)).not.toBeInTheDocument()
    expect(studentTemplate).toHaveTextContent(/student faculty evaluation/i)
    expect(departmentTemplate).toHaveTextContent(/department head evaluation/i)

    await selectOptionByLabel(user, /^Assessment period$/i, /^Final$/i, composerDialog)

    expect(within(composerDialog).getByText(/schedule window/i)).toBeVisible()
    expect(within(composerDialog).queryByText(/^Range:/i)).not.toBeInTheDocument()
    expect(studentTemplate).toHaveTextContent(/student faculty evaluation/i)
    expect(departmentTemplate).toHaveTextContent(/department head evaluation/i)
    expect(within(composerDialog).getByRole('button', { name: /review changes/i })).toBeEnabled()

    await user.click(within(composerDialog).getByRole('button', { name: /review changes/i }))

    const summaryDialog = await screen.findByRole('dialog', {
      name: /review assignment changes/i,
    })
    expect(within(summaryDialog).getByText(/^Final$/i)).toBeVisible()
    await user.click(within(summaryDialog).getByRole('button', { name: /back/i }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /review assignment changes/i })).toBeNull()
    })
  })

  it('allows non-schedule edits while a scheduled assignment is inside the old 2-hour create window', async () => {
    mockUniversityAdminSession()

    let editablePeriod = {
      id: 52,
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
      start_at: '2026-03-24T01:30:00.000Z',
      end_at: '2026-03-29T15:59:00.000Z',
      created_at: '2026-03-20T02:00:00.000Z',
      updated_at: '2026-03-20T02:00:00.000Z',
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
      can_edit: true,
      can_archive: true,
      can_restore: false,
      audit_events: [],
    }

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2026-03-24T08:00:00+08:00',
            min_window_days: 3,
            max_window_days: 365,
            allowed_assessment_periods: ['midterm', 'final'],
            min_start_lead_hours: 2,
            action_lock_minutes: 30,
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
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods`, () =>
        HttpResponse.json({
          data: [
            {
              id: editablePeriod.id,
              school_year_id: editablePeriod.school_year_id,
              school_year_label: editablePeriod.school_year_label,
              term_id: editablePeriod.term_id,
              semester: editablePeriod.semester,
              modality_id: editablePeriod.modality_id,
              modality_label: editablePeriod.modality_label,
              assessment_period: editablePeriod.assessment_period,
              state: editablePeriod.state,
              notification_enabled: editablePeriod.notification_enabled,
              version: editablePeriod.version,
              start_at: editablePeriod.start_at,
              end_at: editablePeriod.end_at,
              template_setup: editablePeriod.template_setup,
            },
          ],
          pagination: {
            page: 1,
            page_size: 5,
            total_items: 1,
            total_pages: 1,
          },
          summary: buildAssignmentSummary([editablePeriod]),
        }),
      ),
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/:periodId`, () =>
        HttpResponse.json(editablePeriod),
      ),
      http.put(`${API_BASE_URL}/api/v1/evaluations/periods/:periodId`, async ({ request }) => {
        const payload = (await request.json()) as {
          assessment_period?: 'midterm' | 'final'
          notification_enabled?: boolean
        }
        editablePeriod = {
          ...editablePeriod,
          assessment_period: payload.assessment_period ?? editablePeriod.assessment_period,
          notification_enabled: payload.notification_enabled ?? editablePeriod.notification_enabled,
          version: editablePeriod.version + 1,
          updated_at: '2026-03-24T00:15:00.000Z',
        }
        return HttpResponse.json(editablePeriod, { status: 200 })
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
    await user.click(within(detailDialog).getByRole('button', { name: /edit assignment/i }))

    const composerDialog = await screen.findByRole('dialog', { name: /edit assignment/i })
    expect(
      within(composerDialog).queryByText(/start time must be at least 2 hours ahead/i),
    ).not.toBeInTheDocument()
    expect(within(composerDialog).getByRole('button', { name: /review changes/i })).toBeEnabled()

    await selectOptionByLabel(user, /^Assessment period$/i, /^Final$/i, composerDialog)
    await user.click(within(composerDialog).getByRole('button', { name: /review changes/i }))

    const summaryDialog = await screen.findByRole('dialog', {
      name: /review assignment changes/i,
    })
    expect(within(summaryDialog).getByText(/^Final$/i)).toBeVisible()

    await user.click(within(summaryDialog).getByRole('button', { name: /save changes/i }))

    const updatedDetailDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    await waitFor(() => {
      expect(within(updatedDetailDialog).getByText(/^v2$/i)).toBeVisible()
      expect(within(updatedDetailDialog).getByText(/Final/i)).toBeVisible()
    })
  })

  it('keeps later sections visible but requires a semester reselection when the school year changes during edit', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/academic/terms`, () =>
        HttpResponse.json(
          {
            data: [
              {
                id: 3,
                year_start: 2027,
                year_end: 2028,
                label: 'AY 2027 - 2028',
                is_active: true,
                version: 1,
                owned_by_tenant: true,
                source: 'tenant',
                terms: [
                  { id: 7, semester: '1st Semester', label: '1st Semester' },
                  { id: 8, semester: '2nd Semester', label: '2nd Semester' },
                  { id: 9, semester: 'Summer', label: 'Summer' },
                ],
              },
              {
                id: 2,
                year_start: 2025,
                year_end: 2026,
                label: 'AY 2025 - 2026',
                is_active: true,
                version: 1,
                owned_by_tenant: true,
                source: 'tenant',
                terms: [
                  { id: 4, semester: '1st Semester', label: '1st Semester' },
                  { id: 5, semester: '2nd Semester', label: '2nd Semester' },
                  { id: 6, semester: 'Summer', label: 'Summer' },
                ],
              },
            ],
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
    const [detailButton] = await getAssignmentDetailButtons()
    await user.click(detailButton)

    const detailDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    await user.click(within(detailDialog).getByRole('button', { name: /edit assignment/i }))

    const composerDialog = await screen.findByRole('dialog', { name: /edit assignment/i })
    const semesterField = within(composerDialog).getByRole('combobox', { name: /^Semester$/i })
    const studentTemplate = within(composerDialog).getByRole('combobox', {
      name: /^Student template$/i,
    })
    const departmentTemplate = within(composerDialog).getByRole('combobox', {
      name: /^Department Head template$/i,
    })
    const reviewButton = within(composerDialog).getByRole('button', { name: /review changes/i })

    expect(reviewButton).toBeEnabled()

    await selectOptionByLabel(user, /^School year$/i, /AY 2027 - 2028/i, composerDialog)

    expect(semesterField).toHaveTextContent(/select a semester/i)
    expect(within(composerDialog).getByText(/schedule window/i)).toBeVisible()
    expect(studentTemplate).toHaveTextContent(/student faculty evaluation/i)
    expect(departmentTemplate).toHaveTextContent(/department head evaluation/i)
    expect(reviewButton).toBeDisabled()

    await selectOptionByLabel(user, /^Semester$/i, /^1st Semester$/i, composerDialog)

    await waitFor(() => {
      expect(reviewButton).toBeEnabled()
    })
  })
})
