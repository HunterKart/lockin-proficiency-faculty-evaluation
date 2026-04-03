import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const navigateMock = vi.fn()
const routerStateMock = {
  location: {
    pathname: '/university-admin/dashboard',
    search: {
      view: 'university_setup',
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

vi.mock('@/features/university-setup/components/OnboardingActivityHistoryModal', () => ({
  default: ({ open, initialSearch }: { open: boolean; initialSearch?: string }) =>
    open ? (
      <div data-testid="mock-onboarding-history-modal">
        Mock history modal {initialSearch ?? 'all activity'}
      </div>
    ) : null,
}))

import OverviewPage from '@/features/university-setup/pages/OverviewPage'

describe('OverviewPage', { timeout: 20_000 }, () => {
  beforeEach(() => {
    navigateMock.mockReset()
    routerStateMock.location.pathname = '/university-admin/dashboard'
    routerStateMock.location.search = { view: 'university_setup' }
  })

  it('renders the enrollment KPI and recent setup activity table', () => {
    render(<OverviewPage />)

    expect(
      screen.getByRole('button', { name: /Open enrollment import activity history/i }),
    ).toBeInTheDocument()
    expect(screen.getByText('4,862')).toBeInTheDocument()
    expect(
      screen.queryByText(/Imported mappings linking students to enrolled subjects/i),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('table', { name: /Recent setup activity/i })).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: /View details for Imported enrollments_sy_2026_term1\.csv/i,
      }),
    ).toBeInTheDocument()
  })

  it('opens filtered history from the enrollment card', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<OverviewPage />)

    const enrollmentsCard = screen.getByRole('button', {
      name: /Open enrollment import activity history/i,
    })

    await user.click(enrollmentsCard)

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/university-admin/dashboard',
      search: {
        view: 'university_setup',
        onboardingHistory: '1',
        activityQuery: 'enrollments_sy_2026_term1.csv',
      },
    })
  })

  it('navigates to setup sections and opens filtered activity details from the table', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<OverviewPage />)

    await user.click(screen.getByRole('button', { name: /Open departments and programs setup/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/university-admin/dashboard',
      search: {
        view: 'university_setup_departments_programs',
      },
    })

    navigateMock.mockReset()

    await user.click(
      screen.getByRole('button', { name: /View details for Subject import validation failed/i }),
    )

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/university-admin/dashboard',
      search: {
        view: 'university_setup',
        onboardingHistory: '1',
        activityQuery: 'subjects_q2_2026.csv',
      },
    })
  })
})
