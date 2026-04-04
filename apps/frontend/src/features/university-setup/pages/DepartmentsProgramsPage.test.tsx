import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import DepartmentsProgramsPage from '@/features/university-setup/pages/DepartmentsProgramsPage'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

import {
  createDepartment,
  createMajorDepartment,
  createProgram,
  deleteDepartment,
  deleteMajorDepartment,
  deleteProgram,
  listDepartmentsPrograms,
  updateDepartment,
  updateMajorDepartment,
  updateProgram,
} from '@/api/university-admin/university-setup'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('@/api/university-admin/university-setup', () => ({
  listDepartmentsPrograms: vi.fn(),
  createMajorDepartment: vi.fn(),
  updateMajorDepartment: vi.fn(),
  deleteMajorDepartment: vi.fn(),
  createDepartment: vi.fn(),
  updateDepartment: vi.fn(),
  deleteDepartment: vi.fn(),
  createProgram: vi.fn(),
  updateProgram: vi.fn(),
  deleteProgram: vi.fn(),
}))

const MOCK_RESPONSE = {
  majorDepartments: [
    { id: 1, name: 'College', shortName: 'COL' },
    { id: 2, name: 'Basic Education', shortName: 'BED' },
  ],
  headUsers: [{ id: 10, fullName: 'Dahlia Head', roleNames: ['department_head'] }],
  departments: [
    {
      id: 100,
      name: 'College of Computer Science',
      shortName: 'CCS',
      majorDepartmentId: 1,
      majorDepartmentName: 'College',
      headUserId: 10,
      headDisplayName: 'Dahlia Head',
      programs: [
        { id: 1000, departmentId: 100, name: 'BS Computer Science', programCode: 'BSCS' },
        { id: 1001, departmentId: 100, name: 'BS Information Technology', programCode: 'BSIT' },
      ],
    },
    {
      id: 101,
      name: 'Basic Education Department',
      shortName: 'BED',
      majorDepartmentId: 2,
      majorDepartmentName: 'Basic Education',
      headUserId: null,
      headDisplayName: null,
      programs: [],
    },
  ],
}

describe('DepartmentsProgramsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listDepartmentsPrograms).mockResolvedValue(structuredClone(MOCK_RESPONSE))
    vi.mocked(createMajorDepartment).mockResolvedValue(MOCK_RESPONSE.majorDepartments[0])
    vi.mocked(updateMajorDepartment).mockResolvedValue(MOCK_RESPONSE.majorDepartments[0])
    vi.mocked(deleteMajorDepartment).mockResolvedValue()
    vi.mocked(createDepartment).mockResolvedValue(MOCK_RESPONSE.departments[0])
    vi.mocked(updateDepartment).mockResolvedValue(MOCK_RESPONSE.departments[0])
    vi.mocked(createProgram).mockResolvedValue(MOCK_RESPONSE.departments[0].programs[0])
    vi.mocked(updateProgram).mockResolvedValue(MOCK_RESPONSE.departments[0].programs[0])
    vi.mocked(deleteDepartment).mockResolvedValue()
    vi.mocked(deleteProgram).mockResolvedValue()
  })

  it('loads live department data and expands programs under a flat department row', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)

    expect(await screen.findByText('College of Computer Science')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Major Department' })).toBeInTheDocument()
    expect(screen.getByText('College')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Expand College of Computer Science/i }))

    expect(screen.getByText('BS Information Technology')).toBeInTheDocument()
    expect(screen.getByText('BSCS')).toBeInTheDocument()
  })

  it('filters departments by major department from backend-provided options', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)

    await screen.findByText('College of Computer Science')
    await selectOptionByLabel(user, /Filter by major department/i, /^Basic Education$/i)

    expect(screen.getByText('Basic Education Department')).toBeInTheDocument()
    expect(screen.queryByText('College of Computer Science')).not.toBeInTheDocument()
  })

  it('creates a department using the departments-only flow', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')

    await user.click(screen.getByRole('button', { name: /Add Department/i }))
    await user.click(
      screen.getByRole('button', {
        name: /Departments Create a child department under an existing major department\./i,
      }),
    )

    const dialog = screen.getByRole('dialog', { name: /Add Academic Structure/i })
    await selectOptionByLabel(user, /Major Department/i, /^College \(COL\)$/i, dialog)
    await selectOptionByLabel(
      user,
      /Department Head/i,
      /^Dahlia Head \(department_head\)$/i,
      dialog,
    )
    await user.type(within(dialog).getByLabelText(/Department Name/i), 'College of Engineering')
    await user.type(within(dialog).getByLabelText(/^Code$/i), 'COE')
    await user.click(within(dialog).getByRole('button', { name: /^Create$/i }))

    await waitFor(() =>
      expect(createDepartment).toHaveBeenCalledWith({
        name: 'College of Engineering',
        shortName: 'COE',
        majorDepartmentId: 1,
        headUserId: 10,
      }),
    )
  })

  it('adds programs through the programs-only setup option', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')

    await user.click(screen.getByRole('button', { name: /Add Department/i }))
    await user.click(
      screen.getByRole('button', {
        name: /Programs Add one or more programs under an existing department\./i,
      }),
    )

    const dialog = screen.getByRole('dialog', { name: /Add Academic Structure/i })
    await selectOptionByLabel(
      user,
      /^Department$/i,
      /^College of Computer Science \(CCS\)$/i,
      dialog,
    )
    await user.clear(within(dialog).getByLabelText(/Program Name/i))
    await user.type(within(dialog).getByLabelText(/Program Name/i), 'BS Information Systems')
    await user.clear(within(dialog).getByLabelText(/Program Code/i))
    await user.type(within(dialog).getByLabelText(/Program Code/i), 'BSIS')
    await user.click(within(dialog).getByRole('button', { name: /^Create$/i }))

    await waitFor(() =>
      expect(createProgram).toHaveBeenCalledWith(100, {
        name: 'BS Information Systems',
        programCode: 'BSIS',
      }),
    )
  })

  it('updates department details and program rows from the edit flow', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')

    await user.click(
      screen.getByRole('button', { name: /Edit department College of Computer Science/i }),
    )
    const dialog = screen.getByRole('dialog', { name: /Edit Department & Programs/i })

    const nameInput = within(dialog).getByLabelText(/Department Name/i)
    await user.clear(nameInput)
    await user.type(nameInput, 'College of Computing')

    const codeInput = within(dialog).getByLabelText(/^Code$/i)
    await user.clear(codeInput)
    await user.type(codeInput, 'COC')

    const firstProgramName = within(dialog).getAllByLabelText(/Program Name/i)[0]
    await user.clear(firstProgramName)
    await user.type(firstProgramName, 'BS Computer Science Honors')

    const firstProgramCode = within(dialog).getAllByLabelText(/Program Code/i)[0]
    await user.clear(firstProgramCode)
    await user.type(firstProgramCode, 'BSCSH')

    await user.click(within(dialog).getByRole('button', { name: /Save Changes/i }))

    await waitFor(() =>
      expect(updateDepartment).toHaveBeenCalledWith(100, {
        name: 'College of Computing',
        shortName: 'COC',
        majorDepartmentId: 1,
        headUserId: 10,
      }),
    )
    await waitFor(() =>
      expect(updateProgram).toHaveBeenCalledWith(1000, {
        name: 'BS Computer Science Honors',
        programCode: 'BSCSH',
      }),
    )
  })

  it('deletes persisted department and program rows after confirmation', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')

    await user.click(
      screen.getByRole('button', { name: /Delete department Basic Education Department/i }),
    )
    await user.click(screen.getByRole('button', { name: /^Delete$/i }))
    await waitFor(() => expect(deleteDepartment).toHaveBeenCalledWith(101))

    await user.click(screen.getByRole('button', { name: /Expand College of Computer Science/i }))
    await user.click(screen.getByRole('button', { name: /Delete program BS Computer Science/i }))
    await user.click(screen.getByRole('button', { name: /^Delete$/i }))
    await waitFor(() => expect(deleteProgram).toHaveBeenCalledWith(1000))
  })

  it('renders a safe error state when loading fails', async () => {
    vi.mocked(listDepartmentsPrograms).mockRejectedValueOnce(new Error('boom'))

    renderWithQueryClient(<DepartmentsProgramsPage />)

    expect(
      await screen.findByText(/Unable to load departments and programs\./i),
    ).toBeInTheDocument()
  })

  it('creates a major department from the management dialog', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')

    await user.click(screen.getByRole('button', { name: /Manage Major Departments/i }))
    await user.click(screen.getByRole('button', { name: /Add Major Department/i }))

    const dialog = screen.getByRole('dialog', { name: /Add Major Department/i })
    await user.type(within(dialog).getByLabelText(/Major Department Name/i), 'Graduate School')
    await user.type(within(dialog).getByLabelText(/^Code \*$/i), 'GS')
    await user.click(within(dialog).getByRole('button', { name: /^Save$/i }))

    await waitFor(() =>
      expect(createMajorDepartment).toHaveBeenCalledWith({
        name: 'Graduate School',
        shortName: 'GS',
      }),
    )
  })

  it('updates a major department from the management dialog', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')

    await user.click(screen.getByRole('button', { name: /Manage Major Departments/i }))
    await user.click(screen.getByRole('button', { name: /Edit major department College/i }))

    const dialog = screen.getByRole('dialog', { name: /Edit Major Department/i })
    const nameInput = within(dialog).getByLabelText(/Major Department Name/i)
    await user.clear(nameInput)
    await user.type(nameInput, 'Collegiate Division')

    const codeInput = within(dialog).getByLabelText(/^Code \*$/i)
    await user.clear(codeInput)
    await user.type(codeInput, 'CD')

    await user.click(within(dialog).getByRole('button', { name: /^Save$/i }))

    await waitFor(() =>
      expect(updateMajorDepartment).toHaveBeenCalledWith(1, {
        name: 'Collegiate Division',
        shortName: 'CD',
      }),
    )
  })

  it('deletes a major department from the management dialog', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')

    await user.click(screen.getByRole('button', { name: /Manage Major Departments/i }))
    await user.click(screen.getByRole('button', { name: /Delete major department College/i }))
    await user.click(screen.getByRole('button', { name: /^Delete$/i }))

    await waitFor(() => expect(deleteMajorDepartment).toHaveBeenCalledWith(1))
  })
})
