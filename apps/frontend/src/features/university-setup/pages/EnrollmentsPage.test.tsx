import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  analyzeUniversitySetupEnrollmentImport,
  applyUniversitySetupEnrollmentImport,
  downloadEnrollmentImportTemplate,
  downloadUniversitySetupEnrollmentBatch,
  listUniversitySetupEnrollmentImportBatches,
} from '@/api/university-admin/enrollments'
import EnrollmentsPage from '@/features/university-setup/pages/EnrollmentsPage'

vi.mock('@/api/university-admin/enrollments', () => ({
  listUniversitySetupEnrollmentImportBatches: vi.fn(),
  analyzeUniversitySetupEnrollmentImport: vi.fn(),
  applyUniversitySetupEnrollmentImport: vi.fn(),
  downloadEnrollmentImportTemplate: vi.fn(),
  downloadUniversitySetupEnrollmentBatch: vi.fn(),
}))

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <EnrollmentsPage />
    </QueryClientProvider>,
  )
}

describe('EnrollmentsPage', { timeout: 35_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks()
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
    })
    vi.mocked(analyzeUniversitySetupEnrollmentImport).mockResolvedValue({
      rowsDetected: 2,
      validRows: 2,
      warningCount: 1,
      errorCount: 0,
      globalErrors: [],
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
    })
    vi.mocked(applyUniversitySetupEnrollmentImport).mockResolvedValue({
      rowsDetected: 2,
      validRows: 2,
      warningCount: 1,
      errorCount: 0,
      enrollmentsCreated: 1,
      enrollmentsSkipped: 1,
    })
  })

  it('loads the real batch history table and keeps import-only actions', async () => {
    renderPage()

    const namedHeaders = await screen.findAllByRole('columnheader')
    expect(namedHeaders.map((header) => header.textContent?.trim() ?? '').filter(Boolean)).toEqual([
      'Academic Year',
      'Semester',
      'Date Uploaded',
      'Actions',
    ])
    expect(screen.getByRole('button', { name: /Import Enrollments/i })).toBeInTheDocument()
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
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: /Download file for 2025-2026 1st Semester/i }),
    )

    expect(downloadUniversitySetupEnrollmentBatch).toHaveBeenCalledWith(11)
  })

  it('downloads the enrollment template from the upload step', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    renderPage()

    await user.click(await screen.findByRole('button', { name: /Import Enrollments/i }))
    await user.click(screen.getByRole('button', { name: /^Continue$/i }))
    await user.click(screen.getByRole('button', { name: /Download Template/i }))

    expect(downloadEnrollmentImportTemplate).toHaveBeenCalledTimes(1)
  })

  it('analyzes and applies an enrollment import file', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    renderPage()

    await user.click(await screen.findByRole('button', { name: /Import Enrollments/i }))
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

    expect(await screen.findByText(/1 duplicate match detected/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^Import Enrollments$/i }))

    expect(applyUniversitySetupEnrollmentImport).toHaveBeenCalledWith({
      duplicateMode: 'skip',
      fileName: 'enrollments.csv',
      fileSizeBytes: file.size,
      rows: [
        { rowNumber: 2, studentSchoolId: '23210792', edpCode: '16' },
        { rowNumber: 3, studentSchoolId: '23210814', edpCode: '452' },
      ],
    })
  })
})
