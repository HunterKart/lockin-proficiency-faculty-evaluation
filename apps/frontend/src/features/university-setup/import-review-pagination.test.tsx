import type { ReactElement } from 'react'

import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchAcademicModalities, fetchAcademicTerms } from '@/api/academic'
import {
  analyzeUniversitySetupSubjectOfferingsImport,
  listUniversitySetupSubjectOfferings,
} from '@/api/university-admin/subject-offerings'
import {
  analyzeUniversitySetupSubjectsImport,
  listUniversitySetupSubjects,
} from '@/api/university-admin/subjects'
import {
  analyzeUniversitySetupUsersImport,
  listUniversitySetupUsers,
} from '@/api/university-admin/users'
import SubjectOfferingsPage from '@/features/university-setup/pages/SubjectOfferingsPage'
import SubjectsPage from '@/features/university-setup/pages/SubjectsPage'
import UsersPage from '@/features/university-setup/pages/UsersPage'
import { renderWithQueryClient } from '@/test/utils'

vi.mock('@/api/university-admin/users', () => ({
  analyzeUniversitySetupUsersImport: vi.fn(),
  applyUniversitySetupUsersImport: vi.fn(),
  createUniversitySetupUser: vi.fn(),
  downloadUniversityUsersTemplate: vi.fn(),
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
  listUniversitySetupSubjects: vi.fn(),
  updateUniversitySetupSubject: vi.fn(),
}))

vi.mock('@/api/university-admin/subject-offerings', () => ({
  analyzeUniversitySetupSubjectOfferingsImport: vi.fn(),
  applyUniversitySetupSubjectOfferingsImport: vi.fn(),
  createUniversitySetupSubjectOffering: vi.fn(),
  deleteUniversitySetupSubjectOffering: vi.fn(),
  downloadSubjectOfferingsTemplate: vi.fn(),
  listUniversitySetupSubjectOfferings: vi.fn(),
  updateUniversitySetupSubjectOffering: vi.fn(),
}))

vi.mock('@/api/academic', () => ({
  fetchAcademicModalities: vi.fn(),
  fetchAcademicTerms: vi.fn(),
}))

async function openImportReview(params: {
  ui: ReactElement
  openLabel: string | RegExp
  dialogName: string | RegExp
  fileLabel: string | RegExp
  fileName: string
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
  expect(within(dialog).getByText(/Rows per page/i)).toBeInTheDocument()
  expect(within(dialog).getByText(/Page 1 of 2 \(6 total\)/i)).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: /Go to previous page/i })).toBeDisabled()
  expect(within(dialog).getByRole('button', { name: /Go to next page/i })).toBeEnabled()
}

describe('University setup import review surfaces', () => {
  beforeEach(() => {
    vi.clearAllMocks()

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
    })
    vi.mocked(analyzeUniversitySetupUsersImport).mockResolvedValue({
      rowsDetected: 6,
      validRows: 6,
      warningCount: 0,
      errorCount: 0,
      globalErrors: [],
      duplicateMatches: [],
      rows: Array.from({ length: 6 }, (_, index) => ({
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
    })

    vi.mocked(listUniversitySetupSubjects).mockResolvedValue({
      subjects: [],
    })
    vi.mocked(analyzeUniversitySetupSubjectsImport).mockResolvedValue({
      rowsDetected: 6,
      validRows: 6,
      warningCount: 0,
      errorCount: 0,
      globalErrors: [],
      duplicateMatches: [],
      rows: Array.from({ length: 6 }, (_, index) => ({
        rowNumber: index + 2,
        subjectCode: `CHEM10${index + 1}`,
        subjectTitle: `General Chemistry ${index + 1}`,
        status: 'valid' as const,
        messages: [],
      })),
    })

    vi.mocked(listUniversitySetupSubjectOfferings).mockResolvedValue({
      offerings: [],
      subjects: [{ id: 101, courseCode: 'CHEM101', descriptiveTitle: 'General Chemistry' }],
      faculty: [{ id: 201, fullName: 'Prof. Maria Santos' }],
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
      rowsDetected: 6,
      validRows: 6,
      warningCount: 0,
      errorCount: 0,
      globalErrors: [],
      duplicateMatches: [],
      rows: Array.from({ length: 6 }, (_, index) => ({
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
    })
  })

  it('shows pagination in the users import review preview', async () => {
    await openImportReview({
      ui: <UsersPage />,
      openLabel: /^Import$/i,
      dialogName: /Import Users/i,
      fileLabel: /Users import file/i,
      fileName: 'users.csv',
    })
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
})
