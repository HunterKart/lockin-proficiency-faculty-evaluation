import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const navigateMock = vi.fn()
const invalidateMock = vi.fn()
const clearCacheMock = vi.fn()

const { getUniversityAdminInvitationStatusMock } = vi.hoisted(() => ({
  getUniversityAdminInvitationStatusMock: vi.fn(),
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
      select?: (state: { location: { pathname: string } }) => unknown
    }) =>
      select
        ? select({ location: { pathname: '/signup/university-admin-activation/token-123' } })
        : { location: { pathname: '/signup/university-admin-activation/token-123' } },
    useRouter: () => ({ invalidate: invalidateMock, clearCache: clearCacheMock }),
  }
})

vi.mock('@/api/public', async () => {
  const actual = await vi.importActual<typeof import('@/api/public')>('@/api/public')
  return {
    ...actual,
    getUniversityAdminInvitationStatus: getUniversityAdminInvitationStatusMock,
  }
})

vi.mock('@/components/layout/AuthShell', () => ({
  AuthShell: ({ children }: { children: unknown }) => <div>{children}</div>,
}))

import UniversityAdminActivationRoute from '@/routes/public/signup/university-admin-activation'
import { renderWithQueryClient } from '@/test/utils'

describe('UniversityAdminActivationRoute', () => {
  it('shows expired invitations as read-only and directs the user to contact a super admin', async () => {
    getUniversityAdminInvitationStatusMock.mockResolvedValue({
      state: 'expired',
      universityId: 9,
      universityName: 'Northfield State University',
      adminName: 'Marco Santos',
      adminEmail: 'marco.santos@nsu.edu',
      expiresAt: '2026-04-05T12:00:00+08:00',
    })

    renderWithQueryClient(<UniversityAdminActivationRoute />)

    expect(await screen.findByText(/This link has expired/i)).toBeInTheDocument()
    expect(
      screen.getByText(/Contact your super admin to request a new verification email/i),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Request a new verification email/i }),
    ).not.toBeInTheDocument()
  })
})
