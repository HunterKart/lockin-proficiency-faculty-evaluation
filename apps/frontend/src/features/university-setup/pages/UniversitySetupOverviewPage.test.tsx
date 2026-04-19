import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  getUniversitySetupReadiness,
  listUniversitySetupImportSessions,
} from '@/api/university-admin/university-setup-imports'
import { listHistoricalEvaluationsImportRows } from '@/api/university-admin/historical-evaluations'
import UniversitySetupOverviewPage from '@/features/university-setup/pages/UniversitySetupOverviewPage'
import { renderWithQueryClient } from '@/test/utils'

const navigateMock = vi.fn()
const routerStateMock = {
  location: {
    pathname: '/university-admin/dashboard',
    search: {
      view: 'university_setup_overview',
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

vi.mock('@/api/university-admin/university-setup-imports', () => ({
  getUniversitySetupReadiness: vi.fn(),
  listUniversitySetupImportSessions: vi.fn(),
}))

vi.mock('@/api/university-admin/historical-evaluations', () => ({
  listHistoricalEvaluationsImportRows: vi.fn(),
}))

describe('UniversitySetupOverviewPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routerStateMock.location.search = {
      view: 'university_setup_overview',
    }
    vi.mocked(listUniversitySetupImportSessions).mockResolvedValue({
      items: [
        {
          sessionId: 14,
          importType: 'users',
          status: 'ready_for_apply',
          sourceFilename: 'users.csv',
          rowsDetected: 200,
          validRows: 199,
          warningCount: 1,
          errorCount: 0,
          globalErrors: [],
          lastErrorCode: null,
          lastErrorMessage: null,
          hasStagedRows: true,
          createdAt: '2026-04-12T10:00:00.000Z',
          updatedAt: '2026-04-12T10:01:00.000Z',
          completedAt: null,
          expiresAt: '2026-04-13T10:00:00.000Z',
          createdByUserId: 2,
          createdByDisplayName: 'Alice Admin',
          resultSummary: null,
        },
      ],
      pagination: {
        page: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
      },
      summary: {
        totalCount: 1,
        inProgressCount: 0,
        readyForReviewCount: 1,
        failedCount: 0,
        completedCount: 0,
      },
    })
    vi.mocked(getUniversitySetupReadiness).mockResolvedValue({
      items: [
        {
          view: 'university_setup_subjects',
          title: 'Subjects',
          status: 'recommended',
          message: 'Create subjects before loading offerings that reference course codes.',
          count: 0,
          actionLabel: 'Manage subjects',
          actionView: 'university_setup_subjects',
        },
        {
          view: 'university_setup_users',
          title: 'Users',
          status: 'ready',
          message: 'Ready',
          count: 1,
          actionLabel: 'Manage users',
          actionView: 'university_setup_users',
        },
      ],
    })
    vi.mocked(listHistoricalEvaluationsImportRows).mockResolvedValue({
      rows: [
        {
          rowNumber: 9,
          studentSchoolId: '15719776',
          studentLastName: 'DOE',
          studentFirstName: 'JANE',
          subjectOfferingEdpCode: 'EDP-404',
          subjectTitle: 'Algorithms',
          subjectSubType: null,
          facultySchoolId: '0019463',
          facultyLastName: 'CODERA',
          facultyFirstName: 'RHANY',
          majorDepartmentLabel: 'JH',
          departmentLabel: 'JHS',
          programLabel: 'Junior High',
          classSectionLabel: '9-SAPPHIRE',
          activeTermLabel: '2024-2025 1st sem',
          registeredOn: '2024-06-23 23:56:42.000',
          sections: [],
          openResponses: [],
          status: 'error',
          messages: [
            'Row major department must match the selected major department "Basic Education".',
          ],
          matchedStudentId: null,
          matchedFacultyId: null,
          matchedSubjectOfferingId: null,
          resolvedMajorDepartmentLabel: null,
          resolvedDepartmentLabel: null,
          majorDepartmentResolutionStatus: 'provided',
          departmentResolutionStatus: 'provided',
          suggestedMajorDepartmentId: null,
          suggestedMajorDepartmentLabel: null,
          suggestedDepartmentId: null,
          suggestedDepartmentLabel: null,
        },
      ],
      pagination: {
        page: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
      },
    })
  })

  it('renders recent imports and resumes review from the overview action', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<UniversitySetupOverviewPage />)

    expect(await screen.findByText(/users\.csv/i)).toBeVisible()
    expect(screen.getAllByText(/Ready for review/i).length).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: /View details for users\.csv/i }))
    await user.click(await screen.findByRole('button', { name: /Resume review/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/university-admin/dashboard',
      search: {
        view: 'university_setup_users',
        importSessionId: '14',
      },
    })
  })

  it('opens the setup checklist and allows navigation to the users step', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<UniversitySetupOverviewPage />)

    await screen.findByText(/users\.csv/i)
    await user.click(screen.getByRole('button', { name: /Setup checklist/i }))

    const dialog = await screen.findByRole('dialog', { name: /Setup Checklist/i })
    expect(within(dialog).getByText(/^Subjects$/i)).toBeVisible()
    expect(within(dialog).getByText(/^Recommended$/i)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: /Manage subjects/i })).toBeVisible()
    expect(within(dialog).getByText(/^Users$/i)).toBeVisible()
    expect(within(dialog).getByText(/Current count: 1/i)).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: /Manage users/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/university-admin/dashboard',
      search: {
        view: 'university_setup_users',
      },
    })
  })

  it('keeps failed historical imports inside overview and does not offer resume review', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    vi.mocked(listUniversitySetupImportSessions).mockResolvedValueOnce({
      items: [
        {
          sessionId: 22,
          importType: 'historical_evaluations',
          status: 'analysis_failed',
          sourceFilename: 'basic-ed.csv',
          rowsDetected: 90,
          validRows: 0,
          warningCount: 0,
          errorCount: 12,
          globalErrors: ['Resolve all import errors before applying.'],
          lastErrorCode: 'IMPORT_VALIDATION_FAILED',
          lastErrorMessage: 'Resolve all import errors before applying.',
          hasStagedRows: true,
          createdAt: '2026-04-12T10:00:00.000Z',
          updatedAt: '2026-04-12T10:01:00.000Z',
          completedAt: '2026-04-12T10:02:00.000Z',
          expiresAt: '2026-04-13T10:00:00.000Z',
          createdByUserId: 2,
          createdByDisplayName: 'Alice Admin',
          resultSummary: null,
        },
      ],
      pagination: {
        page: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
      },
      summary: {
        totalCount: 1,
        inProgressCount: 0,
        readyForReviewCount: 0,
        failedCount: 1,
        completedCount: 0,
      },
    })

    renderWithQueryClient(<UniversitySetupOverviewPage />)

    await screen.findByText(/basic-ed\.csv/i)
    await user.click(screen.getByRole('button', { name: /View details for basic-ed\.csv/i }))

    expect(await screen.findByText(/Failed row preview/i)).toBeVisible()
    expect(screen.queryByRole('button', { name: /Resume review/i })).not.toBeInTheDocument()
    expect(screen.getByText(/Row 9/i)).toBeVisible()
    expect(navigateMock).not.toHaveBeenCalled()
  })
})
