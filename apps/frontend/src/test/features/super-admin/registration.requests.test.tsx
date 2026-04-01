import { http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { server } from '@/test/msw/server'
import { getTestApiBase } from '@/test/api'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'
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
    expect(
      await screen.findByRole('dialog', { name: /University Registration Review/i }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Claim request/i }))
    await waitFor(() => expect(claimSpy).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Claim request/i })).not.toBeInTheDocument(),
    )

    await user.click(screen.getByRole('button', { name: /Approve Registration/i }))
    await selectOptionByLabel(user, /Primary reason for decision/i, /Verified documentation/i)

    await user.click(screen.getByRole('button', { name: /Finalize & Submit Review/i }))
    await waitFor(() =>
      expect(approveSpy).toHaveBeenCalledWith({
        reasonCode: 'verified_documentation',
        customNote: null,
      }),
    )

    await screen.findByText(/Registration Approved Successfully/i)

    await user.click(screen.getByRole('button', { name: /Go to University Directory/i }))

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
    expect(
      await screen.findByRole('dialog', { name: /University Registration Review/i }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Reject Application/i }))
    await selectOptionByLabel(user, /Primary reason for decision/i, /Insufficient documentation/i)
    await user.type(
      screen.getByLabelText(/Internal Feedback/i, { selector: '#rejection-note' }),
      'Please submit government ID proof.',
    )
    await user.click(screen.getByRole('button', { name: /Finalize & Submit Review/i }))

    await waitFor(() =>
      expect(rejectSpy).toHaveBeenCalledWith({
        reasonCode: 'insufficient_documentation',
        customNote: 'Please submit government ID proof.',
      }),
    )

    await screen.findByText(/Application Rejected/i)

    await user.click(screen.getByRole('button', { name: /Return to Registration Queue/i }))

    await user.click(screen.getByRole('button', { name: /Completed/i }))
    const completedTable = await screen.findByRole('table', { name: /Registration requests/i })
    await waitFor(() =>
      expect(within(completedTable).getByRole('cell', { name: /Rejected/i })).toBeInTheDocument(),
    )
  })

  it('requires a note before approving with the Other reason', async () => {
    const user = userEvent.setup()

    const listResponse = {
      page: 1,
      pageSize: 25,
      total: 1,
      items: [
        {
          id: 3,
          universityName: 'Harbor STEM',
          acronym: 'HSTEM',
          status: 'submitted',
          requestedAt: '2025-11-06T10:00:00+08:00',
          decisionAt: null,
          claimedBy: null,
        },
      ],
    }

    let detailResponse = {
      id: 3,
      status: 'submitted',
      registrant: {
        firstName: 'Miles',
        lastName: 'Lopez',
        jobTitle: 'Registrar',
        email: 'miles.lopez@harbor.edu',
        phone: null,
      },
      university: {
        name: 'Harbor STEM',
        acronym: 'HSTEM',
        website: 'https://harborstem.edu',
        street: '789 Science Ave',
        city: 'Pasig',
        country: 'Philippines',
        postalCode: '1600',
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
      attachments: [],
      resubmission: {
        parentRequestId: null,
        latestChildRequestId: null,
        sequence: 1,
      },
    }

    const approveSpy = vi.fn()

    server.use(
      http.get(`${API_BASE}/api/v1/super-admin/requests`, () =>
        HttpResponse.json(listResponse, { status: 200 }),
      ),
      http.get(`${API_BASE}/api/v1/super-admin/requests/3`, () =>
        HttpResponse.json(detailResponse, { status: 200 }),
      ),
      http.post(`${API_BASE}/api/v1/super-admin/requests/3/claim`, async () => {
        detailResponse = {
          ...detailResponse,
          status: 'in_review',
          claim: {
            status: 'active',
            claimedBy: { id: 55, fullName: 'Jamie Reviewer' },
            claimStartedAt: '2025-11-06T10:05:00+08:00',
            lastHeartbeatAt: '2025-11-06T10:05:00+08:00',
          },
        }
        listResponse.items[0] = {
          ...listResponse.items[0],
          status: 'in_review',
          claimedBy: { id: 55, fullName: 'Jamie Reviewer' },
        }
        return HttpResponse.json({ claimExpiresAt: '2025-11-06T10:20:00+08:00' }, { status: 200 })
      }),
      http.post(`${API_BASE}/api/v1/super-admin/requests/3/approve`, async ({ request }) => {
        const body = (await request.json()) as { reasonCode: string; customNote?: string | null }
        approveSpy(body)
        detailResponse = {
          ...detailResponse,
          status: 'approved',
          decision: {
            outcome: 'approved',
            code: body.reasonCode,
            note: body.customNote ?? null,
            decidedBy: { id: 55, fullName: 'Jamie Reviewer' },
            decidedAt: '2025-11-06T10:15:00+08:00',
          },
        }
        listResponse.items[0] = {
          ...listResponse.items[0],
          status: 'approved',
        }
        return HttpResponse.json(
          {
            universityId: 910,
            firstAdminUserId: 480,
            activationExpiresAt: '2025-11-07T10:15:00+08:00',
          },
          { status: 200 },
        )
      }),
    )

    renderWithQueryClient(<RequestsWorkbench />)

    await user.click(await screen.findByRole('button', { name: /View details/i }))
    await user.click(screen.getByRole('button', { name: /Claim request/i }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Claim request/i })).not.toBeInTheDocument(),
    )

    await user.click(screen.getByRole('button', { name: /Approve Registration/i }))
    await selectOptionByLabel(user, /Primary reason for decision/i, /Other \(document in note\)/i)

    const approvalNotes = await screen.findByLabelText(/Additional Audit Notes/i)
    const approveButton = screen.getByRole('button', { name: /Finalize & Submit Review/i })

    expect(approveButton).toBeDisabled()

    await user.type(approvalNotes, 'Manual verification recorded via registrar hotline.')

    expect(approveButton).toBeEnabled()

    await user.click(approveButton)

    await waitFor(() =>
      expect(approveSpy).toHaveBeenCalledWith({
        reasonCode: 'other',
        customNote: 'Manual verification recorded via registrar hotline.',
      }),
    )

    await screen.findByText(/Registration Approved Successfully/i)
  })

  it('requires a note before rejecting with the Other reason', async () => {
    const user = userEvent.setup()

    const listResponse = {
      page: 1,
      pageSize: 25,
      total: 1,
      items: [
        {
          id: 4,
          universityName: 'Riverside Liberal Arts',
          acronym: 'RLA',
          status: 'submitted',
          requestedAt: '2025-11-06T11:00:00+08:00',
          decisionAt: null,
          claimedBy: null,
        },
      ],
    }

    let detailResponse = {
      id: 4,
      status: 'submitted',
      registrant: {
        firstName: 'Dana',
        lastName: 'Soriano',
        jobTitle: 'Dean',
        email: 'dana.soriano@rla.edu',
        phone: null,
      },
      university: {
        name: 'Riverside Liberal Arts',
        acronym: 'RLA',
        website: 'https://rla.edu',
        street: '123 Riverside',
        city: 'Cebu City',
        country: 'Philippines',
        postalCode: '6000',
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
      http.get(`${API_BASE}/api/v1/super-admin/requests/4`, () =>
        HttpResponse.json(detailResponse, { status: 200 }),
      ),
      http.post(`${API_BASE}/api/v1/super-admin/requests/4/claim`, async () => {
        detailResponse = {
          ...detailResponse,
          status: 'in_review',
          claim: {
            status: 'active',
            claimedBy: { id: 92, fullName: 'Morgan Reviewer' },
            claimStartedAt: '2025-11-06T11:05:00+08:00',
            lastHeartbeatAt: '2025-11-06T11:05:00+08:00',
          },
        }
        listResponse.items[0] = {
          ...listResponse.items[0],
          status: 'in_review',
          claimedBy: { id: 92, fullName: 'Morgan Reviewer' },
        }
        return HttpResponse.json({ claimExpiresAt: '2025-11-06T11:20:00+08:00' }, { status: 200 })
      }),
      http.post(`${API_BASE}/api/v1/super-admin/requests/4/reject`, async ({ request }) => {
        const body = (await request.json()) as { reasonCode: string; customNote?: string | null }
        rejectSpy(body)
        detailResponse = {
          ...detailResponse,
          status: 'rejected',
          decision: {
            outcome: 'rejected',
            code: body.reasonCode,
            note: body.customNote ?? null,
            decidedBy: { id: 92, fullName: 'Morgan Reviewer' },
            decidedAt: '2025-11-06T11:15:00+08:00',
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
    await user.click(screen.getByRole('button', { name: /Claim request/i }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Claim request/i })).not.toBeInTheDocument(),
    )

    await user.click(screen.getByRole('button', { name: /Reject Application/i }))
    await selectOptionByLabel(user, /Primary reason for decision/i, /Other \(document in note\)/i)

    const rejectionNotes = await screen.findByLabelText(/Internal Feedback/i)
    const rejectButton = screen.getByRole('button', { name: /Finalize & Submit Review/i })

    expect(rejectButton).toBeDisabled()

    await user.type(rejectionNotes, 'Out of supported institution scope.')

    expect(rejectButton).toBeEnabled()

    await user.click(rejectButton)

    await waitFor(() =>
      expect(rejectSpy).toHaveBeenCalledWith({
        reasonCode: 'other',
        customNote: 'Out of supported institution scope.',
      }),
    )

    await screen.findByText(/Application Rejected/i)
  })

  it('shows an inline error when approval fails due to duplicate email', async () => {
    const user = userEvent.setup()

    const listResponse = {
      page: 1,
      pageSize: 25,
      total: 1,
      items: [
        {
          id: 5,
          universityName: 'Duplicate Email University',
          acronym: 'DEU',
          status: 'submitted',
          requestedAt: '2025-11-06T11:30:00+08:00',
          decisionAt: null,
          claimedBy: null,
        },
      ],
    }

    const detailResponse = {
      id: 5,
      status: 'in_review',
      registrant: {
        firstName: 'Harley',
        lastName: 'Lopez',
        jobTitle: 'Registrar',
        email: 'harley@example.edu',
        phone: null,
      },
      university: {
        name: 'Duplicate Email University',
        acronym: 'DEU',
        website: 'https://dup-email.edu',
        street: '98 Coastal Road',
        city: 'Pasay',
        country: 'Philippines',
        postalCode: '1300',
      },
      claim: {
        status: 'active',
        claimedBy: { id: 12, fullName: 'Morgan Review' },
        claimStartedAt: '2025-11-06T11:35:00+08:00',
        lastHeartbeatAt: '2025-11-06T11:35:00+08:00',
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

    server.use(
      http.get(`${API_BASE}/api/v1/super-admin/requests`, () =>
        HttpResponse.json(listResponse, { status: 200 }),
      ),
      http.get(`${API_BASE}/api/v1/super-admin/requests/5`, () =>
        HttpResponse.json(detailResponse, { status: 200 }),
      ),
      http.post(`${API_BASE}/api/v1/super-admin/requests/5/approve`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'REGISTRANT_EMAIL_IN_USE',
              message:
                'An account already exists with this registrant email. Use a different email or invite them via Users.',
            },
          },
          { status: 409 },
        ),
      ),
    )

    renderWithQueryClient(<RequestsWorkbench />)

    await user.click(await screen.findByRole('button', { name: /View details/i }))

    await user.click(screen.getByRole('button', { name: /Approve Registration/i }))
    await selectOptionByLabel(user, /Primary reason for decision/i, /Verified documentation/i)

    await user.click(screen.getByRole('button', { name: /Finalize & Submit Review/i }))

    await screen.findByRole('alert')
    expect(
      screen.getByText(
        /An account already exists with this registrant email. Ask them to use a different email or invite them via Users./i,
      ),
    ).toBeInTheDocument()
  })
})
