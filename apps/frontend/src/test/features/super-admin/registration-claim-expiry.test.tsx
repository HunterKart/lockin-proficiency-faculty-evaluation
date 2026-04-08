import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { RegistrationDetail } from '@/api/admin/registration'
import RequestsWorkbench from '@/features/super-admin/registration/requests-workbench'
import { getTestApiBase } from '@/test/api'
import { server } from '@/test/msw/server'
import { renderWithQueryClient } from '@/test/utils'

const API_BASE = getTestApiBase()

const listResponse = {
  page: 1,
  pageSize: 25,
  total: 1,
  items: [
    {
      id: 41,
      universityName: 'Claimed University',
      acronym: 'CU',
      status: 'pending_review',
      submittedAt: '2026-04-04T09:30:00+08:00',
      decisionAt: null,
      claim: {
        status: 'active',
        claimedBy: { id: 7, fullName: 'Victor Delgado' },
        claimStartedAt: '2026-04-04T09:20:00+08:00',
        lastHeartbeatAt: '2026-04-04T09:29:00+08:00',
        expiresAt: '2026-04-04T09:44:00+08:00',
        isOwnedByRequester: true,
      },
      registrant: {
        fullName: 'Jordan Castillo',
        jobTitle: 'Director',
        email: 'jordan.castillo@claim.edu',
        phone: '+63-912-345-6789',
      },
    },
  ],
}

const detailResponse: RegistrationDetail = {
  id: 41,
  status: 'pending_review',
  submittedAt: '2026-04-04T09:30:00+08:00',
  claim: {
    status: 'active',
    claimedBy: { id: 7, fullName: 'Victor Delgado' },
    claimStartedAt: '2026-04-04T09:20:00+08:00',
    lastHeartbeatAt: '2026-04-04T09:29:00+08:00',
    expiresAt: '2026-04-04T09:44:00+08:00',
    isOwnedByRequester: true,
  },
  registrant: {
    firstName: 'Jordan',
    lastName: 'Castillo',
    jobTitle: 'Director',
    email: 'jordan.castillo@claim.edu',
    phone: '+63-912-345-6789',
    schoolId: 'CU-4401',
    username: 'cu-4401',
  },
  university: {
    name: 'Claimed University',
    acronym: 'CU',
    website: 'https://claim.edu',
    universityType: 'Not provided',
    street: '44 Quezon Ave',
    city: 'Quezon City',
    province: 'Metro Manila',
    country: 'Philippines',
    postalCode: '1100',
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
  statusHistory: [
    {
      action: 'REGISTRATION_SUBMITTED',
      status: 'pending_review',
      actor: null,
      occurredAt: '2026-04-04T09:30:00+08:00',
    },
  ],
  approvalEmailSentAt: null,
  activationCompletedAt: null,
}

describe('Registration claim expiry behavior', () => {
  it('shows claim-loss guidance and does not auto-unclaim on discard', async () => {
    const unclaimSpy = vi.fn()

    server.use(
      http.get(`${API_BASE}/api/v1/super-admin/requests`, () =>
        HttpResponse.json(listResponse, { status: 200 }),
      ),
      http.get(`${API_BASE}/api/v1/super-admin/requests/:requestId`, () =>
        HttpResponse.json(detailResponse, { status: 200 }),
      ),
      http.post(`${API_BASE}/api/v1/super-admin/requests/41/claim/heartbeat`, () =>
        HttpResponse.json(
          { error: { code: 'CLAIM_REQUIRED', message: 'Claim expired.' } },
          { status: 409 },
        ),
      ),
      http.post(`${API_BASE}/api/v1/super-admin/requests/41/unclaim`, () => {
        unclaimSpy()
        return HttpResponse.json({ status: 'unclaimed', claimExpiresAt: null }, { status: 200 })
      }),
    )

    renderWithQueryClient(<RequestsWorkbench />)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /view details/i }))

    expect(await screen.findByText(/Your claim expired during this review\./i)).toBeInTheDocument()

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Finalize & Submit Review/i })).toBeDisabled(),
    )

    await user.click(screen.getByRole('button', { name: /Discard Draft/i }))
    await waitFor(() =>
      expect(screen.queryByText('University Registration Review')).not.toBeInTheDocument(),
    )
    expect(unclaimSpy).not.toHaveBeenCalled()
  })
})
