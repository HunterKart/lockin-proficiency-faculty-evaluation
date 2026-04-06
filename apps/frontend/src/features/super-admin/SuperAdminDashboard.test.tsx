import { screen } from '@testing-library/react'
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
          details: { universityName: 'Northfield State University' },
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
    expect(
      await screen.findByRole('button', {
        name: /University registration submitted: Northfield State University/i,
      }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'University Growth' })).toBeInTheDocument()
    expect(screen.getByLabelText('University growth chart')).toBeInTheDocument()
    expect(screen.getByText('Jun')).toBeInTheDocument()
    expect(screen.getByText('16')).toBeInTheDocument()
    expect(getSuperAdminUniversityGrowthMock).toHaveBeenCalledWith(6)
    expect(screen.queryByText('Registration Status Overview')).not.toBeInTheDocument()
    expect(screen.queryByText('Universities by Region')).not.toBeInTheDocument()

    const recentActivityHeading = screen.getByRole('heading', { name: 'Recent Activity' })
    const universityGrowthHeading = screen.getByRole('heading', { name: 'University Growth' })
    expect(
      recentActivityHeading.compareDocumentPosition(universityGrowthHeading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    const user = userEvent.setup()
    await user.click(
      screen.getByRole('button', { name: /Open pending registrations review page/i }),
    )
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/super-admin/dashboard',
      search: { view: 'university_registration_requests' },
    })

    await user.click(
      screen.getByRole('button', {
        name: /University registration submitted: Northfield State University/i,
      }),
    )
    expect(await screen.findByRole('heading', { name: /Event Details/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Review registration request/i })).toBeInTheDocument()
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

    expect(await screen.findByRole('button', { name: /Activity 1/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Activity 5/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Activity 6/i })).not.toBeInTheDocument()
    expect(screen.getByText('Showing 1 to 5 of 6 activities')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Go to next page/i }))

    expect(await screen.findByRole('button', { name: /Activity 6/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Activity 1/i })).not.toBeInTheDocument()
    expect(screen.getByText('Showing 6 to 6 of 6 activities')).toBeInTheDocument()

    await selectOptionByLabel(user, /Rows per page/i, /^10$/i)

    expect(await screen.findByRole('button', { name: /Activity 1/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Activity 6/i })).toBeInTheDocument()
    expect(screen.getByText('Showing 1 to 6 of 6 activities')).toBeInTheDocument()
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
})
