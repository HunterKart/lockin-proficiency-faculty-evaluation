import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getSuperAdminDashboardSummaryMock, getSuperAdminUniversityGrowthMock, navigateMock } =
  vi.hoisted(() => ({
    getSuperAdminDashboardSummaryMock: vi.fn(),
    getSuperAdminUniversityGrowthMock: vi.fn(),
    navigateMock: vi.fn(() => Promise.resolve()),
  }))

vi.mock('@/api/admin/dashboard', () => ({
  getSuperAdminDashboardSummary: getSuperAdminDashboardSummaryMock,
  getSuperAdminUniversityGrowth: getSuperAdminUniversityGrowthMock,
}))
const { listUniversityDirectoryMock } = vi.hoisted(() => ({
  listUniversityDirectoryMock: vi.fn(),
}))
vi.mock('@/api/admin/universities', async () => {
  const actual = await vi.importActual<typeof import('@/api/admin/universities')>(
    '@/api/admin/universities',
  )
  return {
    ...actual,
    listUniversityDirectory: listUniversityDirectoryMock,
  }
})

vi.mock('@tanstack/react-router', async () => {
  const actual =
    await vi.importActual<typeof import('@tanstack/react-router')>('@tanstack/react-router')

  return {
    ...actual,
    useNavigate: () => navigateMock,
    useRouterState: ({
      select,
    }: {
      select: (value: { location: { pathname: string; search: unknown } }) => unknown
    }) =>
      select({
        location: {
          pathname: '/super-admin/dashboard',
          search: { view: 'home' },
        },
      }),
  }
})

import SuperAdminDashboard from '@/features/super-admin/SuperAdminDashboard'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

describe('SuperAdminDashboard', () => {
  beforeEach(() => {
    getSuperAdminDashboardSummaryMock.mockReset()
    getSuperAdminUniversityGrowthMock.mockReset()
    listUniversityDirectoryMock.mockReset()
    navigateMock.mockClear()
  })

  it('renders the approved platform summary and recent activity feed', async () => {
    listUniversityDirectoryMock.mockResolvedValue({
      page: 1,
      pageSize: 1,
      total: 12,
      summary: { total: 12, active: 10, inactive: 2 },
      items: [],
    })
    getSuperAdminDashboardSummaryMock.mockResolvedValue({
      totals: {
        totalUniversities: 12,
        pendingRegistrations: 4,
        totalUsers: 98,
        platformAdmins: 3,
      },
      recentActivity: [
        {
          id: 41,
          action: 'REGISTRATION_SUBMITTED',
          title: 'University registration submitted: Northfield State University',
          occurredAt: '2026-04-02T09:15:00+08:00',
          actorName: 'Test User',
          targetEntity: 'UniversityRegistrationRequest',
          targetId: 41,
          universityName: 'Northfield State University',
          universityAcronym: 'NSU',
          requestId: 41,
          details: {
            universityName: 'Northfield State University',
            requestId: 41,
            registration_request_id: 41,
            retryCount: 2,
            successful: true,
            payload: { challengeId: 'abc' },
          },
        },
      ],
    })
    getSuperAdminUniversityGrowthMock.mockResolvedValue({
      windowMonths: 6,
      points: [
        { monthKey: '2026-01', label: 'Jan', registrations: 8 },
        { monthKey: '2026-02', label: 'Feb', registrations: 12 },
        { monthKey: '2026-03', label: 'Mar', registrations: 10 },
        { monthKey: '2026-04', label: 'Apr', registrations: 14 },
        { monthKey: '2026-05', label: 'May', registrations: 11 },
        { monthKey: '2026-06', label: 'Jun', registrations: 16 },
      ],
    })

    renderWithQueryClient(<SuperAdminDashboard />)

    expect(await screen.findByRole('heading', { name: 'Dashboard', level: 2 })).toBeInTheDocument()
    expect(screen.getByText('Total Universities')).toBeInTheDocument()
    expect(screen.getByText('Active Universities')).toBeInTheDocument()
    expect(screen.getByText('Pending Registrations')).toBeInTheDocument()
    expect(screen.getByText('Total Users')).toBeInTheDocument()
    expect(screen.queryByText('Platform Admins')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Recent Activity' })).toBeInTheDocument()
    expect(screen.getByText('Latest 20 platform-management events.')).toBeInTheDocument()
    expect(
      await screen.findByText(/University registration submitted: Northfield State University/i),
    ).toBeInTheDocument()
    const viewDetailsButton = screen.getByRole('button', {
      name: /View details for University registration submitted: Northfield State University/i,
    })
    expect(viewDetailsButton).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'University Growth' })).toBeInTheDocument()
    expect(screen.getByLabelText('University growth chart')).toBeInTheDocument()
    expect(screen.getByText('Jun')).toBeInTheDocument()
    expect(screen.getByText('16')).toBeInTheDocument()
    expect(getSuperAdminUniversityGrowthMock).toHaveBeenCalledWith(6)
    expect(screen.queryByText('Registration Status Overview')).not.toBeInTheDocument()
    expect(screen.queryByText('Universities by Region')).not.toBeInTheDocument()

    const universityGrowthHeading = screen.getByRole('heading', { name: 'University Growth' })
    const recentActivityHeading = screen.getByRole('heading', { name: 'Recent Activity' })
    expect(
      universityGrowthHeading.compareDocumentPosition(recentActivityHeading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    const user = userEvent.setup()
    await user.click(viewDetailsButton)
    const detailsDialog = await screen.findByRole('dialog', { name: /Activity Details/i })
    expect(within(detailsDialog).getByText('Activity Details')).toBeInTheDocument()
    expect(within(detailsDialog).getByText('Actor')).toBeInTheDocument()
    expect(within(detailsDialog).getByText('Request ID')).toBeInTheDocument()
    expect(within(detailsDialog).getByText('Retry Count')).toBeInTheDocument()
    expect(within(detailsDialog).getByText('2')).toBeInTheDocument()
    expect(within(detailsDialog).queryByText('Payload')).not.toBeInTheDocument()
    expect(within(detailsDialog).queryByText('University Name')).not.toBeInTheDocument()
    await user.click(within(detailsDialog).getByRole('button', { name: /Close/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Activity Details/i })).not.toBeInTheDocument()
    })

    await user.click(
      screen.getByRole('button', { name: /Open pending registrations review page/i }),
    )
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/super-admin/dashboard',
      search: { view: 'university_registration_requests' },
    })

    expect(screen.queryByRole('heading', { name: /Event Details/i })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Review registration request/i }),
    ).not.toBeInTheDocument()
  })

  it('paginates recent activity with shared table pagination controls', async () => {
    listUniversityDirectoryMock.mockResolvedValue({
      page: 1,
      pageSize: 1,
      total: 12,
      summary: { total: 12, active: 10, inactive: 2 },
      items: [],
    })
    getSuperAdminDashboardSummaryMock.mockResolvedValue({
      totals: {
        totalUniversities: 12,
        pendingRegistrations: 4,
        totalUsers: 98,
        platformAdmins: 3,
      },
      recentActivity: Array.from({ length: 6 }).map((_, index) => ({
        id: index + 1,
        action: 'AUTH_LOGIN_SUCCESS',
        title: `Activity ${index + 1}`,
        occurredAt: '2026-04-02T09:15:00+08:00',
        actorName: 'Test User',
        targetEntity: 'AuditLog',
        targetId: index + 1,
        universityName: 'Northfield State University',
        universityAcronym: 'NSU',
        requestId: null,
        details: {},
      })),
    })
    getSuperAdminUniversityGrowthMock.mockResolvedValue({
      windowMonths: 6,
      points: [
        { monthKey: '2026-01', label: 'Jan', registrations: 2 },
        { monthKey: '2026-02', label: 'Feb', registrations: 4 },
        { monthKey: '2026-03', label: 'Mar', registrations: 3 },
        { monthKey: '2026-04', label: 'Apr', registrations: 5 },
        { monthKey: '2026-05', label: 'May', registrations: 6 },
        { monthKey: '2026-06', label: 'Jun', registrations: 7 },
      ],
    })

    renderWithQueryClient(<SuperAdminDashboard />)
    const user = userEvent.setup()

    expect(await screen.findByText(/Activity 1/i)).toBeInTheDocument()
    expect(screen.getByText(/Activity 5/i)).toBeInTheDocument()
    expect(screen.queryByText(/Activity 6/i)).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /View details for Activity/i })).toHaveLength(5)
    expect(screen.queryByText(/Showing .*activities/i)).not.toBeInTheDocument()
    expect(screen.getByText('Page 1 of 2 (6 total)')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Go to next page/i }))

    expect(await screen.findByText(/Activity 6/i)).toBeInTheDocument()
    expect(screen.queryByText(/Activity 1/i)).not.toBeInTheDocument()
    expect(screen.getByText('Page 2 of 2 (6 total)')).toBeInTheDocument()

    await selectOptionByLabel(user, /Rows per page/i, /^10$/i)

    expect(await screen.findByText(/Activity 1/i)).toBeInTheDocument()
    expect(screen.getByText(/Activity 6/i)).toBeInTheDocument()
    expect(screen.getByText('Page 1 of 1 (6 total)')).toBeInTheDocument()
  })

  it('switches university growth between 6 and 12 months', async () => {
    listUniversityDirectoryMock.mockResolvedValue({
      page: 1,
      pageSize: 1,
      total: 12,
      summary: { total: 12, active: 10, inactive: 2 },
      items: [],
    })
    getSuperAdminDashboardSummaryMock.mockResolvedValue({
      totals: {
        totalUniversities: 12,
        pendingRegistrations: 4,
        totalUsers: 98,
        platformAdmins: 3,
      },
      recentActivity: [],
    })
    getSuperAdminUniversityGrowthMock.mockImplementation(async (windowMonths: 6 | 12) => {
      if (windowMonths === 12) {
        return {
          windowMonths: 12,
          points: Array.from({ length: 12 }).map((_, index) => ({
            monthKey: `2025-${String(index + 1).padStart(2, '0')}`,
            label: `M${index + 1}`,
            registrations: index + 1,
          })),
        }
      }

      return {
        windowMonths: 6,
        points: Array.from({ length: 6 }).map((_, index) => ({
          monthKey: `2026-${String(index + 1).padStart(2, '0')}`,
          label: `N${index + 1}`,
          registrations: (index + 1) * 2,
        })),
      }
    })

    renderWithQueryClient(<SuperAdminDashboard />)
    const user = userEvent.setup()

    expect(await screen.findByText('N1')).toBeInTheDocument()
    expect(getSuperAdminUniversityGrowthMock).toHaveBeenCalledWith(6)

    await selectOptionByLabel(user, /University growth time window/i, /Last 12 Months/i)

    expect(await screen.findByText('M12')).toBeInTheDocument()
    expect(getSuperAdminUniversityGrowthMock).toHaveBeenCalledWith(12)
  })

  it('shows retry state when growth analytics fails before initial data loads', async () => {
    listUniversityDirectoryMock.mockResolvedValue({
      page: 1,
      pageSize: 1,
      total: 12,
      summary: { total: 12, active: 10, inactive: 2 },
      items: [],
    })
    getSuperAdminDashboardSummaryMock.mockResolvedValue({
      totals: {
        totalUniversities: 12,
        pendingRegistrations: 4,
        totalUsers: 98,
        platformAdmins: 3,
      },
      recentActivity: [
        {
          id: 1,
          action: 'REGISTRATION_SUBMITTED',
          title: 'Activity 1',
          occurredAt: '2026-04-02T09:15:00+08:00',
          actorName: 'Test User',
          targetEntity: 'AuditLog',
          targetId: 1,
          universityName: 'Northfield State University',
          universityAcronym: 'NSU',
          requestId: null,
          details: {},
        },
      ],
    })
    getSuperAdminUniversityGrowthMock.mockRejectedValue(new Error('growth unavailable'))

    renderWithQueryClient(<SuperAdminDashboard />)

    expect(await screen.findByText(/Activity 1/i)).toBeInTheDocument()
    expect(
      await screen.findByText(/We couldn't load university growth analytics right now/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Retry$/i })).toBeInTheDocument()
    expect(screen.queryByTestId('university-growth-chart')).not.toBeInTheDocument()
    expect(
      screen.queryByText(/Live refresh is temporarily unavailable. Showing last updated data./i),
    ).not.toBeInTheDocument()
  })

  it('keeps last successful growth data when live refresh fails', async () => {
    listUniversityDirectoryMock.mockResolvedValue({
      page: 1,
      pageSize: 1,
      total: 12,
      summary: { total: 12, active: 10, inactive: 2 },
      items: [],
    })
    getSuperAdminDashboardSummaryMock.mockResolvedValue({
      totals: {
        totalUniversities: 12,
        pendingRegistrations: 4,
        totalUsers: 98,
        platformAdmins: 3,
      },
      recentActivity: [],
    })
    getSuperAdminUniversityGrowthMock
      .mockResolvedValueOnce({
        windowMonths: 6,
        points: [
          { monthKey: '2026-01', label: 'Jan', registrations: 8 },
          { monthKey: '2026-02', label: 'Feb', registrations: 12 },
          { monthKey: '2026-03', label: 'Mar', registrations: 10 },
          { monthKey: '2026-04', label: 'Apr', registrations: 14 },
          { monthKey: '2026-05', label: 'May', registrations: 11 },
          { monthKey: '2026-06', label: 'Jun', registrations: 16 },
        ],
      })
      .mockRejectedValueOnce(new Error('growth unavailable'))

    const { queryClient } = renderWithQueryClient(<SuperAdminDashboard />)

    expect(await screen.findByTestId('university-growth-chart')).toBeInTheDocument()
    expect(getSuperAdminUniversityGrowthMock).toHaveBeenCalledTimes(1)

    await queryClient.refetchQueries({
      queryKey: ['super-admin', 'dashboard', 'university-growth', 6],
      type: 'active',
    })

    await waitFor(() => {
      expect(getSuperAdminUniversityGrowthMock).toHaveBeenCalledTimes(2)
    })

    expect(
      screen.getByText(/Live refresh is temporarily unavailable. Showing last updated data./i),
    ).toBeInTheDocument()
    expect(screen.getByTestId('university-growth-chart')).toBeInTheDocument()
    expect(screen.getByText('16')).toBeInTheDocument()
    expect(
      screen.queryByText(/We couldn't load university growth analytics right now/i),
    ).not.toBeInTheDocument()
  })

  it('polls university growth every 5 seconds', async () => {
    listUniversityDirectoryMock.mockResolvedValue({
      page: 1,
      pageSize: 1,
      total: 12,
      summary: { total: 12, active: 10, inactive: 2 },
      items: [],
    })
    getSuperAdminDashboardSummaryMock.mockResolvedValue({
      totals: {
        totalUniversities: 12,
        pendingRegistrations: 4,
        totalUsers: 98,
        platformAdmins: 3,
      },
      recentActivity: [],
    })
    getSuperAdminUniversityGrowthMock.mockResolvedValue({
      windowMonths: 6,
      points: [
        { monthKey: '2026-01', label: 'Jan', registrations: 1 },
        { monthKey: '2026-02', label: 'Feb', registrations: 2 },
        { monthKey: '2026-03', label: 'Mar', registrations: 3 },
        { monthKey: '2026-04', label: 'Apr', registrations: 4 },
        { monthKey: '2026-05', label: 'May', registrations: 5 },
        { monthKey: '2026-06', label: 'Jun', registrations: 6 },
      ],
    })

    renderWithQueryClient(<SuperAdminDashboard />)

    expect(await screen.findByText('Jun')).toBeInTheDocument()
    expect(getSuperAdminUniversityGrowthMock).toHaveBeenCalledTimes(1)

    await waitFor(
      () => {
        expect(getSuperAdminUniversityGrowthMock).toHaveBeenCalledTimes(2)
      },
      { timeout: 7_000 },
    )
  })
})
