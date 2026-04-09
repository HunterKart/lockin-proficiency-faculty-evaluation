import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import SuperAdminNotificationsPanel from '@/features/super-admin/notifications/SuperAdminNotificationsPanel'
import { NotificationsOverlayProvider } from '@/features/shell/NotificationsOverlayProvider'

const navigateMock = vi.hoisted(() => vi.fn())

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
}))

describe('SuperAdminNotificationsPanel', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-02T10:00:00.000Z').getTime())
    navigateMock.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders super-admin registration notifications in the updated stacked layout', async () => {
    const user = userEvent.setup()
    const acknowledge = vi.fn()

    render(
      <NotificationsOverlayProvider>
        <SuperAdminNotificationsPanel
          response={{
            unreadCount: 2,
            items: [
              {
                id: 2,
                actionType: 'UNIVERSITY_REQUEST_APPROVED',
                content:
                  'The registration request has been approved and the university can move into onboarding.',
                status: 'unread',
                createdAt: '2026-04-02T09:58:00.000Z',
                title: 'University of the Philippines (Request #2) approved',
                badgeLabel: 'Approved',
                badgeTone: 'success',
                actionLabel: 'Open',
                actionPath: '/super-admin/dashboard',
                actionSearch: { view: 'university_registration_requests' },
              },
              {
                id: 3,
                actionType: 'UNIVERSITY_REQUEST_SUBMITTED',
                content:
                  'A new university application has been submitted and is waiting in the review queue.',
                status: 'unread',
                createdAt: '2026-04-02T09:00:00.000Z',
                title: 'New university registration: Hell University (Request #3)',
                badgeLabel: 'Submitted',
                badgeTone: 'warning',
                actionLabel: 'Open',
                actionPath: '/super-admin/dashboard',
                actionSearch: { view: 'university_registration_requests' },
              },
              {
                id: 4,
                actionType: 'UNIVERSITY_REQUEST_CLAIMED',
                content:
                  'A platform administrator has started reviewing this registration request.',
                status: 'read',
                createdAt: '2026-04-02T08:00:00.000Z',
                title: 'Read University (Request #4) claimed for review',
                badgeLabel: 'In Review',
                badgeTone: 'info',
                actionLabel: 'Open',
                actionPath: '/super-admin/dashboard',
                actionSearch: { view: 'university_registration_requests' },
              },
            ],
          }}
          acknowledge={acknowledge}
        />
      </NotificationsOverlayProvider>,
    )

    expect(screen.getByText('Approved')).toBeInTheDocument()
    expect(screen.getByText('Submitted')).toBeInTheDocument()
    expect(
      screen.getByText('University of the Philippines (Request #2) approved'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'The registration request has been approved and the university can move into onboarding.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('Read University (Request #4) claimed for review')).toBeInTheDocument()
    expect(screen.getByText('2 minutes ago')).toBeInTheDocument()
    expect(screen.getByText('1 hour ago')).toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: 'Mark as read' })[0])
    expect(acknowledge).toHaveBeenCalledWith(2)

    await user.click(screen.getAllByRole('button', { name: 'Open' })[0])
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/super-admin/dashboard',
      search: { view: 'university_registration_requests' },
    })
  })
})
