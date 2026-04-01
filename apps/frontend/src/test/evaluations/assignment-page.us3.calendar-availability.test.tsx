import { describe, it } from 'vitest'

import {
  API_BASE_URL,
  ROUTING_STARTUP_TIMEOUT_MS,
  expect,
  openComposerCalendar,
  http,
  HttpResponse,
  mockUniversityAdminSession,
  openSelectOptions,
  renderAssignmentRoute,
  screen,
  selectOptionByLabel,
  server,
  userEvent,
  within,
  setupAssignmentPageSuite,
} from './assignment-page.helpers'

describe(
  'AssignmentPage US3 - calendar availability and selection feedback',
  { timeout: 90000 },
  () => {
    setupAssignmentPageSuite()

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
      expect(
        within(composerDialog).queryByLabelText(/multi-year schedule/i),
      ).not.toBeInTheDocument()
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
  },
)
