import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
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

function buildListItem(
  overrides: Partial<RegistrationListItem> & { id: number; status: RegistrationStatus },
): RegistrationListItem {
  return {
    id: overrides.id,
    universityName: overrides.universityName ?? `Sample University ${overrides.id}`,
    status: overrides.status,
    submittedAt: overrides.submittedAt ?? '2026-04-03T09:30:00+08:00',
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
    registrant: overrides.registrant ?? {
      firstName: 'Jordan',
      lastName: 'Castillo',
      jobTitle: 'Director',
      email: 'jordan.castillo@sample.edu',
      phone: '+63-912-345-6789',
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
  it('defaults to pending review and opens the request detail', async () => {
    installHandlers({
      records: [
        buildListItem({
          id: 1,
          status: 'pending_review',
          universityName: 'Northfield State University',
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

    expect(await screen.findByText('Northfield State University')).toBeInTheDocument()
    expect(screen.queryByText('Approved University')).not.toBeInTheDocument()

    await userEvent.setup().click(screen.getByRole('button', { name: /view/i }))

    expect(await screen.findByText('University details')).toBeInTheDocument()
    expect(screen.getByText('Not provided')).toBeInTheDocument()
  })

  it('moves a request to pending contract and then approves it with MOA confirmation', async () => {
    const state = {
      records: [
        buildListItem({ id: 1, status: 'pending_review', universityName: 'Sample Tech 101' }),
      ],
      detailsById: {
        1: buildDetail({ id: 1, status: 'pending_review' }),
      } satisfies Record<number, RegistrationDetail>,
    }
    const pendingContractSpy = vi.fn()
    const approveSpy = vi.fn()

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
              occurredAt: '2026-04-03T10:15:00+08:00',
            },
          ],
        }
        return HttpResponse.json({ status: 'pending_contract' })
      }),
      http.post(`${API_BASE}/api/v1/super-admin/requests/1/approve`, async ({ request }) => {
        const body = (await request.json()) as { moaConfirmed: boolean }
        approveSpy(body)
        state.records[0] = { ...state.records[0], status: 'approved' }
        state.detailsById[1] = {
          ...state.detailsById[1],
          status: 'approved',
          decision: {
            outcome: 'approved',
            code: 'moa_confirmed',
            note: 'MOA confirmed by Platform Admin.',
            decidedBy: { id: 98, fullName: 'Alex Admin' },
            decidedAt: '2026-04-03T10:20:00+08:00',
          },
          approvalEmailSentAt: '2026-04-03T10:20:00+08:00',
        }
        return HttpResponse.json({
          status: 'approved',
          activationExpiresAt: '2026-04-06T10:20:00+08:00',
        })
      }),
    )

    renderWithQueryClient(<RequestsWorkbench />)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /view/i }))
    await user.click(await screen.findByRole('button', { name: /mark as pending contract/i }))
    await waitFor(() => expect(pendingContractSpy).toHaveBeenCalledTimes(1))

    const approveButton = await screen.findByRole('button', { name: /^approve$/i })
    expect(approveButton).toBeDisabled()
    await user.click(screen.getByLabelText(/memorandum of agreement/i))
    expect(approveButton).toBeEnabled()
    await user.click(approveButton)

    await waitFor(() => expect(approveSpy).toHaveBeenCalledWith({ moaConfirmed: true }))
  })

  it('requires a rejection reason and shows resend for approved requests', async () => {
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
            code: 'moa_confirmed',
            note: 'MOA confirmed by Platform Admin.',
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
    await user.click(await screen.findByRole('button', { name: /view/i }))
    expect(screen.getByRole('button', { name: /resend verification email/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /resend verification email/i }))
    await waitFor(() => expect(resendSpy).toHaveBeenCalledTimes(1))
  })
})
