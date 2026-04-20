import type { ReactElement } from 'react'

import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchAcademicModalities, fetchAcademicTerms } from '@/api/academic'
import { getUniversitySetupReadiness } from '@/api/university-admin/university-setup-imports'
import {
  analyzeUniversitySetupSubjectOfferingsImport,
  getUniversitySetupSubjectOfferingsImportSession,
  listUniversitySetupSubjectOfferings,
  listUniversitySetupSubjectOfferingsImportRows,
} from '@/api/university-admin/subject-offerings'
import {
  analyzeUniversitySetupSubjectsImport,
  getUniversitySetupSubjectsImportSession,
  listUniversitySetupSubjects,
  listUniversitySetupSubjectsImportRows,
} from '@/api/university-admin/subjects'
import {
  analyzeUniversitySetupUsersImport,
  getActiveUniversitySetupUsersImportSession,
  getUniversitySetupUsersImportSession,
  listUniversitySetupUsersImportRows,
  listUniversitySetupUsers,
} from '@/api/university-admin/users'
import SubjectOfferingsPage from '@/features/university-setup/pages/SubjectOfferingsPage'
import SubjectsPage from '@/features/university-setup/pages/SubjectsPage'
import UsersPage from '@/features/university-setup/pages/UsersPage'
import { renderWithQueryClient } from '@/test/utils'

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

vi.mock('@/api/university-admin/users', () => ({
  analyzeUniversitySetupUsersImport: vi.fn(),
  applyUniversitySetupUsersImport: vi.fn(),
  createUniversitySetupUser: vi.fn(),
  downloadUniversityUsersTemplate: vi.fn(),
  getActiveUniversitySetupUsersImportSession: vi.fn(),
  getUniversitySetupUsersImportSession: vi.fn(),
  listUniversitySetupUsersImportRows: vi.fn(),
  listUniversitySetupUsers: vi.fn(),
  softDeleteUniversitySetupUser: vi.fn(),
  updateUniversitySetupUser: vi.fn(),
}))

vi.mock('@/api/university-admin/subjects', () => ({
  analyzeUniversitySetupSubjectsImport: vi.fn(),
  applyUniversitySetupSubjectsImport: vi.fn(),
  createUniversitySetupSubject: vi.fn(),
  deleteUniversitySetupSubject: vi.fn(),
  downloadSubjectImportTemplate: vi.fn(),
  getUniversitySetupSubjectsImportSession: vi.fn(),
  listUniversitySetupSubjects: vi.fn(),
  listUniversitySetupSubjectsImportRows: vi.fn(),
  updateUniversitySetupSubject: vi.fn(),
}))

vi.mock('@/api/university-admin/subject-offerings', () => ({
  analyzeUniversitySetupSubjectOfferingsImport: vi.fn(),
  applyUniversitySetupSubjectOfferingsImport: vi.fn(),
  createUniversitySetupSubjectOffering: vi.fn(),
  deleteUniversitySetupSubjectOffering: vi.fn(),
  downloadSubjectOfferingsTemplate: vi.fn(),
  getUniversitySetupSubjectOfferingsImportSession: vi.fn(),
  listUniversitySetupSubjectOfferings: vi.fn(),
  listUniversitySetupSubjectOfferingsImportRows: vi.fn(),
  updateUniversitySetupSubjectOffering: vi.fn(),
}))

vi.mock('@/api/academic', () => ({
  fetchAcademicModalities: vi.fn(),
  fetchAcademicTerms: vi.fn(),
}))

vi.mock('@/api/university-admin/university-setup-imports', () => ({
  getUniversitySetupReadiness: vi.fn(),
}))

async function openImportReview(params: {
  ui: ReactElement
  openLabel: string | RegExp
  dialogName: string | RegExp
  fileLabel: string | RegExp
  fileName: string
  expectedPageText?: string | RegExp
}) {
  const user = userEvent.setup()

  renderWithQueryClient(params.ui)

  await user.click(screen.getByRole('button', { name: params.openLabel }))
  const dialog = await screen.findByRole('dialog', { name: params.dialogName })

  await user.upload(
    within(dialog).getByLabelText(params.fileLabel),
    new File(['header\nvalue'], params.fileName, { type: 'text/csv' }),
  )
  await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))

  expect(await within(dialog).findByText(/Validation summary/i)).toBeInTheDocument()
  expect(within(dialog).queryByText(/Duplicate handling/i)).not.toBeInTheDocument()
  expect(await within(dialog).findByLabelText(/Rows per page/i)).toBeInTheDocument()
  expect(
    within(dialog).getByText(params.expectedPageText ?? /Page 1 of 2 \(6 total\)/i),
  ).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: /Go to previous page/i })).toBeDisabled()
  expect(within(dialog).getByRole('button', { name: /Go to next page/i })).toBeEnabled()
}

describe('University setup import review surfaces', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    navigateMock.mockReset()
    routerStateMock.location.pathname = '/university-admin/dashboard'
    routerStateMock.location.search = {
      view: 'university_setup_users',
    }

    vi.mocked(listUniversitySetupUsers).mockResolvedValue({
      users: [],
      meta: {
        roles: [
          { id: 1, name: 'student', label: 'Student' },
          { id: 2, name: 'faculty', label: 'Faculty' },
          { id: 3, name: 'department_head', label: 'Dept Head' },
        ],
        departments: [{ id: 101, name: 'College of Computer Science', shortName: 'CCS' }],
        programs: [],
      },
      pagination: { page: 1, pageSize: 10, totalItems: 0, totalPages: 1 },
    })
    vi.mocked(getUniversitySetupReadiness).mockResolvedValue({
      items: [
        {
          view: 'university_setup_subject_offerings',
          title: 'Subject Offerings',
          status: 'ready',
          message: 'Ready',
          count: 1,
          actionLabel: 'Open prerequisites',
          actionView: 'university_setup_subjects',
        },
        {
          view: 'university_setup_enrollments',
          title: 'Enrollments',
          status: 'ready',
          message: 'Ready',
          count: 1,
          actionLabel: 'Open prerequisites',
          actionView: 'university_setup_users',
        },
        {
          view: 'university_setup_historical_data',
          title: 'Historical Evaluations',
          status: 'ready',
          message: 'Ready',
          count: 1,
          actionLabel: 'Open prerequisites',
          actionView: 'evaluation_form',
        },
      ],
    })
    vi.mocked(getActiveUniversitySetupUsersImportSession).mockResolvedValue(null)
    vi.mocked(getUniversitySetupUsersImportSession).mockResolvedValue({
      sessionId: 91,
      status: 'ready_for_apply',
      sourceFilename: 'users.csv',
      rowsDetected: 11,
      validRows: 11,
      warningCount: 0,
      errorCount: 0,
      globalErrors: [],
      lastErrorCode: null,
      lastErrorMessage: null,
      hasStagedRows: true,
      createdAt: '2026-04-11T08:00:00.000Z',
      updatedAt: '2026-04-11T08:00:00.000Z',
      completedAt: null,
      expiresAt: '2026-04-12T08:00:00.000Z',
      duplicateMatches: [],
      instructorConflicts: [],
      result: null,
    })
    vi.mocked(analyzeUniversitySetupUsersImport).mockResolvedValue({
      sessionId: 91,
      status: 'ready_for_apply',
      sourceFilename: 'users.csv',
      rowsDetected: 11,
      validRows: 11,
      warningCount: 0,
      errorCount: 0,
      globalErrors: [],
      lastErrorCode: null,
      lastErrorMessage: null,
      hasStagedRows: true,
      createdAt: '2026-04-11T08:00:00.000Z',
      updatedAt: '2026-04-11T08:00:00.000Z',
      completedAt: null,
      expiresAt: '2026-04-12T08:00:00.000Z',
      duplicateMatches: [],
      instructorConflicts: [],
      result: null,
    })
    vi.mocked(listUniversitySetupUsersImportRows).mockResolvedValue({
      rows: Array.from({ length: 10 }, (_, index) => ({
        rowNumber: index + 2,
        role: 'student' as const,
        schoolId: `202400${index + 1}`,
        lastName: `Dela Cruz ${index + 1}`,
        firstName: 'Ana',
        middleName: null,
        departmentAlias: 'CCS',
        programCode: null,
        assignAsDepartmentHead: false,
        status: 'valid' as const,
        messages: [],
        departmentName: 'College of Computer Science',
        programName: null,
      })),
      pagination: {
        page: 1,
        pageSize: 10,
        totalItems: 11,
        totalPages: 2,
      },
    })

    vi.mocked(listUniversitySetupSubjects).mockResolvedValue({
      subjects: [],
      pagination: { page: 1, pageSize: 5, totalItems: 0, totalPages: 1 },
    })
    vi.mocked(analyzeUniversitySetupSubjectsImport).mockResolvedValue({
      sessionId: 81,
      status: 'ready_for_apply',
      sourceFilename: 'subjects.csv',
      rowsDetected: 6,
      validRows: 6,
      warningCount: 0,
      errorCount: 0,
      globalErrors: [],
      lastErrorCode: null,
      lastErrorMessage: null,
      hasStagedRows: true,
      createdAt: '2026-04-11T08:00:00.000Z',
      updatedAt: '2026-04-11T08:00:00.000Z',
      completedAt: null,
      expiresAt: '2026-04-12T08:00:00.000Z',
      duplicateMatches: [],
      instructorConflicts: [],
      result: null,
    })
    vi.mocked(getUniversitySetupSubjectsImportSession).mockResolvedValue({
      sessionId: 81,
      status: 'ready_for_apply',
      sourceFilename: 'subjects.csv',
      rowsDetected: 6,
      validRows: 6,
      warningCount: 0,
      errorCount: 0,
      globalErrors: [],
      lastErrorCode: null,
      lastErrorMessage: null,
      hasStagedRows: true,
      createdAt: '2026-04-11T08:00:00.000Z',
      updatedAt: '2026-04-11T08:00:00.000Z',
      completedAt: null,
      expiresAt: '2026-04-12T08:00:00.000Z',
      duplicateMatches: [],
      instructorConflicts: [],
      result: null,
    })
    vi.mocked(listUniversitySetupSubjectsImportRows).mockResolvedValue({
      rows: Array.from({ length: 5 }, (_, index) => ({
        rowNumber: index + 2,
        subjectCode: `CHEM10${index + 1}`,
        subjectTitle: `General Chemistry ${index + 1}`,
        status: 'valid' as const,
        messages: [],
      })),
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 6,
        totalPages: 2,
      },
    })

    vi.mocked(listUniversitySetupSubjectOfferings).mockResolvedValue({
      offerings: [],
      subjects: [{ id: 101, courseCode: 'CHEM101', descriptiveTitle: 'General Chemistry' }],
      faculty: [{ id: 201, fullName: 'Prof. Maria Santos' }],
      pagination: { page: 1, pageSize: 5, totalItems: 0, totalPages: 1 },
    })
    vi.mocked(fetchAcademicTerms).mockResolvedValue([
      {
        id: 1,
        year_start: 2025,
        year_end: 2026,
        label: 'AY 2025 - 2026',
        is_active: true,
        can_retire: true,
        retire_lock_message: null,
        version: 1,
        owned_by_tenant: true,
        source: 'tenant',
        terms: [{ id: 301, semester: '1st Semester', label: '1st Semester' }],
      },
    ])
    vi.mocked(fetchAcademicModalities).mockResolvedValue([
      { id: 401, name: 'Face-to-Face', label: 'Face-to-Face' },
    ])
    vi.mocked(analyzeUniversitySetupSubjectOfferingsImport).mockResolvedValue({
      sessionId: 82,
      status: 'ready_for_apply',
      sourceFilename: 'offerings.csv',
      rowsDetected: 6,
      validRows: 6,
      warningCount: 0,
      errorCount: 0,
      globalErrors: [],
      lastErrorCode: null,
      lastErrorMessage: null,
      hasStagedRows: true,
      createdAt: '2026-04-11T08:00:00.000Z',
      updatedAt: '2026-04-11T08:00:00.000Z',
      completedAt: null,
      expiresAt: '2026-04-12T08:00:00.000Z',
      duplicateMatches: [],
      instructorConflicts: [],
      result: null,
    })
    vi.mocked(getUniversitySetupSubjectOfferingsImportSession).mockResolvedValue({
      sessionId: 82,
      status: 'ready_for_apply',
      sourceFilename: 'offerings.csv',
      rowsDetected: 6,
      validRows: 6,
      warningCount: 0,
      errorCount: 0,
      globalErrors: [],
      lastErrorCode: null,
      lastErrorMessage: null,
      hasStagedRows: true,
      createdAt: '2026-04-11T08:00:00.000Z',
      updatedAt: '2026-04-11T08:00:00.000Z',
      completedAt: null,
      expiresAt: '2026-04-12T08:00:00.000Z',
      duplicateMatches: [],
      instructorConflicts: [],
      result: null,
    })
    vi.mocked(listUniversitySetupSubjectOfferingsImportRows).mockResolvedValue({
      rows: Array.from({ length: 5 }, (_, index) => ({
        rowNumber: index + 2,
        academicYearLabel: '2025-2026',
        semester: '1st Semester',
        modality: 'Face-to-Face',
        edpCode: `${index + 16}`.padStart(5, '0'),
        subjectCode: 'CHEM101',
        facultySchoolId: '20240021',
        subjectType: 'Standard',
        days: 'MWF',
        startTime: '08:00',
        endTime: '09:00',
        room: `RM-20${index + 1}`,
        status: 'valid' as const,
        messages: [],
        courseCode: 'CHEM101',
        descriptiveTitle: `General Chemistry ${index + 1}`,
        instructorName: 'Prof. Maria Santos',
        academicTermLabel: '2025-2026 · 1st Semester',
      })),
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 6,
        totalPages: 2,
      },
    })
  })

  it('shows pagination in the users import review preview', async () => {
    routerStateMock.location.search = {
      view: 'university_setup_users',
      importSessionId: '91',
    }

    renderWithQueryClient(<UsersPage />)

    const dialog = await screen.findByRole('dialog', { name: /Import Users/i })

    expect(await within(dialog).findByText(/Validation summary/i)).toBeInTheDocument()
    expect(within(dialog).queryByText(/Duplicate handling/i)).not.toBeInTheDocument()
    expect(await within(dialog).findByLabelText(/Rows per page/i)).toBeInTheDocument()
    expect(await within(dialog).findByText(/Page 1 of 2 \(11 total\)/i)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /Go to previous page/i })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: /Go to next page/i })).toBeEnabled()
    expect(listUniversitySetupUsersImportRows).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 91,
        status: 'all',
        page: 1,
        pageSize: 5,
      }),
    )
  })

  it('shows pagination in the subjects import review preview', async () => {
    await openImportReview({
      ui: <SubjectsPage />,
      openLabel: /^Import$/i,
      dialogName: /Import Subjects/i,
      fileLabel: /CSV File/i,
      fileName: 'subjects.csv',
    })
  })

  it('shows pagination in the subject offerings import review preview', async () => {
    await openImportReview({
      ui: <SubjectOfferingsPage />,
      openLabel: /^Import$/i,
      dialogName: /Import Subject Offerings/i,
      fileLabel: /CSV File/i,
      fileName: 'offerings.csv',
    })
  })

  it('keeps subject offerings validation details visible when analysis fails with staged rows', async () => {
    vi.mocked(analyzeUniversitySetupSubjectOfferingsImport).mockResolvedValue({
      sessionId: 82,
      status: 'analysis_failed',
      sourceFilename: 'offerings.csv',
      rowsDetected: 1,
      validRows: 0,
      warningCount: 0,
      errorCount: 1,
      globalErrors: [],
      lastErrorCode: 'IMPORT_VALIDATION_FAILED',
      lastErrorMessage: 'Resolve all import errors before applying the file.',
      hasStagedRows: true,
      createdAt: '2026-04-11T08:00:00.000Z',
      updatedAt: '2026-04-11T08:00:00.000Z',
      completedAt: null,
      expiresAt: '2026-04-12T08:00:00.000Z',
      duplicateMatches: [],
      result: null,
    })
    vi.mocked(getUniversitySetupSubjectOfferingsImportSession).mockResolvedValue({
      sessionId: 82,
      status: 'analysis_failed',
      sourceFilename: 'offerings.csv',
      rowsDetected: 1,
      validRows: 0,
      warningCount: 0,
      errorCount: 1,
      globalErrors: [],
      lastErrorCode: 'IMPORT_VALIDATION_FAILED',
      lastErrorMessage: 'Resolve all import errors before applying the file.',
      hasStagedRows: true,
      createdAt: '2026-04-11T08:00:00.000Z',
      updatedAt: '2026-04-11T08:00:00.000Z',
      completedAt: null,
      expiresAt: '2026-04-12T08:00:00.000Z',
      duplicateMatches: [],
      result: null,
    })
    vi.mocked(listUniversitySetupSubjectOfferingsImportRows).mockResolvedValue({
      rows: [
        {
          rowNumber: 2,
          academicYearLabel: '2025-2026',
          semester: '1st Semester',
          modality: 'Face-to-Face',
          edpCode: '00016',
          subjectCode: 'CHEM101',
          facultySchoolId: '20240021',
          subjectType: 'BadType',
          days: 'MWF',
          startTime: '09:00',
          endTime: '08:00',
          room: 'RM-201',
          status: 'error',
          messages: ['End time must be later than start time.'],
          courseCode: 'CHEM101',
          descriptiveTitle: 'General Chemistry',
          instructorName: 'Prof. Maria Santos',
          academicTermLabel: '2025-2026 · 1st Semester',
        },
      ],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 1,
        totalPages: 1,
      },
    })

    const user = userEvent.setup()

    renderWithQueryClient(<SubjectOfferingsPage />)

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = await screen.findByRole('dialog', { name: /Import Subject Offerings/i })

    await user.upload(
      within(dialog).getByLabelText(/CSV File/i),
      new File(['header\nvalue'], 'offerings.csv', { type: 'text/csv' }),
    )
    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))

    expect(await within(dialog).findByText(/Validation summary/i)).toBeInTheDocument()
    expect(within(dialog).queryByText(/Import analysis failed/i)).not.toBeInTheDocument()
    expect(
      await within(dialog).findByText(/End time must be later than start time\./i),
    ).toBeInTheDocument()
    expect(listUniversitySetupSubjectOfferingsImportRows).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 82,
        status: 'issue',
      }),
    )
  })
})
