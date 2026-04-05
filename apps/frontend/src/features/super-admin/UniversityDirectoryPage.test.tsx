import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

const {
  addUniversityAdminMock,
  deactivateUniversityAdminMock,
  getUniversityDirectoryDetailMock,
  listUniversityDirectoryMock,
  reactivateUniversityAdminMock,
  resendUniversityAdminVerificationMock,
} = vi.hoisted(() => ({
  addUniversityAdminMock: vi.fn(),
  deactivateUniversityAdminMock: vi.fn(),
  getUniversityDirectoryDetailMock: vi.fn(),
  listUniversityDirectoryMock: vi.fn(),
  reactivateUniversityAdminMock: vi.fn(),
  resendUniversityAdminVerificationMock: vi.fn(),
}))

vi.mock('@/api/admin/universities', async () => {
  const actual = await vi.importActual<typeof import('@/api/admin/universities')>(
    '@/api/admin/universities',
  )

  return {
    ...actual,
    addUniversityAdmin: addUniversityAdminMock,
    deactivateUniversityAdmin: deactivateUniversityAdminMock,
    getUniversityDirectoryDetail: getUniversityDirectoryDetailMock,
    listUniversityDirectory: listUniversityDirectoryMock,
    reactivateUniversityAdmin: reactivateUniversityAdminMock,
    resendUniversityAdminVerification: resendUniversityAdminVerificationMock,
  }
})

import UniversityDirectoryPage from '@/features/super-admin/UniversityDirectoryPage'
import { renderWithQueryClient } from '@/test/utils'

describe('UniversityDirectoryPage', () => {
  it('lists universities from the real directory API and opens the university detail dialog', async () => {
    listUniversityDirectoryMock.mockResolvedValue({
      page: 1,
      pageSize: 25,
      total: 1,
      summary: { total: 1, active: 1, inactive: 0 },
      items: [
        {
          id: 21,
          name: 'Northfield State University',
          acronym: 'NSU',
          universityType: null,
          onboardedAt: '2026-03-24T10:30:00+08:00',
          status: 'active',
          primaryAdmin: {
            fullName: 'Nina Lopez',
            email: 'nina.lopez@nsu.edu',
          },
        },
      ],
    })

    getUniversityDirectoryDetailMock.mockResolvedValue({
      university: {
        id: 21,
        name: 'Northfield State University',
        acronym: 'NSU',
        universityType: null,
        address: '45 Cedar Avenue, Quezon City, Philippines, 1100',
        website: 'https://nsu.edu',
        status: 'active',
        onboardedAt: '2026-03-24T10:30:00+08:00',
        primaryAdmin: {
          fullName: 'Nina Lopez',
          email: 'nina.lopez@nsu.edu',
        },
      },
      onboarding: {
        accountActivated: true,
        hasUniversityAdmin: true,
        hasDepartments: true,
        hasNonAdminUsers: false,
        complete: false,
      },
      adminAccounts: [
        {
          id: 81,
          fullName: 'Nina Lopez',
          email: 'nina.lopez@nsu.edu',
          status: 'active',
        },
        {
          id: 82,
          fullName: 'Marco Santos',
          email: 'marco.santos@nsu.edu',
          status: 'unverified',
        },
      ],
    })

    resendUniversityAdminVerificationMock.mockResolvedValue({ status: 'unverified' })

    renderWithQueryClient(<UniversityDirectoryPage />)

    const table = await screen.findByRole('table', { name: /University directory/i })
    expect(within(table).getByText('Northfield State University')).toBeInTheDocument()
    expect(within(table).getByText('Not available')).toBeInTheDocument()
    expect(within(table).getByText('Nina Lopez')).toBeInTheDocument()
    expect(within(table).getByText('nina.lopez@nsu.edu')).toBeInTheDocument()
    expect(listUniversityDirectoryMock).toHaveBeenCalledWith({
      search: undefined,
      status: 'all',
      page: 1,
      pageSize: 25,
    })

    const user = userEvent.setup()
    await user.click(
      screen.getByRole('button', { name: /View details for Northfield State University/i }),
    )

    const dialog = await screen.findByRole('dialog', { name: /Northfield State University/i })
    expect(getUniversityDirectoryDetailMock).toHaveBeenCalledWith(21)
    expect(within(dialog).getByText(/University details/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/Add university admin/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/Pending verification/i)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: /Resend verification/i }))

    expect(resendUniversityAdminVerificationMock).toHaveBeenCalledWith(21, 82)
  })
})
