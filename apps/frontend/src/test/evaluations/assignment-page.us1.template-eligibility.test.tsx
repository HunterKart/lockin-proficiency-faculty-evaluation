import { describe, it } from 'vitest'

import {
  API_BASE_URL,
  ROUTING_STARTUP_TIMEOUT_MS,
  buildAssignmentSummary,
  expect,
  fillAcademicSlice,
  fillScheduleWindow,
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

describe(
  'AssignmentPage US1 - template eligibility and recovery signals',
  { timeout: 90000 },
  () => {
    setupAssignmentPageSuite()

    it('schedules a shared-template assignment and shows the saved notification preference in the workspace', async () => {
      mockUniversityAdminSession()

      const periods: Array<Record<string, unknown>> = []
      const requests: Array<Record<string, unknown>> = []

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
                has_shared_templates: true,
                has_separate_templates: false,
                shared_count: 1,
                student_count: 0,
                department_head_count: 0,
              },
            },
            { status: 200 },
          ),
        ),
        http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, ({ request }) => {
          const url = new URL(request.url)
          const page = Number(url.searchParams.get('page') ?? '1')

          if (page !== 1) {
            return HttpResponse.json(
              {
                data: [],
                pagination: { page, page_size: 100, total_items: 1, total_pages: 1 },
                summary: { total: 1, draft: 0, active: 1, assigned: 0, archived: 0 },
              },
              { status: 200 },
            )
          }

          return HttpResponse.json(
            {
              data: [
                {
                  id: 30,
                  code: 'TMP-030',
                  name: 'Shared Faculty Evaluation',
                  intended_evaluator: 'shared',
                  status: 'active',
                  likert_scale: '5_point',
                  version: 2,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                  assigned_counts: { active: 0, scheduled: 0 },
                },
              ],
              pagination: { page: 1, page_size: 100, total_items: 1, total_pages: 1 },
              summary: { total: 1, draft: 0, active: 1, assigned: 0, archived: 0 },
            },
            { status: 200 },
          )
        }),
        http.get(`${API_BASE_URL}/api/v1/evaluations/periods`, () =>
          HttpResponse.json({
            data: periods,
            pagination: { page: 1, page_size: 5, total_items: periods.length, total_pages: 1 },
            summary: buildAssignmentSummary(
              periods as Array<{ state: 'scheduled' | 'active' | 'ended' | 'archived' }>,
            ),
          }),
        ),
        http.post(
          `${API_BASE_URL}/api/v1/evaluations/periods/validate`,
          () => new HttpResponse(null, { status: 204 }),
        ),
        http.post(`${API_BASE_URL}/api/v1/evaluations/periods`, async ({ request }) => {
          const payload = (await request.json()) as Record<string, unknown>
          requests.push(payload)

          const newPeriod = {
            id: 301,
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
              mode: 'shared' as const,
              shared_template: {
                template_id: 30,
                template_name: 'Shared Faculty Evaluation',
                intended_evaluator: 'shared' as const,
                template_version_id: 3002,
                template_version_number: 2,
              },
            },
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            can_edit: true,
            can_archive: true,
            can_restore: false,
            audit_events: [],
          }
          periods.unshift(newPeriod)
          return HttpResponse.json(newPeriod, { status: 201 })
        }),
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
      await selectOptionByLabel(user, /^Assessment period$/i, /^Final$/i, composerDialog)
      await fillScheduleWindow(composerDialog, user, {
        startDate: '2027-09-01',
        startTime: '08:00',
        endDate: '2027-09-06',
        endTime: '17:00',
      })
      await user.click(within(composerDialog).getByRole('radio', { name: /^Shared template$/i }))
      await selectOptionByLabel(
        user,
        /^Shared template$/i,
        /Shared Faculty Evaluation/i,
        composerDialog,
      )
      await user.click(within(composerDialog).getByLabelText(/notify participants/i))

      await user.click(within(composerDialog).getByRole('button', { name: /review schedule/i }))
      const summaryDialog = await screen.findByRole('dialog', {
        name: /review assignment schedule/i,
      })
      expect(within(summaryDialog).getAllByText(/Shared Faculty Evaluation/i)).toHaveLength(1)
      expect(within(summaryDialog).getByText(/^Shared$/)).toBeVisible()
      await user.type(within(summaryDialog).getByLabelText(/type SCHEDULE to confirm/i), 'SCHEDULE')
      await user.click(within(summaryDialog).getByRole('button', { name: /confirm schedule/i }))

      await waitFor(() => {
        expect(requests).toHaveLength(1)
      })
      expect(requests[0]).toMatchObject({
        assessment_period: 'final',
        notification_enabled: false,
        template_setup: {
          mode: 'shared',
          shared_template_id: 30,
        },
      })

      const refreshedRow = await screen.findByText(/Sep 1, 2027 - Sep 6, 2027/i)
      const row = refreshedRow.closest('tr')
      expect(row).not.toBeNull()
      expect(within(row as HTMLElement).getByText(/Notifications disabled/i)).toBeVisible()
      expect(within(row as HTMLElement).getAllByText(/Shared Faculty Evaluation/i)).toHaveLength(1)
      expect(within(row as HTMLElement).getByText(/^Shared$/)).toBeVisible()
    })

    it('treats imported active student and department-head templates as eligible for separate mode', async () => {
      mockUniversityAdminSession()

      server.use(
        http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, () =>
          HttpResponse.json(
            {
              data: [
                {
                  id: 101,
                  code: 'TMP-101',
                  name: 'Imported Student Template',
                  intended_evaluator: 'student',
                  status: 'active',
                  likert_scale: '5_point',
                  version: 1,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                  assigned_counts: { active: 0, scheduled: 0 },
                },
                {
                  id: 102,
                  code: 'TMP-102',
                  name: 'Imported Department Head Template',
                  intended_evaluator: 'department_head',
                  status: 'active',
                  likert_scale: '5_point',
                  version: 1,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                  assigned_counts: { active: 0, scheduled: 0 },
                },
              ],
              pagination: { page: 1, page_size: 100, total_items: 2, total_pages: 1 },
              summary: { total: 2, draft: 0, active: 2, assigned: 0, archived: 0 },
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
      await fillScheduleWindow(composerDialog, user, {
        startDate: '2027-07-01',
        startTime: '08:00',
        endDate: '2027-07-05',
        endTime: '08:00',
      })
      await user.click(within(composerDialog).getByRole('radio', { name: /separate templates/i }))

      expect(await within(composerDialog).findByLabelText(/^Student template$/i)).toBeVisible()
      expect(
        await within(composerDialog).findByLabelText(/^Department Head template$/i),
      ).toBeVisible()
      await user.click(within(composerDialog).getByLabelText(/^Student template$/i))
      let listbox = await screen.findByRole('listbox')
      expect(
        within(listbox).getByRole('option', { name: /Imported Student Template/i }),
      ).toBeVisible()
      await user.keyboard('{Escape}')
      await user.click(within(composerDialog).getByLabelText(/^Department Head template$/i))
      listbox = await screen.findByRole('listbox')
      expect(
        within(listbox).getByRole('option', { name: /Imported Department Head Template/i }),
      ).toBeVisible()
    })

    it('does not show the recovery path when eligible templates exist beyond the first template page', async () => {
      mockUniversityAdminSession()

      server.use(
        http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, ({ request }) => {
          const url = new URL(request.url)
          const page = Number(url.searchParams.get('page') ?? '1')

          if (page === 1) {
            return HttpResponse.json(
              {
                data: [
                  {
                    id: 90,
                    code: 'TMP-090',
                    name: 'Archived Student Template',
                    intended_evaluator: 'student',
                    status: 'archived',
                    likert_scale: '5_point',
                    version: 1,
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                    assigned_counts: { active: 0, scheduled: 0 },
                  },
                ],
                pagination: { page: 1, page_size: 100, total_items: 102, total_pages: 2 },
                summary: { total: 102, draft: 0, active: 2, assigned: 0, archived: 100 },
              },
              { status: 200 },
            )
          }

          return HttpResponse.json(
            {
              data: [
                {
                  id: 91,
                  code: 'TMP-091',
                  name: 'Eligible Student Template',
                  intended_evaluator: 'student',
                  status: 'active',
                  likert_scale: '5_point',
                  version: 1,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                  assigned_counts: { active: 0, scheduled: 0 },
                },
                {
                  id: 92,
                  code: 'TMP-092',
                  name: 'Eligible Department Template',
                  intended_evaluator: 'department_head',
                  status: 'active',
                  likert_scale: '5_point',
                  version: 1,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                  assigned_counts: { active: 0, scheduled: 0 },
                },
              ],
              pagination: { page: 2, page_size: 100, total_items: 102, total_pages: 2 },
              summary: { total: 102, draft: 0, active: 2, assigned: 0, archived: 100 },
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

      const user = userEvent.setup()
      await user.click(screen.getByRole('button', { name: /new assignment/i }))
      const composerDialog = await screen.findByRole('dialog', {
        name: /schedule one-off assignment/i,
      })

      await fillAcademicSlice(composerDialog, user)
      await fillScheduleWindow(composerDialog, user, {
        startDate: '2027-07-10',
        startTime: '08:00',
        endDate: '2027-07-14',
        endTime: '08:00',
      })
      await user.click(within(composerDialog).getByRole('radio', { name: /separate templates/i }))

      expect(await within(composerDialog).findByLabelText(/^Student template$/i)).toBeVisible()
      expect(
        await within(composerDialog).findByLabelText(/^Department Head template$/i),
      ).toBeVisible()
      expect(
        within(composerDialog).queryByRole('button', { name: /open evaluation form/i }),
      ).not.toBeInTheDocument()
    })

    it('names the missing counterpart template when neither template mode is currently selectable', async () => {
      mockUniversityAdminSession()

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

      expect(
        await within(composerDialog).findByText(
          /separate mode needs one eligible department-head template/i,
        ),
      ).toBeVisible()
      expect(
        within(composerDialog).getByRole('radio', { name: /separate templates/i }),
      ).toBeDisabled()
      expect(
        within(composerDialog).getByRole('radio', { name: /^Shared template$/i }),
      ).toBeDisabled()
      expect(
        within(composerDialog).getByRole('button', { name: /review schedule/i }),
      ).toBeDisabled()
      expect(
        within(composerDialog).getByRole('button', { name: /open evaluation form/i }),
      ).toBeVisible()
    })
  },
)
