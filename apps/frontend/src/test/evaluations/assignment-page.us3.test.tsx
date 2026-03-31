import { afterEach, beforeEach, describe, it } from 'vitest'

import {
  API_BASE_URL,
  ROUTING_STARTUP_TIMEOUT_MS,
  act,
  buildAssignmentSummary,
  expect,
  expectKpiValue,
  fireEvent,
  openComposerCalendar,
  pickComposerDate,
  fillScheduleWindow,
  getAssignmentDetailButtons,
  http,
  HttpResponse,
  mockUniversityAdminSession,
  openSelectOptions,
  renderAssignmentRoute,
  resetServerState,
  screen,
  selectOptionByLabel,
  server,
  userEvent,
  vi,
  waitFor,
  within,
} from './assignment-page.helpers'

describe('AssignmentPage US3', { timeout: 90000 }, () => {
  beforeEach(() => {
    resetServerState()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    resetServerState()
  })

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

  it('does not render recurring scheduling controls or saved-plan actions', async () => {
    mockUniversityAdminSession()

    renderAssignmentRoute('/university-admin/dashboard?view=evaluation_assignment')

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    expect(screen.queryByRole('tab', { name: /recurring plans/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Clone$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Renew$/i })).toBeNull()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /new assignment/i }))
    const composerDialog = await screen.findByRole('dialog', {
      name: /schedule one-off assignment/i,
    })

    expect(within(composerDialog).queryByText(/planning mode/i)).toBeNull()
    expect(within(composerDialog).queryByLabelText(/multi-year schedule/i)).not.toBeInTheDocument()
    expect(
      within(composerDialog).queryByLabelText(/additional academic years/i),
    ).not.toBeInTheDocument()
  })

  it('proactively disables one-off semesters that can no longer produce a valid schedule', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2025-12-30T10:00:00+08:00',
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

    await selectOptionByLabel(user, /^School year$/i, /AY 2025 - 2026/i, composerDialog)

    const semesterOptions = await openSelectOptions(user, /^Semester$/i, composerDialog)
    const firstSemesterOption = within(semesterOptions).getByRole('option', {
      name: /1st Semester · Unavailable/i,
    })
    const secondSemesterOption = within(semesterOptions).getByRole('option', {
      name: /^2nd Semester$/i,
    })
    const summerOption = within(semesterOptions).getByRole('option', {
      name: /^Summer$/i,
    })

    expect(firstSemesterOption).toHaveAttribute('aria-disabled', 'true')
    expect(secondSemesterOption).not.toHaveAttribute('aria-disabled', 'true')
    expect(summerOption).not.toHaveAttribute('aria-disabled', 'true')

    await user.hover(firstSemesterOption)

    expect(
      await screen.findByRole('tooltip', {
        name: /1st Semester can no longer be scheduled for this school year\./i,
      }),
    ).toBeVisible()
    expect(
      within(composerDialog).queryByText(
        /1st Semester can no longer be scheduled for this school year\./i,
      ),
    ).not.toBeInTheDocument()

    await user.click(secondSemesterOption)
  })

  it('shows hover-only reasons for unavailable assessment periods in the one-off composer', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2025-06-01T10:00:00+08:00',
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

    await selectOptionByLabel(user, /^School year$/i, /AY 2025 - 2026/i, composerDialog)
    await selectOptionByLabel(user, /^Semester$/i, /^1st Semester$/i, composerDialog)

    expect(
      within(composerDialog).getByRole('combobox', { name: /^Assessment period$/i }),
    ).toHaveTextContent(/^Final$/i)

    const assessmentPeriodOptions = await openSelectOptions(
      user,
      /^Assessment period$/i,
      composerDialog,
    )
    const midtermOption = within(assessmentPeriodOptions).getByRole('option', {
      name: /Midterm · Unavailable/i,
    })
    const finalOption = within(assessmentPeriodOptions).getByRole('option', {
      name: /^Final$/i,
    })

    expect(midtermOption).toHaveAttribute('aria-disabled', 'true')
    expect(finalOption).not.toHaveAttribute('aria-disabled', 'true')

    await user.hover(midtermOption)

    expect(
      await screen.findByRole('tooltip', {
        name: /Midterm is already scheduled for this semester\./i,
      }),
    ).toBeVisible()
  })

  it('reconciles a stale midterm selection when switching to a semester where only final remains', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2025-06-01T10:00:00+08:00',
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

    await selectOptionByLabel(user, /^School year$/i, /AY 2025 - 2026/i, composerDialog)
    await selectOptionByLabel(user, /^Semester$/i, /^2nd Semester$/i, composerDialog)
    await selectOptionByLabel(user, /^Assessment period$/i, /^Midterm$/i, composerDialog)

    expect(
      within(composerDialog).getByRole('combobox', { name: /^Assessment period$/i }),
    ).toHaveTextContent(/^Midterm$/i)

    await selectOptionByLabel(user, /^Semester$/i, /^1st Semester$/i, composerDialog)

    expect(
      within(composerDialog).getByRole('combobox', { name: /^Assessment period$/i }),
    ).toHaveTextContent(/^Final$/i)
  })

  it('blocks Summer dates already reserved by another semester in the same school year', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2025-06-01T10:00:00+08:00',
            min_window_days: 3,
            max_window_days: 365,
            allowed_assessment_periods: ['midterm', 'final'],
            min_start_lead_hours: 2,
            action_lock_minutes: 30,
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
                  term_id: 5,
                  semester: '2nd Semester',
                  assessment_period: 'midterm',
                  period_id: 51,
                },
              ],
              occupied_windows: [
                {
                  school_year_id: 2,
                  school_year_label: 'AY 2025 - 2026',
                  year_start: 2025,
                  year_end: 2026,
                  term_id: 5,
                  semester: '2nd Semester',
                  assessment_period: 'midterm',
                  period_id: 51,
                  start_at: '2026-03-28T08:00:00+08:00',
                  end_at: '2026-03-31T08:00:00+08:00',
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

    await selectOptionByLabel(user, /^School year$/i, /AY 2025 - 2026/i, composerDialog)
    await selectOptionByLabel(user, /^Semester$/i, /^Summer$/i, composerDialog)
    await selectOptionByLabel(user, /^Modality$/i, /Face-to-Face/i, composerDialog)
    await selectOptionByLabel(user, /^Assessment period$/i, /^Midterm$/i, composerDialog)

    const { calendar, calendarSurface } = await openComposerCalendar(
      composerDialog,
      user,
      /^Start date$/i,
    )
    await user.click(within(calendarSurface).getByLabelText('Choose the Year'))
    let listbox = await screen.findByRole('listbox')
    await user.click(within(listbox).getByRole('option', { name: /^2026$/i }))

    await user.click(within(calendarSurface).getByLabelText('Choose the Month'))
    listbox = await screen.findByRole('listbox')
    await user.click(within(listbox).getByRole('option', { name: /^Mar$/i }))

    const blockedDay = calendar.querySelector('button[data-day="3/29/2026"]')
    expect(blockedDay).not.toBeNull()
    expect(blockedDay as HTMLButtonElement).toBeDisabled()

    const boundaryDay = calendar.querySelector('button[data-day="3/31/2026"]')
    expect(boundaryDay).not.toBeNull()
    expect(boundaryDay as HTMLButtonElement).not.toBeDisabled()
  })

  it('keeps today visually secondary when a later start date is selected', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2026-03-28T10:00:00+08:00',
            min_window_days: 3,
            max_window_days: 365,
            allowed_assessment_periods: ['midterm', 'final'],
            min_start_lead_hours: 2,
            action_lock_minutes: 30,
            default_start_time: '06:00',
            default_end_time: '23:59',
            min_end_offset_days: 3,
            default_notification_enabled: true,
            planner_occupancy: {
              occupied_slots: [],
              occupied_windows: [],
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

    await selectOptionByLabel(user, /^School year$/i, /AY 2025 - 2026/i, composerDialog)
    await selectOptionByLabel(user, /^Semester$/i, /^2nd Semester$/i, composerDialog)
    await selectOptionByLabel(user, /^Modality$/i, /Face-to-Face/i, composerDialog)
    await selectOptionByLabel(user, /^Assessment period$/i, /^Midterm$/i, composerDialog)

    const { calendar } = await openComposerCalendar(composerDialog, user, /^Start date$/i)

    const selectedDay = calendar.querySelector('button[data-day="3/30/2026"]')
    expect(selectedDay).not.toBeNull()
    await user.click(selectedDay as HTMLButtonElement)

    expect(within(composerDialog).getByLabelText(/^Start date$/i)).toHaveTextContent(
      /Mar 30, 2026/i,
    )

    const todayDay = calendar.querySelector('button[data-day="3/28/2026"]')
    expect(todayDay).not.toBeNull()
    expect(todayDay as HTMLButtonElement).not.toHaveAttribute('data-selected-single', 'true')
    expect((todayDay as HTMLButtonElement).closest('td')).not.toHaveAttribute(
      'data-selected',
      'true',
    )

    expect(todayDay as HTMLButtonElement).toHaveAttribute('data-slot', 'tooltip-trigger')
  })

  it('blocks dates already reserved by another school year when the calendar year still overlaps', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2025-06-01T10:00:00+08:00',
            min_window_days: 3,
            max_window_days: 365,
            allowed_assessment_periods: ['midterm', 'final'],
            min_start_lead_hours: 2,
            action_lock_minutes: 30,
            default_start_time: '06:00',
            default_end_time: '23:59',
            min_end_offset_days: 3,
            default_notification_enabled: true,
            planner_occupancy: {
              occupied_slots: [
                {
                  school_year_id: 3,
                  school_year_label: 'AY 2026 - 2027',
                  year_start: 2026,
                  year_end: 2027,
                  term_id: 7,
                  semester: '2nd Semester',
                  assessment_period: 'midterm',
                  period_id: 51,
                },
              ],
              occupied_windows: [
                {
                  school_year_id: 3,
                  school_year_label: 'AY 2026 - 2027',
                  year_start: 2026,
                  year_end: 2027,
                  term_id: 7,
                  semester: '2nd Semester',
                  assessment_period: 'midterm',
                  period_id: 51,
                  start_at: '2027-03-28T08:00:00+08:00',
                  end_at: '2027-04-30T08:00:00+08:00',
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

    await selectOptionByLabel(user, /^School year$/i, /AY 2027 - 2028/i, composerDialog)
    await selectOptionByLabel(user, /^Semester$/i, /^1st Semester$/i, composerDialog)
    await selectOptionByLabel(user, /^Modality$/i, /Face-to-Face/i, composerDialog)
    await selectOptionByLabel(user, /^Assessment period$/i, /^Midterm$/i, composerDialog)

    const { calendar, calendarSurface } = await openComposerCalendar(
      composerDialog,
      user,
      /^Start date$/i,
    )
    await user.click(within(calendarSurface).getByLabelText('Choose the Year'))
    let listbox = await screen.findByRole('listbox')
    await user.click(within(listbox).getByRole('option', { name: /^2027$/i }))

    await user.click(within(calendarSurface).getByLabelText('Choose the Month'))
    listbox = await screen.findByRole('listbox')
    await user.click(within(listbox).getByRole('option', { name: /^Apr$/i }))

    const blockedDay = calendar.querySelector('button[data-day="4/15/2027"]')
    expect(blockedDay).not.toBeNull()
    expect(blockedDay as HTMLButtonElement).toBeDisabled()

    const boundaryDay = calendar.querySelector('button[data-day="4/30/2027"]')
    expect(boundaryDay).not.toBeNull()
    expect(boundaryDay as HTMLButtonElement).not.toBeDisabled()
  })

  it('opens the start-date picker on the first month with selectable days when earlier months are fully blocked', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2026-03-31T10:00:00+08:00',
            min_window_days: 3,
            max_window_days: 365,
            allowed_assessment_periods: ['midterm', 'final'],
            min_start_lead_hours: 2,
            action_lock_minutes: 30,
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
                  term_id: 5,
                  semester: '2nd Semester',
                  assessment_period: 'midterm',
                  period_id: 51,
                },
              ],
              occupied_windows: [
                {
                  school_year_id: 2,
                  school_year_label: 'AY 2025 - 2026',
                  year_start: 2025,
                  year_end: 2026,
                  term_id: 5,
                  semester: '2nd Semester',
                  assessment_period: 'midterm',
                  period_id: 51,
                  start_at: '2026-03-28T08:00:00+08:00',
                  end_at: '2026-03-31T08:00:00+08:00',
                },
                {
                  school_year_id: 2,
                  school_year_label: 'AY 2025 - 2026',
                  year_start: 2025,
                  year_end: 2026,
                  term_id: 6,
                  semester: 'Summer',
                  assessment_period: 'final',
                  period_id: 52,
                  start_at: '2026-03-31T08:00:00+08:00',
                  end_at: '2026-05-31T08:00:00+08:00',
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

    await selectOptionByLabel(user, /^School year$/i, /AY 2025 - 2026/i, composerDialog)
    await selectOptionByLabel(user, /^Semester$/i, /^Summer$/i, composerDialog)
    await selectOptionByLabel(user, /^Modality$/i, /Face-to-Face/i, composerDialog)
    await selectOptionByLabel(user, /^Assessment period$/i, /^Midterm$/i, composerDialog)

    const { calendar } = await openComposerCalendar(composerDialog, user, /^Start date$/i)

    expect(screen.getByRole('grid', { name: /may 2026/i })).toBeInTheDocument()
    const boundaryDay = calendar.querySelector('button[data-day="5/31/2026"]')
    expect(boundaryDay).not.toBeNull()
    expect(boundaryDay as HTMLButtonElement).not.toBeDisabled()
  })

  it('defaults boundary-day starts to the latest allowed end time and explains earlier manual times plainly', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2026-03-31T10:00:00+08:00',
            min_window_days: 3,
            max_window_days: 365,
            allowed_assessment_periods: ['midterm', 'final'],
            min_start_lead_hours: 2,
            action_lock_minutes: 30,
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
                  term_id: 5,
                  semester: '2nd Semester',
                  assessment_period: 'midterm',
                  period_id: 51,
                },
              ],
              occupied_windows: [
                {
                  school_year_id: 2,
                  school_year_label: 'AY 2025 - 2026',
                  year_start: 2025,
                  year_end: 2026,
                  term_id: 5,
                  semester: '2nd Semester',
                  assessment_period: 'midterm',
                  period_id: 51,
                  start_at: '2026-03-28T12:50:00+08:00',
                  end_at: '2026-03-31T20:00:00+08:00',
                },
                {
                  school_year_id: 2,
                  school_year_label: 'AY 2025 - 2026',
                  year_start: 2025,
                  year_end: 2026,
                  term_id: 6,
                  semester: 'Summer',
                  assessment_period: 'final',
                  period_id: 52,
                  start_at: '2026-03-29T08:00:00+08:00',
                  end_at: '2026-03-31T23:59:00+08:00',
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

    await selectOptionByLabel(user, /^School year$/i, /AY 2025 - 2026/i, composerDialog)
    await selectOptionByLabel(user, /^Semester$/i, /^2nd Semester$/i, composerDialog)
    await selectOptionByLabel(user, /^Modality$/i, /Face-to-Face/i, composerDialog)
    await selectOptionByLabel(user, /^Assessment period$/i, /^Final$/i, composerDialog)

    const startTimeInput = within(composerDialog).getByRole('textbox', { name: /^Start time$/i })
    await pickComposerDate(composerDialog, user, /start date/i, '2026-03-31')

    expect(startTimeInput).toHaveValue('11:59 PM')
    expect(
      within(composerDialog).queryByText(
        /this date is only available starting at 11:59 PM PST because another assignment ends then\./i,
      ),
    ).not.toBeInTheDocument()

    const endDateButton = within(composerDialog).getByLabelText(/end date/i)
    expect(endDateButton).toHaveTextContent(/Apr 3, 2026/i)

    const { calendar: endCalendar } = await openComposerCalendar(
      composerDialog,
      user,
      /^End date$/i,
    )
    const manualEndDay = endCalendar.querySelector('button[data-day="4/5/2026"]')
    expect(manualEndDay).not.toBeNull()
    expect(manualEndDay as HTMLButtonElement).not.toBeDisabled()
    await user.click(manualEndDay as HTMLButtonElement)
    expect(endDateButton).toHaveTextContent(/Apr 5, 2026/i)

    await user.click(
      within(composerDialog).getByRole('button', { name: /open start time picker/i }),
    )
    let listbox = await openSelectOptions(user, /^Hour$/i)
    expect(within(listbox).getByRole('option', { name: /^10$/i })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(within(listbox).getByRole('option', { name: /^11$/i })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )

    await user.keyboard('{Escape}')
    listbox = await openSelectOptions(user, /^Minute$/i)
    expect(within(listbox).getByRole('option', { name: /^58$/i })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(within(listbox).getByRole('option', { name: /^59$/i })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
    await user.keyboard('{Escape}')

    fireEvent.change(startTimeInput, { target: { value: '11:30 PM' } })
    fireEvent.blur(startTimeInput)

    expect(startTimeInput).toHaveValue('11:30 PM')
    expect(
      await within(composerDialog).findByText(
        /this date is only available starting at 11:59 PM PST because another assignment ends then\./i,
      ),
    ).toBeVisible()
    expect(
      within(composerDialog).queryByText(/this schedule overlaps another assignment\./i),
    ).not.toBeInTheDocument()

    fireEvent.change(startTimeInput, { target: { value: '11:59 PM' } })
    fireEvent.blur(startTimeInput)

    expect(startTimeInput).toHaveValue('11:59 PM')
    await waitFor(() => {
      expect(
        within(composerDialog).queryByText(
          /this date is only available starting at 11:59 PM PST because another assignment ends then\./i,
        ),
      ).not.toBeInTheDocument()
    })
  })

  it('keeps the one-off picker inside the anchored academic slice', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2025-06-01T10:00:00+08:00',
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

    await selectOptionByLabel(user, /^School year$/i, /AY 2025 - 2026/i, composerDialog)
    await selectOptionByLabel(user, /^Semester$/i, /1st Semester/i, composerDialog)
    await selectOptionByLabel(user, /^Modality$/i, /Face-to-Face/i, composerDialog)
    const anchorMessage = '1st Semester uses 2025 dates only.'

    expect(within(composerDialog).getByText(anchorMessage)).toBeVisible()

    const { calendarSurface } = await openComposerCalendar(composerDialog, user, /^Start date$/i)
    expect(screen.getByRole('grid', { name: /june 2025/i })).toBeInTheDocument()

    await user.click(within(calendarSurface).getByLabelText('Choose the Year'))
    const yearListbox = await screen.findByRole('listbox')
    expect(within(yearListbox).getByRole('option', { name: /^2025$/ })).toBeInTheDocument()
    expect(within(yearListbox).queryByRole('option', { name: /^2026$/ })).toBeNull()
  })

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
