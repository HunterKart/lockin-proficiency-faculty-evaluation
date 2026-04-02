import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import SuperAdminNotificationsPanel from '@/features/super-admin/notifications/SuperAdminNotificationsPanel'

describe('SuperAdminNotificationsPanel', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-02T10:00:00.000Z').getTime())
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders super-admin registration notifications in the updated stacked layout', async () => {
    const user = userEvent.setup()
    const acknowledge = vi.fn()

    render(
      <SuperAdminNotificationsPanel
        response={{
          unreadCount: 2,
          items: [
            {
              id: 2,
              actionType: 'UNIVERSITY_REQUEST_APPROVED',
              content: 'Registration request approved: University of the Philippines (Request #2)',
              status: 'unread',
              createdAt: '2026-04-02T09:58:00.000Z',
            },
            {
              id: 3,
              actionType: 'UNIVERSITY_REQUEST_SUBMITTED',
              content: 'New university registration submitted: Hell University (Request #3)',
              status: 'unread',
              createdAt: '2026-04-02T09:00:00.000Z',
            },
            {
              id: 4,
              actionType: 'UNIVERSITY_REQUEST_CLAIMED',
              content: 'Registration request claimed: Read University (Request #4)',
              status: 'read',
              createdAt: '2026-04-02T08:00:00.000Z',
            },
          ],
        }}
        acknowledge={acknowledge}
      />,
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
    expect(
      screen.queryByText('Read University (Request #4) claimed for review'),
    ).not.toBeInTheDocument()
    expect(screen.getByText('2 minutes ago')).toBeInTheDocument()
    expect(screen.getByText('1 hour ago')).toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: 'Mark as read' })[0])
    expect(acknowledge).toHaveBeenCalledWith(2)
  })
})
