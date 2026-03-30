import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import {
  ACCESS_CODES_URL,
  AccessCodesPage,
  chooseStatusFilter,
  createDeferred,
  http,
  HttpResponse,
  openFirstAccessCodeDetails,
  renderWithQueryClient,
  selectOptionByLabel,
  server,
} from './access-codes-management.helpers'

describe('AccessCodesPage table and refresh behavior', { timeout: 90000 }, () => {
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
})
