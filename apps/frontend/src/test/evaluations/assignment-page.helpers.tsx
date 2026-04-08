/* eslint-disable react-refresh/only-export-components */

import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, vi } from 'vitest'

import { apiClient } from '@/api/client'
import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { createTestQueryClient, selectOptionByLabel, waitForRouterLocation } from '@/test/utils'

import { resetServerState, server } from '../msw/server'

export const API_BASE_URL = getTestApiBase()
export const ROUTING_STARTUP_TIMEOUT_MS = 10000
export {
  act,
  apiClient,
  createMemoryHistory,
  createTestQueryClient,
  expect,
  fireEvent,
  http,
  HttpResponse,
  render,
  screen,
  selectOptionByLabel,
  server,
  userEvent,
  vi,
  waitFor,
  waitForRouterLocation,
  within,
}
export { resetServerState }

export function buildAssignmentSummary(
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

export function expectKpiValue(
  label: string,
  value: string,
  options?: { buttonName?: RegExp },
): void {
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

export function getSearchFromHref(href: string) {
  const queryIndex = href.indexOf('?')
  if (queryIndex === -1) return {}
  const params = new URLSearchParams(href.slice(queryIndex + 1))
  const result: Record<string, string> = {}
  params.forEach((value, key) => {
    result[key] = normalizeSearchValue(value)
  })
  return result
}

export function mockUniversityAdminSession() {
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

export function renderAssignmentRoute(entry: string) {
  const queryClient = createTestQueryClient()
  const history = createMemoryHistory({ initialEntries: [entry] })
  const router = createAppRouter(queryClient, { history })

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return { queryClient, router }
}

export async function waitForAssignmentPageReady(router?: { load: () => Promise<void> }) {
  if (router) {
    await act(async () => {
      await router.load()
    })
  }
  return await screen.findByRole(
    'heading',
    { name: /evaluation assignment/i },
    { timeout: ROUTING_STARTUP_TIMEOUT_MS },
  )
}

export function setupAssignmentPageSuite() {
  beforeEach(() => {
    resetServerState()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    resetServerState()
  })
}

export async function fillAcademicSlice(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
) {
  await selectOptionByLabel(user, /^School year$/i, /AY 2027 - 2028/i, dialog)
  await selectOptionByLabel(user, /^Semester$/i, /1st Semester/i, dialog)
  await selectOptionByLabel(user, /^Modality$/i, /Face-to-Face/i, dialog)
}

export async function pickComposerDate(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
  label: RegExp,
  value: string,
) {
  const [year, month, day] = value.split('-').map((segment) => Number(segment))
  const monthLabel = new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'short' })

  const { calendar, calendarSurface } = await openComposerCalendar(dialog, user, label)

  const yearTrigger = within(calendarSurface).getByRole('combobox', { name: 'Choose the Year' })
  await user.click(yearTrigger)
  let listbox = await screen.findByRole('listbox')
  await user.click(within(listbox).getByRole('option', { name: new RegExp(`^${year}$`) }))

  const monthTrigger = within(calendarSurface).getByRole('combobox', {
    name: 'Choose the Month',
  })
  await user.click(monthTrigger)
  listbox = await screen.findByRole('listbox')
  await user.click(
    within(listbox).getByRole('option', { name: new RegExp(`^${monthLabel}$`, 'i') }),
  )

  const dayButton = calendar.querySelector(`button[data-day="${month}/${day}/${year}"]`)
  expect(dayButton).not.toBeNull()
  await user.click(dayButton as HTMLElement)
}

export async function openComposerCalendar(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
  label: RegExp,
) {
  await user.click(within(dialog).getByLabelText(label))

  const calendarRoot = document.querySelector('[data-slot="calendar"]')
  expect(calendarRoot).not.toBeNull()
  const calendar = calendarRoot as HTMLElement
  const calendarSurface = calendar.closest('[data-slot="popover-content"]')
  expect(calendarSurface).not.toBeNull()

  return {
    calendar,
    calendarSurface: calendarSurface as HTMLElement,
  }
}

export async function fillScheduleWindow(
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

export async function openSelectOptions(
  user: ReturnType<typeof userEvent.setup>,
  label: string | RegExp,
  container?: HTMLElement,
) {
  const scope = container ? within(container) : screen
  await user.click(scope.getByRole('combobox', { name: label }))
  return await screen.findByRole('listbox')
}

export async function getAssignmentDetailButtons() {
  const table = await screen.findByRole('table', { name: /evaluation assignments/i })
  return within(table).getAllByRole('button', { name: /view details for/i })
}
