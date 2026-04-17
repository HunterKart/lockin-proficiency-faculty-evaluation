import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchAcademicTerms } from '@/api/academic'
import {
  getUniversitySetupReadiness,
  listUniversitySetupImportSessions,
} from '@/api/university-admin/university-setup-imports'
import {
  analyzeUniversitySetupEnrollmentImport,
  applyUniversitySetupEnrollmentImport,
  archiveUniversitySetupEnrollment,
  archiveUniversitySetupClosedTermEnrollments,
  createUniversitySetupEnrollment,
  discardUniversitySetupEnrollmentImportSession,
  downloadEnrollmentImportTemplate,
  getUniversitySetupEnrollmentClosedTermArchivePreview,
  getActiveUniversitySetupEnrollmentImportSession,
  getUniversitySetupEnrollmentImportSession,
  listUniversitySetupEnrollmentStudentOptions,
  listUniversitySetupEnrollmentSubjectOfferingOptions,
  listUniversitySetupEnrollmentImportRows,
  listUniversitySetupEnrollments,
  restoreUniversitySetupEnrollment,
} from '@/api/university-admin/enrollments'
import EnrollmentsPage from '@/features/university-setup/pages/EnrollmentsPage'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

const navigateMock = vi.fn()
const routerStateMock = {
  location: {
    pathname: '/university-admin/dashboard',
    search: {
      view: 'university_setup_enrollments',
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

vi.mock('@/api/university-admin/enrollments', () => ({
  listUniversitySetupEnrollments: vi.fn(),
  createUniversitySetupEnrollment: vi.fn(),
  updateUniversitySetupEnrollment: vi.fn(),
  archiveUniversitySetupEnrollment: vi.fn(),
  archiveUniversitySetupClosedTermEnrollments: vi.fn(),
  restoreUniversitySetupEnrollment: vi.fn(),
  analyzeUniversitySetupEnrollmentImport: vi.fn(),
  applyUniversitySetupEnrollmentImport: vi.fn(),
  discardUniversitySetupEnrollmentImportSession: vi.fn(),
  downloadEnrollmentImportTemplate: vi.fn(),
  getUniversitySetupEnrollmentClosedTermArchivePreview: vi.fn(),
  getActiveUniversitySetupEnrollmentImportSession: vi.fn(),
  getUniversitySetupEnrollmentImportSession: vi.fn(),
  listUniversitySetupEnrollmentImportRows: vi.fn(),
  listUniversitySetupEnrollmentStudentOptions: vi.fn(),
  listUniversitySetupEnrollmentSubjectOfferingOptions: vi.fn(),
}))

vi.mock('@/api/university-admin/university-setup-imports', () => ({
  getUniversitySetupReadiness: vi.fn(),
  listUniversitySetupImportSessions: vi.fn(),
}))

vi.mock('@/api/academic', () => ({
  fetchAcademicTerms: vi.fn(),
}))

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

const READY_IMPORT_SESSION = {
  sessionId: 61,
  status: 'ready_for_apply' as const,
  sourceFilename: 'enrollments.csv',
  rowsDetected: 2,
  validRows: 2,
  warningCount: 1,
  errorCount: 0,
  globalErrors: [],
  lastErrorCode: null,
  lastErrorMessage: null,
  hasStagedRows: true,
  createdAt: '2026-04-12T09:30:00.000Z',
  updatedAt: '2026-04-12T09:31:00.000Z',
  completedAt: null,
  expiresAt: '2026-04-13T09:30:00.000Z',
  duplicateMatches: [
    {
      rowNumber: 3,
      studentSchoolId: '23210814',
      edpCode: '452',
      existingId: 77,
      existingStudentName: 'Lia Ramos',
      existingCourseCode: 'HRM35',
      existingAcademicTermLabel: '2025-2026 · 1st Semester',
    },
  ],
  result: null,
}

const COMPLETED_IMPORT_SESSION = {
  ...READY_IMPORT_SESSION,
  status: 'completed' as const,
  completedAt: '2026-04-12T09:35:00.000Z',
  result: {
    rowsDetected: 2,
    validRows: 2,
    warningCount: 1,
    errorCount: 0,
    enrollmentsCreated: 1,
    enrollmentsSkipped: 1,
  },
}

const QUEUED_IMPORT_SESSION = {
  ...READY_IMPORT_SESSION,
  status: 'apply_queued' as const,
}

const ACTIVE_RECORDS_RESPONSE = {
  enrollments: [
    {
      id: 1,
      studentId: 11,
      studentSchoolId: '23210792',
      studentName: 'Maria Delos Santos',
      departmentName: 'College of Science',
      programName: 'BS Chemistry',
      subjectOfferingId: 101,
      edpCode: '16',
      courseCode: 'CHEM101',
      descriptiveTitle: 'General Chemistry',
      instructorName: 'Dr. Cruz',
      academicTermLabel: '2025-2026 · 1st Semester',
      scheduleLabel: 'MWF 09:00-10:00 · Room 101',
      archivedAt: null,
    },
  ],
  students: [
    {
      id: 11,
      schoolId: '23210792',
      fullName: 'Maria Delos Santos',
      departmentName: 'College of Science',
      programName: 'BS Chemistry',
    },
    {
      id: 12,
      schoolId: '23210814',
      fullName: 'Lia Ramos',
      departmentName: 'College of Hospitality',
      programName: 'BS HRM',
    },
  ],
  subjectOfferings: [
    {
      id: 101,
      edpCode: '16',
      courseCode: 'CHEM101',
      descriptiveTitle: 'General Chemistry',
      instructorName: 'Dr. Cruz',
      academicTermLabel: '2025-2026 · 1st Semester',
      scheduleLabel: 'MWF 09:00-10:00 · Room 101',
    },
    {
      id: 102,
      edpCode: '452',
      courseCode: 'HRM35',
      descriptiveTitle: 'Hospitality Management Operations',
      instructorName: 'Prof. Santos',
      academicTermLabel: '2025-2026 · 1st Semester',
      scheduleLabel: 'TTH 13:00-14:30 · Lab 4',
    },
  ],
  pagination: {
    page: 1,
    pageSize: 5,
    totalItems: 1,
    totalPages: 1,
  },
}

const ARCHIVED_RECORDS_RESPONSE = {
  ...ACTIVE_RECORDS_RESPONSE,
  enrollments: [
    {
      ...ACTIVE_RECORDS_RESPONSE.enrollments[0],
      id: 2,
      archivedAt: '2026-04-11T09:00:00.000Z',
    },
  ],
}

const MOCK_TERMS = [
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
    terms: [
      { id: 301, semester: '1st Semester', label: '1st Semester' },
      { id: 302, semester: '2nd Semester', label: '2nd Semester' },
    ],
  },
]

describe('EnrollmentsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routerStateMock.location.search = {
      view: 'university_setup_enrollments',
    }

    vi.mocked(listUniversitySetupEnrollments).mockImplementation(async (params) => {
      if (params?.status === 'archived') {
        return structuredClone(ARCHIVED_RECORDS_RESPONSE)
      }
      if (params?.status === 'all') {
        return structuredClone({
          ...ACTIVE_RECORDS_RESPONSE,
          enrollments: [
            ACTIVE_RECORDS_RESPONSE.enrollments[0],
            ARCHIVED_RECORDS_RESPONSE.enrollments[0],
          ],
          pagination: {
            page: 1,
            pageSize: 5,
            totalItems: 2,
            totalPages: 1,
          },
        })
      }
      return structuredClone(ACTIVE_RECORDS_RESPONSE)
    })
    vi.mocked(fetchAcademicTerms).mockResolvedValue(structuredClone(MOCK_TERMS))
    vi.mocked(listUniversitySetupEnrollmentStudentOptions).mockImplementation(async (params) => {
      const query = params?.q?.trim().toLowerCase() ?? ''
      return ACTIVE_RECORDS_RESPONSE.students.filter((student) =>
        `${student.schoolId} ${student.fullName}`.toLowerCase().includes(query),
      )
    })
    vi.mocked(listUniversitySetupEnrollmentSubjectOfferingOptions).mockImplementation(
      async (params) => {
        const query = params?.q?.trim().toLowerCase() ?? ''
        return ACTIVE_RECORDS_RESPONSE.subjectOfferings.filter((offering) =>
          `${offering.edpCode} ${offering.courseCode} ${offering.descriptiveTitle}`
            .toLowerCase()
            .includes(query),
        )
      },
    )

    vi.mocked(listUniversitySetupImportSessions).mockResolvedValue({
      items: [
        {
          sessionId: 11,
          importType: 'enrollments',
          status: 'completed',
          sourceFilename: 'enrollments_sy_2025_term1.csv',
          rowsDetected: 1248,
          validRows: 1240,
          warningCount: 6,
          errorCount: 2,
          globalErrors: [],
          lastErrorCode: null,
          lastErrorMessage: null,
          hasStagedRows: false,
          createdAt: '2026-04-04T10:00:00+08:00',
          updatedAt: '2026-04-04T10:15:00+08:00',
          completedAt: '2026-04-04T10:15:00+08:00',
          expiresAt: '2026-04-05T10:00:00+08:00',
          createdByUserId: 7,
          createdByDisplayName: 'Alice Admin',
          resultSummary: { enrollmentsCreated: 1240, enrollmentsSkipped: 8 },
        },
      ],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 1,
        totalPages: 1,
      },
      summary: {
        totalCount: 1,
        inProgressCount: 0,
        readyForReviewCount: 0,
        failedCount: 0,
        completedCount: 1,
      },
    })

    vi.mocked(getUniversitySetupReadiness).mockResolvedValue({
      items: [
        {
          view: 'university_setup_enrollments',
          title: 'Enrollments',
          status: 'ready',
          message: 'Ready',
          actionLabel: null,
          actionView: null,
          count: 1,
        },
      ],
    })

    vi.mocked(createUniversitySetupEnrollment).mockResolvedValue(
      structuredClone(ACTIVE_RECORDS_RESPONSE.enrollments[0]),
    )
    vi.mocked(archiveUniversitySetupEnrollment).mockResolvedValue()
    vi.mocked(getUniversitySetupEnrollmentClosedTermArchivePreview).mockResolvedValue({
      terms: [
        {
          schoolTermId: 201,
          academicTermLabel: '2024-2025 · 2nd Semester',
          activeEnrollmentCount: 18,
        },
      ],
      totalEligibleEnrollments: 18,
    })
    vi.mocked(archiveUniversitySetupClosedTermEnrollments).mockResolvedValue({
      schoolTermId: 201,
      academicTermLabel: '2024-2025 · 2nd Semester',
      archivedEnrollmentCount: 18,
    })
    vi.mocked(restoreUniversitySetupEnrollment).mockResolvedValue(
      structuredClone(ACTIVE_RECORDS_RESPONSE.enrollments[0]),
    )
    vi.mocked(analyzeUniversitySetupEnrollmentImport).mockResolvedValue(
      structuredClone(READY_IMPORT_SESSION),
    )
    vi.mocked(applyUniversitySetupEnrollmentImport).mockResolvedValue(
      structuredClone(COMPLETED_IMPORT_SESSION),
    )
    vi.mocked(discardUniversitySetupEnrollmentImportSession).mockResolvedValue({
      sessionId: READY_IMPORT_SESSION.sessionId,
      discarded: true,
    })
    vi.mocked(getActiveUniversitySetupEnrollmentImportSession).mockResolvedValue(null)
    vi.mocked(getUniversitySetupEnrollmentImportSession).mockResolvedValue(
      structuredClone(READY_IMPORT_SESSION),
    )
    vi.mocked(listUniversitySetupEnrollmentImportRows).mockResolvedValue({
      rows: [
        {
          rowNumber: 2,
          studentSchoolId: '23210792',
          edpCode: '16',
          status: 'valid',
          messages: [],
          studentName: 'Maria Delos Santos',
          courseCode: 'CHEM101',
          descriptiveTitle: 'General Chemistry',
          academicTermLabel: '2025-2026 · 1st Semester',
        },
        {
          rowNumber: 3,
          studentSchoolId: '23210814',
          edpCode: '452',
          status: 'warning',
          messages: ['This student is already enrolled in the selected subject offering.'],
          studentName: 'Lia Ramos',
          courseCode: 'HRM35',
          descriptiveTitle: 'Hospitality Management Operations',
          academicTermLabel: '2025-2026 · 1st Semester',
        },
      ],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 2,
        totalPages: 1,
      },
    })
  })

  it('splits records and option loading while defaulting records to current scope', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    renderWithQueryClient(<EnrollmentsPage />)

    await waitFor(() => expect(listUniversitySetupEnrollments).toHaveBeenCalled())

    expect(vi.mocked(listUniversitySetupEnrollments)).toHaveBeenCalledWith(
      expect.objectContaining({
        currentOnly: true,
        includeOptions: false,
        includeRecords: true,
      }),
    )

    await user.click(await screen.findByRole('button', { name: /Add Enrollment/i }))

    await waitFor(() =>
      expect(listUniversitySetupEnrollmentStudentOptions).toHaveBeenCalledWith({
        q: '',
        limit: 25,
      }),
    )
    await waitFor(() =>
      expect(listUniversitySetupEnrollmentSubjectOfferingOptions).toHaveBeenCalledWith({
        q: '',
        schoolTermId: null,
        currentOnly: true,
        limit: 25,
      }),
    )
  })

  it('shows records tab by default and exposes import history as a second tab', async () => {
    renderWithQueryClient(<EnrollmentsPage />)

    expect(await screen.findByText(/Maria Delos Santos/i)).toBeVisible()
    const importButton = screen.getByRole('button', { name: /^Import$/i })
    const addButton = screen.getByRole('button', { name: /Add Enrollment/i })
    expect(importButton).toBeVisible()
    expect(addButton).toBeVisible()
    expect(
      importButton.compareDocumentPosition(addButton) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(screen.getByRole('tab', { name: /^Records$/i })).toHaveAttribute('data-state', 'active')
    expect(screen.getByRole('tab', { name: /Import History/i })).toBeVisible()
  })

  it('keeps import and add actions disabled while bootstrap data is still loading', () => {
    let resolveRecords: ((value: typeof ACTIVE_RECORDS_RESPONSE) => void) | null = null
    let resolveReadiness:
      | ((value: Awaited<ReturnType<typeof getUniversitySetupReadiness>>) => void)
      | null = null

    vi.mocked(listUniversitySetupEnrollments).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRecords = resolve
        }),
    )
    vi.mocked(getUniversitySetupReadiness).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveReadiness = resolve
        }),
    )

    renderWithQueryClient(<EnrollmentsPage />)

    expect(screen.getByRole('button', { name: /^Import$/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Add Enrollment/i })).toBeDisabled()

    resolveRecords?.(structuredClone(ACTIVE_RECORDS_RESPONSE))
    resolveReadiness?.({
      items: [
        {
          view: 'university_setup_enrollments',
          title: 'Enrollments',
          status: 'ready',
          message: 'Ready',
          actionLabel: null,
          actionView: null,
          count: 1,
        },
      ],
    })
  })

  it('creates a manual enrollment from the records tab dialog', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    renderWithQueryClient(<EnrollmentsPage />)

    await screen.findByText(/Maria Delos Santos/i)
    await user.click(screen.getByRole('button', { name: /Add Enrollment/i }))

    const dialog = screen.getByRole('dialog', { name: /Add Enrollment/i })
    await waitFor(() => expect(listUniversitySetupEnrollmentStudentOptions).toHaveBeenCalled())
    await waitFor(() =>
      expect(listUniversitySetupEnrollmentSubjectOfferingOptions).toHaveBeenCalled(),
    )
    await selectOptionByLabel(user, /Student/i, /23210814 • Lia Ramos/i, dialog)
    await selectOptionByLabel(
      user,
      /Subject Offering/i,
      /452 • HRM35 • Hospitality Management Operations/i,
      dialog,
    )
    await user.click(within(dialog).getByRole('button', { name: /Add Enrollment/i }))

    await waitFor(() =>
      expect(createUniversitySetupEnrollment).toHaveBeenCalledWith({
        studentId: 12,
        subjectOfferingId: 102,
      }),
    )
  })

  it('archives an active enrollment and restores an archived one', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    renderWithQueryClient(<EnrollmentsPage />)

    await screen.findByText(/Maria Delos Santos/i)
    await user.click(screen.getByRole('button', { name: /Archive enrollment for 23210792/i }))
    await user.click(screen.getByRole('button', { name: /^Archive$/i }))
    await waitFor(() => expect(archiveUniversitySetupEnrollment).toHaveBeenCalledWith(1))

    await selectOptionByLabel(user, /Enrollment status filter/i, /Archived only/i)
    await screen.findByRole('button', { name: /Restore enrollment for 23210792/i })
    await user.click(screen.getByRole('button', { name: /Restore enrollment for 23210792/i }))
    await waitFor(() => expect(restoreUniversitySetupEnrollment).toHaveBeenCalledWith(2))
  })

  it('archives one closed academic term through the batch archive dialog', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    renderWithQueryClient(<EnrollmentsPage />)

    await screen.findByText(/Maria Delos Santos/i)
    await user.click(screen.getByRole('button', { name: /Archive Closed Terms/i }))
    const dialog = screen.getByRole('dialog', { name: /Archive closed-term enrollments\?/i })

    expect(within(dialog).getByText(/18 active enrollments/i)).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: /Archive Closed Term/i }))

    await waitFor(() =>
      expect(archiveUniversitySetupClosedTermEnrollments).toHaveBeenCalledWith({
        schoolTermId: 201,
      }),
    )
  })

  it('opens a factual import session from import history', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<EnrollmentsPage />)
    await user.click(screen.getByRole('tab', { name: /Import History/i }))
    await screen.findByText(/enrollments_sy_2025_term1\.csv/i)

    await user.click(screen.getByRole('button', { name: /^Open$/i }))
    expect(await screen.findByRole('dialog', { name: /Import Enrollments/i })).toBeVisible()
    await waitFor(() => expect(getUniversitySetupEnrollmentImportSession).toHaveBeenCalledWith(11))
  })

  it('downloads the enrollment template from the upload step', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    renderWithQueryClient(<EnrollmentsPage />)

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Enrollments/i })
    await user.click(within(dialog).getByRole('button', { name: /Download import template/i }))

    expect(downloadEnrollmentImportTemplate).toHaveBeenCalledTimes(1)
  })

  it('analyzes and applies an enrollment import file', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    renderWithQueryClient(<EnrollmentsPage />)

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Enrollments/i })
    const fileInput = dialog.ownerDocument.getElementById(
      'enrollments-import-file',
    ) as HTMLInputElement

    await user.upload(
      fileInput,
      new File(['student_school_id,edp_code\n23210792,16\n23210814,452\n'], 'enrollments.csv', {
        type: 'text/csv',
      }),
    )
    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))

    await waitFor(() => expect(analyzeUniversitySetupEnrollmentImport).toHaveBeenCalledTimes(1))
    expect(await within(dialog).findByText(/Validation summary/i)).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: /Import Rows/i }))
    await waitFor(() =>
      expect(applyUniversitySetupEnrollmentImport).toHaveBeenCalledWith({ sessionId: 61 }),
    )
  })

  it('does not refetch records or history while enrollment import is only queued', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    vi.mocked(applyUniversitySetupEnrollmentImport).mockResolvedValueOnce(
      structuredClone(QUEUED_IMPORT_SESSION),
    )

    renderWithQueryClient(<EnrollmentsPage />)
    await screen.findByText(/Maria Delos Santos/i)
    const initialRecordCalls = vi.mocked(listUniversitySetupEnrollments).mock.calls.length
    const initialHistoryCalls = vi.mocked(listUniversitySetupImportSessions).mock.calls.length

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Enrollments/i })
    await user.upload(
      dialog.ownerDocument.getElementById('enrollments-import-file') as HTMLInputElement,
      new File(['student_school_id,edp_code\n23210792,16\n'], 'enrollments.csv', {
        type: 'text/csv',
      }),
    )
    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))
    const reviewDialog = await screen.findByRole('dialog', { name: /Import Enrollments/i })
    await user.click(within(reviewDialog).getByRole('button', { name: /Import Rows/i }))

    await waitFor(() =>
      expect(applyUniversitySetupEnrollmentImport).toHaveBeenCalledWith({ sessionId: 61 }),
    )
    expect(listUniversitySetupEnrollments).toHaveBeenCalledTimes(initialRecordCalls)
    expect(listUniversitySetupImportSessions).toHaveBeenCalledTimes(initialHistoryCalls)
  })
})
