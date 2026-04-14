import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  analyzeUniversitySetupUsersImport,
  applyUniversitySetupUsersImport,
  createUniversitySetupUser,
  discardUniversitySetupUsersImportSession,
  downloadUniversityUsersTemplate,
  getActiveUniversitySetupUsersImportSession,
  getUniversitySetupUsersImportSession,
  listUniversitySetupUsersImportRows,
  listUniversitySetupUsers,
  softDeleteUniversitySetupUser,
  updateUniversitySetupUser,
} from '@/api/university-admin/users'
import UsersPage from '@/features/university-setup/pages/UsersPage'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

const navigateMock = vi.fn()
const routerStateMock = {
  location: {
    pathname: '/university-admin/dashboard',
    search: {
      view: 'university_setup_users',
    } as Record<string, unknown>,
  },
}

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
  useBlocker: () => ({
    status: 'idle',
    reset: vi.fn(),
    proceed: vi.fn(),
  }),
  useRouterState: ({
    select,
  }: {
    select?: (state: typeof routerStateMock) => unknown
  } = {}) => (select ? select(routerStateMock) : routerStateMock),
}))

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('@/api/university-admin/users', () => ({
  listUniversitySetupUsers: vi.fn(),
  analyzeUniversitySetupUsersImport: vi.fn(),
  applyUniversitySetupUsersImport: vi.fn(),
  discardUniversitySetupUsersImportSession: vi.fn(),
  getActiveUniversitySetupUsersImportSession: vi.fn(),
  getUniversitySetupUsersImportSession: vi.fn(),
  listUniversitySetupUsersImportRows: vi.fn(),
  downloadUniversityUsersTemplate: vi.fn(),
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
      middleName: null,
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
      middleName: null,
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

const READY_IMPORT_SESSION = {
  sessionId: 14,
  status: 'ready_for_apply' as const,
  sourceFilename: 'users.csv',
  rowsDetected: 2,
  validRows: 2,
  warningCount: 1,
  errorCount: 0,
  globalErrors: [],
  lastErrorCode: null,
  lastErrorMessage: null,
  hasStagedRows: true,
  createdAt: '2026-04-11T08:00:00.000Z',
  updatedAt: '2026-04-11T08:00:00.000Z',
  completedAt: null,
  expiresAt: '2026-04-12T08:00:00.000Z',
  duplicateMatches: [
    {
      rowNumber: 2,
      schoolId: '23210792',
      matchType: 'exact_school_id' as const,
      existingId: 2,
      existingSchoolId: '23210792',
      existingUsername: 'evu-2024002',
      existingFullName: 'Judy Cortes',
    },
  ],
  leadingZeroConflicts: [],
  result: null,
}

const ANALYZING_IMPORT_SESSION = {
  ...READY_IMPORT_SESSION,
  status: 'analysis_queued' as const,
  hasStagedRows: false,
}

const COMPLETED_IMPORT_SESSION = {
  ...READY_IMPORT_SESSION,
  status: 'completed' as const,
  completedAt: '2026-04-11T08:05:00.000Z',
  result: {
    rowsDetected: 2,
    validRows: 2,
    warningCount: 1,
    errorCount: 0,
    usersCreated: 1,
    usersUpdated: 1,
    usersSkipped: 0,
    departmentHeadAssignmentsApplied: 1,
    leadingZeroConflictsReplaced: 0,
    leadingZeroConflictsUsedExisting: 0,
    leadingZeroConflictsSkipped: 0,
  },
}

const QUEUED_IMPORT_SESSION = {
  ...READY_IMPORT_SESSION,
  status: 'apply_queued' as const,
}

const IMPORT_ROWS_RESPONSE = {
  rows: [
    {
      rowNumber: 2,
      role: 'student' as const,
      schoolId: '23210792',
      lastName: 'Delos Santos',
      firstName: 'Maria',
      middleName: 'Reyes',
      departmentAlias: 'CCS',
      programCode: 'BSIT',
      assignAsDepartmentHead: false,
      status: 'warning' as const,
      messages: [],
      departmentName: 'College of Computer Science',
      programName: 'BS Information Technology',
    },
    {
      rowNumber: 3,
      role: 'department_head' as const,
      schoolId: '2024999',
      lastName: 'Navarro',
      firstName: 'Elena',
      middleName: 'Lopez',
      departmentAlias: 'CCS',
      programCode: null,
      assignAsDepartmentHead: true,
      status: 'valid' as const,
      messages: [],
      departmentName: 'College of Computer Science',
      programName: null,
    },
  ],
  pagination: {
    page: 1,
    pageSize: 5,
    totalItems: 2,
    totalPages: 1,
  },
}

describe('UsersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    navigateMock.mockReset()
    routerStateMock.location.pathname = '/university-admin/dashboard'
    routerStateMock.location.search = {
      view: 'university_setup_users',
    }
    vi.mocked(listUniversitySetupUsers).mockResolvedValue(structuredClone(MOCK_RESPONSE))
    vi.mocked(getActiveUniversitySetupUsersImportSession).mockResolvedValue(null)
    vi.mocked(getUniversitySetupUsersImportSession).mockResolvedValue(READY_IMPORT_SESSION)
    vi.mocked(listUniversitySetupUsersImportRows).mockResolvedValue(IMPORT_ROWS_RESPONSE)
    vi.mocked(analyzeUniversitySetupUsersImport).mockResolvedValue(READY_IMPORT_SESSION)
    vi.mocked(applyUniversitySetupUsersImport).mockResolvedValue(COMPLETED_IMPORT_SESSION)
    vi.mocked(discardUniversitySetupUsersImportSession).mockResolvedValue({
      sessionId: READY_IMPORT_SESSION.sessionId,
      discarded: true,
    })
    vi.mocked(downloadUniversityUsersTemplate).mockImplementation(() => {})
    vi.mocked(createUniversitySetupUser).mockResolvedValue(MOCK_RESPONSE.users[1])
    vi.mocked(updateUniversitySetupUser).mockResolvedValue(MOCK_RESPONSE.users[0])
    vi.mocked(softDeleteUniversitySetupUser).mockResolvedValue()
  })

  it('loads real user rows and keeps import visible', async () => {
    renderWithQueryClient(<UsersPage />)

    expect(await screen.findByText('Bautista')).toBeInTheDocument()
    expect(screen.getByText('BS Information Technology')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Import$/i })).toBeEnabled()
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

    await user.type(screen.getByLabelText(/School ID/i), '2024555')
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
      middleName: null,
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
      middleName: null,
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

  it('downloads the users import template', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<UsersPage />)
    await screen.findByText('Bautista')

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    await user.click(screen.getByRole('button', { name: /Download import template/i }))

    expect(downloadUniversityUsersTemplate).toHaveBeenCalledTimes(1)
  })

  it('keeps the users import modal open for inline review after analysis starts', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<UsersPage />)
    await screen.findByText('Bautista')

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Users/i })
    await user.upload(
      within(dialog).getByLabelText(/Users import file/i),
      new File(
        [
          'role,school_id,last_name,first_name,middle_name,department_alias,program_code,assign_as_department_head\n' +
            'student,23210792,Delos Santos,Maria,Reyes,CCS,BSIT,false\n' +
            'department_head,2024999,Navarro,Elena,Lopez,CCS,,true\n',
        ],
        'users.csv',
        { type: 'text/csv' },
      ),
    )

    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))

    expect(analyzeUniversitySetupUsersImport).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('dialog', { name: /Import Users/i })).toBeInTheDocument()
    expect(await screen.findByText(/Review rows/i)).toBeVisible()
    expect(await screen.findByText(/duplicate match/i)).toBeVisible()
  })

  it('shows loading panel while user import analysis is still running', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    vi.mocked(analyzeUniversitySetupUsersImport).mockResolvedValueOnce(ANALYZING_IMPORT_SESSION)
    vi.mocked(getUniversitySetupUsersImportSession).mockResolvedValueOnce(ANALYZING_IMPORT_SESSION)

    renderWithQueryClient(<UsersPage />)
    await screen.findByText('Bautista')

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Users/i })
    await user.upload(
      within(dialog).getByLabelText(/Users import file/i),
      new File(
        [
          'role,school_id,last_name,first_name,middle_name,department_alias,program_code,assign_as_department_head\n' +
            'student,23210792,Delos Santos,Maria,Reyes,CCS,BSIT,false\n',
        ],
        'users.csv',
        { type: 'text/csv' },
      ),
    )

    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))

    expect(await screen.findByText(/Analyzing import file/i)).toBeVisible()
    expect(screen.queryByText(/Review rows/i)).not.toBeInTheDocument()
    expect(listUniversitySetupUsersImportRows).not.toHaveBeenCalled()
  })

  it('resumes a review session from the overview deep link and defaults row review to all rows', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    routerStateMock.location.search = {
      view: 'university_setup_users',
      importSessionId: '14',
    }

    renderWithQueryClient(<UsersPage />)
    await screen.findByText('Bautista')

    expect(await screen.findByText(/duplicate match/i)).toBeInTheDocument()
    expect(listUniversitySetupUsersImportRows).toHaveBeenCalledWith({
      sessionId: 14,
      page: 1,
      pageSize: 5,
      status: 'all',
    })

    await selectOptionByLabel(user, /Duplicate mode/i, /^Skip duplicates$/i)
    await user.click(screen.getByRole('button', { name: /Import Rows/i }))

    expect(applyUniversitySetupUsersImport).toHaveBeenCalledWith({
      duplicateMode: 'skip',
      leadingZeroConflictMode: 'replace',
      sessionId: 14,
    })
    expect(screen.queryByRole('dialog', { name: /Import Users/i })).not.toBeInTheDocument()
  })

  it('shows leading-zero duplicate copy for user imports', async () => {
    const leadingZeroSession = {
      ...READY_IMPORT_SESSION,
      duplicateMatches: [],
      leadingZeroConflicts: [
        {
          rowNumber: 2,
          schoolId: '023210792',
          existingId: 2,
          existingSchoolId: '23210792',
          existingUsername: 'evu-2024002',
          existingFullName: 'Judy Cortes',
        },
      ],
    }
    vi.mocked(getActiveUniversitySetupUsersImportSession).mockResolvedValue(leadingZeroSession)
    vi.mocked(getUniversitySetupUsersImportSession).mockResolvedValue(leadingZeroSession)

    renderWithQueryClient(<UsersPage />)
    await screen.findByText('Bautista')
    await userEvent.click(screen.getByRole('button', { name: /^Import$/i }))

    const reviewDialog = await screen.findByRole('dialog', { name: /Import Users/i })
    expect(await within(reviewDialog).findByText(/Leading-zero School ID warnings/i)).toBeVisible()
    expect(
      within(reviewDialog).getAllByText(
        (_, node) =>
          node?.textContent?.includes('leading zeros from existing School ID 23210792') ?? false,
      )[0],
    ).toBeVisible()
  })

  it('sends dedicated leading-zero warning mode for user imports', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    const leadingZeroSession = {
      ...READY_IMPORT_SESSION,
      duplicateMatches: [],
      leadingZeroConflicts: [
        {
          rowNumber: 2,
          schoolId: '023210792',
          existingId: 2,
          existingSchoolId: '23210792',
          existingUsername: 'evu-2024002',
          existingFullName: 'Judy Cortes',
        },
      ],
    }
    vi.mocked(getActiveUniversitySetupUsersImportSession).mockResolvedValue(leadingZeroSession)
    vi.mocked(getUniversitySetupUsersImportSession).mockResolvedValue(leadingZeroSession)

    renderWithQueryClient(<UsersPage />)
    await screen.findByText('Bautista')
    await user.click(screen.getByRole('button', { name: /^Import$/i }))

    const reviewDialog = await screen.findByRole('dialog', { name: /Import Users/i })
    await selectOptionByLabel(user, /Warning mode/i, /^Use existing user$/i, reviewDialog)
    await user.click(within(reviewDialog).getByRole('button', { name: /Import Rows/i }))

    expect(applyUniversitySetupUsersImport).toHaveBeenCalledWith({
      sessionId: 14,
      duplicateMode: 'replace',
      leadingZeroConflictMode: 'use_existing',
    })
  })

  it('does not refetch users list while import is only queued', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    vi.mocked(applyUniversitySetupUsersImport).mockResolvedValueOnce(
      structuredClone(QUEUED_IMPORT_SESSION),
    )

    renderWithQueryClient(<UsersPage />)
    await screen.findByText('Bautista')
    const initialListCalls = vi.mocked(listUniversitySetupUsers).mock.calls.length

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Users/i })
    await user.upload(
      within(dialog).getByLabelText(/Users import file/i),
      new File(['role,school_id,last_name,first_name\nstudent,1,Doe,Jane\n'], 'users.csv', {
        type: 'text/csv',
      }),
    )
    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))
    const reviewDialog = await screen.findByRole('dialog', { name: /Import Users/i })
    await user.click(within(reviewDialog).getByRole('button', { name: /Import Rows/i }))

    expect(applyUniversitySetupUsersImport).toHaveBeenCalledWith({
      sessionId: 14,
      duplicateMode: 'replace',
      leadingZeroConflictMode: 'replace',
    })
    expect(listUniversitySetupUsers).toHaveBeenCalledTimes(initialListCalls)
  })

  it('keeps import guidance collapsed by default and rejects oversized csv imports', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<UsersPage />)
    await screen.findByText('Bautista')

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Users/i })

    expect(within(dialog).queryByText(/What each column means/i)).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: /Show CSV import guidance/i }))
    expect(within(dialog).getByText(/What each column means/i)).toBeVisible()
    expect(within(dialog).getByText(/CSV files only \(Max\. 25MB\)/i)).toBeVisible()

    const oversizedFile = new File(['role,school_id\nstudent,1\n'], 'users.csv', {
      type: 'text/csv',
    })
    Object.defineProperty(oversizedFile, 'size', {
      configurable: true,
      value: 25 * 1024 * 1024 + 1,
    })

    await user.upload(within(dialog).getByLabelText(/Users import file/i), oversizedFile)

    expect(
      within(dialog).getByText(
        /Upload a CSV file up to 25 MB that matches the users import template\./i,
      ),
    ).toBeVisible()
    expect(analyzeUniversitySetupUsersImport).not.toHaveBeenCalled()
  })
})
