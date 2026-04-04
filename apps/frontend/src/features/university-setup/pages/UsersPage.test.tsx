import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createUniversitySetupUser,
  listUniversitySetupUsers,
  softDeleteUniversitySetupUser,
  updateUniversitySetupUser,
} from '@/api/university-admin/users'
import UsersPage from '@/features/university-setup/pages/UsersPage'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('@/api/university-admin/users', () => ({
  listUniversitySetupUsers: vi.fn(),
  createUniversitySetupUser: vi.fn(),
  updateUniversitySetupUser: vi.fn(),
  softDeleteUniversitySetupUser: vi.fn(),
}))

const MOCK_RESPONSE = {
  users: [
    {
      id: 1,
      schoolId: '2024001',
      username: 'evu-2024001',
      firstName: 'Helen',
      lastName: 'Bautista',
      role: 'department_head',
      departmentId: 101,
      departmentName: 'College of Computer Science',
      programId: null,
      programName: null,
      status: 'active',
    },
    {
      id: 2,
      schoolId: '2024002',
      username: 'evu-2024002',
      firstName: 'Judy',
      lastName: 'Cortes',
      role: 'student',
      departmentId: 101,
      departmentName: 'College of Computer Science',
      programId: 1001,
      programName: 'BS Information Technology',
      status: 'active',
    },
  ],
  meta: {
    roles: [
      { id: 1, name: 'student', label: 'Student' },
      { id: 2, name: 'faculty', label: 'Faculty' },
      { id: 3, name: 'department_head', label: 'Dept Head' },
    ],
    departments: [{ id: 101, name: 'College of Computer Science', shortName: 'CCS' }],
    programs: [
      {
        id: 1001,
        departmentId: 101,
        name: 'BS Information Technology',
        programCode: 'BSIT',
      },
    ],
  },
}

describe('UsersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listUniversitySetupUsers).mockResolvedValue(structuredClone(MOCK_RESPONSE))
    vi.mocked(createUniversitySetupUser).mockResolvedValue(MOCK_RESPONSE.users[1])
    vi.mocked(updateUniversitySetupUser).mockResolvedValue(MOCK_RESPONSE.users[0])
    vi.mocked(softDeleteUniversitySetupUser).mockResolvedValue()
  })

  it('loads real user rows and keeps import visible but disabled', async () => {
    renderWithQueryClient(<UsersPage />)

    expect(await screen.findByText('Bautista')).toBeInTheDocument()
    expect(screen.getByText('BS Information Technology')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Import CSV/i })).toBeDisabled()
  })

  it('does not expose Admin as an add-user role option', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<UsersPage />)
    await screen.findByText('Bautista')

    await user.click(screen.getByRole('button', { name: /Add user/i }))

    const dialog = await screen.findByRole('dialog', { name: /Add New User/i })
    await user.click(within(dialog).getByRole('combobox', { name: /User Role/i }))

    const listbox = await screen.findByRole('listbox')
    expect(within(listbox).queryByRole('option', { name: /^Admin$/i })).not.toBeInTheDocument()
    expect(within(listbox).getByRole('option', { name: /^Student$/i })).toBeInTheDocument()
    expect(within(listbox).getByRole('option', { name: /^Faculty$/i })).toBeInTheDocument()
    expect(within(listbox).getByRole('option', { name: /^Dept Head$/i })).toBeInTheDocument()
  })

  it('creates a student with a required program', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<UsersPage />)
    await screen.findByText('Bautista')

    await user.click(screen.getByRole('button', { name: /Add user/i }))

    await user.type(screen.getByLabelText(/University ID/i), '2024555')
    await user.type(screen.getByLabelText(/Last Name/i), 'Rivera')
    await user.type(screen.getByLabelText(/First Name/i), 'Mia')
    await selectOptionByLabel(user, /User Role/i, /^Student$/i)
    await selectOptionByLabel(user, /Department/i, /College of Computer Science/i)
    await selectOptionByLabel(user, /Program/i, /BS Information Technology/i)
    await user.click(screen.getByRole('button', { name: /^Continue$/i }))

    expect(createUniversitySetupUser).toHaveBeenCalledWith({
      schoolId: '2024555',
      role: 'student',
      departmentId: 101,
      programId: 1001,
      firstName: 'Mia',
      lastName: 'Rivera',
    })
  })

  it('clears program selection when switching to faculty and saves the update', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<UsersPage />)
    await screen.findByText('Bautista')

    await user.click(screen.getByRole('button', { name: /Edit user 2024002/i }))
    await selectOptionByLabel(user, /User Role/i, /^Faculty$/i)
    expect(screen.getByRole('combobox', { name: /Program/i })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /Save Changes/i }))

    expect(updateUniversitySetupUser).toHaveBeenCalledWith(2, {
      schoolId: '2024002',
      role: 'faculty',
      departmentId: 101,
      programId: null,
      firstName: 'Judy',
      lastName: 'Cortes',
    })
  })

  it('soft deletes a user from the delete dialog', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<UsersPage />)
    await screen.findByText('Bautista')

    await user.click(screen.getByRole('button', { name: /Delete user 2024001/i }))
    await user.click(screen.getByRole('button', { name: /^Delete$/i }))

    expect(softDeleteUniversitySetupUser).toHaveBeenCalledWith(1)
  })
})
