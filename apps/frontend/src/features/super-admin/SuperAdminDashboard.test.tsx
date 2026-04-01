import type { ReactNode } from 'react'

import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import SuperAdminDashboard from '@/features/super-admin/SuperAdminDashboard'
import { renderWithQueryClient } from '@/test/utils'

const navigateMock = vi.fn()

type MockRouterState = {
  location: {
    pathname: string
    search: string
    searchStr: string
  }
}

const mockRouterState: MockRouterState = {
  location: {
    pathname: '/super-admin/dashboard',
    search: '?view=home',
    searchStr: '?view=home',
  },
}

vi.mock('echarts-for-react', () => ({
  default: ({
    option,
  }: {
    option: {
      aria?: { description?: string }
    }
  }) => <div aria-label={option.aria?.description ?? 'chart'} data-testid="echarts-surface" />,
}))

vi.mock('@tanstack/react-router', async () => {
  const actual =
    await vi.importActual<typeof import('@tanstack/react-router')>('@tanstack/react-router')

  return {
    ...actual,
    Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
    useNavigate: () => navigateMock,
    useRouterState: ({ select }: { select?: (state: MockRouterState) => unknown } = {}) =>
      select ? select(mockRouterState) : mockRouterState,
  }
})

describe('SuperAdminDashboard', () => {
  it('renders platform-focused analytics and routes quick actions through dashboard view search', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(<SuperAdminDashboard />)

    expect(screen.getByRole('heading', { name: 'Dashboard', level: 2 })).toBeInTheDocument()
    expect(screen.getByText(/platform operations overview/i)).toBeInTheDocument()
    expect(screen.getByText('Total Partnered Universities')).toBeInTheDocument()
    expect(screen.getByText('University Growth')).toBeInTheDocument()
    expect(screen.getByText('Registration Status Overview')).toBeInTheDocument()
    expect(screen.getByText('Universities by Region')).toBeInTheDocument()
    expect(screen.getByText('Recent University Activity')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Review Pending Registrations/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/super-admin/dashboard',
      search: { view: 'university_registration_requests' },
    })
  })
})
