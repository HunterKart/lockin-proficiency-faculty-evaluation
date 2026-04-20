import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  analyzeUniversitySetupSubjectsImport,
  applyUniversitySetupSubjectsImport,
  createUniversitySetupSubject,
  discardUniversitySetupSubjectsImportSession,
  deleteUniversitySetupSubject,
  downloadSubjectImportTemplate,
  getActiveUniversitySetupSubjectsImportSession,
  getUniversitySetupSubjectsImportSession,
  listUniversitySetupSubjects,
  listUniversitySetupSubjectsImportRows,
  updateUniversitySetupSubject,
} from '@/api/university-admin/subjects'
import SubjectsPage from '@/features/university-setup/pages/SubjectsPage'
import { renderWithQueryClient } from '@/test/utils'

const navigateMock = vi.fn()
const routerStateMock = {
  location: {
    pathname: '/university-admin/dashboard',
    search: {
      view: 'university_setup_subjects',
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

vi.mock('@/api/university-admin/subjects', () => ({
  analyzeUniversitySetupSubjectsImport: vi.fn(),
  applyUniversitySetupSubjectsImport: vi.fn(),
  discardUniversitySetupSubjectsImportSession: vi.fn(),
  listUniversitySetupSubjects: vi.fn(),
  createUniversitySetupSubject: vi.fn(),
  updateUniversitySetupSubject: vi.fn(),
  deleteUniversitySetupSubject: vi.fn(),
  downloadSubjectImportTemplate: vi.fn(),
  getActiveUniversitySetupSubjectsImportSession: vi.fn(),
  getUniversitySetupSubjectsImportSession: vi.fn(),
  listUniversitySetupSubjectsImportRows: vi.fn(),
}))

const MOCK_RESPONSE = {
  subjects: [
    {
      id: 1,
      courseCode: 'ENGL 100',
      descriptiveTitle: 'Communication Arts',
    },
    {
      id: 2,
      courseCode: 'CC-COMPROG11',
      descriptiveTitle: 'Computer Programming 1',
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
  sessionId: 41,
  status: 'ready_for_apply' as const,
  sourceFilename: 'subjects.csv',
  rowsDetected: 2,
  validRows: 2,
  warningCount: 1,
  errorCount: 0,
  globalErrors: [],
  lastErrorCode: null,
  lastErrorMessage: null,
  hasStagedRows: true,
  createdAt: '2026-04-12T08:00:00.000Z',
  updatedAt: '2026-04-12T08:02:00.000Z',
  completedAt: null,
  expiresAt: '2026-04-13T08:00:00.000Z',
  duplicateMatches: [
    {
      rowNumber: 3,
      subjectCode: 'ENGL 100',
      subjectTitle: 'Communication Arts',
      existingId: 1,
      existingCourseCode: 'ENGL 100',
      existingDescriptiveTitle: 'Communication Arts',
    },
  ],
  result: null,
}

const COMPLETED_IMPORT_SESSION = {
  ...READY_IMPORT_SESSION,
  status: 'completed' as const,
  completedAt: '2026-04-12T08:05:00.000Z',
  result: {
    rowsDetected: 2,
    validRows: 2,
    warningCount: 1,
    errorCount: 0,
    subjectsCreated: 1,
    subjectsUpdated: 1,
    subjectsSkipped: 0,
  },
}

const QUEUED_IMPORT_SESSION = {
  ...READY_IMPORT_SESSION,
  status: 'apply_queued' as const,
}

describe('SubjectsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routerStateMock.location.search = {
      view: 'university_setup_subjects',
    }
    vi.mocked(listUniversitySetupSubjects).mockImplementation(async (params) => {
      const query = params?.q?.trim().toLowerCase() ?? ''
      const subjects = MOCK_RESPONSE.subjects.filter((subject) =>
        query.length === 0
          ? true
          : `${subject.courseCode} ${subject.descriptiveTitle ?? ''}`.toLowerCase().includes(query),
      )
      return {
        subjects,
        pagination: {
          page: params?.page ?? 1,
          pageSize: params?.pageSize ?? 5,
          totalItems: subjects.length,
          totalPages: 1,
        },
      }
    })
    vi.mocked(analyzeUniversitySetupSubjectsImport).mockResolvedValue(
      structuredClone(READY_IMPORT_SESSION),
    )
    vi.mocked(applyUniversitySetupSubjectsImport).mockResolvedValue(
      structuredClone(COMPLETED_IMPORT_SESSION),
    )
    vi.mocked(discardUniversitySetupSubjectsImportSession).mockResolvedValue({
      sessionId: READY_IMPORT_SESSION.sessionId,
      discarded: true,
    })
    vi.mocked(getActiveUniversitySetupSubjectsImportSession).mockResolvedValue(null)
    vi.mocked(getUniversitySetupSubjectsImportSession).mockResolvedValue(
      structuredClone(READY_IMPORT_SESSION),
    )
    vi.mocked(listUniversitySetupSubjectsImportRows).mockResolvedValue({
      rows: [
        {
          rowNumber: 2,
          subjectCode: 'CHEM101',
          subjectTitle: 'General Chemistry',
          status: 'valid',
          messages: [],
        },
        {
          rowNumber: 3,
          subjectCode: 'ENGL 100',
          subjectTitle: 'Communication Arts',
          status: 'warning',
          messages: ['Subject code "ENGL 100" already exists in your university.'],
        },
      ],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 2,
        totalPages: 1,
      },
    })
    vi.mocked(createUniversitySetupSubject).mockResolvedValue(MOCK_RESPONSE.subjects[0])
    vi.mocked(updateUniversitySetupSubject).mockResolvedValue(MOCK_RESPONSE.subjects[1])
    vi.mocked(deleteUniversitySetupSubject).mockResolvedValue()
    vi.mocked(downloadSubjectImportTemplate).mockImplementation(() => {})
  })

  it('loads real subjects, keeps import visible, and does not show a department field', async () => {
    renderWithQueryClient(<SubjectsPage />)

    expect(await screen.findByText('ENGL 100')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Import$/i })).toBeEnabled()
    expect(screen.queryByRole('columnheader', { name: /^Department$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Filter by Department/i })).not.toBeInTheDocument()
  })

  it('filters backend-loaded subjects by search term', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectsPage />)
    expect(await screen.findByText('Communication Arts')).toBeInTheDocument()

    await user.type(screen.getByRole('textbox', { name: /Search subjects/i }), 'comprog')

    expect(await screen.findByText('Computer Programming 1')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('Communication Arts')).not.toBeInTheDocument()
    })
  })

  it('creates a subject from the add modal', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectsPage />)
    await screen.findByText('ENGL 100')

    await user.click(screen.getByRole('button', { name: /Add subject/i }))
    const dialog = await screen.findByRole('dialog', { name: /Add New Subject/i })

    expect(within(dialog).queryByLabelText(/^Department/i)).not.toBeInTheDocument()

    await user.type(within(dialog).getByLabelText(/Course Code/i), 'MATH 100')
    await user.type(within(dialog).getByLabelText(/Descriptive Title/i), 'College Mathematics')
    await user.click(within(dialog).getByRole('button', { name: /^Add Subject$/i }))

    expect(createUniversitySetupSubject).toHaveBeenCalledWith({
      courseCode: 'MATH 100',
      descriptiveTitle: 'College Mathematics',
    })
  })

  it('updates a subject from the edit modal', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectsPage />)
    await screen.findByText('CC-COMPROG11')

    await user.click(screen.getByRole('button', { name: /Edit subject CC-COMPROG11/i }))
    const dialog = await screen.findByRole('dialog', { name: /Edit Subject/i })

    const titleInput = within(dialog).getByLabelText(/Descriptive Title/i)
    await user.clear(titleInput)
    await user.type(titleInput, 'Intro to Programming')
    await user.click(within(dialog).getByRole('button', { name: /Save Changes/i }))

    expect(updateUniversitySetupSubject).toHaveBeenCalledWith(2, {
      courseCode: 'CC-COMPROG11',
      descriptiveTitle: 'Intro to Programming',
    })
  })

  it('deletes a subject from the delete dialog', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectsPage />)
    await screen.findByText('ENGL 100')

    await user.click(screen.getByRole('button', { name: /Archive subject ENGL 100/i }))
    await user.click(screen.getByRole('button', { name: /^Archive$/i }))

    expect(deleteUniversitySetupSubject).toHaveBeenCalledWith(1)
  })

  it('downloads the subjects import template', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectsPage />)
    await screen.findByText('ENGL 100')

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    await user.click(screen.getByRole('button', { name: /Download import template/i }))

    expect(downloadSubjectImportTemplate).toHaveBeenCalledTimes(1)
  })

  it('analyzes and applies a subjects import file', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectsPage />)
    await screen.findByText('ENGL 100')

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = await screen.findByRole('dialog', { name: /Import Subjects/i })

    const fileInput = within(dialog).getByLabelText(/CSV File/i)
    const file = new File(
      [
        'subject_code,subject_title\n' +
          'CHEM101,General Chemistry\n' +
          'ENGL 100,Communication Arts\n',
      ],
      'subjects.csv',
      { type: 'text/csv' },
    )
    await user.upload(fileInput, file)
    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))

    await waitFor(() => expect(analyzeUniversitySetupSubjectsImport).toHaveBeenCalledTimes(1))
    const reviewDialog = await screen.findByRole('dialog', { name: /Import Subjects/i })
    expect(await within(reviewDialog).findByText(/Validation summary/i)).toBeInTheDocument()
    expect(await within(reviewDialog).findByText(/1 duplicate match detected/i)).toBeInTheDocument()

    await user.click(within(reviewDialog).getByRole('button', { name: /Import Rows/i }))

    await waitFor(() =>
      expect(applyUniversitySetupSubjectsImport).toHaveBeenCalledWith({
        sessionId: 41,
        duplicateMode: 'replace',
      }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /Import Subjects/i })).not.toBeInTheDocument(),
    )
  })

  it('does not refetch subjects list while import is only queued', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    vi.mocked(applyUniversitySetupSubjectsImport).mockResolvedValueOnce(
      structuredClone(QUEUED_IMPORT_SESSION),
    )

    renderWithQueryClient(<SubjectsPage />)
    await screen.findByText('ENGL 100')
    const initialListCalls = vi.mocked(listUniversitySetupSubjects).mock.calls.length

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = await screen.findByRole('dialog', { name: /Import Subjects/i })
    await user.upload(
      within(dialog).getByLabelText(/CSV File/i),
      new File(['subject_code,subject_title\nCHEM101,General Chemistry\n'], 'subjects.csv', {
        type: 'text/csv',
      }),
    )
    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))
    const reviewDialog = await screen.findByRole('dialog', { name: /Import Subjects/i })
    await user.click(within(reviewDialog).getByRole('button', { name: /Import Rows/i }))

    await waitFor(() =>
      expect(applyUniversitySetupSubjectsImport).toHaveBeenCalledWith({
        sessionId: 41,
        duplicateMode: 'replace',
      }),
    )
    expect(listUniversitySetupSubjects).toHaveBeenCalledTimes(initialListCalls)
  })
})
