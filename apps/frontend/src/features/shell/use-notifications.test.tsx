import { waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'

import { acknowledgeNotification, type NotificationListResponse } from '@/api/notifications'
import {
  refreshUniversitySetupImportViews,
  resolveUniversitySetupImportSourceQueryKeys,
} from '@/features/university-setup/components/import-refresh'
import { renderWithQueryClient } from '@/test/utils'

import { useUserNotificationToasts } from './use-notifications'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}))

vi.mock('@/api/notifications', () => ({
  acknowledgeNotification: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/features/university-setup/components/import-refresh', () => ({
  refreshUniversitySetupImportViews: vi.fn().mockResolvedValue(undefined),
  resolveUniversitySetupImportSourceQueryKeys: vi.fn(),
}))

function HookHarness({ response }: { response: NotificationListResponse | undefined }) {
  useUserNotificationToasts(response)
  return null
}

function buildImportNotificationResponse(
  overrides: Partial<NotificationListResponse['items'][number]> = {},
): NotificationListResponse {
  return {
    unreadCount: 1,
    items: [
      {
        id: 101,
        actionType: 'UNIVERSITY_SETUP_IMPORT_COMPLETED',
        content: 'Enrollments import completed.',
        status: 'unread',
        createdAt: '2026-04-13T09:00:00.000Z',
        title: 'Enrollments completed',
        badgeLabel: 'Completed',
        badgeTone: 'success',
        actionLabel: 'Open',
        actionPath: '/university-admin/dashboard',
        actionSearch: { view: 'university_setup_overview' },
        metadata: {
          eventKey: 'university_setup_import:101:completed',
          sessionId: '101',
          importType: 'enrollments',
          outcome: 'completed',
        },
        ...overrides,
      },
    ],
  }
}

describe('useUserNotificationToasts', () => {
  afterEach(() => {
    vi.clearAllMocks()
    window.sessionStorage.clear()
  })

  it('targets import refreshes using import metadata', () => {
    vi.mocked(resolveUniversitySetupImportSourceQueryKeys).mockReturnValue([
      ['university-setup', 'enrollment-terms'],
      ['university-setup', 'enrollment-term-detail'],
      ['university-setup', 'enrollment-term-records'],
    ])

    renderWithQueryClient(<HookHarness response={buildImportNotificationResponse()} />)

    return waitFor(() => {
      expect(resolveUniversitySetupImportSourceQueryKeys).toHaveBeenCalledWith('enrollments')
      expect(refreshUniversitySetupImportViews).toHaveBeenCalledWith({
        queryClient: expect.any(Object),
        sourceQueryKey: ['university-setup', 'enrollment-terms'],
        additionalSourceQueryKeys: [
          ['university-setup', 'enrollment-term-detail'],
          ['university-setup', 'enrollment-term-records'],
        ],
        includeReadiness: true,
      })
      expect(acknowledgeNotification).not.toHaveBeenCalled()
    })
  })

  it('does not repeat import toast after full page refresh when event key is unchanged', async () => {
    vi.mocked(resolveUniversitySetupImportSourceQueryKeys).mockReturnValue([
      ['university-setup', 'users'],
    ])

    const response = buildImportNotificationResponse({
      content: 'Users import completed.',
      metadata: {
        eventKey: 'university_setup_import:14:completed',
        sessionId: '14',
        importType: 'users',
        outcome: 'completed',
      },
    })

    const { unmount } = renderWithQueryClient(<HookHarness response={response} />)
    unmount()
    renderWithQueryClient(<HookHarness response={response} />)

    await waitFor(() => expect(resolveUniversitySetupImportSourceQueryKeys).toHaveBeenCalled())
    expect(acknowledgeNotification).not.toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalledTimes(1)
  })
})
