import { http, HttpResponse } from 'msw'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AssignmentPage from '@/features/evaluations/admin/AssignmentPage'
import { getTestApiBase } from '@/test/api'
import { server } from '../msw/server'
import { renderWithQueryClient } from '@/test/utils'

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useBlocker: () => ({
      status: 'unblocked',
      proceed: vi.fn(),
      reset: vi.fn(),
    }),
  }
})

const API_BASE_URL = `${getTestApiBase()}/api/v1`
const MS_IN_DAY = 24 * 60 * 60 * 1000
const PST_OFFSET_HOURS = 8

function getFutureDate(offsetDays: number) {
  return new Date(Date.now() + offsetDays * MS_IN_DAY)
}

function formatForInput(date: Date) {
  const tzOffsetMs = date.getTimezoneOffset() * 60 * 1000
  const local = new Date(date.getTime() - tzOffsetMs)
  return local.toISOString().slice(0, 10)
}

function formatTimeForInput(date: Date) {
  const tzOffsetMs = date.getTimezoneOffset() * 60 * 1000
  const local = new Date(date.getTime() - tzOffsetMs)
  return local.toISOString().slice(11, 16)
}

function formatPstInputFromDate(date: Date, hour: number, minute: number) {
  const pad = (value: number) => value.toString().padStart(2, '0')
  const year = date.getUTCFullYear()
  const month = pad(date.getUTCMonth() + 1)
  const day = pad(date.getUTCDate())
  const hourPart = pad(hour)
  const minutePart = pad(minute)
  return `${year}-${month}-${day}T${hourPart}:${minutePart}`
}

function toIsoFromPstInput(inputValue: string) {
  const [datePart, timePart] = inputValue.split('T')
  const [year, month, day] = datePart.split('-').map((segment) => Number(segment))
  const [hour, minute] = timePart.split(':').map((segment) => Number(segment))
  return new Date(Date.UTC(year, month - 1, day, hour - PST_OFFSET_HOURS, minute)).toISOString()
}

async function ensureAssignmentFormVisible(user: ReturnType<typeof userEvent.setup>) {
  if (!screen.queryByRole('dialog', { name: /create new assignment/i })) {
    await user.click(screen.getByRole('button', { name: /new assignment/i }))
  }
  return screen.findByRole('dialog', { name: /create new assignment/i })
}

function setInputValue(input: HTMLElement, value: string) {
  fireEvent.input(input, { target: { value } })
  fireEvent.change(input, { target: { value } })
}

async function fillBaseForm(user: ReturnType<typeof userEvent.setup>) {
  const dialog = await ensureAssignmentFormVisible(user)
  const scope = within(dialog)
  const yearSelect = scope.getByRole('combobox', { name: /academic year/i })
  await user.selectOptions(yearSelect, '2')
  const termSelect = scope.getByRole('combobox', { name: /^semester$/i })
  await user.selectOptions(termSelect, '4')
  const modalitySelect = scope.getByRole('combobox', { name: /^modality$/i })
  await user.selectOptions(modalitySelect, '2')
  const startInput = scope.getByLabelText(/start date/i)
  const startTimeInput = scope.getByLabelText(/start time/i)
  const startDate = getFutureDate(7)
  setInputValue(startInput, formatForInput(startDate))
  setInputValue(startTimeInput, formatTimeForInput(startDate))
  const endInput = scope.getByLabelText(/end date/i)
  const endTimeInput = scope.getByLabelText(/end time/i)
  const endDate = getFutureDate(14)
  setInputValue(endInput, formatForInput(endDate))
  setInputValue(endTimeInput, formatTimeForInput(endDate))
  return { startDate, endDate }
}

describe('AssignmentPage', { timeout: 45000 }, () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('exposes all configured assessment periods', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)
    const dialog = await ensureAssignmentFormVisible(user)
    const select = within(dialog).getByLabelText(/assessment period/i)
    const options = within(select)
      .getAllByRole('option')
      .map((option) => option.textContent)
    expect(options).toEqual(['Midterms', 'Finals', 'Summer'])
  })

  it('uses backend window limits from metadata endpoint', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${API_BASE_URL}/evaluations/periods/meta`, () =>
        HttpResponse.json(
          {
            min_window_days: 5,
            max_window_days: 30,
            max_start_lead_days: 180,
          },
          { status: 200 },
        ),
      ),
    )

    renderWithQueryClient(<AssignmentPage />)
    const { startDate } = await fillBaseForm(user)
    const dialog = await ensureAssignmentFormVisible(user)
    const endInput = within(dialog).getByLabelText(/end date/i)
    const endTimeInput = within(dialog).getByLabelText(/end time/i)
    const studentSelect = within(dialog).getByLabelText(/student evaluators/i)
    await user.selectOptions(studentSelect, '1')
    const invalidEnd = new Date(startDate.getTime() + 2 * MS_IN_DAY)
    setInputValue(endInput, formatForInput(invalidEnd))
    setInputValue(endTimeInput, formatTimeForInput(invalidEnd))
    await user.click(within(dialog).getByRole('button', { name: /schedule assignment/i }))
    await waitFor(() =>
      expect(
        screen.getAllByText(/evaluation windows must run for at least 5 days/i).length,
      ).toBeGreaterThan(0),
    )
  })

  it('blocks invalid window durations before review', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)

    const { startDate } = await fillBaseForm(user)
    const dialog = await ensureAssignmentFormVisible(user)
    const endInput = within(dialog).getByLabelText(/end date/i)
    const endTimeInput = within(dialog).getByLabelText(/end time/i)
    const studentSelect = within(dialog).getByLabelText(/student evaluators/i)
    await user.selectOptions(studentSelect, '1')
    const invalidEnd = new Date(startDate.getTime() + MS_IN_DAY)
    setInputValue(endInput, formatForInput(invalidEnd))
    setInputValue(endTimeInput, formatTimeForInput(invalidEnd))
    await user.click(within(dialog).getByRole('button', { name: /schedule assignment/i }))

    await waitFor(() =>
      expect(
        screen.getAllByText(/evaluation windows must run for at least 3 days/i).length,
      ).toBeGreaterThan(0),
    )
    expect(screen.queryByText(/confirm evaluation period/i)).not.toBeInTheDocument()
  })

  it('opens assignment details when a row is clicked', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)
    await waitFor(() =>
      expect(screen.getByText(/ay 2025 - 2026 · 1st semester/i)).toBeInTheDocument(),
    )

    await user.click(screen.getByText(/ay 2025 - 2026 · 1st semester/i))
    const detailsDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    expect(within(detailsDialog).getByText(/view specific information for this evaluation window/i)).toBeInTheDocument()
    expect(within(detailsDialog).getByText(/assigned templates/i)).toBeInTheDocument()
  })

  it('opens edit evaluation assignment modal from assignment details', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)
    await waitFor(() =>
      expect(screen.getByText(/ay 2025 - 2026 · 1st semester/i)).toBeInTheDocument(),
    )

    await user.click(screen.getByText(/ay 2025 - 2026 · 1st semester/i))
    const detailsDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    await user.click(within(detailsDialog).getByRole('button', { name: /edit assignment/i }))

    const editDialog = await screen.findByRole('dialog', { name: /edit evaluation assignment/i })
    const saveButton = within(editDialog).getByRole('button', { name: /save changes/i })
    expect(saveButton).toBeDisabled()
  })

  it('keeps edit template fields visible when one evaluator group has no templates', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${API_BASE_URL}/evaluations/templates`, () =>
        HttpResponse.json(
          {
            data: [
              {
                id: 1,
                code: 'STU-001',
                name: 'Student Faculty Evaluation',
                status: 'active',
                intended_evaluator: 'student',
                likert_scale: '5_point',
                version: 1,
                created_at: new Date(Date.now() - 86400000 * 7).toISOString(),
                updated_at: new Date().toISOString(),
                assigned_counts: { active: 1, scheduled: 0 },
              },
            ],
            pagination: {
              page: 1,
              page_size: 200,
              total_items: 1,
              total_pages: 1,
            },
            summary: {
              total: 1,
              draft: 0,
              active: 1,
              assigned: 0,
              archived: 0,
            },
          },
          { status: 200 },
        ),
      ),
    )

    renderWithQueryClient(<AssignmentPage />)
    await waitFor(() =>
      expect(screen.getByText(/ay 2025 - 2026 · 1st semester/i)).toBeInTheDocument(),
    )

    await user.click(screen.getByText(/ay 2025 - 2026 · 1st semester/i))
    const detailsDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    await user.click(within(detailsDialog).getByRole('button', { name: /edit assignment/i }))

    const editDialog = await screen.findByRole('dialog', { name: /edit evaluation assignment/i })
    expect(within(editDialog).getByLabelText(/student evaluation template/i)).toBeInTheDocument()
    expect(
      within(editDialog).getByLabelText(/department head evaluation template/i),
    ).toBeInTheDocument()
    expect(within(editDialog).queryByText(/no templates available/i)).not.toBeInTheDocument()
    expect(
      within(editDialog).getByText(/no department head templates are currently available/i),
    ).toBeInTheDocument()
  })

  it('shows discard confirmation when closing a dirty edit modal', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)
    await waitFor(() =>
      expect(screen.getByText(/ay 2025 - 2026 · 1st semester/i)).toBeInTheDocument(),
    )

    await user.click(screen.getByText(/ay 2025 - 2026 · 1st semester/i))
    const detailsDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    await user.click(within(detailsDialog).getByRole('button', { name: /edit assignment/i }))

    const editDialog = await screen.findByRole('dialog', { name: /edit evaluation assignment/i })
    const startInput = within(editDialog).getByLabelText(/start date & time/i)
    const currentValue = (startInput as HTMLInputElement).value
    const nextValue = currentValue.endsWith(':30')
      ? `${currentValue.slice(0, 14)}31`
      : `${currentValue.slice(0, 14)}30`
    setInputValue(startInput, nextValue)

    await user.click(within(editDialog).getByRole('button', { name: /cancel/i }))
    const discardDialog = await screen.findByRole('dialog', { name: /discard changes\?/i })
    expect(
      within(discardDialog).getByText(/you have unsaved changes/i),
    ).toBeInTheDocument()

    await user.click(within(discardDialog).getByRole('button', { name: /continue editing/i }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /discard changes\?/i })).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('dialog', { name: /edit evaluation assignment/i })).toBeInTheDocument()
  })

  it('opens and closes audit log panel from assignment details', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)
    await waitFor(() =>
      expect(screen.getByText(/ay 2025 - 2026 · 1st semester/i)).toBeInTheDocument(),
    )

    await user.click(screen.getByText(/ay 2025 - 2026 · 1st semester/i))
    const detailsDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    await user.click(within(detailsDialog).getByRole('button', { name: /view audit log/i }))

    const auditPanel = await screen.findByRole('complementary', { name: /audit log/i })
    expect(within(auditPanel).getByText(/history for:/i)).toBeInTheDocument()
    await user.click(within(auditPanel).getByRole('button', { name: /close audit log panel/i }))

    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: /audit log/i })).not.toBeInTheDocument(),
    )
  })

  it('requires DELETE keyword before deleting assignment from details modal', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)
    await waitFor(() =>
      expect(screen.getByText(/ay 2025 - 2026 · 1st semester/i)).toBeInTheDocument(),
    )

    await user.click(screen.getByText(/ay 2025 - 2026 · 1st semester/i))
    const detailsDialog = await screen.findByRole('dialog', { name: /assignment details/i })
    await user.click(within(detailsDialog).getByRole('button', { name: /^delete assignment$/i }))

    const confirmDialog = await screen.findByRole('dialog', { name: /delete assignment\?/i })
    const confirmDeleteButton = within(confirmDialog).getByRole('button', {
      name: /^delete assignment$/i,
    })
    expect(confirmDeleteButton).toBeDisabled()

    await user.type(within(confirmDialog).getByPlaceholderText(/type delete to confirm/i), 'DELETE')
    await waitFor(() => expect(confirmDeleteButton).toBeEnabled())
    await user.click(confirmDeleteButton)

    await waitFor(() =>
      expect(screen.getByText(/no evaluation periods have been scheduled yet/i)).toBeInTheDocument(),
    )
  })

  it('shows mismatch confirmation before summary', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)

    await fillBaseForm(user)

    const dialog = await ensureAssignmentFormVisible(user)
    const studentSelect = within(dialog).getByLabelText(/student evaluators/i)
    await user.selectOptions(studentSelect, '2')
    const departmentSelect = within(dialog).getByLabelText(/department head evaluators/i)
    await user.selectOptions(departmentSelect, '2')

    await user.click(within(dialog).getByRole('button', { name: /schedule assignment/i }))

    await waitFor(() => expect(screen.getByText(/confirm template mismatch/i)).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /allow mismatch/i }))
    await waitFor(() => expect(screen.getByText(/confirm evaluation period/i)).toBeInTheDocument())
  })

  it('creates a new period after confirming the summary', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)

    await fillBaseForm(user)
    const dialog = await ensureAssignmentFormVisible(user)
    const studentSelect = within(dialog).getByLabelText(/student evaluators/i)
    await user.selectOptions(studentSelect, '1')
    await user.click(within(dialog).getByRole('button', { name: /schedule assignment/i }))

    await waitFor(() => expect(screen.getByText(/confirm evaluation period/i)).toBeInTheDocument())
    const confirmButton = screen.getByRole('button', { name: /confirm & schedule/i })
    expect(confirmButton).toBeDisabled()
    const confirmationInput = screen.getByPlaceholderText(/confirmation phrase/i)
    await user.type(confirmationInput, ' SCHEDULE ')
    await waitFor(() => expect(confirmButton).toBeEnabled())
    await user.click(confirmButton)

    await waitFor(() =>
      expect(screen.getAllByText(/AY 2025 - 2026 · 1st Semester/i)).toHaveLength(2),
    )
  })

  it('surfaces backend errors inline while keeping the dialog open', async () => {
    const user = userEvent.setup()
    server.use(
      http.post(`${API_BASE_URL}/evaluations/periods`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'PERIOD_WINDOW_INVALID',
              message: 'Evaluation windows cannot exceed 45 days.',
            },
          },
          { status: 422 },
        ),
      ),
    )
    renderWithQueryClient(<AssignmentPage />)

    await fillBaseForm(user)
    const dialog = await ensureAssignmentFormVisible(user)
    const studentSelect = within(dialog).getByLabelText(/student evaluators/i)
    await user.selectOptions(studentSelect, '1')
    await user.click(within(dialog).getByRole('button', { name: /schedule assignment/i }))

    await waitFor(() => expect(screen.getByText(/confirm evaluation period/i)).toBeInTheDocument())
    const confirmationInput = screen.getByPlaceholderText(/confirmation phrase/i)
    const confirmButton = screen.getByRole('button', { name: /confirm & schedule/i })
    await user.type(confirmationInput, 'SCHEDULE')
    await waitFor(() => expect(confirmButton).toBeEnabled())
    await user.click(confirmButton)

    const inlineError = await screen.findByRole('alert')
    expect(inlineError).toHaveTextContent(/cannot exceed 45 days/i)
    expect(screen.getByText(/confirm evaluation period/i)).toBeInTheDocument()
  })

  it('allows managing school years inline', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)

    await user.click(screen.getByRole('button', { name: /manage school year/i }))
    await waitFor(() =>
      expect(
        screen.getAllByText(/manage academic years for this university/i).length,
      ).toBeGreaterThan(0),
    )

    const statusSelect = screen.getByLabelText(/filter school years/i)
    const yearInput = screen.getByLabelText(/year start/i)
    const currentYear = new Date().getFullYear()
    const futureYear = currentYear + 3
    await user.clear(yearInput)
    await user.type(yearInput, String(futureYear))
    await user.click(screen.getByRole('button', { name: /create school year/i }))

    const managerTable = await screen.findByRole('table', { name: /school year records/i })
    const futureLabel = `AY ${futureYear} - ${futureYear + 1}`
    const futureCell = await within(managerTable).findByText(futureLabel)
    const futureRow = futureCell.closest('tr')
    expect(futureRow).not.toBeNull()
    const retireButton = within(futureRow as HTMLTableRowElement).getByRole('button', {
      name: /retire/i,
    })
    await user.click(retireButton)

    await waitFor(() => expect(statusSelect).toHaveValue('inactive'))
    const inactiveTable = await screen.findByRole('table', { name: /school year records/i })
    const activateButton = await within(inactiveTable).findByRole('button', { name: /activate/i })
    const inactiveRow = activateButton.closest('tr')
    expect(inactiveRow).not.toBeNull()
    expect(within(inactiveRow as HTMLTableRowElement).getByText(futureLabel)).toBeInTheDocument()
    await user.click(activateButton)
    await waitFor(() => expect(statusSelect).toHaveValue('active'))

    const historicalYear = currentYear - 3
    await user.clear(yearInput)
    await user.type(yearInput, String(historicalYear))
    await user.click(screen.getByRole('button', { name: /create school year/i }))
    await waitFor(() => expect(statusSelect).toHaveValue('inactive'))
    const historicalTable = await screen.findByRole('table', { name: /school year records/i })
    const historicalLabel = `AY ${historicalYear} - ${historicalYear + 1}`
    const historicalCell = await within(historicalTable).findByText(historicalLabel)
    const historicalRow = historicalCell.closest('tr')
    expect(historicalRow).not.toBeNull()
    expect(
      within(historicalRow as HTMLTableRowElement).getByText(/historical only/i),
    ).toBeInTheDocument()
    expect(
      within(historicalRow as HTMLTableRowElement).queryByRole('button', { name: /activate/i }),
    ).toBeNull()

    await user.clear(yearInput)
    await user.type(yearInput, String(futureYear))
    await user.click(screen.getByRole('button', { name: /create school year/i }))
    const feedback = await screen.findByRole('alert')
    expect(feedback).toHaveTextContent(/already exists/i)
  })

  it('does not show verbose timezone guidance copy', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)
    const dialog = await ensureAssignmentFormVisible(user)
    expect(
      within(dialog).queryByText(/times are interpreted as philippine standard time/i),
    ).not.toBeInTheDocument()
  })

  it('serializes PST-based datetimes before calling the API', async () => {
    const user = userEvent.setup()
    let receivedPayload: Record<string, unknown> | null = null
    const startInputValue = formatPstInputFromDate(new Date(Date.now() + 60 * MS_IN_DAY), 10, 0)
    const endInputValue = formatPstInputFromDate(new Date(Date.now() + 67 * MS_IN_DAY), 9, 15)
    server.use(
      http.post(`${API_BASE_URL}/evaluations/periods`, async ({ request }) => {
        receivedPayload = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(
          {
            id: 501,
            term_id: receivedPayload?.term_id ?? 4,
            term_label: 'AY 2050 - 2051 · 1st Semester',
            modality_id: receivedPayload?.modality_id ?? 2,
            modality_label: 'Face-to-Face',
            assessment_period: receivedPayload?.assessment_period ?? 'midterm',
            state: 'scheduled',
            start_at: '2050-01-05T10:00:00+08:00',
            end_at: '2050-01-12T09:15:00+08:00',
            template_assignments: [
              {
                role: 'student',
                template_id: 1,
                template_name: 'Student Faculty Evaluation',
                intended_evaluator: 'student',
                state: 'scheduled',
                warnings: [],
              },
            ],
            summary_snapshot: null,
            evaluator_counts: { students: 0, department_heads: 0 },
            usage_metrics: { pending_tasks: 0, submitted: 0 },
          },
          { status: 201 },
        )
      }),
    )

    renderWithQueryClient(<AssignmentPage />)
    await fillBaseForm(user)
    const dialog = await ensureAssignmentFormVisible(user)
    const startInput = within(dialog).getByLabelText(/start date/i)
    const startTimeInput = within(dialog).getByLabelText(/start time/i)
    const endInput = within(dialog).getByLabelText(/end date/i)
    const endTimeInput = within(dialog).getByLabelText(/end time/i)
    const [startDatePart, startTimePart] = startInputValue.split('T')
    const [endDatePart, endTimePart] = endInputValue.split('T')
    setInputValue(startInput, startDatePart)
    setInputValue(startTimeInput, startTimePart)
    setInputValue(endInput, endDatePart)
    setInputValue(endTimeInput, endTimePart)
    expect((startInput as HTMLInputElement).value).toBe(startDatePart)
    expect((startTimeInput as HTMLInputElement).value).toBe(startTimePart)
    expect((endInput as HTMLInputElement).value).toBe(endDatePart)
    expect((endTimeInput as HTMLInputElement).value).toBe(endTimePart)
    const studentSelect = within(dialog).getByLabelText(/student evaluators/i)
    await user.selectOptions(studentSelect, '1')

    const reviewButton = within(dialog).getByRole('button', { name: /schedule assignment/i })
    expect(reviewButton).toBeEnabled()
    await user.click(reviewButton)
    await waitFor(() => expect(screen.getByText(/confirm evaluation period/i)).toBeInTheDocument())
    const confirmInput = screen.getByPlaceholderText(/confirmation phrase/i)
    await user.type(confirmInput, 'SCHEDULE')
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /confirm & schedule/i })).toBeEnabled(),
    )
    await user.click(screen.getByRole('button', { name: /confirm & schedule/i }))

    await waitFor(() => expect(receivedPayload).not.toBeNull())
    const expectedStartIso = toIsoFromPstInput(startInputValue)
    const expectedEndIso = toIsoFromPstInput(endInputValue)
    expect(receivedPayload?.start_at).toBe(expectedStartIso)
    expect(receivedPayload?.end_at).toBe(expectedEndIso)
  })
})
