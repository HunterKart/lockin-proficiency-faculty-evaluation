import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import SuperAdminDashboard from '@/features/super-admin/SuperAdminDashboard'
import { renderWithQueryClient } from '@/test/utils'

vi.mock('@/lib/echarts/super-admin-runtime', () => ({
  default: ({
    option,
  }: {
    option: {
      aria?: { description?: string }
    }
  }) => <div aria-label={option.aria?.description ?? 'chart'} data-testid="echarts-surface" />,
}))

describe('SuperAdminDashboard', () => {
  it('renders platform-focused analytics without dashboard helper sections', () => {
    renderWithQueryClient(<SuperAdminDashboard />)

    expect(screen.getByRole('heading', { name: 'Dashboard', level: 2 })).toBeInTheDocument()
    expect(screen.getByText(/platform operations overview/i)).toBeInTheDocument()
    expect(screen.getByText('Total Partnered Universities')).toBeInTheDocument()
    expect(screen.getByText('University Growth')).toBeInTheDocument()
    expect(screen.getByText('Registration Status Overview')).toBeInTheDocument()
    expect(screen.getByText('Universities by Region')).toBeInTheDocument()
    expect(screen.queryByText('Quick Actions')).not.toBeInTheDocument()
    expect(screen.queryByText('Recent University Activity')).not.toBeInTheDocument()
  })
})
