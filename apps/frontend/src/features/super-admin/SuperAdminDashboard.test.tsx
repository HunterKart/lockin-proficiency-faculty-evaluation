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
import { renderWithQueryClient } from '@/test/utils'

describe('SuperAdminDashboard', () => {
  it('renders the approved platform summary and recent activity feed', async () => {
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
    expect(screen.getByText('Pending Registrations')).toBeInTheDocument()
    expect(screen.getByText('Total Users')).toBeInTheDocument()
    expect(screen.getByText('Platform Admins')).toBeInTheDocument()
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
})
