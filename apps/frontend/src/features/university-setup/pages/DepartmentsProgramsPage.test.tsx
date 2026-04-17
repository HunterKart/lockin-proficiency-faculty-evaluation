import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import DepartmentsProgramsPage from '@/features/university-setup/pages/DepartmentsProgramsPage'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

import {
  analyzeDepartmentsProgramsImport,
  applyDepartmentsProgramsImport,
  createDepartment,
  createMajorDepartment,
  createProgram,
  discardDepartmentsProgramsImportSession,
  deleteDepartment,
  deleteMajorDepartment,
  deleteProgram,
  downloadDepartmentsProgramsTemplate,
  getActiveDepartmentsProgramsImportSession,
  getDepartmentsProgramsImportSession,
  listDepartmentsPrograms,
  listDepartmentsProgramsImportRows,
  updateDepartment,
  updateMajorDepartment,
  updateProgram,
} from '@/api/university-admin/university-setup'

const navigateMock = vi.fn()
const routerStateMock = {
  location: {
    pathname: '/university-admin/dashboard',
    search: {
      view: 'university_setup_departments_programs',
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

vi.mock('@/api/university-admin/university-setup', () => ({
  listDepartmentsPrograms: vi.fn(),
  analyzeDepartmentsProgramsImport: vi.fn(),
  applyDepartmentsProgramsImport: vi.fn(),
  discardDepartmentsProgramsImportSession: vi.fn(),
  downloadDepartmentsProgramsTemplate: vi.fn(),
  getActiveDepartmentsProgramsImportSession: vi.fn(),
  getDepartmentsProgramsImportSession: vi.fn(),
  listDepartmentsProgramsImportRows: vi.fn(),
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
    { id: 1, name: 'College', shortName: 'COL', educationLevel: 'college' as const },
    {
      id: 2,
      name: 'Basic Education',
      shortName: 'BED',
      educationLevel: 'basic_ed' as const,
    },
  ],
  headUsers: [
    {
      id: 10,
      fullName: 'Dahlia Head',
      roleNames: ['department_head'],
      assignedDepartmentName: null,
    },
  ],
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
  pagination: {
    page: 1,
    pageSize: 5,
    totalItems: 2,
    totalPages: 1,
  },
}

const READY_IMPORT_SESSION = {
  sessionId: 71,
  status: 'ready_for_apply' as const,
  sourceFilename: 'departments_programs.csv',
  rowsDetected: 2,
  validRows: 2,
  warningCount: 1,
  errorCount: 0,
  globalErrors: [],
  lastErrorCode: null,
  lastErrorMessage: null,
  hasStagedRows: true,
  createdAt: '2026-04-12T10:00:00.000Z',
  updatedAt: '2026-04-12T10:02:00.000Z',
  completedAt: null,
  expiresAt: '2026-04-13T10:00:00.000Z',
  duplicateMatches: [
    {
      rowNumber: 2,
      rowType: 'department' as const,
      duplicateKind: 'department' as const,
      entityCode: 'COE',
      entityName: 'College of Engineering',
      existingId: 100,
      existingName: 'College of Computer Science',
    },
  ],
  result: null,
}

const COMPLETED_IMPORT_SESSION = {
  ...READY_IMPORT_SESSION,
  status: 'completed' as const,
  completedAt: '2026-04-12T10:05:00.000Z',
  result: {
    rowsDetected: 2,
    validRows: 2,
    warningCount: 1,
    errorCount: 0,
    majorDepartmentsCreated: 0,
    majorDepartmentsUpdated: 0,
    majorDepartmentsSkipped: 0,
    departmentsCreated: 0,
    departmentsUpdated: 1,
    departmentsSkipped: 0,
    programsCreated: 1,
    programsUpdated: 0,
    programsSkipped: 0,
    headUsersCreated: 0,
    headUsersUpdated: 0,
    headUsersSkipped: 0,
  },
}

const QUEUED_IMPORT_SESSION = {
  ...READY_IMPORT_SESSION,
  status: 'apply_queued' as const,
}

describe('DepartmentsProgramsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routerStateMock.location.search = {
      view: 'university_setup_departments_programs',
    }
    vi.mocked(listDepartmentsPrograms).mockImplementation(async (params) => {
      const query = params?.q?.trim().toLowerCase() ?? ''
      const majorDepartmentId = params?.majorDepartmentId ?? null
      const departments = MOCK_RESPONSE.departments.filter((department) => {
        if (majorDepartmentId != null && department.majorDepartmentId !== majorDepartmentId) {
          return false
        }
        if (query.length === 0) return true
        return `${department.name} ${department.shortName ?? ''} ${department.majorDepartmentName}`
          .toLowerCase()
          .includes(query)
      })
      return {
        departments,
        majorDepartments: structuredClone(MOCK_RESPONSE.majorDepartments),
        headUsers: structuredClone(MOCK_RESPONSE.headUsers),
        pagination: {
          page: params?.page ?? 1,
          pageSize: params?.pageSize ?? 5,
          totalItems: departments.length,
          totalPages: 1,
        },
      }
    })
    vi.mocked(analyzeDepartmentsProgramsImport).mockResolvedValue(
      structuredClone(READY_IMPORT_SESSION),
    )
    vi.mocked(applyDepartmentsProgramsImport).mockResolvedValue(
      structuredClone(COMPLETED_IMPORT_SESSION),
    )
    vi.mocked(discardDepartmentsProgramsImportSession).mockResolvedValue({
      sessionId: READY_IMPORT_SESSION.sessionId,
      discarded: true,
    })
    vi.mocked(getActiveDepartmentsProgramsImportSession).mockResolvedValue(null)
    vi.mocked(getDepartmentsProgramsImportSession).mockResolvedValue(
      structuredClone(READY_IMPORT_SESSION),
    )
    vi.mocked(listDepartmentsProgramsImportRows).mockResolvedValue({
      rows: [
        {
          rowNumber: 2,
          rowType: 'department',
          entityCode: 'COE',
          entityName: 'College of Engineering',
          majorDepartmentAlias: 'COL',
          departmentAlias: null,
          headSchoolId: 'DH-1001',
          headFirstName: 'Dahlia',
          headLastName: 'Head',
          status: 'warning',
          messages: [],
        },
        {
          rowNumber: 3,
          rowType: 'program',
          entityCode: 'BSCE',
          entityName: 'BS Civil Engineering',
          majorDepartmentAlias: null,
          departmentAlias: 'COE',
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
      ],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 2,
        totalPages: 1,
      },
    })
    vi.mocked(downloadDepartmentsProgramsTemplate).mockImplementation(() => {})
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
      screen.getByRole('button', { name: /Departments Create a department\. Choose/i }),
    )

    const dialog = screen.getByRole('dialog', { name: /Add Academic Structure/i })
    await selectOptionByLabel(user, /Major Department/i, /^College \(COL\)$/i, dialog)
    await selectOptionByLabel(user, /Department Head/i, /^Dahlia Head$/i, dialog)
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
      screen.getByRole('button', { name: /Programs Add programs to a department\. Choose/i }),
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

  it('lets users return to the chooser before saving', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')

    await user.click(screen.getByRole('button', { name: /Add Department/i }))
    await user.click(
      screen.getByRole('button', { name: /Programs Add programs to a department\. Choose/i }),
    )

    const dialog = screen.getByRole('dialog', { name: /Add Academic Structure/i })
    expect(within(dialog).getByRole('button', { name: /^Back$/i })).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: /^Back$/i }))

    expect(within(dialog).getByText('Departments')).toBeInTheDocument()
    expect(within(dialog).getByText('Programs')).toBeInTheDocument()
    expect(within(dialog).getByText('Departments & Programs')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText(/^Department$/i)).not.toBeInTheDocument()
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

  it('archives persisted department and program rows after confirmation', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')

    await user.click(
      screen.getByRole('button', { name: /Archive department Basic Education Department/i }),
    )
    await user.click(screen.getByRole('button', { name: /^Archive$/i }))
    await waitFor(() => expect(deleteDepartment).toHaveBeenCalledWith(101))

    await user.click(screen.getByRole('button', { name: /Expand College of Computer Science/i }))
    await user.click(screen.getByRole('button', { name: /Archive program BS Computer Science/i }))
    await user.click(screen.getByRole('button', { name: /^Archive$/i }))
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
    await selectOptionByLabel(user, /Education Level/i, /^College$/i)
    await user.click(within(dialog).getByRole('button', { name: /^Save$/i }))

    await waitFor(() =>
      expect(createMajorDepartment).toHaveBeenCalledWith({
        name: 'Graduate School',
        shortName: 'GS',
        educationLevel: 'college',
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
    await selectOptionByLabel(user, /Education Level/i, /^Senior High$/i)

    await user.click(within(dialog).getByRole('button', { name: /^Save$/i }))

    await waitFor(() =>
      expect(updateMajorDepartment).toHaveBeenCalledWith(1, {
        name: 'Collegiate Division',
        shortName: 'CD',
        educationLevel: 'senior_high',
      }),
    )
  })

  it('archives a major department from the management dialog', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')

    await user.click(screen.getByRole('button', { name: /Manage Major Departments/i }))
    await user.click(screen.getByRole('button', { name: /Archive major department College/i }))
    await user.click(screen.getByRole('button', { name: /^Archive$/i }))

    await waitFor(() => expect(deleteMajorDepartment).toHaveBeenCalledWith(1))
  })

  it('downloads the import template from the import dialog', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    await user.click(screen.getByRole('button', { name: /Download import template/i }))

    expect(downloadDepartmentsProgramsTemplate).toHaveBeenCalledTimes(1)
  })

  it('analyzes and applies a departments/programs import file', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Departments & Programs/i })
    const fileInput = within(dialog).getByLabelText(/CSV File/i)
    await user.upload(
      fileInput,
      new File(
        [
          'row_type,entity_code,entity_name,education_level,major_department_alias,department_alias,head_school_id,head_first_name,head_last_name\n' +
            'major_department,COL,College,college,,,,,\n' +
            'department,COE,College of Engineering,,COL,,DH-1001,Dahlia,Head\n' +
            'program,BSCE,BS Civil Engineering,,,COE,,,\n',
        ],
        'departments_programs.csv',
        { type: 'text/csv' },
      ),
    )

    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))

    await waitFor(() => expect(analyzeDepartmentsProgramsImport).toHaveBeenCalledTimes(1))
    const reviewDialog = await screen.findByRole('dialog', {
      name: /Import Departments & Programs/i,
    })
    expect(await within(reviewDialog).findByText(/duplicate match detected/i)).toBeInTheDocument()

    await selectOptionByLabel(user, /Duplicate mode/i, /^Skip duplicates$/i)
    await user.click(within(reviewDialog).getByRole('button', { name: /^Import Rows$/i }))

    await waitFor(() =>
      expect(applyDepartmentsProgramsImport).toHaveBeenCalledWith({
        sessionId: 71,
        duplicateMode: 'skip',
      }),
    )
  })

  it('does not refetch departments/programs list while import is only queued', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    vi.mocked(applyDepartmentsProgramsImport).mockResolvedValueOnce(
      structuredClone(QUEUED_IMPORT_SESSION),
    )

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')
    const initialListCalls = vi.mocked(listDepartmentsPrograms).mock.calls.length

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Departments & Programs/i })
    await user.upload(
      within(dialog).getByLabelText(/CSV File/i),
      new File(
        [
          'row_type,entity_code,entity_name,education_level,major_department_alias,department_alias,head_school_id,head_first_name,head_last_name\n' +
            'department,COE,College of Engineering,,COL,,DH-1001,Dahlia,Head\n',
        ],
        'departments_programs.csv',
        { type: 'text/csv' },
      ),
    )
    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))
    const reviewDialog = await screen.findByRole('dialog', {
      name: /Import Departments & Programs/i,
    })
    await user.click(within(reviewDialog).getByRole('button', { name: /^Import Rows$/i }))

    await waitFor(() =>
      expect(applyDepartmentsProgramsImport).toHaveBeenCalledWith({
        sessionId: 71,
        duplicateMode: 'replace',
      }),
    )
    expect(listDepartmentsPrograms).toHaveBeenCalledTimes(initialListCalls)
  })

  it('keeps final import disabled when analysis returns blocking errors', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    vi.mocked(analyzeDepartmentsProgramsImport).mockResolvedValueOnce({
      ...READY_IMPORT_SESSION,
      sessionId: 72,
      warningCount: 0,
      errorCount: 1,
      validRows: 0,
      duplicateMatches: [],
    })
    vi.mocked(getDepartmentsProgramsImportSession).mockResolvedValueOnce({
      ...READY_IMPORT_SESSION,
      sessionId: 72,
      warningCount: 0,
      errorCount: 1,
      validRows: 0,
      duplicateMatches: [],
    })
    vi.mocked(listDepartmentsProgramsImportRows).mockResolvedValueOnce({
      rows: [
        {
          rowNumber: 2,
          rowType: 'department',
          entityCode: 'COE',
          entityName: 'College of Engineering',
          majorDepartmentAlias: 'UNKNOWN',
          departmentAlias: null,
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'error',
          messages: ['Unknown major department alias "UNKNOWN".'],
        },
      ],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 1,
        totalPages: 1,
      },
    })

    renderWithQueryClient(<DepartmentsProgramsPage />)
    await screen.findByText('College of Computer Science')

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Departments & Programs/i })
    await user.upload(
      within(dialog).getByLabelText(/CSV File/i),
      new File(
        [
          'row_type,entity_code,entity_name,education_level,major_department_alias,department_alias,head_school_id,head_first_name,head_last_name\n' +
            'department,COE,College of Engineering,,UNKNOWN,,,,\n',
        ],
        'departments_programs.csv',
        { type: 'text/csv' },
      ),
    )

    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))

    await waitFor(() => expect(analyzeDepartmentsProgramsImport).toHaveBeenCalledTimes(1))
    const reviewDialog = await screen.findByRole('dialog', {
      name: /Import Departments & Programs/i,
    })
    expect(await within(reviewDialog).findByText(/Issue summary/i)).toBeInTheDocument()
    await user.click(
      within(reviewDialog).getByRole('button', { name: /Show import issue summary/i }),
    )
    expect(
      within(reviewDialog).getAllByText(/Unknown major department alias "UNKNOWN"\./i),
    ).toHaveLength(1)

    const importButton = await within(reviewDialog).findByRole('button', { name: /^Import Rows$/i })
    expect(importButton).toBeDisabled()
  })

  it('supports row-type filtering in the flat review table', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    vi.mocked(getDepartmentsProgramsImportSession).mockResolvedValueOnce({
      ...READY_IMPORT_SESSION,
      sessionId: 73,
      rowsDetected: 12,
      validRows: 12,
      warningCount: 0,
      duplicateMatches: [],
    })
    vi.mocked(listDepartmentsProgramsImportRows).mockResolvedValueOnce({
      rows: [
        {
          rowNumber: 2,
          rowType: 'major_department',
          entityCode: 'COL',
          entityName: 'College',
          majorDepartmentAlias: null,
          departmentAlias: null,
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 3,
          rowType: 'department',
          entityCode: 'DEP1',
          entityName: 'Department 1',
          majorDepartmentAlias: 'COL',
          departmentAlias: null,
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 4,
          rowType: 'program',
          entityCode: 'PROG1',
          entityName: 'Program 1',
          majorDepartmentAlias: null,
          departmentAlias: 'DEP1',
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 5,
          rowType: 'department',
          entityCode: 'DEP2',
          entityName: 'Department 2',
          majorDepartmentAlias: 'COL',
          departmentAlias: null,
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 6,
          rowType: 'program',
          entityCode: 'PROG2',
          entityName: 'Program 2',
          majorDepartmentAlias: null,
          departmentAlias: 'DEP2',
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 7,
          rowType: 'department',
          entityCode: 'DEP3',
          entityName: 'Department 3',
          majorDepartmentAlias: 'COL',
          departmentAlias: null,
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 8,
          rowType: 'program',
          entityCode: 'PROG3',
          entityName: 'Program 3',
          majorDepartmentAlias: null,
          departmentAlias: 'DEP3',
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 9,
          rowType: 'department',
          entityCode: 'DEP4',
          entityName: 'Department 4',
          majorDepartmentAlias: 'COL',
          departmentAlias: null,
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 10,
          rowType: 'program',
          entityCode: 'PROG4',
          entityName: 'Program 4',
          majorDepartmentAlias: null,
          departmentAlias: 'DEP4',
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 11,
          rowType: 'department',
          entityCode: 'DEP5',
          entityName: 'Department 5',
          majorDepartmentAlias: 'COL',
          departmentAlias: null,
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 12,
          rowType: 'program',
          entityCode: 'PROG5',
          entityName: 'Program 5',
          majorDepartmentAlias: null,
          departmentAlias: 'DEP5',
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 13,
          rowType: 'department',
          entityCode: 'DEP6',
          entityName: 'Department 6',
          majorDepartmentAlias: 'COL',
          departmentAlias: null,
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 14,
          rowType: 'program',
          entityCode: 'PROG6',
          entityName: 'Program 6',
          majorDepartmentAlias: null,
          departmentAlias: 'DEP6',
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
      ],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 13,
        totalPages: 2,
      },
    })
    vi.mocked(listDepartmentsProgramsImportRows).mockResolvedValueOnce({
      rows: [
        {
          rowNumber: 4,
          rowType: 'program',
          entityCode: 'PROG1',
          entityName: 'Program 1',
          majorDepartmentAlias: null,
          departmentAlias: 'DEP1',
          headSchoolId: null,
          headFirstName: null,
          headLastName: null,
          status: 'valid',
          messages: [],
        },
      ],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 6,
        totalPages: 1,
      },
    })
    routerStateMock.location.search = {
      view: 'university_setup_departments_programs',
      importSessionId: '73',
    }
    renderWithQueryClient(<DepartmentsProgramsPage />)

    const dialog = await screen.findByRole('dialog', { name: /Import Departments & Programs/i })
    await user.click(
      await within(dialog).findByRole('button', { name: /Filter import rows by row type/i }),
    )
    await user.click(await screen.findByRole('menuitem', { name: /^Programs$/i }))
    await waitFor(() =>
      expect(listDepartmentsProgramsImportRows).toHaveBeenLastCalledWith({
        sessionId: 73,
        page: 1,
        pageSize: 5,
        status: 'all',
        rowType: 'program',
      }),
    )
  })
})
