import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { createTestQueryClient, selectOptionByLabel } from '@/test/utils'

import { resetServerState, server } from '../msw/server'

const API_BASE_URL = getTestApiBase()
const ROUTING_STARTUP_TIMEOUT_MS = 10000

function buildAssignmentSummary(
  periods: Array<{ state: 'scheduled' | 'active' | 'ended' | 'archived' }>,
) {
  return {
    total: periods.length,
    scheduled: periods.filter((period) => period.state === 'scheduled').length,
    active: periods.filter((period) => period.state === 'active').length,
    ended: periods.filter((period) => period.state === 'ended').length,
    archived: periods.filter((period) => period.state === 'archived').length,
  }
}

function expectKpiValue(label: string, value: string, options?: { buttonName?: RegExp }): void {
  if (options?.buttonName) {
    expect(screen.getByRole('button', { name: options.buttonName })).toHaveTextContent(value)
    return
  }
  const labelNode = screen.getByText(label)
  const card = labelNode.closest('button') ?? labelNode.closest('div')
  expect(card).not.toBeNull()
  expect(card).toHaveTextContent(value)
}

function normalizeSearchValue(value: string) {
  const trimmed = value.trim()
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (typeof parsed === 'string') {
        return parsed
      }
    } catch {
      // Fall through to the raw value when the router search entry is not JSON-encoded.
    }
  }
  return value
}

function getSearchFromHref(href: string) {
  const queryIndex = href.indexOf('?')
  if (queryIndex === -1) return {}
  const params = new URLSearchParams(href.slice(queryIndex + 1))
  const result: Record<string, string> = {}
  params.forEach((value, key) => {
    result[key] = normalizeSearchValue(value)
  })
  return result
}

function mockUniversityAdminSession() {
  server.use(
    http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
      HttpResponse.json(
        {
          userId: 1,
          role: 'university_admin',
          tenantId: 1,
          redirectPath: '/university-admin/dashboard',
        },
        { status: 200 },
      ),
    ),
  )
}

function renderAssignmentRoute(entry: string) {
  const queryClient = createTestQueryClient()
  const history = createMemoryHistory({ initialEntries: [entry] })
  const router = createAppRouter(queryClient, { history })

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return { router }
}

async function fillAcademicSlice(dialog: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
  await selectOptionByLabel(user, /^School year$/i, /AY 2025 - 2026/i, dialog)
  await selectOptionByLabel(user, /^Semester$/i, /1st Semester/i, dialog)
  await selectOptionByLabel(user, /^Modality$/i, /Face-to-Face/i, dialog)
}

async function pickComposerDate(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
  label: RegExp,
  value: string,
) {
  const [year, month, day] = value.split('-').map((segment) => Number(segment))
  const monthLabel = new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'short' })

  await user.click(within(dialog).getByLabelText(label))

  const calendarRoot = document.querySelector('[data-slot="calendar"]')
  expect(calendarRoot).not.toBeNull()
  const calendar = calendarRoot as HTMLElement
  const calendarSurface = calendar.closest('[data-slot="popover-content"]')
  expect(calendarSurface).not.toBeNull()

  await selectOptionByLabel(
    user,
    'Choose the Month',
    new RegExp(`^${monthLabel}$`, 'i'),
    calendarSurface as HTMLElement,
  )
  await selectOptionByLabel(
    user,
    'Choose the Year',
    new RegExp(`^${year}$`),
    calendarSurface as HTMLElement,
  )

  const dayButton = calendar.querySelector(`button[data-day="${month}/${day}/${year}"]`)
  expect(dayButton).not.toBeNull()
  await user.click(dayButton as HTMLElement)
}

async function fillScheduleWindow(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
  values: {
    startDate: string
    startTime: string
    endDate: string
    endTime: string
  },
) {
  await pickComposerDate(dialog, user, /start date/i, values.startDate)
  fireEvent.change(within(dialog).getByRole('textbox', { name: /^Start time$/i }), {
    target: { value: values.startTime },
  })
  fireEvent.blur(within(dialog).getByRole('textbox', { name: /^Start time$/i }))
  await pickComposerDate(dialog, user, /end date/i, values.endDate)
  fireEvent.change(within(dialog).getByRole('textbox', { name: /^End time$/i }), {
    target: { value: values.endTime },
  })
  fireEvent.blur(within(dialog).getByRole('textbox', { name: /^End time$/i }))
}

async function getAssignmentDetailButtons() {
  const table = await screen.findByRole('table', { name: /evaluation assignments/i })
  return within(table).getAllByRole('button', { name: /view details for/i })
}

describe('AssignmentPage US1', () => {
  beforeEach(() => {
    resetServerState()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    resetServerState()
  })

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
          school_year_label: 'AY 2025 - 2026',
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
    expect(confirmButton).toBeDisabled()
    await user.type(within(summaryDialog).getByLabelText(/type SCHEDULE to confirm/i), 'SCHEDULE')
    expect(confirmButton).toBeEnabled()
    await user.click(confirmButton)

    await waitFor(() => {
      expect(validateRequests).toHaveLength(1)
      expect(createRequests).toHaveLength(1)
    })

    expect(validateRequests[0]).toMatchObject({
      school_year_id: 2,
      term_id: 4,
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
      school_year_id: 2,
      term_id: 4,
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
    expect(await screen.findAllByText(/AY 2025 - 2026 · 1st Semester/i)).not.toHaveLength(0)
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

  it('renders lifecycle KPI cards from summary data and applies status filtering on click', async () => {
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
    expect(search.assignmentPage).toBe('1')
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
          school_year_label: 'AY 2025 - 2026',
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
    await user.click(within(composerDialog).getByRole('radio', { name: /shared template/i }))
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
    expect(within(composerDialog).getByRole('radio', { name: /shared template/i })).toBeDisabled()
    expect(within(composerDialog).getByRole('button', { name: /review schedule/i })).toBeDisabled()
    expect(
      within(composerDialog).getByRole('button', { name: /open evaluation form/i }),
    ).toBeVisible()
  })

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
    expect(within(composerDialog).getByText(/AY 2025 - 2026/i)).toBeVisible()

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
              message: 'This schedule overlaps an existing scheduled or active assignment.',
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
      await within(composerDialog).findByText(
        /this schedule overlaps an existing scheduled or active assignment/i,
      ),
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
              message: 'This schedule overlaps an existing scheduled or active assignment.',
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
      within(summaryDialog).getByText(
        /this schedule overlaps an existing scheduled or active assignment/i,
      ),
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

describe('AssignmentPage US2', () => {
  beforeEach(() => {
    resetServerState()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    resetServerState()
  })

  it('creates, searches, retires, reactivates, and reuses school years in the same session', async () => {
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
    await user.click(screen.getByRole('button', { name: /manage school years/i }))

    let schoolYearManagerDialog = await screen.findByRole('dialog', {
      name: /manage school years/i,
    })
    let schoolYearManager = within(schoolYearManagerDialog).getByRole('table', {
      name: /school year manager/i,
    })

    expect(
      within(schoolYearManagerDialog).getByRole('button', {
        name: /filter school years by status/i,
      }),
    ).toHaveTextContent('All school years')
    expect(within(schoolYearManager).getByText('AY 2025 - 2026')).toBeVisible()
    expect(within(schoolYearManager).getByText('AY 2024 - 2025')).toBeVisible()
    expect(within(schoolYearManagerDialog).getByText(/Page 1 of 1 \(2 total\)/i)).toBeVisible()

    await user.click(
      within(schoolYearManagerDialog).getByRole('button', { name: /create school year/i }),
    )
    const createSchoolYearDialog = await screen.findByRole('dialog', {
      name: /^create school year$/i,
    })
    const createSchoolYearSubmitButton = within(createSchoolYearDialog).getByRole('button', {
      name: /^create school year$/i,
    })

    await user.type(within(createSchoolYearDialog).getByLabelText(/start year/i), '2025')
    await waitFor(() => {
      expect(
        within(createSchoolYearDialog).getByText(
          /this school year already exists for your university/i,
        ),
      ).toBeVisible()
      expect(createSchoolYearSubmitButton).toBeDisabled()
    })

    await user.clear(within(createSchoolYearDialog).getByLabelText(/start year/i))
    await user.type(within(createSchoolYearDialog).getByLabelText(/start year/i), '2027')
    await waitFor(() => {
      expect(
        within(createSchoolYearDialog).queryByText(
          /this school year already exists for your university/i,
        ),
      ).not.toBeInTheDocument()
      expect(createSchoolYearSubmitButton).toBeEnabled()
    })
    expect(within(createSchoolYearDialog).getByText(/^Academic year$/i)).toBeVisible()
    expect(within(createSchoolYearDialog).getByText(/^AY 2027 - 2028$/i)).toBeVisible()
    expect(
      within(createSchoolYearDialog).queryByText(
        /choose the terms admins can use when scheduling assignments for this school year/i,
      ),
    ).not.toBeInTheDocument()
    await user.click(
      within(createSchoolYearDialog).getByRole('checkbox', { name: /2nd semester/i }),
    )
    await user.click(within(createSchoolYearDialog).getByRole('checkbox', { name: /summer/i }))
    expect(
      within(createSchoolYearDialog).getByText(
        /one-term school years are allowed, but most academic years include more than one term/i,
      ),
    ).toBeVisible()
    await user.click(
      within(createSchoolYearDialog).getByRole('button', { name: /^create school year$/i }),
    )
    const singleTermConfirmDialog = await screen.findByRole('dialog', {
      name: /create school year with one term/i,
    })
    expect(
      within(singleTermConfirmDialog).getByText(/ay 2027 - 2028 will include only 1st semester/i),
    ).toBeVisible()
    await user.click(within(singleTermConfirmDialog).getByRole('button', { name: /^proceed$/i }))

    schoolYearManagerDialog = await screen.findByRole('dialog', { name: /manage school years/i })
    schoolYearManager = within(schoolYearManagerDialog).getByRole('table', {
      name: /school year manager/i,
    })
    expect(within(schoolYearManager).getByText('AY 2027 - 2028')).toBeVisible()
    expect(within(schoolYearManager).getByText(/^1st Semester$/i)).toBeVisible()

    const year2025Row = within(schoolYearManager).getByText('AY 2025 - 2026').closest('tr')
    expect(year2025Row).not.toBeNull()
    await user.click(
      within(year2025Row as HTMLElement).getByRole('button', {
        name: /edit terms for ay 2025 - 2026/i,
      }),
    )
    const lockedTermsDialog = await screen.findByRole('dialog', {
      name: /edit school year terms/i,
    })
    expect(within(lockedTermsDialog).getByText(/^AY 2025 - 2026$/i)).toBeVisible()
    expect(
      within(lockedTermsDialog).getByText(
        /this term already has linked records and cannot be removed/i,
      ),
    ).toBeVisible()
    expect(
      within(lockedTermsDialog).getByRole('checkbox', { name: /enable 1st semester/i }),
    ).toBeDisabled()
    await user.click(within(lockedTermsDialog).getByRole('button', { name: /cancel/i }))

    const year2027Row = within(schoolYearManager).getByText('AY 2027 - 2028').closest('tr')
    expect(year2027Row).not.toBeNull()
    await user.click(
      within(year2027Row as HTMLElement).getByRole('button', {
        name: /edit terms for ay 2027 - 2028/i,
      }),
    )
    const editTermsDialog = await screen.findByRole('dialog', {
      name: /edit school year terms/i,
    })
    expect(within(editTermsDialog).getByText(/^AY 2027 - 2028$/i)).toBeVisible()
    await user.click(within(editTermsDialog).getByRole('checkbox', { name: /2nd semester/i }))
    await user.click(within(editTermsDialog).getByRole('button', { name: /save terms/i }))
    schoolYearManagerDialog = await screen.findByRole('dialog', { name: /manage school years/i })
    schoolYearManager = within(schoolYearManagerDialog).getByRole('table', {
      name: /school year manager/i,
    })
    expect(within(schoolYearManager).getByText(/^1st Semester · 2nd Semester$/i)).toBeVisible()

    const schoolYearSearch = within(schoolYearManagerDialog).getByRole('textbox', {
      name: /search school years/i,
    })
    await user.type(schoolYearSearch, '2027')

    await waitFor(() => {
      expect(within(schoolYearManager).getByText('AY 2027 - 2028')).toBeVisible()
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        schoolYearSearch: '2027',
      })
    })

    await user.click(within(schoolYearManagerDialog).getByRole('button', { name: /close/i }))
    expect(screen.queryByRole('dialog', { name: /manage school years/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /manage school years/i }))
    schoolYearManagerDialog = await screen.findByRole('dialog', { name: /manage school years/i })
    schoolYearManager = within(schoolYearManagerDialog).getByRole('table', {
      name: /school year manager/i,
    })
    expect(
      within(schoolYearManagerDialog).getByRole('textbox', { name: /search school years/i }),
    ).toHaveValue('2027')

    const filteredYear2027Row = within(schoolYearManager).getByText('AY 2027 - 2028').closest('tr')
    expect(filteredYear2027Row).not.toBeNull()
    await user.click(
      within(filteredYear2027Row as HTMLElement).getByRole('button', {
        name: /retire ay 2027 - 2028/i,
      }),
    )
    await within(filteredYear2027Row as HTMLElement).findByRole('button', {
      name: /activate ay 2027 - 2028/i,
    })
    expect(
      within(schoolYearManagerDialog).getByRole('textbox', { name: /search school years/i }),
    ).toHaveValue('2027')

    await user.click(
      within(filteredYear2027Row as HTMLElement).getByRole('button', {
        name: /activate ay 2027 - 2028/i,
      }),
    )
    await waitFor(() => {
      const row = within(schoolYearManager).getByText('AY 2027 - 2028').closest('tr')
      expect(row).not.toBeNull()
      expect(row).toHaveTextContent('Active')
    })

    await user.click(within(schoolYearManagerDialog).getByRole('button', { name: /close/i }))

    await user.click(screen.getByRole('button', { name: /new assignment/i }))
    const composerDialog = await screen.findByRole('dialog', {
      name: /schedule one-off assignment/i,
    })
    await selectOptionByLabel(user, /^School year$/i, /AY 2027 - 2028/i, composerDialog)
    await user.click(within(composerDialog).getByRole('combobox', { name: /^Semester$/i }))
    const semesterListbox = await screen.findByRole('listbox')
    expect(within(semesterListbox).getByRole('option', { name: /1st Semester/i })).toBeVisible()
    expect(within(semesterListbox).getByRole('option', { name: /2nd Semester/i })).toBeVisible()
    expect(
      within(semesterListbox).queryByRole('option', { name: /Summer/i }),
    ).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(
      within(composerDialog).getByRole('combobox', { name: /^School year$/i }),
    ).toHaveTextContent('AY 2027 - 2028')
  })
})

describe('AssignmentPage US3', () => {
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
    expect(within(composerDialog).getByText(/^Selected range:/i)).toBeVisible()
    expect(studentTemplate).toHaveTextContent(/student faculty evaluation/i)
    expect(departmentTemplate).toHaveTextContent(/department head evaluation/i)

    await selectOptionByLabel(user, /^Assessment period$/i, /^Final$/i, composerDialog)

    expect(within(composerDialog).getByText(/schedule window/i)).toBeVisible()
    expect(within(composerDialog).getByText(/^Selected range:/i)).toBeVisible()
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
      within(detailDialog).getByText(/this assignment is view-only because it has already ended/i),
    ).toBeVisible()
    expect(
      within(detailDialog).queryByRole('button', { name: /edit assignment/i }),
    ).not.toBeInTheDocument()
    expect(
      within(detailDialog).queryByRole('button', { name: /archive assignment/i }),
    ).not.toBeInTheDocument()
  })
})
