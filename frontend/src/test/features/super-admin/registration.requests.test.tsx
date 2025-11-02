import { http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { server } from '@/test/msw/server'
import { getTestApiBase } from '@/test/api'
import { renderWithQueryClient } from '@/test/utils'
import RequestsWorkbench from '@/features/super-admin/registration/requests-workbench'

const API_BASE = getTestApiBase()

describe('Super Admin registration requests workbench', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('allows a Super Admin to claim and approve a request', async () => {
    const user = userEvent.setup()

    const listResponse = {
      page: 1,
      pageSize: 25,
      total: 1,
      items: [
        {
          id: 1,
          universityName: 'Sample Tech 101',
          acronym: 'ST101',
          status: 'submitted',
          requestedAt: '2025-11-06T08:00:00+08:00',
          decisionAt: null,
          claimedBy: null,
        },
      ],
    }

    let detailResponse = {
      id: 1,
      status: 'submitted',
      registrant: {
        firstName: 'Jordan',
        lastName: 'Castillo',
        jobTitle: 'Director',
        email: 'jordan.castillo@sample.edu',
        phone: '+63-912-345-6789',
      },
      university: {
        name: 'Sample Tech 101',
        acronym: 'ST101',
        website: 'https://st101.edu',
        street: '123 Metro Street',
        city: 'Quezon City',
        country: 'Philippines',
        postalCode: '1100',
      },
      claim: {
        status: 'unclaimed',
        claimedBy: null,
        claimStartedAt: null,
        lastHeartbeatAt: null,
      },
      decision: {
        outcome: null,
        code: null,
        note: null,
        decidedBy: null,
        decidedAt: null,
      },
      attachments: [
        {
          id: 44,
          originalFilename: 'accreditation.pdf',
          mimeType: 'application/pdf',
          fileSize: 12500,
          downloadUrl: '/files/44',
        },
      ],
      resubmission: {
        parentRequestId: null,
        latestChildRequestId: null,
        sequence: 1,
      },
    }

    const claimSpy = vi.fn()
    const approveSpy = vi.fn()

    server.use(
      http.get(`${API_BASE}/api/v1/super-admin/requests`, () =>
        HttpResponse.json(listResponse, { status: 200 }),
      ),
      http.get(`${API_BASE}/api/v1/super-admin/requests/1`, () =>
        HttpResponse.json(detailResponse, { status: 200 }),
      ),
      http.post(`${API_BASE}/api/v1/super-admin/requests/1/claim`, async () => {
        claimSpy()
        detailResponse = {
          ...detailResponse,
          status: 'in_review',
          claim: {
            status: 'active',
            claimedBy: { id: 98, fullName: 'Alex Admin' },
            claimStartedAt: '2025-11-06T08:10:00+08:00',
            lastHeartbeatAt: '2025-11-06T08:10:00+08:00',
          },
        }
        listResponse.items[0] = {
          ...listResponse.items[0],
          status: 'in_review',
          claimedBy: { id: 98, fullName: 'Alex Admin' },
        }
        return HttpResponse.json({ claimExpiresAt: '2025-11-06T08:25:00+08:00' }, { status: 200 })
      }),
      http.post(`${API_BASE}/api/v1/super-admin/requests/1/approve`, async ({ request }) => {
        const body = (await request.json()) as { reasonCode: string; customNote?: string | null }
        approveSpy(body)
        detailResponse = {
          ...detailResponse,
          status: 'approved',
          decision: {
            outcome: 'approved',
            code: body.reasonCode,
            note: body.customNote ?? null,
            decidedBy: { id: 98, fullName: 'Alex Admin' },
            decidedAt: '2025-11-06T08:12:00+08:00',
          },
        }
        listResponse.items[0] = {
          ...listResponse.items[0],
          status: 'approved',
        }
        return HttpResponse.json(
          {
            universityId: 901,
            firstAdminUserId: 455,
            activationExpiresAt: '2025-11-07T08:12:00+08:00',
          },
          { status: 200 },
        )
      }),
    )

    renderWithQueryClient(<RequestsWorkbench />)

    const table = await screen.findByRole('table', { name: /Registration requests/i })
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(2) // header + one row

    await user.click(screen.getByRole('button', { name: /View details/i }))
    expect(await screen.findByRole('dialog', { name: /Request details/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Claim request/i }))
    await waitFor(() => expect(claimSpy).toHaveBeenCalledTimes(1))

    await user.selectOptions(
      screen.getByLabelText(/Approval reason/i),
      screen.getByRole('option', { name: /Verified documentation/i }),
    )

    await user.click(screen.getByRole('button', { name: /Approve/i }))
    await waitFor(() =>
      expect(approveSpy).toHaveBeenCalledWith({
        reasonCode: 'verified_documentation',
        customNote: null,
      }),
    )

    await screen.findByText(/Request approved successfully/i)

    await user.click(screen.getByRole('button', { name: /Close/i }))

    await user.click(screen.getByRole('button', { name: /Completed/i }))
    const completedTable = await screen.findByRole('table', { name: /Registration requests/i })
    await waitFor(() =>
      expect(within(completedTable).getByRole('cell', { name: /Approved/i })).toBeInTheDocument(),
    )
  })

  it('submits a rejection with supporting note', async () => {
    const user = userEvent.setup()

    const listResponse = {
      page: 1,
      pageSize: 25,
      total: 1,
      items: [
        {
          id: 2,
          universityName: 'Metro Arts College',
          acronym: 'MAC',
          status: 'submitted',
          requestedAt: '2025-11-06T09:00:00+08:00',
          decisionAt: null,
          claimedBy: null,
        },
      ],
    }

    let detailResponse = {
      id: 2,
      status: 'submitted',
      registrant: {
        firstName: 'Jamie',
        lastName: 'Rivera',
        jobTitle: 'Coordinator',
        email: 'jamie.rivera@metro.edu',
        phone: null,
      },
      university: {
        name: 'Metro Arts College',
        acronym: 'MAC',
        website: 'https://metro-arts.edu',
        street: '456 Art Lane',
        city: 'Makati',
        country: 'Philippines',
        postalCode: null,
      },
      claim: {
        status: 'active',
        claimedBy: { id: 77, fullName: 'Riley Reviewer' },
        claimStartedAt: '2025-11-06T09:05:00+08:00',
        lastHeartbeatAt: '2025-11-06T09:05:00+08:00',
      },
      decision: {
        outcome: null,
        code: null,
        note: null,
        decidedBy: null,
        decidedAt: null,
      },
      attachments: [],
      resubmission: {
        parentRequestId: null,
        latestChildRequestId: null,
        sequence: 1,
      },
    }

    const rejectSpy = vi.fn()

    server.use(
      http.get(`${API_BASE}/api/v1/super-admin/requests`, () =>
        HttpResponse.json(listResponse, { status: 200 }),
      ),
      http.get(`${API_BASE}/api/v1/super-admin/requests/2`, () =>
        HttpResponse.json(detailResponse, { status: 200 }),
      ),
      http.post(`${API_BASE}/api/v1/super-admin/requests/2/reject`, async ({ request }) => {
        const body = (await request.json()) as { reasonCode: string; customNote?: string | null }
        rejectSpy(body)
        detailResponse = {
          ...detailResponse,
          status: 'rejected',
          decision: {
            outcome: 'rejected',
            code: body.reasonCode,
            note: body.customNote ?? null,
            decidedBy: { id: 77, fullName: 'Riley Reviewer' },
            decidedAt: '2025-11-06T09:15:00+08:00',
          },
          claim: {
            status: 'unclaimed',
            claimedBy: null,
            claimStartedAt: null,
            lastHeartbeatAt: null,
          },
        }
        listResponse.items[0] = {
          ...listResponse.items[0],
          status: 'rejected',
        }
        return HttpResponse.json({ status: 'rejected' }, { status: 200 })
      }),
    )

    renderWithQueryClient(<RequestsWorkbench />)

    await user.click(await screen.findByRole('button', { name: /View details/i }))
    expect(await screen.findByRole('dialog', { name: /Request details/i })).toBeInTheDocument()

    await user.selectOptions(
      screen.getByLabelText(/Rejection reason/i),
      screen.getByRole('option', { name: /Insufficient documentation/i }),
    )
    await user.type(
      screen.getByLabelText(/Additional notes/i, { selector: '#rejection-note' }),
      'Please submit government ID proof.',
    )
    await user.click(screen.getByRole('button', { name: /Reject/i }))

    await waitFor(() =>
      expect(rejectSpy).toHaveBeenCalledWith({
        reasonCode: 'insufficient_documentation',
        customNote: 'Please submit government ID proof.',
      }),
    )

    await screen.findByText(/Request rejected/i)

    await user.click(screen.getByRole('button', { name: /Close/i }))

    await user.click(screen.getByRole('button', { name: /Completed/i }))
    const completedTable = await screen.findByRole('table', { name: /Registration requests/i })
    await waitFor(() =>
      expect(within(completedTable).getByRole('cell', { name: /Rejected/i })).toBeInTheDocument(),
    )
  })
})
