import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const toastError = vi.fn()
const toastSuccess = vi.fn()

vi.mock('sonner', () => ({
  toast: {
    error: (...args: unknown[]) => toastError(...args),
    success: (...args: unknown[]) => toastSuccess(...args),
  },
}))

import AccessCodesPage from '@/features/university-admin/registration/access-codes/AccessCodesPage'
import { getTestApiBase } from '@/test/api'
import { createDeferred } from '@/test/deferred'
import { server } from '@/test/msw/server'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

const API_BASE_URL = getTestApiBase()
const ACCESS_CODES_URL = `${API_BASE_URL}/api/v1/university-admin/registration/access-codes`

function dateMatcher(value: Date): RegExp {
  const month = value.toLocaleDateString('en-US', { month: 'long' })
  const escapedMonth = month.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const day = String(value.getDate())
  const year = String(value.getFullYear())
  return new RegExp(`\\b${escapedMonth}\\s+${day}(?:st|nd|rd|th)?,\\s+${year}\\b`, 'i')
}

function shiftDateByDays(value: Date, days: number): Date {
  const next = new Date(value)
  next.setDate(next.getDate() + days)
  return next
}

async function openGenerateForm(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await screen.findByRole('button', { name: 'Generate Access Code' })
  await user.click(screen.getByRole('button', { name: 'Generate Access Code' }))
}

async function selectGenerateExpiryDate(
  user: ReturnType<typeof userEvent.setup>,
  value: Date,
): Promise<HTMLElement> {
  const expiryTrigger = await screen.findByLabelText('Generate expiry date')
  await user.click(expiryTrigger)
  await user.click(await screen.findByRole('button', { name: dateMatcher(value) }))
  return expiryTrigger
}

async function chooseStatusFilter(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
): Promise<void> {
  await user.click(screen.getByRole('button', { name: /filter by status/i }))
  await user.click(await screen.findByRole('menuitem', { name: new RegExp(`^${label}$`, 'i') }))
}

async function getAccessCodeDetailButtons() {
  const table = await screen.findByRole('table', undefined, { timeout: 5000 })
  return within(table).getAllByRole('button', { name: /view details for/i })
}

async function openFirstAccessCodeDetails(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  const [detailButton] = await getAccessCodeDetailButtons()
  await user.click(detailButton)
  await screen.findByText('Access Code Details')
}

function trackPreviewDiscard() {
  const previewDiscarded = createDeferred<void>()
  server.use(
    http.delete(`${ACCESS_CODES_URL}/preview/:reservationId`, () => {
      previewDiscarded.resolve()
      return HttpResponse.text('', { status: 204 })
    }),
  )
  return previewDiscarded
}

async function exitGenerateFlowFromReview(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('button', { name: 'Back' }))
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await screen.findByRole('button', { name: 'Generate Access Code' })
}

describe('AccessCodesPage', { timeout: 90000 }, () => {
  it('keeps the page title, primary action, and visible KPI toggle in the same header band', async () => {
    renderWithQueryClient(<AccessCodesPage />)

    const heading = await screen.findByRole('heading', { name: /access codes/i }, { timeout: 5000 })
    const header = heading.closest('header')

    expect(header).not.toBeNull()
    expect(
      within(header as HTMLElement).getByRole('button', { name: 'Generate Access Code' }),
    ).toBeInTheDocument()
    expect(
      within(header as HTMLElement).getByRole('button', { name: /hide kpis/i }),
    ).toBeInTheDocument()
  })

  it('keeps dropdown filters consistent by closing after selection', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await user.click(screen.getByRole('button', { name: 'All Roles' }))
    expect(await screen.findByRole('menuitem', { name: 'Faculty' })).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Faculty' }))

    await waitFor(() => {
      expect(screen.queryByRole('menuitem', { name: 'Faculty' })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Faculty' })).toBeInTheDocument()
  })

  it('shows inline guidance and blocks progression when usage limit is 0', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)

    const usageInput = await screen.findByLabelText('Generate usage limit')
    await user.clear(usageInput)
    await user.type(usageInput, '0')

    expect(screen.getByLabelText('Generate usage limit')).toHaveValue('0')
    expect(
      await screen.findByText(
        'Usage limit must be at least 1. To make a code unusable, revoke it after creation.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
  })

  it('disables selecting today in the generation expiry date picker', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)

    const expiryTrigger = await screen.findByLabelText('Generate expiry date')
    await user.click(expiryTrigger)

    const todayOption = await screen.findByRole('button', { name: dateMatcher(new Date()) })
    expect(todayOption).toBeDisabled()
    expect(todayOption).not.toHaveAttribute('data-selected-single', 'true')

    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + 2)

    const futureOption = await screen.findByRole('button', { name: dateMatcher(futureDate) })
    await user.click(futureOption)
    expect(expiryTrigger).toHaveTextContent(
      futureDate.toLocaleDateString('en-US', {
        month: 'numeric',
        day: 'numeric',
        year: 'numeric',
      }),
    )

    await user.click(expiryTrigger)
    const reopenedTodayOption = await screen.findByRole('button', { name: dateMatcher(new Date()) })
    const reopenedFutureOption = await screen.findByRole('button', {
      name: dateMatcher(futureDate),
    })
    expect(reopenedTodayOption).not.toHaveAttribute('data-selected-single', 'true')
    expect(reopenedFutureOption).toHaveAttribute('data-selected-single', 'true')
  })

  it('starts generation with no default role or expiry choice and blocks progression until both are explicit', async () => {
    const user = userEvent.setup()
    const previewDiscarded = trackPreviewDiscard()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)

    expect(screen.getByText('UCLM-ROLE-XXXXXXXX')).toBeInTheDocument()
    expect(screen.getByText('Use without a limit.')).toBeInTheDocument()
    expect(screen.getByText('Keep this code valid without an end date.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go to Configure step' })).toHaveAttribute(
      'aria-current',
      'step',
    )
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    expect(screen.queryByText('System-generated only')).not.toBeInTheDocument()
    expect(
      screen.queryByText('If you need to disable a code later, revoke it from the details panel.'),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Student' }))
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()

    const expirySwitches = screen.getAllByRole('switch')
    await user.click(expirySwitches[1] as HTMLElement)
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('Review Configuration')).toBeInTheDocument()
    expect(screen.getByText('No expiry')).toBeInTheDocument()

    await exitGenerateFlowFromReview(user)
    await previewDiscarded.promise
  })

  it('removes quick-add presets from generation expiry and still allows picker selection', async () => {
    const user = userEvent.setup()
    const previewDiscarded = trackPreviewDiscard()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)

    expect(screen.queryByRole('button', { name: '+7 days' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+30 days' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+90 days' })).not.toBeInTheDocument()

    const selectedDate = shiftDateByDays(new Date(), 1)
    const expiryTrigger = await selectGenerateExpiryDate(user, selectedDate)
    await user.click(screen.getByRole('button', { name: 'Student' }))

    expect(expiryTrigger).toHaveTextContent(selectedDate.toLocaleDateString('en-US'))

    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('Review Configuration')).toBeInTheDocument()

    await exitGenerateFlowFromReview(user)
    await previewDiscarded.promise
  })

  it('uses clickable step navigation without allowing invalid skip-ahead', async () => {
    const user = userEvent.setup()
    const previewDiscarded = trackPreviewDiscard()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)

    const usageInput = await screen.findByLabelText('Generate usage limit')
    await user.clear(usageInput)
    await user.type(usageInput, '0')
    await user.click(screen.getByRole('button', { name: 'Go to Review step' }))
    expect(screen.getByText('Configuration Details')).toBeInTheDocument()
    expect(screen.queryByText('Review Configuration')).not.toBeInTheDocument()

    await user.clear(usageInput)
    await user.type(usageInput, '3')
    await user.click(screen.getByRole('button', { name: 'Student' }))
    await selectGenerateExpiryDate(user, shiftDateByDays(new Date(), 2))
    await user.click(screen.getByRole('button', { name: 'Go to Review step' }))
    expect(await screen.findByText('Review Configuration')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go to Review step' })).toHaveAttribute(
      'aria-current',
      'step',
    )

    await exitGenerateFlowFromReview(user)
    await previewDiscarded.promise
  })

  it('shows review code by default and supports hide/reveal toggle', async () => {
    const user = userEvent.setup()
    const previewDiscarded = trackPreviewDiscard()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)
    await user.click(screen.getByRole('button', { name: 'Student' }))
    await selectGenerateExpiryDate(user, shiftDateByDays(new Date(), 2))
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByText('Review Configuration')).toBeInTheDocument()
    expect(screen.getByText(/^UCLM-STU-[A-Z0-9]{8}$/)).toBeInTheDocument()
    expect(screen.queryByText('••••-•••-••••••••')).not.toBeInTheDocument()
    expect(
      screen.queryByText(
        /This reserved code is shown now and is saved only when you click Generate Code\./i,
      ),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hide preview code' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Hide preview code' }))
    expect(screen.getByText('••••-•••-••••••••')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Reveal preview code' }))
    expect(screen.getByText(/^UCLM-STU-[A-Z0-9]{8}$/)).toBeInTheDocument()

    await exitGenerateFlowFromReview(user)
    await previewDiscarded.promise
  })

  it('stores the same reserved code shown in review after confirmation', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)
    await user.click(screen.getByRole('button', { name: 'Student' }))
    await selectGenerateExpiryDate(user, shiftDateByDays(new Date(), 2))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByText('Review Configuration')

    const previewCodeNode = screen.getByText(/^UCLM-STU-[A-Z0-9]{8}$/)
    const previewCode = previewCodeNode.textContent
    expect(previewCode).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Generate Code' }))
    expect(await screen.findByText('Code Successfully Generated')).toBeInTheDocument()
    expect(screen.getByText(previewCode as string)).toBeInTheDocument()
  })

  it('shows Archived as the status for archived codes', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await chooseStatusFilter(user, 'Archived')

    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (1 total)')).toBeInTheDocument()
    })

    const table = screen.getByRole('table')
    expect(within(table).getByText('Archived')).toBeInTheDocument()
  })

  it('persists hide/unhide KPI preference through admin_group_state', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    let adminGroupState: Record<string, unknown> | null = null
    const preferencePayloads: Record<string, unknown>[] = []

    server.use(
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

    const firstRender = renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('heading', { name: /access codes/i }, { timeout: 5000 })
    await user.click(screen.getByRole('button', { name: /hide kpis/i }))

    await waitFor(() => expect(preferencePayloads).toHaveLength(1))
    const firstAdminGroupState = preferencePayloads[0].admin_group_state as Record<string, unknown>
    const firstKpiSection = firstAdminGroupState.registration_management as Record<string, unknown>
    expect(firstKpiSection.kpis_hidden).toBe(true)
    expect(screen.getByText(/kpis hidden/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /hide kpis/i })).not.toBeInTheDocument()

    firstRender.unmount()

    renderWithQueryClient(<AccessCodesPage />)
    await screen.findByText(/kpis hidden/i, undefined, { timeout: 5000 })
    await user.click(screen.getByRole('button', { name: /show kpis/i }))

    await waitFor(() => expect(preferencePayloads).toHaveLength(2))
    const secondAdminGroupState = preferencePayloads[1].admin_group_state as Record<string, unknown>
    const secondKpiSection = secondAdminGroupState.registration_management as Record<
      string,
      unknown
    >
    expect(secondKpiSection.kpis_hidden).toBe(false)
    expect(screen.getByText('Active Codes')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /hide kpis/i })).toBeInTheDocument()
  })

  it('applies status filtering when a KPI card is clicked', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await chooseStatusFilter(user, 'Used')
    await waitFor(() => {
      const table = screen.getByRole('table')
      expect(screen.getByText('Page 1 of 1 (1 total)')).toBeInTheDocument()
      expect(within(table).getByText('Used')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Filter by active codes' }))

    await waitFor(() => {
      const table = screen.getByRole('table')
      expect(screen.getByText('Page 1 of 1 (1 total)')).toBeInTheDocument()
      expect(within(table).getByText('Active')).toBeInTheDocument()
      expect(within(table).queryByText('Used')).not.toBeInTheDocument()
    })
  })

  it('paginates access-code table with shared controls', async () => {
    server.use(
      http.get(ACCESS_CODES_URL, ({ request }) => {
        const url = new URL(request.url)
        const page = Math.max(1, Number(url.searchParams.get('page') ?? '1'))
        const pageSize = Math.max(1, Number(url.searchParams.get('pageSize') ?? '25'))

        const records = Array.from({ length: 26 }, (_, index) => {
          const id = index + 1
          return {
            id,
            code: `UCLM-STU-${String(id).padStart(8, '0')}`,
            role: 'student',
            status: 'active',
            usesCurrent: 0,
            usesLimit: 5,
            expiresAt: '2030-01-01T00:00:00Z',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-02T00:00:00Z',
            archivedAt: null,
            restoreUntil: null,
            version: 1,
          }
        })
        const offset = (page - 1) * pageSize
        const pageRecords = records.slice(offset, offset + pageSize)
        const totalPages = Math.ceil(records.length / pageSize)

        return HttpResponse.json(
          {
            summary: {
              totalGenerated: records.length,
              active: records.length,
              used: 0,
              expired: 0,
              revoked: 0,
            },
            data: pageRecords,
            pagination: {
              page,
              pageSize,
              totalItems: records.length,
              totalPages,
            },
          },
          { status: 200 },
        )
      }),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    expect(await screen.findByText('Page 1 of 6 (26 total)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Go to first page' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go to last page' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Go to next page' }))
    expect(await screen.findByText('Page 2 of 6 (26 total)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go to first page' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Go to last page' }))
    expect(await screen.findByText('Page 6 of 6 (26 total)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Go to last page' })).not.toBeInTheDocument()

    await selectOptionByLabel(user, 'Rows per page', '10')
    expect(await screen.findByText('Page 1 of 3 (26 total)')).toBeInTheDocument()
  })

  it('reveals and hides all visible access codes from the table header control', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    const table = await screen.findByRole('table')
    expect(within(table).queryByText('UCLM-STU-9A2K4M7P')).not.toBeInTheDocument()
    expect(within(table).queryByText('UCLM-FAC-H8N4J2Q1')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Reveal all visible access codes' }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Reveal all visible access codes' }))

    expect(within(table).getByText('UCLM-STU-9A2K4M7P')).toBeInTheDocument()
    expect(within(table).getByText('UCLM-FAC-H8N4J2Q1')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Hide all visible access codes' }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Hide all visible access codes' }))

    expect(within(table).queryByText('UCLM-STU-9A2K4M7P')).not.toBeInTheDocument()
    expect(within(table).queryByText('UCLM-FAC-H8N4J2Q1')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Reveal all visible access codes' }),
    ).toBeInTheDocument()
  })

  it('keeps detail reveal state aligned with the master table reveal control', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('table')
    await user.click(screen.getByRole('button', { name: 'Reveal all visible access codes' }))
    await openFirstAccessCodeDetails(user)

    const dialog = await screen.findByRole('dialog')
    expect(screen.getAllByText('UCLM-STU-9A2K4M7P').length).toBeGreaterThan(1)
    expect(within(dialog).getByRole('button', { name: 'Hide access code' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  it('uses fixed table layout classes to avoid resize jitter on filtering', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    const table = await screen.findByRole('table')
    expect(table).toHaveClass('table-fixed')

    await user.click(screen.getByRole('button', { name: 'All Roles' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Student' }))

    const headers = screen.getAllByRole('columnheader')
    expect(headers[0]).toHaveClass('w-[5%]')
    expect(headers[1]).toHaveClass('w-[31%]')
    expect(headers[2]).toHaveClass('w-[16%]')
    expect(headers[3]).toHaveClass('w-[16%]')
    expect(headers[4]).toHaveClass('w-[14%]')
    expect(headers[5]).toHaveClass('w-[16%]')
  })

  it('limits master reveal to the currently visible filtered rows', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('table')
    await chooseStatusFilter(user, 'Used')
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (1 total)')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Reveal all visible access codes' }))
    expect(screen.getByText('UCLM-FAC-H8N4J2Q1')).toBeInTheDocument()

    await chooseStatusFilter(user, 'All statuses')

    const table = await screen.findByRole('table')
    expect(within(table).getByText('UCLM-FAC-H8N4J2Q1')).toBeInTheDocument()
    expect(within(table).queryByText('UCLM-STU-9A2K4M7P')).not.toBeInTheDocument()
    expect(within(table).queryByText('UCLM-DH-K3Q7W8XZ')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Reveal all visible access codes' }),
    ).toBeInTheDocument()
  })

  it('keeps previous table data visible while filters are refreshing', async () => {
    let requestCount = 0
    const refreshResponseGate = createDeferred<void>()
    server.use(
      http.get(ACCESS_CODES_URL, async ({ request }) => {
        requestCount += 1
        const url = new URL(request.url)
        const role = url.searchParams.get('role') ?? 'all'
        if (requestCount > 1) {
          await refreshResponseGate.promise
        }

        const isFaculty = role === 'faculty'
        const record = {
          id: isFaculty ? 22 : 11,
          code: isFaculty ? 'UCLM-FAC-00000022' : 'UCLM-STU-00000011',
          role: isFaculty ? 'faculty' : 'student',
          status: 'active',
          usesCurrent: 0,
          usesLimit: 10,
          expiresAt: '2031-01-01T00:00:00Z',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
          archivedAt: null,
          restoreUntil: null,
          version: 1,
        }

        return HttpResponse.json(
          {
            summary: {
              totalGenerated: 1,
              active: 1,
              used: 0,
              expired: 0,
              revoked: 0,
            },
            data: [record],
            pagination: {
              page: 1,
              pageSize: 5,
              totalItems: 1,
              totalPages: 1,
            },
          },
          { status: 200 },
        )
      }),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await screen.findByText('Student')

    await user.click(screen.getByRole('button', { name: 'All Roles' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Faculty' }))

    expect(screen.queryByText('Loading access codes...')).not.toBeInTheDocument()
    expect(screen.getByText('Student')).toBeInTheDocument()

    refreshResponseGate.resolve()

    await waitFor(() => {
      expect(screen.getByText('Faculty')).toBeInTheDocument()
    })
  })

  it('shows a subtle delayed updating indicator for long-running list refreshes', async () => {
    let requestCount = 0
    const refreshResponseGate = createDeferred<void>()
    server.use(
      http.get(ACCESS_CODES_URL, async ({ request }) => {
        requestCount += 1
        const url = new URL(request.url)
        const role = url.searchParams.get('role') ?? 'all'
        if (requestCount > 1) {
          await refreshResponseGate.promise
        }

        const isFaculty = role === 'faculty'
        const record = {
          id: isFaculty ? 24 : 12,
          code: isFaculty ? 'UCLM-FAC-00000024' : 'UCLM-STU-00000012',
          role: isFaculty ? 'faculty' : 'student',
          status: 'active',
          usesCurrent: 0,
          usesLimit: 10,
          expiresAt: '2031-01-01T00:00:00Z',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
          archivedAt: null,
          restoreUntil: null,
          version: 1,
        }

        return HttpResponse.json(
          {
            summary: {
              totalGenerated: 1,
              active: 1,
              used: 0,
              expired: 0,
              revoked: 0,
            },
            data: [record],
            pagination: {
              page: 1,
              pageSize: 5,
              totalItems: 1,
              totalPages: 1,
            },
          },
          { status: 200 },
        )
      }),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByText('Student')
    await user.click(screen.getByRole('button', { name: 'All Roles' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Faculty' }))

    expect(screen.queryByText('Updating...')).not.toBeInTheDocument()

    await waitFor(
      () => {
        expect(screen.getByText('Updating...')).toBeInTheDocument()
      },
      { timeout: 1500 },
    )

    refreshResponseGate.resolve()

    await waitFor(() => {
      expect(screen.getByText('Faculty')).toBeInTheDocument()
    })
  })

  it('shows FR-042 smart guidance warning copy and unlimited CTA', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await user.click(screen.getByRole('button', { name: 'Generate Access Code' }))

    const usageInput = await screen.findByLabelText('Generate usage limit')
    await user.clear(usageInput)
    await user.type(usageInput, '150')

    expect(
      await screen.findByText(
        'High usage limit. Consider switching to Unlimited if you expect many signups.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Switch to Unlimited' })).toBeInTheDocument()

    await user.clear(usageInput)
    await user.type(usageInput, '650')
    expect(
      await screen.findByText(
        'Very high usage limit. Consider switching to Unlimited to avoid frequent edits later.',
      ),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Switch to Unlimited' }))
    await waitFor(() => {
      expect(
        screen.queryByText(
          'Very high usage limit. Consider switching to Unlimited to avoid frequent edits later.',
        ),
      ).not.toBeInTheDocument()
    })
  })

  it('renders empty state when API returns no records', async () => {
    server.use(
      http.get(ACCESS_CODES_URL, () =>
        HttpResponse.json(
          {
            summary: {
              totalGenerated: 0,
              active: 0,
              used: 0,
              expired: 0,
              revoked: 0,
            },
            data: [],
            pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
          },
          { status: 200 },
        ),
      ),
    )

    renderWithQueryClient(<AccessCodesPage />)
    expect(await screen.findByText('No access codes found.')).toBeInTheDocument()
  })

  it('renders error state when list request fails', async () => {
    server.use(
      http.get(ACCESS_CODES_URL, () =>
        HttpResponse.json(
          {
            error: { code: 'TEST_ERROR', message: 'Boom' },
            requestId: 'req-test',
          },
          { status: 500 },
        ),
      ),
    )

    renderWithQueryClient(<AccessCodesPage />)
    expect(await screen.findByText('Unable to load access codes.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('opens details from the explicit action and not from the row', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    const table = await screen.findByRole('table')
    const [firstRow] = within(table).getAllByRole('row').slice(1)
    fireEvent.click(firstRow)
    expect(screen.queryByText('Access Code Details')).not.toBeInTheDocument()

    await openFirstAccessCodeDetails(user)
  })

  it('hides detail access codes by default and reveals them only on demand', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await openFirstAccessCodeDetails(user)

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('•••• •••• ••••')).toBeInTheDocument()
    expect(within(dialog).queryByText('UCLM-STU-9A2K4M7P')).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Reveal access code' }))
    expect(within(dialog).getByText('UCLM-STU-9A2K4M7P')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Hide access code' })).toBeInTheDocument()
  })

  it('shows conflict toast when edit request returns 409', async () => {
    const user = userEvent.setup()
    toastError.mockReset()

    server.use(
      http.patch(`${ACCESS_CODES_URL}/:accessCodeId`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_VERSION_CONFLICT',
              message:
                'This access code was updated by another admin. Please refresh and try again.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        ),
      ),
    )

    renderWithQueryClient(<AccessCodesPage />)

    const [detailButton] = await getAccessCodeDetailButtons()
    await user.click(detailButton)
    await screen.findByText('Access Code Details')
    await user.click(await screen.findByRole('button', { name: 'Edit Limits' }))

    const editUsageInput = await screen.findByLabelText('Edit usage limit')
    await user.clear(editUsageInput)
    await user.type(editUsageInput, '120')
    await user.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => {
      expect(toastError).toHaveBeenCalledWith(
        'This access code changed in another session. Refreshing data now.',
      )
    })
  })

  it('blocks edit submission when usage limit is set to 0', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    const [detailButton] = await getAccessCodeDetailButtons()
    await user.click(detailButton)
    await screen.findByText('Access Code Details')
    await user.click(await screen.findByRole('button', { name: 'Edit Limits' }))

    const editUsageInput = await screen.findByLabelText('Edit usage limit')
    await user.clear(editUsageInput)
    await user.type(editUsageInput, '0')

    expect(
      await screen.findByText(
        'Usage limit must be at least 1. To make a code unusable, revoke it after creation.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled()
  })

  it('opens separate modals for limits and expiry edits', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    const [detailButton] = await getAccessCodeDetailButtons()
    await user.click(detailButton)
    await screen.findByText('Access Code Details')

    expect(screen.getByRole('button', { name: 'Edit Expiry' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Extend Expiry' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit Limits' }))
    const limitsDialog = await screen.findByRole('dialog', { name: 'Edit Limits' })
    expect(within(limitsDialog).getByLabelText('Edit usage limit')).toBeInTheDocument()
    expect(within(limitsDialog).queryByLabelText('Edit expiry date')).not.toBeInTheDocument()
    await user.click(within(limitsDialog).getByRole('button', { name: 'Cancel' }))

    await user.click(screen.getByRole('button', { name: 'Edit Expiry' }))
    const expiryDialog = await screen.findByRole('dialog', { name: 'Edit Expiry' })
    expect(within(expiryDialog).getByLabelText('Edit expiry date')).toBeInTheDocument()
    expect(within(expiryDialog).queryByLabelText('Edit usage limit')).not.toBeInTheDocument()
  })

  it('disables selecting today in the expiry date picker', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    const [detailButton] = await getAccessCodeDetailButtons()
    await user.click(detailButton)
    await screen.findByText('Access Code Details')
    await user.click(screen.getByRole('button', { name: 'Edit Expiry' }))

    const expiryDialog = await screen.findByRole('dialog', { name: 'Edit Expiry' })
    const editExpiryTrigger = within(expiryDialog).getByLabelText('Edit expiry date')
    await user.click(editExpiryTrigger)

    const todayOption = await screen.findByRole('button', { name: dateMatcher(new Date()) })
    expect(todayOption).toBeDisabled()
    expect(todayOption).not.toHaveAttribute('data-selected-single', 'true')

    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + 2)

    const futureOption = await screen.findByRole('button', { name: dateMatcher(futureDate) })
    await user.click(futureOption)
    expect(editExpiryTrigger).toHaveTextContent(
      futureDate.toLocaleDateString('en-US', {
        month: 'numeric',
        day: 'numeric',
        year: 'numeric',
      }),
    )

    await user.click(editExpiryTrigger)
    const reopenedTodayOption = await screen.findByRole('button', { name: dateMatcher(new Date()) })
    const reopenedFutureOption = await screen.findByRole('button', {
      name: dateMatcher(futureDate),
    })
    expect(reopenedTodayOption).not.toHaveAttribute('data-selected-single', 'true')
    expect(reopenedFutureOption).toHaveAttribute('data-selected-single', 'true')
  })

  it('removes quick-add presets from edit expiry and still allows saving a picker selection', async () => {
    const user = userEvent.setup()
    toastSuccess.mockReset()
    renderWithQueryClient(<AccessCodesPage />)

    await openFirstAccessCodeDetails(user)
    await user.click(screen.getByRole('button', { name: 'Edit Expiry' }))

    const expiryDialog = await screen.findByRole('dialog', { name: 'Edit Expiry' })
    expect(within(expiryDialog).queryByRole('button', { name: '+7 days' })).not.toBeInTheDocument()
    expect(within(expiryDialog).queryByRole('button', { name: '+30 days' })).not.toBeInTheDocument()
    expect(within(expiryDialog).queryByRole('button', { name: '+90 days' })).not.toBeInTheDocument()

    const selectedDate = shiftDateByDays(new Date(), 2)
    const editExpiryTrigger = within(expiryDialog).getByLabelText('Edit expiry date')
    await user.click(editExpiryTrigger)
    await user.click(await screen.findByRole('button', { name: dateMatcher(selectedDate) }))

    expect(editExpiryTrigger).toHaveTextContent(selectedDate.toLocaleDateString('en-US'))

    await user.click(within(expiryDialog).getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Access code updated.')
    })
  })

  it('uses month and year dropdowns in both generate and edit expiry pickers', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await user.click(screen.getByRole('button', { name: 'Generate Access Code' }))

    await user.click(await screen.findByLabelText('Generate expiry date'))
    await waitFor(() => {
      const popoverContent = document.querySelector('[data-slot="popover-content"]')
      expect(popoverContent).toBeTruthy()
      expect(within(popoverContent as HTMLElement).getAllByRole('combobox')).toHaveLength(2)
    })
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    const [detailButton] = await getAccessCodeDetailButtons()
    await user.click(detailButton)
    await screen.findByText('Access Code Details')
    await user.click(screen.getByRole('button', { name: 'Edit Expiry' }))

    const expiryDialog = await screen.findByRole('dialog', { name: 'Edit Expiry' })
    await user.click(within(expiryDialog).getByLabelText('Edit expiry date'))
    await waitFor(() => {
      const popoverContent = document.querySelector('[data-slot="popover-content"]')
      expect(popoverContent).toBeTruthy()
      expect(within(popoverContent as HTMLElement).getAllByRole('combobox')).toHaveLength(2)
    })
  })

  it('requires archive confirmation text and warns about 7-day permanent deletion', async () => {
    const user = userEvent.setup()
    toastSuccess.mockReset()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await chooseStatusFilter(user, 'Used')
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (1 total)')).toBeInTheDocument()
    })

    await openFirstAccessCodeDetails(user)

    const detailDialog = await screen.findByRole('dialog')
    await user.click(within(detailDialog).getByRole('button', { name: 'Archive Code' }))

    const archiveDialog = await screen.findByRole('dialog', { name: 'Archive Access Code' })
    expect(archiveDialog).toBeInTheDocument()
    expect(within(archiveDialog).getByText(/archived now, not deleted/i)).toBeInTheDocument()
    expect(within(archiveDialog).getByText(/permanently deleted after 7 days/i)).toBeInTheDocument()

    const archiveInput = within(archiveDialog).getByLabelText('Archive confirmation phrase')
    const archiveButton = within(archiveDialog).getByRole('button', { name: 'Archive' })

    expect(archiveButton).toBeDisabled()
    await user.type(archiveInput, 'Archive Access')
    expect(archiveButton).toBeDisabled()

    await user.clear(archiveInput)
    await user.type(archiveInput, 'Archive Access Code')
    expect(archiveButton).toBeEnabled()

    await user.click(archiveButton)
    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Access code archived.')
    })
    expect(screen.queryByRole('button', { name: 'Reactivate Code' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Restore Code' })).not.toBeInTheDocument()
  })

  it('opens reactivation confirmation and can switch to generate-new flow', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (3 total)')).toBeInTheDocument()
    })
    const table = await screen.findByRole('table', undefined, { timeout: 5000 })
    const archivedRow = within(table)
      .getAllByRole('row')
      .find((row) => within(row).queryByText(/^Archived$/))
    expect(archivedRow).toBeTruthy()
    await user.click(
      within(archivedRow as HTMLTableRowElement).getByRole('button', { name: /view details for/i }),
    )
    await screen.findByText('Access Code Details')

    await user.click(screen.getByRole('button', { name: 'Reactivate Code' }))
    expect(
      await screen.findByRole('dialog', { name: 'Reactivate Access Code' }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Generate New Code' }))
    await waitFor(() => {
      expect(screen.getByText('Configuration Details')).toBeInTheDocument()
    })
  })

  it('reactivates archived codes after confirmation', async () => {
    const user = userEvent.setup()
    toastSuccess.mockReset()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (3 total)')).toBeInTheDocument()
    })
    const table = await screen.findByRole('table', undefined, { timeout: 5000 })
    const archivedRow = within(table)
      .getAllByRole('row')
      .find((row) => within(row).queryByText(/^Archived$/))
    expect(archivedRow).toBeTruthy()
    await user.click(
      within(archivedRow as HTMLTableRowElement).getByRole('button', { name: /view details for/i }),
    )
    await screen.findByText('Access Code Details')

    await user.click(screen.getByRole('button', { name: 'Reactivate Code' }))
    expect(
      await screen.findByRole('dialog', { name: 'Reactivate Access Code' }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Continue Reactivation' }))
    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Access code reactivated.')
    })
  })

  it('defaults to all statuses and supports bulk revoke for eligible active selections', async () => {
    const user = userEvent.setup()
    toastSuccess.mockReset()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    expect(screen.getByRole('button', { name: /filter by status/i })).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (3 total)')).toBeInTheDocument()
    })

    await user.click(screen.getByLabelText('Select all visible access codes'))
    expect(screen.getByText(/selected 3 access codes/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Bulk revoke' }))

    expect(
      await screen.findByRole('dialog', { name: 'Bulk Revoke Access Codes' }),
    ).toBeInTheDocument()
    const bulkRevokeInput = screen.getByLabelText('Bulk revoke confirmation phrase')
    const revokeSelectedButton = screen.getByRole('button', { name: 'Revoke selected' })
    expect(revokeSelectedButton).toBeDisabled()

    await user.type(bulkRevokeInput, 'Revoke Access Code')
    expect(revokeSelectedButton).toBeEnabled()
    await user.click(revokeSelectedButton)

    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Revoked 1 access code (2 skipped: not eligible).')
    })
  })

  it('archives only eligible terminal selections and skips active rows', async () => {
    const user = userEvent.setup()
    toastSuccess.mockReset()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (3 total)')).toBeInTheDocument()
    })

    await user.click(screen.getByLabelText('Select all visible access codes'))
    await user.click(screen.getByRole('button', { name: 'Bulk archive' }))

    expect(
      await screen.findByRole('dialog', { name: 'Bulk Archive Access Codes' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/2 selected access codes are not eligible and will be skipped/i),
    ).toBeInTheDocument()

    const bulkArchiveInput = screen.getByLabelText('Bulk archive confirmation phrase')
    await user.type(bulkArchiveInput, 'Archive Access Code')
    await user.click(screen.getByRole('button', { name: 'Archive selected' }))

    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Archived 1 access code (2 skipped: not eligible).')
    })
  })

  it('supports selecting filtered used codes for bulk archive', async () => {
    const user = userEvent.setup()
    toastSuccess.mockReset()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await chooseStatusFilter(user, 'Used')
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (1 total)')).toBeInTheDocument()
    })

    await user.click(screen.getByLabelText('Select all visible access codes'))
    expect(screen.getByText(/selected 1 access code/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Bulk archive' }))

    expect(
      await screen.findByRole('dialog', { name: 'Bulk Archive Access Codes' }),
    ).toBeInTheDocument()
    const bulkArchiveInput = screen.getByLabelText('Bulk archive confirmation phrase')
    const archiveSelectedButton = screen.getByRole('button', { name: 'Archive selected' })
    expect(archiveSelectedButton).toBeDisabled()

    await user.type(bulkArchiveInput, 'Archive Access Code')
    expect(archiveSelectedButton).toBeEnabled()
    await user.click(archiveSelectedButton)

    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Archived 1 access code.')
    })
  })
})
