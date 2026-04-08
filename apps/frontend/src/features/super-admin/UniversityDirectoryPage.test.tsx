import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

const { listRegistrationRequestsMock, getRegistrationRequestDetailMock } = vi.hoisted(() => ({
  listRegistrationRequestsMock: vi.fn(),
  getRegistrationRequestDetailMock: vi.fn(),
}))

vi.mock('@/api/admin/registration', async () => {
  const actual = await vi.importActual<typeof import('@/api/admin/registration')>(
    '@/api/admin/registration',
  )

  return {
    ...actual,
    listRegistrationRequests: listRegistrationRequestsMock,
    getRegistrationRequestDetail: getRegistrationRequestDetailMock,
  }
})

import UniversityDirectoryPage from '@/features/super-admin/UniversityDirectoryPage'
import { renderWithQueryClient } from '@/test/utils'

describe('UniversityDirectoryPage', () => {
  it('lists approved university partners and opens the source registration details', async () => {
    listRegistrationRequestsMock.mockResolvedValue({
      page: 1,
      pageSize: 25,
      total: 1,
      items: [
        {
          id: 21,
          universityName: 'Northfield State University',
          acronym: 'NSU',
          status: 'approved',
          requestedAt: '2026-03-20T08:00:00+08:00',
          decisionAt: '2026-03-24T10:30:00+08:00',
          claimedBy: { id: 4, fullName: 'Riley Reviewer' },
          registrant: {
            fullName: 'Nina Lopez',
            jobTitle: 'VP for Administration',
            email: 'nina.lopez@nsu.edu',
            phone: '+63-917-123-4567',
          },
        },
      ],
    })

    getRegistrationRequestDetailMock.mockResolvedValue({
      id: 21,
      status: 'approved',
      registrant: {
        firstName: 'Nina',
        lastName: 'Lopez',
        jobTitle: 'VP for Administration',
        email: 'nina.lopez@nsu.edu',
        phone: '+63-917-123-4567',
      },
      university: {
        name: 'Northfield State University',
        acronym: 'NSU',
        website: 'https://nsu.edu',
        street: '45 Cedar Avenue',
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
        outcome: 'approved',
        code: 'verified_documentation',
        note: null,
        decidedBy: { id: 4, fullName: 'Riley Reviewer' },
        decidedAt: '2026-03-24T10:30:00+08:00',
      },
      attachments: [],
      resubmission: {
        parentRequestId: null,
        latestChildRequestId: null,
        sequence: 1,
      },
    })

    renderWithQueryClient(<UniversityDirectoryPage />)

    const table = await screen.findByRole('table', { name: /University directory/i })
    expect(within(table).getByText('Northfield State University')).toBeInTheDocument()
    expect(within(table).getByText('NSU')).toBeInTheDocument()
    expect(within(table).getByText('Nina Lopez')).toBeInTheDocument()
    expect(within(table).getByText('Active')).toBeInTheDocument()
    expect(screen.getByText('Page 1 of 1 (1 total)')).toBeInTheDocument()
    expect(screen.queryByText(/Showing .* results/i)).not.toBeInTheDocument()
    expect(listRegistrationRequestsMock).toHaveBeenCalledWith({
      status: 'completed',
      decision: 'approved',
      search: undefined,
      page: 1,
      pageSize: 25,
    })

    const user = userEvent.setup()
    await user.click(
      screen.getByRole('button', { name: /View details for Northfield State University/i }),
    )

    const dialog = await screen.findByRole('dialog', { name: /Northfield State University/i })
    expect(getRegistrationRequestDetailMock).toHaveBeenCalledWith(21)
    expect(within(dialog).getByText(/University Details/i)).toBeInTheDocument()
    expect(
      within(dialog).getByRole('heading', { name: 'Northfield State University' }),
    ).toBeInTheDocument()
    expect(within(dialog).getByText(/Nina Lopez/i)).toBeInTheDocument()
  })
})
