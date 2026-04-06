import { http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type {
  RegistrationDetail,
  RegistrationListItem,
  RegistrationStatus,
} from '@/api/admin/registration'
import RequestsWorkbench from '@/features/super-admin/registration/requests-workbench'
import { getTestApiBase } from '@/test/api'
import { server } from '@/test/msw/server'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

const API_BASE = getTestApiBase()

vi.mock('@/features/super-admin/registration/use-claim-heartbeat', () => ({
  useClaimHeartbeat: () => ({ isPinging: false }),
}))

function buildListItem(
  overrides: Partial<RegistrationListItem> & { id: number; status: RegistrationStatus },
): RegistrationListItem {
  return {
    id: overrides.id,
    universityName: overrides.universityName ?? `Sample University ${overrides.id}`,
    acronym: overrides.acronym ?? `SU${overrides.id}`,
    status: overrides.status,
    submittedAt: overrides.submittedAt ?? '2026-04-03T09:30:00+08:00',
    decisionAt: overrides.decisionAt ?? null,
    claim: overrides.claim ?? {
      status: 'unclaimed',
      claimedBy: null,
      claimStartedAt: null,
      lastHeartbeatAt: null,
      expiresAt: null,
      isOwnedByRequester: false,
    },
    registrant: overrides.registrant ?? {
      fullName: 'Jordan Castillo',
      jobTitle: 'Director',
      email: `jordan${overrides.id}@sample.edu`,
      phone: '+63-912-345-6789',
    },
  }
}

function buildDetail(
  overrides: Partial<RegistrationDetail> & { id: number; status: RegistrationStatus },
): RegistrationDetail {
  return {
    id: overrides.id,
    status: overrides.status,
    submittedAt: overrides.submittedAt ?? '2026-04-03T09:30:00+08:00',
    claim: overrides.claim ?? {
      status: 'unclaimed',
      claimedBy: null,
      claimStartedAt: null,
      lastHeartbeatAt: null,
      expiresAt: null,
      isOwnedByRequester: false,
    },
    registrant: overrides.registrant ?? {
      firstName: 'Jordan',
      lastName: 'Castillo',
      jobTitle: 'Director',
      email: 'jordan.castillo@sample.edu',
      phone: '+63-912-345-6789',
      schoolId: 'SU-1001',
      username: 'su-1001',
    },
    university: overrides.university ?? {
      name: 'Sample University',
      acronym: 'SU',
      website: 'https://sample.edu',
      universityType: 'Not provided',
      street: '123 Metro Street',
      city: 'Quezon City',
      province: 'Metro Manila',
      country: 'Philippines',
      postalCode: '1100',
    },
    decision: overrides.decision ?? {
      outcome: null,
      code: null,
      note: null,
      decidedBy: null,
      decidedAt: null,
    },
    attachments: overrides.attachments ?? [],
    resubmission: overrides.resubmission ?? {
      parentRequestId: null,
      latestChildRequestId: null,
      sequence: 1,
    },
    statusHistory: overrides.statusHistory ?? [
      {
        action: 'REGISTRATION_SUBMITTED',
        status: 'pending_review',
        actor: null,
        occurredAt: '2026-04-03T09:30:00+08:00',
      },
    ],
    approvalEmailSentAt: overrides.approvalEmailSentAt ?? null,
    activationCompletedAt: overrides.activationCompletedAt ?? null,
  }
}

function installHandlers(state: {
  records: RegistrationListItem[]
  detailsById: Record<number, RegistrationDetail>
}) {
  server.use(
    http.get(`${API_BASE}/api/v1/super-admin/requests`, ({ request }) => {
      const url = new URL(request.url)
      const status = url.searchParams.get('status')
      const search = url.searchParams.get('search')?.toLowerCase() ?? ''
      const page = Number(url.searchParams.get('page') ?? '1')
      const pageSize = Number(url.searchParams.get('pageSize') ?? '25')

      let items = [...state.records]
      if (status) {
        items = items.filter((item) => item.status === status)
      }
      if (search.length > 0) {
        items = items.filter((item) =>
          `${item.universityName} ${item.registrant.fullName}`.toLowerCase().includes(search),
        )
      }
      const start = (page - 1) * pageSize
      return HttpResponse.json({
        items: items.slice(start, start + pageSize),
        page,
        pageSize,
        total: items.length,
      })
    }),
    http.get(`${API_BASE}/api/v1/super-admin/requests/:requestId`, ({ params }) => {
      const detail = state.detailsById[Number(params.requestId)]
      if (!detail) {
        return HttpResponse.json(
          { error: { code: 'REQUEST_NOT_FOUND', message: 'Registration request not found.' } },
          { status: 404 },
        )
      }
      return HttpResponse.json(detail)
    }),
  )
}

describe('Platform Admin registration requests workbench', () => {
  it('defaults to pending review and opens the redesigned request detail modal', async () => {
    installHandlers({
      records: [
        buildListItem({
          id: 1,
          status: 'pending_review',
          universityName: 'Northfield State University',
          acronym: 'NSU',
        }),
        buildListItem({ id: 2, status: 'approved', universityName: 'Approved University' }),
      ],
      detailsById: {
        1: buildDetail({
          id: 1,
          status: 'pending_review',
          university: {
            name: 'Northfield State University',
            acronym: 'NSU',
            website: 'https://northfield.edu',
            universityType: 'Not provided',
            street: '123 Metro Street',
            city: 'Quezon City',
            province: 'Metro Manila',
            country: 'Philippines',
            postalCode: '1100',
          },
        }),
      },
    })

    renderWithQueryClient(<RequestsWorkbench />)

    const table = await screen.findByRole('table')
    expect(within(table).getByText('Northfield State University')).toBeInTheDocument()
    expect(within(table).getByText('Acronym')).toBeInTheDocument()
    expect(within(table).getByText('NSU')).toBeInTheDocument()
    expect(screen.queryByText('Approved University')).not.toBeInTheDocument()

    await userEvent.setup().click(screen.getByRole('button', { name: /view details/i }))

    expect(await screen.findByText('University Registration Review')).toBeInTheDocument()
    expect(screen.getByText('University Information')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /claim request/i })).toBeInTheDocument()
  })

  it('supports checkbox selection and bulk archive in registration table', async () => {
    const archiveSpy = vi.fn()
    const state = {
      records: [
        buildListItem({
          id: 11,
          status: 'pending_review',
          universityName: 'Archive Candidate University',
          acronym: 'ACU',
        }),
        buildListItem({
          id: 12,
          status: 'pending_review',
          universityName: 'Another Pending University',
          acronym: 'APU',
        }),
      ],
      detailsById: {
        11: buildDetail({ id: 11, status: 'pending_review' }),
        12: buildDetail({ id: 12, status: 'pending_review' }),
      } satisfies Record<number, RegistrationDetail>,
    }

    installHandlers(state)
    server.use(
      http.post(`${API_BASE}/api/v1/super-admin/requests/archive/bulk`, async ({ request }) => {
        const payload = (await request.json()) as { requestIds: number[] }
        archiveSpy(payload)
        const archivedSet = new Set(payload.requestIds)
        state.records = state.records.map((item) =>
          archivedSet.has(item.id) ? { ...item, status: 'archived' } : item,
        )
        return HttpResponse.json({
          archived: payload.requestIds,
          skipped: [],
        })
      }),
    )

    renderWithQueryClient(<RequestsWorkbench />)

    const user = userEvent.setup()
    expect(
      await screen.findByRole('checkbox', { name: /Select all visible registration requests/i }),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole('checkbox', { name: /Select Archive Candidate University/i }),
    )
    expect(await screen.findByText(/Selected 1 request/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Bulk archive/i }))
    await waitFor(() => expect(archiveSpy).toHaveBeenCalledWith({ requestIds: [11] }))
  })

  it('claims a request, moves to pending contract, approves, and shows success confirmation modal', async () => {
    const pendingContractSpy = vi.fn()
    const approveSpy = vi.fn()
    const state = {
      records: [
        buildListItem({
          id: 1,
          status: 'pending_review',
          universityName: 'Sample Tech 101',
          claim: {
            status: 'active',
            claimedBy: { id: 98, fullName: 'Alex Admin' },
            claimStartedAt: '2026-04-03T10:30:00+08:00',
            lastHeartbeatAt: '2026-04-03T10:30:00+08:00',
            expiresAt: null,
            isOwnedByRequester: true,
          },
        }),
      ],
      detailsById: {
        1: buildDetail({
          id: 1,
          status: 'pending_review',
          university: {
            name: 'Sample Tech 101',
            acronym: 'ST101',
            website: 'https://sample-tech.edu',
            universityType: 'Not provided',
            street: '123 Metro Street',
            city: 'Quezon City',
            province: 'Metro Manila',
            country: 'Philippines',
            postalCode: '1100',
          },
          claim: {
            status: 'active',
            claimedBy: { id: 98, fullName: 'Alex Admin' },
            claimStartedAt: '2026-04-03T10:30:00+08:00',
            lastHeartbeatAt: '2026-04-03T10:30:00+08:00',
            expiresAt: null,
            isOwnedByRequester: true,
          },
        }),
      } satisfies Record<number, RegistrationDetail>,
    }

    installHandlers(state)
    server.use(
      http.post(`${API_BASE}/api/v1/super-admin/requests/1/pending-contract`, () => {
        pendingContractSpy()
        state.records[0] = { ...state.records[0], status: 'pending_contract' }
        state.detailsById[1] = {
          ...state.detailsById[1],
          status: 'pending_contract',
          statusHistory: [
            ...state.detailsById[1].statusHistory,
            {
              action: 'REGISTRATION_PENDING_CONTRACT',
              status: 'pending_contract',
              actor: { id: 98, fullName: 'Alex Admin' },
              occurredAt: '2026-04-03T10:35:00+08:00',
            },
          ],
        }
        return HttpResponse.json({ status: 'pending_contract' })
      }),
      http.post(`${API_BASE}/api/v1/super-admin/requests/1/approve`, async ({ request }) => {
        const body = (await request.json()) as { reasonCode: string; customNote?: string }
        approveSpy(body)
        state.records[0] = { ...state.records[0], status: 'approved' }
        state.detailsById[1] = {
          ...state.detailsById[1],
          status: 'approved',
          decision: {
            outcome: 'approved',
            code: body.reasonCode,
            note: body.customNote ?? null,
            decidedBy: { id: 98, fullName: 'Alex Admin' },
            decidedAt: '2026-04-03T10:40:00+08:00',
          },
        }
        return HttpResponse.json({
          status: 'approved',
          activationExpiresAt: '2026-04-06T10:40:00+08:00',
        })
      }),
    )

    renderWithQueryClient(<RequestsWorkbench />)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /view details/i }))
    await user.click(await screen.findByRole('button', { name: /mark as pending contract/i }))
    await waitFor(() => expect(pendingContractSpy).toHaveBeenCalledTimes(1))

    await user.click(await screen.findByRole('button', { name: /approve registration/i }))
    await selectOptionByLabel(user, /primary reason for decision/i, /verified documentation/i)
    await user.click(await screen.findByRole('button', { name: /finalize & submit review/i }))

    await waitFor(() =>
      expect(approveSpy).toHaveBeenCalledWith({ reasonCode: 'verified_documentation' }),
    )

    const successDialog = await screen.findByRole('dialog')
    expect(within(successDialog).getByRole('button', { name: /^ok$/i })).toBeInTheDocument()
    expect(within(successDialog).getByText('Sample Tech 101')).toBeInTheDocument()
    expect(within(successDialog).getByText('jordan.castillo@sample.edu')).toBeInTheDocument()
    expect(
      within(successDialog).getByLabelText(/close registration review dialog/i),
    ).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(within(successDialog).getByRole('button', { name: /^ok$/i })).toBeInTheDocument()
  })

  it('closes approval success modal with ok', async () => {
    const approveSpy = vi.fn()
    const state = {
      records: [
        buildListItem({
          id: 5,
          status: 'pending_review',
          universityName: 'East Ridge College',
          claim: {
            status: 'active',
            claimedBy: { id: 98, fullName: 'Alex Admin' },
            claimStartedAt: '2026-04-03T10:30:00+08:00',
            lastHeartbeatAt: '2026-04-03T10:30:00+08:00',
            expiresAt: null,
            isOwnedByRequester: true,
          },
        }),
      ],
      detailsById: {
        5: buildDetail({
          id: 5,
          status: 'pending_review',
          university: {
            name: 'East Ridge College',
            acronym: 'ERC',
            website: 'https://east-ridge.edu',
            universityType: 'Not provided',
            street: '123 Metro Street',
            city: 'Quezon City',
            province: 'Metro Manila',
            country: 'Philippines',
            postalCode: '1100',
          },
          claim: {
            status: 'active',
            claimedBy: { id: 98, fullName: 'Alex Admin' },
            claimStartedAt: '2026-04-03T10:30:00+08:00',
            lastHeartbeatAt: '2026-04-03T10:30:00+08:00',
            expiresAt: null,
            isOwnedByRequester: true,
          },
        }),
      } satisfies Record<number, RegistrationDetail>,
    }

    installHandlers(state)
    server.use(
      http.post(`${API_BASE}/api/v1/super-admin/requests/5/approve`, async ({ request }) => {
        const body = (await request.json()) as { reasonCode: string; customNote?: string }
        approveSpy(body)
        return HttpResponse.json({
          status: 'approved',
          activationExpiresAt: '2026-04-06T10:40:00+08:00',
        })
      }),
    )

    renderWithQueryClient(<RequestsWorkbench />)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /view details/i }))
    await user.click(await screen.findByRole('button', { name: /approve registration/i }))
    await selectOptionByLabel(user, /primary reason for decision/i, /verified documentation/i)
    await user.click(await screen.findByRole('button', { name: /finalize & submit review/i }))

    await waitFor(() =>
      expect(approveSpy).toHaveBeenCalledWith({ reasonCode: 'verified_documentation' }),
    )
    expect(await screen.findByRole('button', { name: /^ok$/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^ok$/i }))
    await waitFor(() => {
      expect(screen.queryByText('Registration Approved Successfully')).not.toBeInTheDocument()
    })
  })

  it('shows rejection confirmation modal and closes via ok or x', async () => {
    const rejectSpy = vi.fn()
    const state = {
      records: [
        buildListItem({
          id: 7,
          status: 'pending_review',
          universityName: 'Crestview Institute',
          claim: {
            status: 'active',
            claimedBy: { id: 98, fullName: 'Alex Admin' },
            claimStartedAt: '2026-04-03T10:30:00+08:00',
            lastHeartbeatAt: '2026-04-03T10:30:00+08:00',
            expiresAt: null,
            isOwnedByRequester: true,
          },
        }),
      ],
      detailsById: {
        7: buildDetail({
          id: 7,
          status: 'pending_review',
          university: {
            name: 'Crestview Institute',
            acronym: 'CI',
            website: 'https://crestview.edu',
            universityType: 'Not provided',
            street: '123 Metro Street',
            city: 'Quezon City',
            province: 'Metro Manila',
            country: 'Philippines',
            postalCode: '1100',
          },
          claim: {
            status: 'active',
            claimedBy: { id: 98, fullName: 'Alex Admin' },
            claimStartedAt: '2026-04-03T10:30:00+08:00',
            lastHeartbeatAt: '2026-04-03T10:30:00+08:00',
            expiresAt: null,
            isOwnedByRequester: true,
          },
        }),
      } satisfies Record<number, RegistrationDetail>,
    }

    installHandlers(state)
    server.use(
      http.post(`${API_BASE}/api/v1/super-admin/requests/7/reject`, async ({ request }) => {
        const body = (await request.json()) as { reasonCode: string; customNote?: string }
        rejectSpy(body)
        return HttpResponse.json({ status: 'rejected' })
      }),
    )

    renderWithQueryClient(<RequestsWorkbench />)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /view details/i }))
    await user.click(await screen.findByRole('button', { name: /reject application/i }))
    await selectOptionByLabel(user, /primary reason for decision/i, /insufficient documentation/i)
    await user.click(await screen.findByRole('button', { name: /finalize & submit review/i }))

    await waitFor(() =>
      expect(rejectSpy).toHaveBeenCalledWith({ reasonCode: 'insufficient_documentation' }),
    )

    const rejectDialog = await screen.findByRole('dialog')
    expect(rejectDialog).toHaveTextContent('Registration Rejected')
    expect(rejectDialog).toHaveTextContent('Crestview Institute')
    expect(rejectDialog).toHaveTextContent(
      'The registrant can submit a new registration after addressing this reason.',
    )
    expect(rejectDialog).toHaveTextContent('jordan.castillo@sample.edu')
    expect(within(rejectDialog).getByRole('button', { name: /^ok$/i })).toBeInTheDocument()
    expect(
      within(rejectDialog).getByLabelText(/close registration review dialog/i),
    ).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(within(rejectDialog).getByRole('button', { name: /^ok$/i })).toBeInTheDocument()

    await user.click(within(rejectDialog).getByLabelText(/close registration review dialog/i))
    await waitFor(() => {
      expect(screen.queryByText('Registration Rejected')).not.toBeInTheDocument()
    })
  })

  it('hides claim controls after a final verdict and shows the finalized decision with notes', async () => {
    const state = {
      records: [
        buildListItem({ id: 9, status: 'rejected', universityName: 'Southpoint College' }),
      ],
      detailsById: {
        9: buildDetail({
          id: 9,
          status: 'rejected',
          claim: {
            status: 'active',
            claimedBy: { id: 98, fullName: 'Alex Admin' },
            claimStartedAt: '2026-04-03T10:30:00+08:00',
            lastHeartbeatAt: '2026-04-03T10:30:00+08:00',
            expiresAt: '2026-04-03T15:30:00+08:00',
            isOwnedByRequester: true,
          },
          decision: {
            outcome: 'rejected',
            code: 'insufficient_documentation',
            note: 'Incorrect business permit upload; signature mismatch.',
            decidedBy: { id: 12, fullName: 'Morgan Review' },
            decidedAt: '2026-04-03T10:30:00+08:00',
          },
        }),
      } satisfies Record<number, RegistrationDetail>,
    }

    installHandlers(state)
    renderWithQueryClient(<RequestsWorkbench />)
    const user = userEvent.setup()

    await selectOptionByLabel(user, /filter by status/i, /rejected/i)
    await user.click(await screen.findByRole('button', { name: /view details/i }))

    expect(screen.queryByText(/Claim expires in/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Release Claim/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Claim Request/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Finalize & Submit Review/i })).not.toBeInTheDocument()
    expect(screen.getByText('Insufficient documentation')).toBeInTheDocument()
    expect(
      screen.getByText('Incorrect business permit upload; signature mismatch.'),
    ).toBeInTheDocument()
  })

  it('shows resend verification action for approved requests', async () => {
    const state = {
      records: [
        buildListItem({ id: 3, status: 'approved', universityName: 'Westbridge University' }),
      ],
      detailsById: {
        3: buildDetail({
          id: 3,
          status: 'approved',
          approvalEmailSentAt: '2026-04-03T10:30:00+08:00',
          decision: {
            outcome: 'approved',
            code: 'verified_documentation',
            note: null,
            decidedBy: { id: 12, fullName: 'Morgan Review' },
            decidedAt: '2026-04-03T10:30:00+08:00',
          },
        }),
      } satisfies Record<number, RegistrationDetail>,
    }
    const resendSpy = vi.fn()

    installHandlers(state)
    server.use(
      http.post(`${API_BASE}/api/v1/super-admin/requests/3/resend-verification`, () => {
        resendSpy()
        return HttpResponse.json({
          status: 'approved',
          activationExpiresAt: '2026-04-06T11:00:00+08:00',
        })
      }),
    )

    renderWithQueryClient(<RequestsWorkbench />)
    const user = userEvent.setup()

    await selectOptionByLabel(user, /filter by status/i, /approved/i)
    await user.click(await screen.findByRole('button', { name: /view details/i }))
    expect(screen.getByRole('button', { name: /resend verification/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /resend verification/i }))
    await waitFor(() => expect(resendSpy).toHaveBeenCalledTimes(1))
  })
})
