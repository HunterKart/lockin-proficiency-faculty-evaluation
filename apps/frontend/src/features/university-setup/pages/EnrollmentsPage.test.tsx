import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getUniversitySetupReadiness } from '@/api/university-admin/university-setup-imports'
import {
  getActiveUniversitySetupEnrollmentImportSession,
  getUniversitySetupEnrollmentImportSession,
  getUniversitySetupEnrollmentTermDetail,
  listUniversitySetupEnrollmentImportRows,
  listUniversitySetupEnrollmentTermRecords,
  listUniversitySetupEnrollmentTerms,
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
  listUniversitySetupEnrollmentTerms: vi.fn(),
  getUniversitySetupEnrollmentTermDetail: vi.fn(),
  listUniversitySetupEnrollmentTermRecords: vi.fn(),
  analyzeUniversitySetupEnrollmentImport: vi.fn(),
  applyUniversitySetupEnrollmentImport: vi.fn(),
  discardUniversitySetupEnrollmentImportSession: vi.fn(),
  downloadEnrollmentImportTemplate: vi.fn(),
  getActiveUniversitySetupEnrollmentImportSession: vi.fn(),
  getUniversitySetupEnrollmentImportSession: vi.fn(),
  listUniversitySetupEnrollmentImportRows: vi.fn(),
}))

vi.mock('@/api/university-admin/university-setup-imports', () => ({
  getUniversitySetupReadiness: vi.fn(),
}))

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

const TERM_SUMMARIES_RESPONSE = {
  terms: [
    {
      schoolTermId: 301,
      academicTermLabel: '2025-2026 · 1st Semester',
      termState: 'current' as const,
      recordCount: 28,
      studentCount: 24,
      subjectOfferingCount: 6,
      activeRecordCount: 28,
      archivedRecordCount: 0,
      lastRecordAddedAt: '2026-04-10T08:00:00.000Z',
      lastRecordUpdatedAt: '2026-04-11T09:30:00.000Z',
    },
    {
      schoolTermId: 201,
      academicTermLabel: '2024-2025 · 2nd Semester',
      termState: 'historical' as const,
      recordCount: 18,
      studentCount: 16,
      subjectOfferingCount: 5,
      activeRecordCount: 18,
      archivedRecordCount: 0,
      lastRecordAddedAt: '2025-03-20T08:00:00.000Z',
      lastRecordUpdatedAt: '2025-03-20T08:00:00.000Z',
    },
  ],
  pagination: {
    page: 1,
    pageSize: 5,
    totalItems: 2,
    totalPages: 1,
  },
}

const TERM_DETAIL_RESPONSE = {
  term: TERM_SUMMARIES_RESPONSE.terms[1],
}

const CURRENT_TERM_DETAIL_RESPONSE = {
  term: TERM_SUMMARIES_RESPONSE.terms[0],
}

const TERM_RECORDS_RESPONSE = {
  records: [
    {
      id: 77,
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
      academicTermLabel: '2024-2025 · 2nd Semester',
      scheduleLabel: 'MWF 09:00-10:00 · Room 101',
      archivedAt: null,
    },
  ],
  pagination: {
    page: 1,
    pageSize: 5,
    totalItems: 1,
    totalPages: 1,
  },
}

const READY_IMPORT_SESSION = {
  sessionId: 61,
  status: 'ready_for_apply' as const,
  sourceFilename: 'enrollments.csv',
  rowsDetected: 1,
  validRows: 1,
  warningCount: 0,
  errorCount: 0,
  globalErrors: [],
  lastErrorCode: null,
  lastErrorMessage: null,
  hasStagedRows: true,
  createdAt: '2026-04-12T09:30:00.000Z',
  updatedAt: '2026-04-12T09:31:00.000Z',
  completedAt: null,
  expiresAt: '2026-04-13T09:30:00.000Z',
  duplicateMatches: [],
  result: null,
}

describe('EnrollmentsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routerStateMock.location.search = {
      view: 'university_setup_enrollments',
    }

    vi.mocked(listUniversitySetupEnrollmentTerms).mockResolvedValue(
      structuredClone(TERM_SUMMARIES_RESPONSE),
    )
    vi.mocked(getUniversitySetupEnrollmentTermDetail).mockResolvedValue(
      structuredClone(TERM_DETAIL_RESPONSE),
    )
    vi.mocked(listUniversitySetupEnrollmentTermRecords).mockResolvedValue(
      structuredClone(TERM_RECORDS_RESPONSE),
    )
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
    vi.mocked(getUniversitySetupEnrollmentImportSession).mockResolvedValue(
      structuredClone(READY_IMPORT_SESSION),
    )
    vi.mocked(getActiveUniversitySetupEnrollmentImportSession).mockResolvedValue(null)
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
      ],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 1,
        totalPages: 1,
      },
    })
  })

  it('shows term summaries and removes old CRUD and archive surfaces', async () => {
    renderWithQueryClient(<EnrollmentsPage />)

    expect(await screen.findByText(/2025-2026 · 1st Semester/i)).toBeVisible()
    expect(screen.getByText(/2024-2025 · 2nd Semester/i)).toBeVisible()
    expect(screen.getAllByText(/Current term|Historical term/i).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /^Import$/i })).toHaveClass('bg-primary')

    expect(screen.queryByRole('button', { name: /Add Enrollment/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Archive Closed Terms/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /Import History/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/How this page works/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Open term/i)).not.toBeInTheDocument()
  })

  it('skips readiness fetch on first render and loads it only when import opens', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    renderWithQueryClient(<EnrollmentsPage />)

    expect(await screen.findByText(/2025-2026 · 1st Semester/i)).toBeVisible()
    expect(getUniversitySetupReadiness).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /^Import$/i }))

    expect(getUniversitySetupReadiness).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('dialog', { name: /Import Enrollments/i })).toBeInTheDocument()
  })

  it('loads raw enrollment rows only after explicit request in term detail', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<EnrollmentsPage />)

    expect(await screen.findByText(/2024-2025 · 2nd Semester/i)).toBeVisible()
    expect(listUniversitySetupEnrollmentTermRecords).not.toHaveBeenCalled()

    await user.click(
      screen.getByRole('button', { name: /View details for 2024-2025 · 2nd Semester/i }),
    )

    const dialog = await screen.findByRole('dialog', { name: /2024-2025 · 2nd Semester/i })
    expect(getUniversitySetupEnrollmentTermDetail).toHaveBeenCalledWith(201)
    expect(listUniversitySetupEnrollmentTermRecords).not.toHaveBeenCalled()

    await user.click(within(dialog).getByRole('button', { name: /View enrollment records/i }))

    expect(await within(dialog).findByText(/Maria Delos Santos/i)).toBeVisible()
    expect(listUniversitySetupEnrollmentTermRecords).toHaveBeenCalledWith({
      schoolTermId: 201,
      q: '',
      page: 1,
      pageSize: 5,
    })
  })

  it('hides enrollment records without refetching and restores them instantly when shown again', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<EnrollmentsPage />)

    expect(await screen.findByText(/2024-2025 · 2nd Semester/i)).toBeVisible()

    await user.click(
      screen.getByRole('button', { name: /View details for 2024-2025 · 2nd Semester/i }),
    )

    const dialog = await screen.findByRole('dialog', { name: /2024-2025 · 2nd Semester/i })

    await user.click(within(dialog).getByRole('button', { name: /View enrollment records/i }))

    expect(await within(dialog).findByText(/Maria Delos Santos/i)).toBeVisible()
    expect(listUniversitySetupEnrollmentTermRecords).toHaveBeenCalledTimes(1)

    await user.click(within(dialog).getByRole('button', { name: /Hide enrollment records/i }))

    expect(within(dialog).queryByText(/Maria Delos Santos/i)).not.toBeInTheDocument()
    expect(listUniversitySetupEnrollmentTermRecords).toHaveBeenCalledTimes(1)

    await user.click(within(dialog).getByRole('button', { name: /View enrollment records/i }))

    expect(await within(dialog).findByText(/Maria Delos Santos/i)).toBeVisible()
    expect(listUniversitySetupEnrollmentTermRecords).toHaveBeenCalledTimes(1)
  })

  it('requires explicit view click again after closing and reopening term detail', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<EnrollmentsPage />)

    expect(await screen.findByText(/2024-2025 · 2nd Semester/i)).toBeVisible()

    await user.click(
      screen.getByRole('button', { name: /View details for 2024-2025 · 2nd Semester/i }),
    )

    let dialog = await screen.findByRole('dialog', { name: /2024-2025 · 2nd Semester/i })

    await user.click(within(dialog).getByRole('button', { name: /View enrollment records/i }))

    expect(await within(dialog).findByText(/Maria Delos Santos/i)).toBeVisible()
    expect(listUniversitySetupEnrollmentTermRecords).toHaveBeenCalledTimes(1)

    await user.click(within(dialog).getAllByRole('button', { name: /^Close$/i })[0])
    expect(
      screen.queryByRole('dialog', { name: /2024-2025 · 2nd Semester/i }),
    ).not.toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: /View details for 2024-2025 · 2nd Semester/i }),
    )

    dialog = await screen.findByRole('dialog', { name: /2024-2025 · 2nd Semester/i })
    expect(within(dialog).queryByText(/Maria Delos Santos/i)).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /View enrollment records/i })).toBeVisible()
    expect(listUniversitySetupEnrollmentTermRecords).toHaveBeenCalledTimes(1)
  })

  it('opens another term without showing stale detail or stale enrollment rows', async () => {
    const user = userEvent.setup()

    let resolveCurrentTermDetail: ((value: typeof CURRENT_TERM_DETAIL_RESPONSE) => void) | null =
      null
    vi.mocked(getUniversitySetupEnrollmentTermDetail).mockImplementation(async (schoolTermId) => {
      if (schoolTermId === 301) {
        return new Promise((resolve) => {
          resolveCurrentTermDetail = resolve
        })
      }
      return structuredClone(TERM_DETAIL_RESPONSE)
    })

    renderWithQueryClient(<EnrollmentsPage />)

    expect(await screen.findByText(/2024-2025 · 2nd Semester/i)).toBeVisible()

    await user.click(
      screen.getByRole('button', { name: /View details for 2024-2025 · 2nd Semester/i }),
    )

    let dialog = await screen.findByRole('dialog', { name: /2024-2025 · 2nd Semester/i })
    await user.click(within(dialog).getByRole('button', { name: /View enrollment records/i }))

    expect(await within(dialog).findByText(/Maria Delos Santos/i)).toBeVisible()
    expect(listUniversitySetupEnrollmentTermRecords).toHaveBeenCalledTimes(1)

    await user.click(within(dialog).getAllByRole('button', { name: /^Close$/i })[0])
    expect(
      screen.queryByRole('dialog', { name: /2024-2025 · 2nd Semester/i }),
    ).not.toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: /View details for 2025-2026 · 1st Semester/i }),
    )

    dialog = await screen.findByRole('dialog', { name: /2025-2026 · 1st Semester/i })
    expect(within(dialog).queryByText(/Maria Delos Santos/i)).not.toBeInTheDocument()
    expect(
      within(dialog).queryByRole('button', { name: /Hide enrollment records/i }),
    ).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /View enrollment records/i })).toBeVisible()
    expect(within(dialog).getByText(/28 total/i)).toBeVisible()
    expect(within(dialog).getByText(/24 linked/i)).toBeVisible()
    expect(listUniversitySetupEnrollmentTermRecords).toHaveBeenCalledTimes(1)

    resolveCurrentTermDetail?.(structuredClone(CURRENT_TERM_DETAIL_RESPONSE))

    expect(await within(dialog).findByText(/Current term/i)).toBeVisible()
    expect(within(dialog).queryByText(/Maria Delos Santos/i)).not.toBeInTheDocument()
  })

  it('opens import review from importSessionId search without import history tab', async () => {
    routerStateMock.location.search = {
      view: 'university_setup_enrollments',
      importSessionId: '61',
    }

    renderWithQueryClient(<EnrollmentsPage />)

    const dialog = await screen.findByRole('dialog', { name: /Import Enrollments/i })
    expect(await within(dialog).findByText(/Rows detected/i)).toBeVisible()
    expect(await within(dialog).findByText(/Maria Delos Santos/i)).toBeVisible()
    expect(screen.queryByRole('tab', { name: /Import History/i })).not.toBeInTheDocument()
  })
})
