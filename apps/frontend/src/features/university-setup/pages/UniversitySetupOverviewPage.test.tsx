import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  getUniversitySetupReadiness,
  listUniversitySetupImportSessions,
} from '@/api/university-admin/university-setup-imports'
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
})
