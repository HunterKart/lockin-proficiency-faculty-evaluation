import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getUniversitySetupReadiness } from '@/api/university-admin/university-setup-imports'
import {
  analyzeUniversitySetupEnrollmentImport,
  applyUniversitySetupEnrollmentImport,
  downloadEnrollmentImportTemplate,
  getUniversitySetupEnrollmentImportSession,
  downloadUniversitySetupEnrollmentBatch,
  listUniversitySetupEnrollmentImportBatches,
  listUniversitySetupEnrollmentImportRows,
} from '@/api/university-admin/enrollments'
import EnrollmentsPage from '@/features/university-setup/pages/EnrollmentsPage'
import { renderWithQueryClient } from '@/test/utils'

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
  useRouterState: ({
    select,
  }: {
    select?: (state: typeof routerStateMock) => unknown
  } = {}) => (select ? select(routerStateMock) : routerStateMock),
}))

vi.mock('@/api/university-admin/enrollments', () => ({
  listUniversitySetupEnrollmentImportBatches: vi.fn(),
  analyzeUniversitySetupEnrollmentImport: vi.fn(),
  applyUniversitySetupEnrollmentImport: vi.fn(),
  downloadEnrollmentImportTemplate: vi.fn(),
  downloadUniversitySetupEnrollmentBatch: vi.fn(),
  getUniversitySetupEnrollmentImportSession: vi.fn(),
  listUniversitySetupEnrollmentImportRows: vi.fn(),
}))

vi.mock('@/api/university-admin/university-setup-imports', () => ({
  getUniversitySetupReadiness: vi.fn(),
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

describe('EnrollmentsPage', { timeout: 35_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routerStateMock.location.search = {
      view: 'university_setup_enrollments',
    }
    vi.mocked(listUniversitySetupEnrollmentImportBatches).mockResolvedValue({
      batches: [
        {
          id: 11,
          academicYear: '2025-2026',
          semester: '1st Semester',
          uploadedAt: '2026-04-04T10:00:00+08:00',
          fileName: 'enrollments_sy_2025_term1.csv',
          fileSizeBytes: 2048,
          rowsDetected: 1248,
          archived: false,
          downloadAvailable: true,
        },
        {
          id: 12,
          academicYear: 'Multiple academic years',
          semester: 'Multiple terms',
          uploadedAt: '2026-04-03T10:00:00+08:00',
          fileName: 'enrollments_multi_term.csv',
          fileSizeBytes: 1024,
          rowsDetected: 384,
          archived: false,
          downloadAvailable: true,
        },
      ],
      academicYearOptions: ['2025-2026', 'Multiple academic years'],
      semesterOptions: ['1st Semester', 'Multiple terms'],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 2,
        totalPages: 1,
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
    vi.mocked(analyzeUniversitySetupEnrollmentImport).mockResolvedValue(
      structuredClone(READY_IMPORT_SESSION),
    )
    vi.mocked(applyUniversitySetupEnrollmentImport).mockResolvedValue(
      structuredClone(COMPLETED_IMPORT_SESSION),
    )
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
        pageSize: 10,
        totalItems: 2,
        totalPages: 1,
      },
    })
  })

  it('loads the real batch history table and keeps import-only actions', async () => {
    renderWithQueryClient(<EnrollmentsPage />)

    const namedHeaders = await screen.findAllByRole('columnheader')
    expect(namedHeaders.map((header) => header.textContent?.trim() ?? '').filter(Boolean)).toEqual([
      'Academic Year',
      'Semester',
      'Date Uploaded',
      'Actions',
    ])
    expect(screen.getByRole('button', { name: /^Import$/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add Enrollment/i })).not.toBeInTheDocument()
    expect(
      await screen.findByRole('button', {
        name: /Archive record unavailable for 2025-2026 1st Semester/i,
      }),
    ).toBeDisabled()
    expect(screen.getByText(/^Multiple academic years$/i)).toBeInTheDocument()
    expect(screen.getByText(/^Multiple terms$/i)).toBeInTheDocument()
  })

  it('downloads an exported enrollment csv for the selected academic term', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    vi.mocked(downloadUniversitySetupEnrollmentBatch).mockResolvedValue()
    renderWithQueryClient(<EnrollmentsPage />)

    await user.click(
      await screen.findByRole('button', { name: /Download file for 2025-2026 1st Semester/i }),
    )

    expect(downloadUniversitySetupEnrollmentBatch).toHaveBeenCalledWith(11)
  })

  it('downloads the enrollment template from the upload step', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    renderWithQueryClient(<EnrollmentsPage />)

    await user.click(await screen.findByRole('button', { name: /^Import$/i }))
    await user.click(screen.getByRole('button', { name: /^Continue$/i }))
    await user.click(screen.getByRole('button', { name: /Download Template/i }))

    expect(downloadEnrollmentImportTemplate).toHaveBeenCalledTimes(1)
  })

  it('hides the empty-state import action when enrollment prerequisites are not ready', async () => {
    vi.mocked(listUniversitySetupEnrollmentImportBatches).mockResolvedValue({
      batches: [],
      academicYearOptions: [],
      semesterOptions: [],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 0,
        totalPages: 1,
      },
    })
    vi.mocked(getUniversitySetupReadiness).mockResolvedValue({
      items: [
        {
          view: 'university_setup_enrollments',
          title: 'Enrollments',
          status: 'blocked',
          message: 'Enrollment imports need active student users and subject offerings.',
          actionLabel: 'Open prerequisites',
          actionView: 'university_setup_users',
          count: 0,
        },
      ],
    })

    renderWithQueryClient(<EnrollmentsPage />)

    const emptyState = (await screen.findByText(/No enrollment data uploaded yet/i)).closest('td')
    expect(emptyState).not.toBeNull()
    expect(
      within(emptyState as HTMLTableCellElement).queryByRole('button', { name: /^Import$/i }),
    ).not.toBeInTheDocument()
  })

  it('analyzes and applies an enrollment import file', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    renderWithQueryClient(<EnrollmentsPage />)

    await user.click(await screen.findByRole('button', { name: /^Import$/i }))
    await user.click(screen.getByRole('button', { name: /^Continue$/i }))

    const dialog = screen.getByRole('dialog', { name: /Import Enrollments/i })
    const fileInput = dialog.ownerDocument.getElementById(
      'enrollments-import-file',
    ) as HTMLInputElement
    const file = new File(
      ['student_school_id,edp_code\n23210792,16\n23210814,452\n'],
      'enrollments.csv',
      {
        type: 'text/csv',
      },
    )

    await user.upload(fileInput, file)
    await user.click(within(dialog).getByRole('button', { name: /^Analyze File$/i }))

    await waitFor(() => expect(analyzeUniversitySetupEnrollmentImport).toHaveBeenCalledTimes(1))
    const reviewDialog = await screen.findByRole('dialog', { name: /Import Enrollments/i })
    expect(await within(reviewDialog).findByText(/1 duplicate match detected/i)).toBeInTheDocument()

    await user.click(within(reviewDialog).getByRole('button', { name: /^Import Enrollments$/i }))

    await waitFor(() =>
      expect(applyUniversitySetupEnrollmentImport).toHaveBeenCalledWith({
        sessionId: 61,
      }),
    )
  })
})
