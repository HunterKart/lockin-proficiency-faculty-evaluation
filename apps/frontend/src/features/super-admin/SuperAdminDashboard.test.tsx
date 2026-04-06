import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

const { getSuperAdminDashboardSummaryMock, navigateMock } = vi.hoisted(() => ({
  getSuperAdminDashboardSummaryMock: vi.fn(),
  navigateMock: vi.fn(() => Promise.resolve()),
}))

vi.mock('@/api/admin/dashboard', () => ({
  getSuperAdminDashboardSummary: getSuperAdminDashboardSummaryMock,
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
    expect(screen.queryByText('University Growth')).not.toBeInTheDocument()
    expect(screen.queryByText('Registration Status Overview')).not.toBeInTheDocument()
    expect(screen.queryByText('Universities by Region')).not.toBeInTheDocument()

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
})
