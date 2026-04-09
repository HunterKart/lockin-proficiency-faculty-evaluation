import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import NotificationsPanel from '@/features/shell/NotificationsPanel'
import { NotificationsOverlayProvider } from '@/features/shell/NotificationsOverlayProvider'

const navigateMock = vi.hoisted(() => vi.fn())

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
}))

describe('NotificationsPanel', () => {
  beforeEach(() => {
    navigateMock.mockReset()
  })

  it('opens analysis result notifications on the role-specific insights workspaces', async () => {
    const user = userEvent.setup()

    render(
      <NotificationsOverlayProvider>
        <NotificationsPanel
          response={{
            unreadCount: 3,
            items: [
              {
                id: 1,
                actionType: 'EVALUATION_ANALYSIS_RESULTS_AVAILABLE',
                content: 'Midterm evaluation results are now available.',
                status: 'unread',
                createdAt: '2026-04-10T08:00:00+08:00',
                title: 'Evaluation results are now available',
                badgeLabel: 'Results',
                badgeTone: 'success',
                actionLabel: 'Open',
                actionPath: '/faculty/dashboard',
                actionSearch: { view: 'evaluation_insights' },
              },
              {
                id: 2,
                actionType: 'EVALUATION_ANALYSIS_RESULTS_AVAILABLE',
                content: 'Midterm evaluation results are now available.',
                status: 'unread',
                createdAt: '2026-04-10T08:01:00+08:00',
                title: 'Evaluation results are now available',
                badgeLabel: 'Results',
                badgeTone: 'success',
                actionLabel: 'Open',
                actionPath: '/department-head/dashboard',
                actionSearch: { view: 'evaluation_insights' },
              },
              {
                id: 3,
                actionType: 'EVALUATION_ANALYSIS_RESULTS_AVAILABLE',
                content: 'Midterm evaluation results are now available.',
                status: 'unread',
                createdAt: '2026-04-10T08:02:00+08:00',
                title: 'Evaluation results are now available',
                badgeLabel: 'Results',
                badgeTone: 'success',
                actionLabel: 'Open',
                actionPath: '/university-admin/dashboard',
                actionSearch: { view: 'evaluation_insights' },
              },
            ],
          }}
          acknowledge={() => {}}
        />
      </NotificationsOverlayProvider>,
    )

    const openButtons = screen.getAllByRole('button', { name: 'Open' })
    await user.click(openButtons[0])
    await user.click(openButtons[1])
    await user.click(openButtons[2])

    expect(navigateMock).toHaveBeenNthCalledWith(1, {
      to: '/faculty/dashboard',
      search: { view: 'evaluation_insights' },
    })
    expect(navigateMock).toHaveBeenNthCalledWith(2, {
      to: '/department-head/dashboard',
      search: { view: 'evaluation_insights' },
    })
    expect(navigateMock).toHaveBeenNthCalledWith(3, {
      to: '/university-admin/dashboard',
      search: { view: 'evaluation_insights' },
    })
  })
})
