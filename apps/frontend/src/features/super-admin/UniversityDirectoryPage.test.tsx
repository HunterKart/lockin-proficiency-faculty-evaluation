import { AxiosError, type AxiosResponse } from 'axios'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

const {
  addUniversityAdminMock,
  bulkDeactivateUniversitiesMock,
  deactivateUniversityAdminMock,
  getUniversityDirectoryDetailMock,
  listUniversityDirectoryMock,
  reactivateUniversityAdminMock,
  resendUniversityAdminVerificationMock,
  toastErrorMock,
} = vi.hoisted(() => ({
  addUniversityAdminMock: vi.fn(),
  bulkDeactivateUniversitiesMock: vi.fn(),
  deactivateUniversityAdminMock: vi.fn(),
  getUniversityDirectoryDetailMock: vi.fn(),
  listUniversityDirectoryMock: vi.fn(),
  reactivateUniversityAdminMock: vi.fn(),
  resendUniversityAdminVerificationMock: vi.fn(),
  toastErrorMock: vi.fn(),
}))

vi.mock('@/api/admin/universities', async () => {
  const actual = await vi.importActual<typeof import('@/api/admin/universities')>(
    '@/api/admin/universities',
  )

  return {
    ...actual,
    addUniversityAdmin: addUniversityAdminMock,
    bulkDeactivateUniversities: bulkDeactivateUniversitiesMock,
    deactivateUniversityAdmin: deactivateUniversityAdminMock,
    getUniversityDirectoryDetail: getUniversityDirectoryDetailMock,
    listUniversityDirectory: listUniversityDirectoryMock,
    reactivateUniversityAdmin: reactivateUniversityAdminMock,
    resendUniversityAdminVerification: resendUniversityAdminVerificationMock,
  }
})

vi.mock('sonner', () => ({
  toast: {
    error: (...args: unknown[]) => toastErrorMock(...args),
    success: vi.fn(),
  },
}))

import UniversityDirectoryPage from '@/features/super-admin/UniversityDirectoryPage'
import { renderWithQueryClient } from '@/test/utils'

function buildApiConflictError(code: string, message: string) {
  const response: AxiosResponse = {
    data: {
      error: { code, message, meta: null },
      requestId: 'req-email-taken',
    },
    status: 409,
    statusText: 'Conflict',
    headers: {},
    config: { headers: {} },
  }

  return new AxiosError(message, 'ERR_BAD_REQUEST', {}, {}, response)
}

describe('UniversityDirectoryPage', () => {
  it(
    'lists universities from the real directory API and opens the university detail dialog',
    { timeout: 30_000 },
    async () => {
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
          phone: '+639111111111',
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
      expect(screen.getByText('Recently Added')).toBeInTheDocument()
      expect(within(table).getByText('Acronym')).toBeInTheDocument()
      expect(within(table).getByText('Northfield State University')).toBeInTheDocument()
      expect(within(table).getByText('NSU')).toBeInTheDocument()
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
      expect(
        within(dialog).getByRole('button', { name: /Add University Admin/i }),
      ).toBeInTheDocument()
      expect(within(dialog).getByText(/Pending verification/i)).toBeInTheDocument()
      expect(within(dialog).queryByText('University Phone')).not.toBeInTheDocument()

      await user.click(within(dialog).getByRole('button', { name: /Add University Admin/i }))

      const addAdminModal = await screen.findByRole('dialog', { name: /Add University Admin/i })
      expect(within(addAdminModal).getByText(/Send Verification Email/i)).toBeInTheDocument()
      await user.click(within(addAdminModal).getByRole('button', { name: /Cancel/i }))

      await user.click(within(dialog).getByRole('button', { name: /Resend verification/i }))

      expect(resendUniversityAdminVerificationMock).toHaveBeenCalledWith(21, 82)
    },
  )

  it('shows the email conflict inline when the invite email is already in use', async () => {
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
        phone: '+639111111111',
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
      ],
    })

    addUniversityAdminMock.mockRejectedValueOnce(
      buildApiConflictError('EMAIL_TAKEN', 'This email is already in use.'),
    )

    renderWithQueryClient(<UniversityDirectoryPage />)

    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('button', { name: /View details for Northfield State University/i }),
    )

    const dialog = await screen.findByRole('dialog', { name: /Northfield State University/i })
    await user.click(within(dialog).getByRole('button', { name: /Add University Admin/i }))

    const addAdminModal = await screen.findByRole('dialog', { name: /Add University Admin/i })
    await user.type(within(addAdminModal).getByLabelText(/First name/i), 'Marco')
    await user.type(within(addAdminModal).getByLabelText(/Last name/i), 'Santos')
    await user.type(within(addAdminModal).getByLabelText(/^Email$/i), 'nina.lopez@nsu.edu')
    await user.click(
      within(addAdminModal).getByRole('button', { name: /Send Verification Email/i }),
    )

    expect(addUniversityAdminMock).toHaveBeenCalledWith(21, {
      firstName: 'Marco',
      lastName: 'Santos',
      email: 'nina.lopez@nsu.edu',
    })
    expect(
      await within(addAdminModal).findByText('This email is already in use.'),
    ).toBeInTheDocument()
    expect(
      within(addAdminModal).queryByText('Unable to add the university admin.'),
    ).not.toBeInTheDocument()
    expect(toastErrorMock).not.toHaveBeenCalledWith('Unable to add the university admin.')
  })

  it('supports checkbox selection and bulk archive in university directory table', async () => {
    listUniversityDirectoryMock.mockResolvedValue({
      page: 1,
      pageSize: 25,
      total: 2,
      summary: { total: 2, active: 1, inactive: 1 },
      items: [
        {
          id: 31,
          name: 'Active University',
          acronym: 'AU',
          universityType: null,
          onboardedAt: '2026-03-24T10:30:00+08:00',
          status: 'active',
          primaryAdmin: {
            fullName: 'Avery Admin',
            email: 'avery.admin@active.edu',
          },
        },
        {
          id: 32,
          name: 'Inactive University',
          acronym: 'IU',
          universityType: null,
          onboardedAt: null,
          status: 'inactive',
          primaryAdmin: {
            fullName: 'Ira Inactive',
            email: 'ira.inactive@inactive.edu',
          },
        },
      ],
    })
    bulkDeactivateUniversitiesMock.mockResolvedValue({
      updated: [31],
      skipped: [],
    })

    renderWithQueryClient(<UniversityDirectoryPage />)

    const user = userEvent.setup()
    expect(
      await screen.findByRole('checkbox', { name: /Select all visible universities/i }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox', { name: /Select Active University/i }))
    expect(await screen.findByText(/Selected 1 university/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Bulk archive/i }))
    expect(bulkDeactivateUniversitiesMock).toHaveBeenCalledWith([31])
  })
})
