import { http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { RegistrationDetail, RegistrationListItem } from '@/api/admin/registration'
import RequestsWorkbench from '@/features/super-admin/registration/requests-workbench'
import { getTestApiBase } from '@/test/api'
import { server } from '@/test/msw/server'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

const API_BASE = getTestApiBase()

function buildListItem(overrides: Partial<RegistrationListItem>): RegistrationListItem {
  return {
    id: overrides.id ?? 1,
    universityName: overrides.universityName ?? 'Sample University',
    acronym: overrides.acronym ?? 'SU',
    status: overrides.status ?? 'submitted',
    requestedAt: overrides.requestedAt ?? '2025-11-06T08:00:00+08:00',
    decisionAt: overrides.decisionAt ?? null,
    claimedBy: overrides.claimedBy ?? null,
  }
}

function buildDetail(overrides: Partial<RegistrationDetail>): RegistrationDetail {
  return {
    id: overrides.id ?? 1,
    status: overrides.status ?? 'submitted',
    registrant: {
      firstName: overrides.registrant?.firstName ?? 'Jordan',
      lastName: overrides.registrant?.lastName ?? 'Castillo',
      jobTitle: overrides.registrant?.jobTitle ?? 'Director',
      email: overrides.registrant?.email ?? 'jordan.castillo@sample.edu',
      phone: overrides.registrant?.phone ?? '+63-912-345-6789',
    },
    university: {
      name: overrides.university?.name ?? 'Sample University',
      acronym: overrides.university?.acronym ?? 'SU',
      website: overrides.university?.website ?? 'https://sample.edu',
      street: overrides.university?.street ?? '123 Metro Street',
      city: overrides.university?.city ?? 'Quezon City',
      country: overrides.university?.country ?? 'Philippines',
      postalCode: overrides.university?.postalCode ?? '1100',
    },
    claim: {
      status: overrides.claim?.status ?? 'unclaimed',
      claimedBy: overrides.claim?.claimedBy ?? null,
      claimStartedAt: overrides.claim?.claimStartedAt ?? null,
      lastHeartbeatAt: overrides.claim?.lastHeartbeatAt ?? null,
    },
    decision: {
      outcome: overrides.decision?.outcome ?? null,
      code: overrides.decision?.code ?? null,
      note: overrides.decision?.note ?? null,
      decidedBy: overrides.decision?.decidedBy ?? null,
      decidedAt: overrides.decision?.decidedAt ?? null,
    },
    attachments: overrides.attachments ?? [],
    resubmission: {
      parentRequestId: overrides.resubmission?.parentRequestId ?? null,
      latestChildRequestId: overrides.resubmission?.latestChildRequestId ?? null,
      sequence: overrides.resubmission?.sequence ?? 1,
    },
  }
}

function createRequestHandlers(
  records: RegistrationListItem[],
  detailsById: Record<number, RegistrationDetail>,
) {
  return [
    http.get(`${API_BASE}/api/v1/super-admin/requests`, ({ request }) => {
      const url = new URL(request.url)
      const status = url.searchParams.get('status')
      const decision = url.searchParams.get('decision')
      const search = url.searchParams.get('search')?.trim().toLowerCase() ?? ''
      const page = Number(url.searchParams.get('page') ?? '1')
      const pageSize = Number(url.searchParams.get('pageSize') ?? '25')

      let filtered = [...records]

      if (status === 'submitted' || status === 'in_review') {
        filtered = filtered.filter((record) => record.status === status)
      } else if (status === 'completed') {
        filtered = filtered.filter(
          (record) => record.status === 'approved' || record.status === 'rejected',
        )
      }

      if (decision === 'approved' || decision === 'rejected') {
        filtered = filtered.filter((record) => record.status === decision)
      }

      if (search.length > 0) {
        filtered = filtered.filter((record) =>
          [record.universityName, record.acronym].some((value) =>
            value.toLowerCase().includes(search),
          ),
        )
      }

      const total = filtered.length
      const start = Math.max(0, (page - 1) * pageSize)
      const items = filtered.slice(start, start + pageSize)

      return HttpResponse.json({ page, pageSize, total, items }, { status: 200 })
    }),
    http.get(`${API_BASE}/api/v1/super-admin/requests/:requestId`, ({ params }) => {
      const requestId = Number(params.requestId)
      const detail = detailsById[requestId]

      if (!detail) {
        return HttpResponse.json(
          {
            error: {
              code: 'REQUEST_NOT_FOUND',
              message: 'Registration request not found.',
            },
          },
          { status: 404 },
        )
      }

      return HttpResponse.json(detail, { status: 200 })
    }),
  ]
}

describe('Super Admin registration requests workbench', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('allows a Super Admin to claim and approve a request', async () => {
    const user = userEvent.setup()
    const scrollIntoViewSpy = vi.spyOn(HTMLElement.prototype, 'scrollIntoView')

    const records = [
      buildListItem({
        id: 1,
        universityName: 'Sample Tech 101',
        acronym: 'ST101',
      }),
    ]

    const detailsById: Record<number, RegistrationDetail> = {
      1: buildDetail({
        id: 1,
        university: {
          name: 'Sample Tech 101',
          acronym: 'ST101',
          website: 'https://st101.edu',
          street: '123 Metro Street',
          city: 'Quezon City',
          country: 'Philippines',
          postalCode: '1100',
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
      }),
    }

    const claimSpy = vi.fn()
    const approveSpy = vi.fn()

    server.use(
      ...createRequestHandlers(records, detailsById),
      http.post(`${API_BASE}/api/v1/super-admin/requests/1/claim`, async () => {
        claimSpy()
        detailsById[1] = {
          ...detailsById[1],
          status: 'in_review',
          claim: {
            status: 'active',
            claimedBy: { id: 98, fullName: 'Alex Admin' },
            claimStartedAt: '2025-11-06T08:10:00+08:00',
            lastHeartbeatAt: '2025-11-06T08:10:00+08:00',
          },
        }
        records[0] = {
          ...records[0],
          status: 'in_review',
          claimedBy: { id: 98, fullName: 'Alex Admin' },
        }
        return HttpResponse.json({ claimExpiresAt: '2025-11-06T08:25:00+08:00' }, { status: 200 })
      }),
      http.post(`${API_BASE}/api/v1/super-admin/requests/1/approve`, async ({ request }) => {
        const body = (await request.json()) as { reasonCode: string; customNote?: string | null }
        approveSpy(body)
        detailsById[1] = {
          ...detailsById[1],
          status: 'approved',
          decision: {
            outcome: 'approved',
            code: body.reasonCode,
            note: body.customNote ?? null,
            decidedBy: { id: 98, fullName: 'Alex Admin' },
            decidedAt: '2025-11-06T08:12:00+08:00',
          },
        }
        records[0] = {
          ...records[0],
          status: 'approved',
          decisionAt: '2025-11-06T08:12:00+08:00',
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

    await screen.findByText(/Pending Requests/i)
    const table = await screen.findByRole('table', { name: /University registration requests/i })
    expect(within(table).getByText(/Sample Tech 101/i)).toBeInTheDocument()
    expect(screen.getByText('Page 1 of 1 (1 total)')).toBeInTheDocument()
    expect(screen.queryByText(/Showing .* results/i)).not.toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: /Review Sample Tech 101/i }))
    expect(
      await screen.findByRole('dialog', { name: /University Registration Review/i }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Claim request/i }))
    await waitFor(() => expect(claimSpy).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Claim request/i })).not.toBeInTheDocument(),
    )

    scrollIntoViewSpy.mockClear()
    await user.click(screen.getByRole('button', { name: /Approve Registration/i }))
    await waitFor(() => expect(scrollIntoViewSpy).toHaveBeenCalled())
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

    await selectOptionByLabel(user, /Filter by status/i, /^Approved$/i)

    const approvedTable = await screen.findByRole('table', {
      name: /University registration requests/i,
    })
    await waitFor(() => expect(within(approvedTable).getByText(/Approved/i)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /View Sample Tech 101/i })).toBeInTheDocument()
  })

  it('submits a rejection with supporting note', async () => {
    const user = userEvent.setup()

    const records = [
      buildListItem({
        id: 2,
        universityName: 'Metro Arts College',
        acronym: 'MAC',
      }),
    ]

    const detailsById: Record<number, RegistrationDetail> = {
      2: buildDetail({
        id: 2,
        university: {
          name: 'Metro Arts College',
          acronym: 'MAC',
          website: 'https://metro-arts.edu',
          street: '456 Art Lane',
          city: 'Makati',
          country: 'Philippines',
          postalCode: null,
        },
        registrant: {
          firstName: 'Jamie',
          lastName: 'Rivera',
          jobTitle: 'Coordinator',
          email: 'jamie.rivera@metro.edu',
          phone: null,
        },
        claim: {
          status: 'active',
          claimedBy: { id: 77, fullName: 'Riley Reviewer' },
          claimStartedAt: '2025-11-06T09:05:00+08:00',
          lastHeartbeatAt: '2025-11-06T09:05:00+08:00',
        },
      }),
    }

    records[0] = {
      ...records[0],
      status: 'in_review',
      claimedBy: { id: 77, fullName: 'Riley Reviewer' },
    }

    const rejectSpy = vi.fn()

    server.use(
      ...createRequestHandlers(records, detailsById),
      http.post(`${API_BASE}/api/v1/super-admin/requests/2/reject`, async ({ request }) => {
        const body = (await request.json()) as { reasonCode: string; customNote?: string | null }
        rejectSpy(body)
        detailsById[2] = {
          ...detailsById[2],
          status: 'rejected',
          claim: {
            status: 'unclaimed',
            claimedBy: null,
            claimStartedAt: null,
            lastHeartbeatAt: null,
          },
          decision: {
            outcome: 'rejected',
            code: body.reasonCode,
            note: body.customNote ?? null,
            decidedBy: { id: 77, fullName: 'Riley Reviewer' },
            decidedAt: '2025-11-06T09:15:00+08:00',
          },
        }
        records[0] = {
          ...records[0],
          status: 'rejected',
          claimedBy: null,
          decisionAt: '2025-11-06T09:15:00+08:00',
        }
        return HttpResponse.json({ status: 'rejected' }, { status: 200 })
      }),
    )

    renderWithQueryClient(<RequestsWorkbench />)

    await user.click(await screen.findByRole('button', { name: /Review Metro Arts College/i }))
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

    await selectOptionByLabel(user, /Filter by status/i, /^Rejected$/i)

    const rejectedTable = await screen.findByRole('table', {
      name: /University registration requests/i,
    })
    await waitFor(() => expect(within(rejectedTable).getByText(/Rejected/i)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /View Metro Arts College/i })).toBeInTheDocument()
  })

  it('requires a note before approving with the Other reason', async () => {
    const user = userEvent.setup()

    const records = [
      buildListItem({
        id: 3,
        universityName: 'Harbor STEM',
        acronym: 'HSTEM',
      }),
    ]

    const detailsById: Record<number, RegistrationDetail> = {
      3: buildDetail({
        id: 3,
        university: {
          name: 'Harbor STEM',
          acronym: 'HSTEM',
          website: 'https://harborstem.edu',
          street: '789 Science Ave',
          city: 'Pasig',
          country: 'Philippines',
          postalCode: '1600',
        },
        registrant: {
          firstName: 'Miles',
          lastName: 'Lopez',
          jobTitle: 'Registrar',
          email: 'miles.lopez@harbor.edu',
          phone: null,
        },
      }),
    }

    const approveSpy = vi.fn()

    server.use(
      ...createRequestHandlers(records, detailsById),
      http.post(`${API_BASE}/api/v1/super-admin/requests/3/claim`, async () => {
        detailsById[3] = {
          ...detailsById[3],
          status: 'in_review',
          claim: {
            status: 'active',
            claimedBy: { id: 55, fullName: 'Jamie Reviewer' },
            claimStartedAt: '2025-11-06T10:05:00+08:00',
            lastHeartbeatAt: '2025-11-06T10:05:00+08:00',
          },
        }
        records[0] = {
          ...records[0],
          status: 'in_review',
          claimedBy: { id: 55, fullName: 'Jamie Reviewer' },
        }
        return HttpResponse.json({ claimExpiresAt: '2025-11-06T10:20:00+08:00' }, { status: 200 })
      }),
      http.post(`${API_BASE}/api/v1/super-admin/requests/3/approve`, async ({ request }) => {
        const body = (await request.json()) as { reasonCode: string; customNote?: string | null }
        approveSpy(body)
        detailsById[3] = {
          ...detailsById[3],
          status: 'approved',
          decision: {
            outcome: 'approved',
            code: body.reasonCode,
            note: body.customNote ?? null,
            decidedBy: { id: 55, fullName: 'Jamie Reviewer' },
            decidedAt: '2025-11-06T10:15:00+08:00',
          },
        }
        records[0] = {
          ...records[0],
          status: 'approved',
          decisionAt: '2025-11-06T10:15:00+08:00',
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

    await user.click(await screen.findByRole('button', { name: /Review Harbor STEM/i }))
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

    const records = [
      buildListItem({
        id: 4,
        universityName: 'Riverside Liberal Arts',
        acronym: 'RLA',
      }),
    ]

    const detailsById: Record<number, RegistrationDetail> = {
      4: buildDetail({
        id: 4,
        university: {
          name: 'Riverside Liberal Arts',
          acronym: 'RLA',
          website: 'https://rla.edu',
          street: '123 Riverside',
          city: 'Cebu City',
          country: 'Philippines',
          postalCode: '6000',
        },
        registrant: {
          firstName: 'Dana',
          lastName: 'Soriano',
          jobTitle: 'Dean',
          email: 'dana.soriano@rla.edu',
          phone: null,
        },
      }),
    }

    const rejectSpy = vi.fn()

    server.use(
      ...createRequestHandlers(records, detailsById),
      http.post(`${API_BASE}/api/v1/super-admin/requests/4/claim`, async () => {
        detailsById[4] = {
          ...detailsById[4],
          status: 'in_review',
          claim: {
            status: 'active',
            claimedBy: { id: 92, fullName: 'Morgan Reviewer' },
            claimStartedAt: '2025-11-06T11:05:00+08:00',
            lastHeartbeatAt: '2025-11-06T11:05:00+08:00',
          },
        }
        records[0] = {
          ...records[0],
          status: 'in_review',
          claimedBy: { id: 92, fullName: 'Morgan Reviewer' },
        }
        return HttpResponse.json({ claimExpiresAt: '2025-11-06T11:20:00+08:00' }, { status: 200 })
      }),
      http.post(`${API_BASE}/api/v1/super-admin/requests/4/reject`, async ({ request }) => {
        const body = (await request.json()) as { reasonCode: string; customNote?: string | null }
        rejectSpy(body)
        detailsById[4] = {
          ...detailsById[4],
          status: 'rejected',
          claim: {
            status: 'unclaimed',
            claimedBy: null,
            claimStartedAt: null,
            lastHeartbeatAt: null,
          },
          decision: {
            outcome: 'rejected',
            code: body.reasonCode,
            note: body.customNote ?? null,
            decidedBy: { id: 92, fullName: 'Morgan Reviewer' },
            decidedAt: '2025-11-06T11:15:00+08:00',
          },
        }
        records[0] = {
          ...records[0],
          status: 'rejected',
          claimedBy: null,
          decisionAt: '2025-11-06T11:15:00+08:00',
        }
        return HttpResponse.json({ status: 'rejected' }, { status: 200 })
      }),
    )

    renderWithQueryClient(<RequestsWorkbench />)

    await user.click(await screen.findByRole('button', { name: /Review Riverside Liberal Arts/i }))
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

    const records = [
      buildListItem({
        id: 5,
        universityName: 'Duplicate Email University',
        acronym: 'DEU',
        status: 'in_review',
        claimedBy: { id: 12, fullName: 'Morgan Review' },
      }),
    ]

    const detailsById: Record<number, RegistrationDetail> = {
      5: buildDetail({
        id: 5,
        status: 'in_review',
        university: {
          name: 'Duplicate Email University',
          acronym: 'DEU',
          website: 'https://dup-email.edu',
          street: '98 Coastal Road',
          city: 'Pasay',
          country: 'Philippines',
          postalCode: '1300',
        },
        registrant: {
          firstName: 'Harley',
          lastName: 'Lopez',
          jobTitle: 'Registrar',
          email: 'harley@example.edu',
          phone: null,
        },
        claim: {
          status: 'active',
          claimedBy: { id: 12, fullName: 'Morgan Review' },
          claimStartedAt: '2025-11-06T11:35:00+08:00',
          lastHeartbeatAt: '2025-11-06T11:35:00+08:00',
        },
      }),
    }

    server.use(
      ...createRequestHandlers(records, detailsById),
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

    await user.click(
      await screen.findByRole('button', { name: /Review Duplicate Email University/i }),
    )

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
