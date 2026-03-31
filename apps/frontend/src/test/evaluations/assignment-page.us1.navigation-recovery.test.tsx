import { describe, it } from 'vitest'

import {
  API_BASE_URL,
  ROUTING_STARTUP_TIMEOUT_MS,
  expect,
  fillAcademicSlice,
  fillScheduleWindow,
  getSearchFromHref,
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

describe('AssignmentPage US1 - navigation and blocked recovery flows', { timeout: 90000 }, () => {
  setupAssignmentPageSuite()

  it('prompts before leaving a dirty composer for template creation and lets the admin continue or discard', async () => {
    mockUniversityAdminSession()

    const { router } = renderAssignmentRoute(
      '/university-admin/dashboard?view=evaluation_assignment',
    )

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2026-03-24T08:00:00+08:00',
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
              has_separate_templates: false,
              shared_count: 0,
              student_count: 1,
              department_head_count: 0,
            },
          },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, () =>
        HttpResponse.json(
          {
            data: [
              {
                id: 111,
                code: 'TMP-111',
                name: 'Imported Student Template',
                intended_evaluator: 'student',
                status: 'active',
                likert_scale: '5_point',
                version: 1,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                assigned_counts: { active: 0, scheduled: 0 },
              },
            ],
            pagination: { page: 1, page_size: 100, total_items: 1, total_pages: 1 },
            summary: { total: 1, draft: 0, active: 1, assigned: 0, archived: 0 },
          },
          { status: 200 },
        ),
      ),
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

    await fillAcademicSlice(composerDialog, user)
    await fillScheduleWindow(composerDialog, user, {
      startDate: '2027-07-20',
      startTime: '08:00',
      endDate: '2027-07-24',
      endTime: '08:00',
    })

    await user.click(within(composerDialog).getByRole('button', { name: /open evaluation form/i }))

    const recoveryDialog = await screen.findByRole('dialog', { name: /open evaluation form/i })
    await user.click(within(recoveryDialog).getByRole('button', { name: /create template/i }))

    const unsavedDialog = await screen.findByRole('dialog', {
      name: /leave assignment scheduling/i,
    })
    await user.click(within(unsavedDialog).getByRole('button', { name: /continue editing/i }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /leave assignment scheduling/i })).toBeNull()
    })
    expect(screen.queryByRole('dialog', { name: /open evaluation form/i })).toBeNull()
    expect(getSearchFromHref(router.state.location.href)).toMatchObject({
      view: 'evaluation_assignment',
    })
    expect(within(composerDialog).getAllByText(/AY 2027 - 2028/i).length).toBeGreaterThan(0)

    await user.click(within(composerDialog).getByRole('button', { name: /open evaluation form/i }))
    const secondRecoveryDialog = await screen.findByRole('dialog', {
      name: /open evaluation form/i,
    })
    await user.click(within(secondRecoveryDialog).getByRole('button', { name: /create template/i }))

    const discardDialog = await screen.findByRole('dialog', {
      name: /leave assignment scheduling/i,
    })
    await user.click(within(discardDialog).getByRole('button', { name: /discard changes/i }))

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
        templateMode: 'create',
      })
    })
  })

  it('returns from review without triggering the unsaved-changes prompt', async () => {
    mockUniversityAdminSession()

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
    await fillScheduleWindow(composerDialog, user, {
      startDate: '2027-07-20',
      startTime: '08:00',
      endDate: '2027-07-24',
      endTime: '08:00',
    })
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
    await user.click(within(summaryDialog).getByRole('button', { name: /^back$/i }))

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: /review assignment schedule/i }),
      ).not.toBeInTheDocument()
    })
    expect(
      screen.queryByRole('dialog', { name: /leave assignment scheduling/i }),
    ).not.toBeInTheDocument()
    expect(within(composerDialog).getByText(/Student Faculty Evaluation/i)).toBeVisible()
    expect(within(composerDialog).getByText(/Department Head Evaluation/i)).toBeVisible()
  })

  it('blocks overlap before review, keeps the summary closed, and clears the confirmation field after a failed save', async () => {
    mockUniversityAdminSession()

    let createAttempts = 0

    server.use(
      http.post(`${API_BASE_URL}/api/v1/evaluations/periods/validate`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'ASSIGNMENT_WINDOW_OVERLAP',
              message: 'This schedule overlaps another assignment.',
              details: null,
            },
            requestId: 'req-overlap',
          },
          { status: 409 },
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
    await fillScheduleWindow(composerDialog, user, {
      startDate: '2027-08-10',
      startTime: '09:00',
      endDate: '2027-08-14',
      endTime: '09:00',
    })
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

    expect(
      await within(composerDialog).findByText(/this schedule overlaps another assignment\./i),
    ).toBeVisible()
    expect(
      screen.queryByRole('dialog', { name: /review assignment schedule/i }),
    ).not.toBeInTheDocument()

    server.use(
      http.post(
        `${API_BASE_URL}/api/v1/evaluations/periods/validate`,
        () => new HttpResponse(null, { status: 204 }),
      ),
      http.post(`${API_BASE_URL}/api/v1/evaluations/periods`, async () => {
        createAttempts += 1
        return HttpResponse.json(
          {
            error: {
              code: 'ASSIGNMENT_WINDOW_OVERLAP',
              message: 'This schedule overlaps another assignment.',
              details: null,
            },
            requestId: 'req-create-overlap',
          },
          { status: 409 },
        )
      }),
    )

    await user.click(within(composerDialog).getByRole('button', { name: /review schedule/i }))

    const summaryDialog = await screen.findByRole('dialog', {
      name: /review assignment schedule/i,
    })
    const confirmationField = within(summaryDialog).getByLabelText(/type SCHEDULE to confirm/i)
    await user.type(confirmationField, 'SCHEDULE')
    await user.click(within(summaryDialog).getByRole('button', { name: /confirm schedule/i }))

    await waitFor(() => {
      expect(createAttempts).toBe(1)
    })
    await waitFor(() => {
      expect((confirmationField as HTMLInputElement).value).toBe('')
    })
    expect(
      within(summaryDialog).getByText(/this schedule overlaps another assignment\./i),
    ).toBeVisible()
  })

  it('deep-links from Evaluation Form into Assignment with preserved filter/search state', async () => {
    mockUniversityAdminSession()

    const { router } = renderAssignmentRoute(
      '/university-admin/dashboard?view=evaluation_form&assignmentStatus=scheduled&assignmentSearch=AY%202025',
    )

    await screen.findByRole(
      'heading',
      { name: /evaluation templates/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const usageLabels = await screen.findAllByText((content) => {
      const normalized = content.replace(/\s+/g, ' ').trim()
      return normalized.includes('1 assignment') && normalized.includes('1 scheduled')
    })
    expect(usageLabels[0]).toBeVisible()

    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: /open in assignment/i })[0])

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_assignment',
        assignmentStatus: 'scheduled',
        assignmentSearch: 'AY 2025',
        assignmentTemplateId: '1',
        assignmentPage: '1',
      })
    })

    expect(await screen.findByText(/filtered by template usage/i)).toBeVisible()
    expect(await screen.findByText(/AY 2025 - 2026 · 1st Semester/i)).toBeVisible()
  })

  it('prompts before applying the template usage filter when the composer is dirty', async () => {
    mockUniversityAdminSession()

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

    await fillAcademicSlice(composerDialog, user)
    await fillScheduleWindow(composerDialog, user, {
      startDate: '2027-09-10',
      startTime: '09:00',
      endDate: '2027-09-14',
      endTime: '09:00',
    })
    await user.click(within(composerDialog).getByRole('radio', { name: /separate templates/i }))
    await selectOptionByLabel(
      user,
      /^Student template$/i,
      /Student Faculty Evaluation/i,
      composerDialog,
    )

    const usageButton = await within(composerDialog).findByRole('button', {
      name: /open in assignment/i,
    })
    await user.click(usageButton)

    const unsavedDialog = await screen.findByRole('dialog', {
      name: /leave assignment scheduling/i,
    })
    await user.click(within(unsavedDialog).getByRole('button', { name: /discard changes/i }))

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_assignment',
        assignmentTemplateId: '1',
        assignmentPage: '1',
      })
    })
    expect(screen.queryByRole('dialog', { name: /schedule one-off assignment/i })).toBeNull()
  })

  it('blocks assignment creation immediately and routes to the Evaluation Form import flow when no templates are available', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2027-09-01T10:00:00+08:00',
            min_window_days: 3,
            max_window_days: 365,
            allowed_assessment_periods: ['midterm', 'final'],
            min_start_lead_hours: 2,
            default_start_time: '06:00',
            default_end_time: '23:59',
            min_end_offset_days: 3,
            default_notification_enabled: true,
            template_availability: {
              has_any_eligible_templates: false,
              has_shared_templates: false,
              has_separate_templates: false,
              shared_count: 0,
              student_count: 0,
              department_head_count: 0,
            },
          },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, () =>
        HttpResponse.json(
          {
            data: [
              {
                id: 90,
                code: 'TMP-090',
                name: 'Archived Template',
                intended_evaluator: 'student',
                status: 'archived',
                likert_scale: '5_point',
                version: 1,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                assigned_counts: { active: 0, scheduled: 0 },
              },
            ],
            pagination: {
              page: 1,
              page_size: 100,
              total_items: 1,
              total_pages: 1,
            },
            summary: {
              total: 1,
              draft: 0,
              active: 0,
              assigned: 0,
              archived: 1,
            },
          },
          { status: 200 },
        ),
      ),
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

    expect(
      await within(composerDialog).findByText(/you cannot create an evaluation assignment yet/i),
    ).toBeVisible()
    expect(within(composerDialog).queryByText(/academic term/i)).not.toBeInTheDocument()
    expect(
      within(composerDialog).queryByRole('button', { name: /review schedule/i }),
    ).not.toBeInTheDocument()

    await user.click(within(composerDialog).getByRole('button', { name: /open evaluation form/i }))
    const recoveryDialog = await screen.findByRole('dialog', { name: /open evaluation form/i })
    expect(within(recoveryDialog).getByRole('button', { name: /import form/i })).toBeVisible()
    expect(within(recoveryDialog).getByRole('button', { name: /create template/i })).toBeVisible()
    await user.click(within(recoveryDialog).getByRole('button', { name: /import form/i }))

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
        templateMode: 'import',
      })
    })
  })

  it('routes the blocked recovery chooser to manual template creation when requested', async () => {
    mockUniversityAdminSession()

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            server_now: '2027-09-01T10:00:00+08:00',
            min_window_days: 3,
            max_window_days: 365,
            allowed_assessment_periods: ['midterm', 'final'],
            min_start_lead_hours: 2,
            default_start_time: '06:00',
            default_end_time: '23:59',
            min_end_offset_days: 3,
            default_notification_enabled: true,
            template_availability: {
              has_any_eligible_templates: false,
              has_shared_templates: false,
              has_separate_templates: false,
              shared_count: 0,
              student_count: 0,
              department_head_count: 0,
            },
          },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, () =>
        HttpResponse.json(
          {
            data: [],
            pagination: {
              page: 1,
              page_size: 100,
              total_items: 0,
              total_pages: 0,
            },
            summary: {
              total: 0,
              draft: 0,
              active: 0,
              assigned: 0,
              archived: 0,
            },
          },
          { status: 200 },
        ),
      ),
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

    await user.click(within(composerDialog).getByRole('button', { name: /open evaluation form/i }))
    const recoveryDialog = await screen.findByRole('dialog', { name: /open evaluation form/i })
    await user.click(within(recoveryDialog).getByRole('button', { name: /create template/i }))

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
        templateMode: 'create',
      })
    })
  })
})
